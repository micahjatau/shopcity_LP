import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  Prisma,
  WhatsAppDeliveryStatus,
  WhatsAppPolicyType,
  WhatsAppReconciliationState,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { WhatsAppOperationsSignals } from './whatsapp-operations.signals';
import { WhatsAppPolicyService } from './whatsapp-policy.service';
import { WhatsAppCapacityAlertCoordinator } from './whatsapp-capacity-alerts';
import type { WhatsAppSecretResolutionRequest } from '../../common/notifications/whatsapp-preview-secret-resolver';

export const WHATSAPP_WEBHOOK_SECRET_RESOLVER = Symbol(
  'WHATSAPP_WEBHOOK_SECRET_RESOLVER',
);
export const WHATSAPP_WEBHOOK_LIMITS = Symbol('WHATSAPP_WEBHOOK_LIMITS');

export const WHATSAPP_WEBHOOK_BODY_LIMIT_BYTES = 3_000_000;
export const WHATSAPP_WEBHOOK_MAX_UPDATES = 1_000;

export type WhatsAppWebhookSecretPurpose = Extract<
  WhatsAppSecretResolutionRequest['purpose'],
  'APP_SECRET' | 'VERIFICATION_TOKEN'
>;

export type WhatsAppWebhookSecretRequest = Omit<
  WhatsAppSecretResolutionRequest,
  'purpose'
> &
  Readonly<{ purpose: WhatsAppWebhookSecretPurpose }>;

export interface WhatsAppWebhookSecretResolver {
  resolveSecret(request: WhatsAppWebhookSecretRequest): Promise<string | null>;
}

@Injectable()
export class UnavailableWhatsAppWebhookSecretResolver implements WhatsAppWebhookSecretResolver {
  resolveSecret(_request: WhatsAppWebhookSecretRequest): Promise<null> {
    return Promise.resolve(null);
  }
}

export type WhatsAppWebhookLimits = Readonly<{
  rateLimit: number | null;
  rateWindowMs: number | null;
  maxConcurrentRequests: number | null;
  concurrencyLeaseMs: number | null;
  maxPendingPerIntegration: number | null;
  maxRetainedInboxRowsPerIntegration: number | null;
  workerBatchSize: number | null;
}>;

export type WhatsAppWebhookIntegration = Readonly<{
  id: string;
  tenantId: string;
  wabaId: string;
  phoneNumberId: string;
  appSecretReference: string | null;
  verificationTokenReference: string | null;
}>;

export type WhatsAppWebhookEventInput = Readonly<{
  deduplicationKey: string;
  providerMessageId: string | null;
  normalizedStatus: 'SENT' | 'DELIVERED' | 'READ' | 'FAILED' | 'UNSUPPORTED';
  providerEventAt: Date | null;
  safeProcessingErrorCategory: string | null;
  quarantine: boolean;
}>;

export class WhatsAppWebhookRequestError extends Error {
  constructor(readonly statusCode: number) {
    super('WhatsApp webhook request rejected');
    this.name = 'WhatsAppWebhookRequestError';
  }
}

@Injectable()
export class WhatsAppWebhookService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(WHATSAPP_WEBHOOK_SECRET_RESOLVER)
    private readonly secrets: WhatsAppWebhookSecretResolver,
    @Inject(WHATSAPP_WEBHOOK_LIMITS)
    private readonly limits: WhatsAppWebhookLimits,
    @Optional() private readonly signals?: WhatsAppOperationsSignals,
    @Optional() private readonly policies?: WhatsAppPolicyService,
    @Optional()
    private readonly capacityAlerts?: WhatsAppCapacityAlertCoordinator,
  ) {}

  async findIntegrationByPhoneNumber(
    phoneNumberId: string,
  ): Promise<WhatsAppWebhookIntegration | null> {
    if (!isProviderAccountId(phoneNumberId)) return null;
    return this.prisma.whatsAppTenantIntegration.findUnique({
      where: { phoneNumberId },
      select: {
        id: true,
        tenantId: true,
        wabaId: true,
        phoneNumberId: true,
        appSecretReference: true,
        verificationTokenReference: true,
      },
    });
  }

  async verifyChallenge(
    integration: WhatsAppWebhookIntegration,
    mode: unknown,
    challenge: unknown,
    submittedToken: unknown,
  ): Promise<string> {
    if (
      mode !== 'subscribe' ||
      typeof challenge !== 'string' ||
      challenge.length === 0 ||
      challenge.length > 2_048 ||
      typeof submittedToken !== 'string' ||
      submittedToken.length === 0 ||
      submittedToken.length > 4_096
    ) {
      throw new WhatsAppWebhookRequestError(400);
    }

    const reference = integration.verificationTokenReference;
    if (!isSecretReference(reference)) {
      throw new WhatsAppWebhookRequestError(503);
    }
    const expectedToken = await this.resolveSecret(
      integration,
      reference,
      'VERIFICATION_TOKEN',
    );
    if (expectedToken === null) throw new WhatsAppWebhookRequestError(503);
    if (!constantTimeStringEqual(expectedToken, submittedToken)) {
      throw new WhatsAppWebhookRequestError(403);
    }

    return challenge;
  }

  async verifyRawSignature(
    integration: WhatsAppWebhookIntegration,
    rawBody: Buffer,
    signatureHeader: unknown,
  ): Promise<boolean> {
    const reference = integration.appSecretReference;
    if (!isSecretReference(reference)) {
      throw new WhatsAppWebhookRequestError(503);
    }
    const appSecret = await this.resolveSecret(
      integration,
      reference,
      'APP_SECRET',
    );
    if (!appSecret) throw new WhatsAppWebhookRequestError(503);

    if (
      typeof signatureHeader !== 'string' ||
      !/^sha256=[a-f0-9]{64}$/i.test(signatureHeader)
    ) {
      return false;
    }

    return verifyWhatsAppWebhookSignature(rawBody, appSecret, signatureHeader);
  }

  async acceptAuthenticatedPayload(
    integration: WhatsAppWebhookIntegration,
    payload: unknown,
    rawBody: Buffer,
    assertLeaseValid: () => Promise<void> = () => Promise.resolve(),
  ): Promise<{ persisted: number; quarantined: number }> {
    const events = normalizeWebhookPayload(
      integration,
      payload,
      createHash('sha256').update(rawBody).digest('hex'),
    );
    if (events.length === 0) return { persisted: 0, quarantined: 0 };

    const maxPending = this.limits.maxPendingPerIntegration;
    const maxRetainedRows = this.limits.maxRetainedInboxRowsPerIntegration;
    if (!isPositiveInteger(maxPending) || !isPositiveInteger(maxRetainedRows)) {
      throw new WhatsAppWebhookRequestError(503);
    }

    const result = await this.prisma.$transaction(
      async (tx) => {
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id"
          FROM "WhatsAppTenantIntegration"
          WHERE "id" = ${integration.id}
            AND "tenantId" = ${integration.tenantId}
            AND "wabaId" = ${integration.wabaId}
            AND "phoneNumberId" = ${integration.phoneNumberId}
            AND "appSecretReference" = ${integration.appSecretReference}
          FOR UPDATE
        `;
        if (locked.length !== 1) {
          throw new WhatsAppWebhookRequestError(400);
        }

        const uniqueEvents = deduplicateEvents(events);
        const keys = uniqueEvents.map((event) => event.deduplicationKey);
        const existing = await tx.whatsAppWebhookInbox.findMany({
          where: {
            tenantId: integration.tenantId,
            deduplicationKey: { in: keys },
          },
          select: { deduplicationKey: true },
        });
        const existingKeys = new Set(
          existing.map((event) => event.deduplicationKey),
        );
        const newEvents = uniqueEvents.filter(
          (event) => !existingKeys.has(event.deduplicationKey),
        );
        if (newEvents.length === 0) return { persisted: 0, quarantined: 0 };

        const pending = await tx.whatsAppWebhookInbox.count({
          where: {
            tenantId: integration.tenantId,
            integrationId: integration.id,
            processingState: {
              in: ['PENDING', 'RECONCILIATION_REQUIRED'],
            },
          },
        });
        if (
          pending + newEvents.filter((event) => !event.quarantine).length >
          maxPending
        ) {
          this.signals?.increment('webhook.pending_capacity_rejected');
          throw new WhatsAppWebhookRequestError(503);
        }
        const retainedRows = await tx.whatsAppWebhookInbox.count({
          where: {
            tenantId: integration.tenantId,
            integrationId: integration.id,
          },
        });
        if (retainedRows + newEvents.length > maxRetainedRows) {
          this.signals?.increment('webhook.retained_capacity_rejected');
          throw new WhatsAppWebhookRequestError(503);
        }

        const providerIds = Array.from(
          new Set(
            newEvents.flatMap((event) =>
              event.providerMessageId && !event.quarantine
                ? [event.providerMessageId]
                : [],
            ),
          ),
        );
        const candidates = providerIds.length
          ? await tx.whatsAppMessage.findMany({
              where: {
                tenantId: integration.tenantId,
                integrationId: integration.id,
                providerMessageId: { in: providerIds },
              },
              select: { id: true, providerMessageId: true },
            })
          : [];
        const matches = new Map<string, string[]>();
        for (const candidate of candidates) {
          if (!candidate.providerMessageId) continue;
          const ids = matches.get(candidate.providerMessageId) ?? [];
          ids.push(candidate.id);
          matches.set(candidate.providerMessageId, ids);
        }

        const rows: Prisma.WhatsAppWebhookInboxCreateManyInput[] =
          newEvents.map((event) => {
            const linkedIds = event.providerMessageId
              ? (matches.get(event.providerMessageId) ?? [])
              : [];
            return {
              tenantId: integration.tenantId,
              integrationId: integration.id,
              messageId: linkedIds.length === 1 ? linkedIds[0] : null,
              deduplicationKey: event.deduplicationKey,
              providerMessageId: event.providerMessageId,
              normalizedStatus: event.normalizedStatus,
              providerEventAt: event.providerEventAt,
              authenticated: true,
              processingState: event.quarantine ? 'QUARANTINED' : 'PENDING',
              processedAt: event.quarantine ? new Date() : null,
              safeProcessingErrorCategory: event.safeProcessingErrorCategory,
            };
          });
        await assertLeaseValid();
        const created = await tx.whatsAppWebhookInbox.createMany({
          data: rows,
          skipDuplicates: true,
        });
        await assertLeaseValid();
        return {
          persisted: created.count,
          quarantined: rows.filter(
            (row) => row.processingState === 'QUARANTINED',
          ).length,
        };
      },
      { timeout: 10_000 },
    );
    this.signals?.increment('webhook.committed', result.persisted);
    this.signals?.increment('webhook.quarantined', result.quarantined);
    await this.emitCapacityAlert(integration);
    return result;
  }

  async processPendingBatch(input: {
    tenantId: string;
    integrationId: string;
  }): Promise<{ processed: number; unresolved: number; conflicts: number }> {
    const result = await this.processBatch(input, 'PENDING');
    this.recordWorkerSignals(result);
    return result;
  }

  async reconcileUnmatchedBatch(input: {
    tenantId: string;
    integrationId: string;
  }): Promise<{ processed: number; unresolved: number; conflicts: number }> {
    const result = await this.processBatch(input, 'RECONCILIATION_REQUIRED');
    this.recordWorkerSignals(result);
    return result;
  }

  private recordWorkerSignals(result: {
    processed: number;
    unresolved: number;
    conflicts: number;
  }): void {
    this.signals?.increment('webhook.worker_processed', result.processed);
    this.signals?.increment('webhook.worker_unresolved', result.unresolved);
    this.signals?.increment('webhook.worker_conflict', result.conflicts);
  }

  private async processBatch(
    input: { tenantId: string; integrationId: string },
    state: 'PENDING' | 'RECONCILIATION_REQUIRED',
  ): Promise<{ processed: number; unresolved: number; conflicts: number }> {
    const batchSize = this.limits.workerBatchSize;
    if (
      !isPositiveInteger(batchSize) ||
      batchSize > WHATSAPP_WEBHOOK_MAX_UPDATES
    ) {
      throw new WhatsAppWebhookRequestError(503);
    }

    return this.prisma.$transaction(
      async (tx) => {
        const events = await tx.$queryRaw<InboxCandidate[]>`
          SELECT "id", "tenantId", "integrationId", "messageId",
                 "providerMessageId", "normalizedStatus", "providerEventAt",
                 "safeProcessingErrorCategory"
          FROM "WhatsAppWebhookInbox"
          WHERE "tenantId" = ${input.tenantId}
            AND "integrationId" = ${input.integrationId}
            AND "processingState" = ${state}
            AND "normalizedStatus" IN ('SENT', 'DELIVERED', 'READ', 'FAILED')
          ORDER BY "receivedAt" ASC, "id" ASC
          FOR UPDATE SKIP LOCKED
          LIMIT ${batchSize}
        `;
        let processed = 0;
        let unresolved = 0;
        let conflicts = 0;

        for (const event of events) {
          const result = await this.applyEvent(tx, event);
          if (result === 'unresolved') unresolved += 1;
          else {
            processed += 1;
            if (result === 'conflict') conflicts += 1;
          }
        }
        return { processed, unresolved, conflicts };
      },
      { timeout: 10_000 },
    );
  }

  private async applyEvent(
    tx: Prisma.TransactionClient,
    event: InboxCandidate,
  ): Promise<'processed' | 'unresolved' | 'conflict'> {
    if (!event.providerMessageId || !event.providerEventAt) {
      await tx.whatsAppWebhookInbox.update({
        where: { tenantId_id: { tenantId: event.tenantId, id: event.id } },
        data: {
          processingState: 'QUARANTINED',
          processedAt: new Date(),
          safeProcessingErrorCategory:
            event.safeProcessingErrorCategory ?? 'whatsapp.status_invalid',
        },
      });
      return 'processed';
    }

    const candidates = await tx.whatsAppMessage.findMany({
      where: {
        tenantId: event.tenantId,
        integrationId: event.integrationId,
        providerMessageId: event.providerMessageId,
        ...(event.messageId ? { id: event.messageId } : {}),
      },
      select: { id: true },
      take: 2,
    });
    if (candidates.length !== 1) {
      await tx.whatsAppWebhookInbox.update({
        where: { tenantId_id: { tenantId: event.tenantId, id: event.id } },
        data: {
          processingState: 'RECONCILIATION_REQUIRED',
          processedAt: null,
          safeProcessingErrorCategory:
            event.safeProcessingErrorCategory ??
            (candidates.length === 0
              ? 'whatsapp.provider_message_unmatched'
              : 'whatsapp.provider_message_ambiguous'),
        },
      });
      return 'unresolved';
    }

    await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "WhatsAppMessage"
      WHERE "tenantId" = ${event.tenantId}
        AND "integrationId" = ${event.integrationId}
        AND "id" = ${candidates[0].id}
      FOR UPDATE
    `;
    const message = await tx.whatsAppMessage.findFirst({
      where: {
        tenantId: event.tenantId,
        integrationId: event.integrationId,
        id: candidates[0].id,
      },
    });
    if (!message || message.providerMessageId !== event.providerMessageId) {
      await tx.whatsAppWebhookInbox.update({
        where: { tenantId_id: { tenantId: event.tenantId, id: event.id } },
        data: {
          processingState: 'RECONCILIATION_REQUIRED',
          processedAt: null,
          safeProcessingErrorCategory:
            event.safeProcessingErrorCategory ??
            'whatsapp.provider_message_unmatched',
        },
      });
      return 'unresolved';
    }

    const projection = projectStatus(message, event);
    if (Object.keys(projection.data).length > 0) {
      await tx.whatsAppMessage.update({
        where: { tenantId_id: { tenantId: message.tenantId, id: message.id } },
        data: projection.data,
      });
    }
    await tx.whatsAppWebhookInbox.update({
      where: { tenantId_id: { tenantId: event.tenantId, id: event.id } },
      data: {
        processingState: 'PROCESSED',
        processedAt: new Date(),
        safeProcessingErrorCategory:
          event.safeProcessingErrorCategory ??
          (projection.conflict ? 'whatsapp.status_conflict' : null),
      },
    });
    return projection.conflict ? 'conflict' : 'processed';
  }

  private async emitCapacityAlert(
    integration: WhatsAppWebhookIntegration,
  ): Promise<void> {
    if (!this.policies || !this.capacityAlerts) return;
    try {
      const policy = await this.policies.getEffectivePolicyForTenant(
        WhatsAppPolicyType.CAPACITY,
        integration.tenantId,
      );
      if (!policy || !isRecord(policy.policyDocument)) return;
      const warning = parseOptionalPositiveInteger(
        policy.policyDocument.warningPercent,
      );
      const critical = parseOptionalPositiveInteger(
        policy.policyDocument.criticalPercent,
      );
      const pendingLimit = this.limits.maxPendingPerIntegration;
      const retainedLimit = this.limits.maxRetainedInboxRowsPerIntegration;
      if (
        warning === null ||
        warning > 100 ||
        critical === null ||
        critical > 100 ||
        warning >= critical ||
        !isPositiveInteger(pendingLimit) ||
        !isPositiveInteger(retainedLimit)
      )
        return;
      const [pendingCount, retainedCount] = await Promise.all([
        this.prisma.whatsAppWebhookInbox.count({
          where: {
            tenantId: integration.tenantId,
            integrationId: integration.id,
            processingState: { in: ['PENDING', 'RECONCILIATION_REQUIRED'] },
          },
        }),
        this.prisma.whatsAppWebhookInbox.count({
          where: {
            tenantId: integration.tenantId,
            integrationId: integration.id,
          },
        }),
      ]);
      const pendingPercent = capacityPercent(pendingCount, pendingLimit);
      const retainedPercent = capacityPercent(retainedCount, retainedLimit);
      const peak = Math.max(pendingPercent, retainedPercent);
      const state =
        pendingCount >= pendingLimit || retainedCount >= retainedLimit
          ? 'SATURATED'
          : peak >= critical
            ? 'CRITICAL'
            : peak >= warning
              ? 'WARNING'
              : 'NORMAL';
      await this.capacityAlerts.observe({
        tenantId: integration.tenantId,
        integrationId: integration.id,
        policyVersion: policy.version,
        state,
        pendingCount,
        retainedCount,
        pendingLimit,
        retainedLimit,
        pendingPercent,
        retainedPercent,
      });
    } catch {
      this.signals?.increment('webhook.alert_dependency_failure');
    }
  }

  private async resolveSecret(
    integration: WhatsAppWebhookIntegration,
    reference: string,
    purpose: WhatsAppWebhookSecretPurpose,
  ): Promise<string | null> {
    try {
      const value = await this.secrets.resolveSecret({
        reference,
        tenantId: integration.tenantId,
        integrationId: integration.id,
        purpose,
      });
      return typeof value === 'string' && value.length > 0 ? value : null;
    } catch {
      return null;
    }
  }
}

type InboxCandidate = {
  id: string;
  tenantId: string;
  integrationId: string;
  messageId: string | null;
  providerMessageId: string | null;
  normalizedStatus: string;
  providerEventAt: Date | null;
  safeProcessingErrorCategory: string | null;
};

export function normalizeWebhookPayload(
  integration: WhatsAppWebhookIntegration,
  payload: unknown,
  rawBodyDigest: string,
): WhatsAppWebhookEventInput[] {
  if (!isRecord(payload) || payload.object !== 'whatsapp_business_account') {
    throw new WhatsAppWebhookRequestError(400);
  }
  if (
    !Array.isArray(payload.entry) ||
    payload.entry.length === 0 ||
    payload.entry.length > WHATSAPP_WEBHOOK_MAX_UPDATES
  ) {
    throw new WhatsAppWebhookRequestError(400);
  }

  const events: WhatsAppWebhookEventInput[] = [];
  let statusCount = 0;
  let segmentCount = 0;
  const entries = payload.entry as unknown[];
  for (let entryIndex = 0; entryIndex < entries.length; entryIndex += 1) {
    const entry = entries[entryIndex];
    if (!isRecord(entry) || entry.id !== integration.wabaId) {
      throw new WhatsAppWebhookRequestError(400);
    }
    if (!Array.isArray(entry.changes)) {
      throw new WhatsAppWebhookRequestError(400);
    }
    const changes = entry.changes as unknown[];
    segmentCount += changes.length;
    if (segmentCount > WHATSAPP_WEBHOOK_MAX_UPDATES * 2) {
      return [quarantineEvent(integration.id, rawBodyDigest, 'shape_limit')];
    }

    for (let changeIndex = 0; changeIndex < changes.length; changeIndex += 1) {
      const change = changes[changeIndex];
      if (!isRecord(change) || change.field !== 'messages') continue;
      if (!isRecord(change.value)) {
        throw new WhatsAppWebhookRequestError(400);
      }
      const value = change.value;
      if (
        value.messaging_product !== 'whatsapp' ||
        !isRecord(value.metadata) ||
        value.metadata.phone_number_id !== integration.phoneNumberId
      ) {
        throw new WhatsAppWebhookRequestError(400);
      }
      if (!Object.hasOwn(value, 'statuses')) continue;
      if (!Array.isArray(value.statuses)) {
        events.push(
          quarantineEvent(
            integration.id,
            `${rawBodyDigest}:${entryIndex}:${changeIndex}`,
            'statuses_invalid',
          ),
        );
        continue;
      }

      const statuses = value.statuses as unknown[];
      statusCount += statuses.length;
      if (statusCount > WHATSAPP_WEBHOOK_MAX_UPDATES) {
        return [quarantineEvent(integration.id, rawBodyDigest, 'batch_limit')];
      }
      for (
        let statusIndex = 0;
        statusIndex < statuses.length;
        statusIndex += 1
      ) {
        const status = statuses[statusIndex];
        const event = normalizeStatus(
          integration.id,
          status,
          `${rawBodyDigest}:${entryIndex}:${changeIndex}:${statusIndex}`,
        );
        events.push(event);
      }
    }
  }
  return events;
}

function normalizeStatus(
  integrationId: string,
  status: unknown,
  quarantineKey: string,
): WhatsAppWebhookEventInput {
  if (!isRecord(status)) {
    return quarantineEvent(integrationId, quarantineKey, 'status_invalid');
  }
  const providerMessageId = isProviderMessageId(status.id) ? status.id : null;
  const normalizedStatus =
    status.status === 'sent'
      ? 'SENT'
      : status.status === 'delivered'
        ? 'DELIVERED'
        : status.status === 'read'
          ? 'READ'
          : status.status === 'failed'
            ? 'FAILED'
            : undefined;
  const providerEventAt = parseProviderTimestamp(status.timestamp);
  if (!providerMessageId || !normalizedStatus || !providerEventAt) {
    return quarantineEvent(
      integrationId,
      quarantineKey,
      normalizedStatus
        ? 'status_identity_or_timestamp_invalid'
        : 'status_unsupported',
      providerMessageId,
      providerEventAt,
    );
  }

  const errorCategory =
    normalizedStatus === 'FAILED'
      ? safeProviderErrorCategory(status.errors)
      : null;
  const canonical = [
    integrationId,
    providerMessageId,
    normalizedStatus,
    providerEventAt.toISOString(),
    errorCategory ?? '',
  ].join('\u0000');
  return {
    deduplicationKey: sha256(canonical),
    providerMessageId,
    normalizedStatus,
    providerEventAt,
    safeProcessingErrorCategory: errorCategory,
    quarantine: false,
  };
}

function quarantineEvent(
  integrationId: string,
  digest: string,
  reason: string,
  providerMessageId: string | null = null,
  providerEventAt: Date | null = null,
): WhatsAppWebhookEventInput {
  return {
    deduplicationKey: sha256(`${integrationId}\u0000${digest}\u0000${reason}`),
    providerMessageId,
    normalizedStatus: 'UNSUPPORTED',
    providerEventAt,
    safeProcessingErrorCategory: `whatsapp.webhook_${reason}`,
    quarantine: true,
  };
}

function projectStatus(
  message: Prisma.WhatsAppMessageGetPayload<object>,
  event: InboxCandidate,
): {
  data: Prisma.WhatsAppMessageUpdateInput;
  conflict: boolean;
} {
  const data: Prisma.WhatsAppMessageUpdateInput = {};
  const status = event.normalizedStatus as
    'SENT' | 'DELIVERED' | 'READ' | 'FAILED';
  const current = message.deliveryStatus;
  const positiveRank: Partial<Record<WhatsAppDeliveryStatus, number>> = {
    ACCEPTED: 0,
    SENT: 1,
    DELIVERED: 2,
    READ: 3,
  };
  const currentRank = positiveRank[current];
  const incomingRank =
    status === 'SENT'
      ? 1
      : status === 'DELIVERED'
        ? 2
        : status === 'READ'
          ? 3
          : -1;

  if (status === 'FAILED') {
    if (currentRank !== undefined && currentRank > 0) {
      data.reconciliationState = WhatsAppReconciliationState.REQUIRED;
      data.reconciliationRequired = true;
      return { data, conflict: true };
    }
    if (current === WhatsAppDeliveryStatus.FAILED) {
      const existingCategory = message.failureCategory;
      const incomingCategory = event.safeProcessingErrorCategory;
      if (
        existingCategory &&
        incomingCategory &&
        existingCategory !== incomingCategory
      ) {
        data.reconciliationState = WhatsAppReconciliationState.REQUIRED;
        data.reconciliationRequired = true;
        return { data, conflict: true };
      }
      data.failedAt = earliestDate(message.failedAt, event.providerEventAt);
      return { data, conflict: false };
    }
    if (current === WhatsAppDeliveryStatus.SUPPRESSED) {
      data.reconciliationState = WhatsAppReconciliationState.REQUIRED;
      data.reconciliationRequired = true;
      return { data, conflict: true };
    }
    data.deliveryStatus = WhatsAppDeliveryStatus.FAILED;
    data.failedAt = earliestDate(message.failedAt, event.providerEventAt);
    data.failureCategory =
      event.safeProcessingErrorCategory ?? 'whatsapp.provider_failure';
    return { data, conflict: false };
  }

  if (current === WhatsAppDeliveryStatus.FAILED) {
    data.reconciliationState = WhatsAppReconciliationState.REQUIRED;
    data.reconciliationRequired = true;
    return { data, conflict: true };
  }
  if (current === WhatsAppDeliveryStatus.SUPPRESSED) {
    data.reconciliationState = WhatsAppReconciliationState.REQUIRED;
    data.reconciliationRequired = true;
    return { data, conflict: true };
  }

  if (status === 'SENT') {
    data.sentAt = earliestDate(message.sentAt, event.providerEventAt);
  } else if (status === 'DELIVERED') {
    data.deliveredAt = earliestDate(message.deliveredAt, event.providerEventAt);
  } else {
    data.readAt = earliestDate(message.readAt, event.providerEventAt);
  }
  if (currentRank === undefined || incomingRank > currentRank) {
    data.deliveryStatus = status;
  }
  return { data, conflict: false };
}

function safeProviderErrorCategory(errors: unknown): string | null {
  if (!Array.isArray(errors) || errors.length === 0 || !isRecord(errors[0])) {
    return null;
  }
  const code = errors[0].code;
  if (
    typeof code !== 'number' ||
    !Number.isSafeInteger(code) ||
    code < 0 ||
    code > 99_999_999
  ) {
    return null;
  }
  return `whatsapp.provider_error_${code}`;
}

function parseProviderTimestamp(value: unknown): Date | null {
  if (typeof value !== 'string' || !/^\d{1,12}$/.test(value)) return null;
  const seconds = Number(value);
  if (!Number.isSafeInteger(seconds)) return null;
  const timestamp = new Date(seconds * 1_000);
  return Number.isNaN(timestamp.getTime()) ? null : timestamp;
}

function isProviderMessageId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 512 &&
    /^wamid\.[A-Za-z0-9._+/=-]{1,506}$/.test(value)
  );
}

function isProviderAccountId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

function isSecretReference(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 256) {
    return false;
  }
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return false;
  }
  return true;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function capacityPercent(count: number, limit: number): number {
  return Math.min(100, Math.floor((count * 100) / limit));
}

function isPositiveInteger(value: number | null): value is number {
  return value !== null && Number.isSafeInteger(value) && value > 0;
}

function constantTimeStringEqual(left: string | null, right: string): boolean {
  if (!left) return false;
  const leftBytes = Buffer.from(left, 'utf8');
  const rightBytes = Buffer.from(right, 'utf8');
  return (
    leftBytes.length === rightBytes.length &&
    timingSafeEqual(leftBytes, rightBytes)
  );
}

function earliestDate(
  current: Date | null,
  incoming: Date | null,
): Date | null {
  if (!incoming) return current;
  if (!current || incoming.getTime() < current.getTime()) return incoming;
  return current;
}

function deduplicateEvents(
  events: readonly WhatsAppWebhookEventInput[],
): WhatsAppWebhookEventInput[] {
  const unique = new Map<string, WhatsAppWebhookEventInput>();
  for (const event of events) unique.set(event.deduplicationKey, event);
  return Array.from(unique.values());
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function verifyWhatsAppWebhookSignature(
  rawBody: Buffer,
  appSecret: string,
  signatureHeader: string,
): boolean {
  if (!/^sha256=[a-f0-9]{64}$/i.test(signatureHeader)) return false;
  const expected = createHmac('sha256', appSecret).update(rawBody).digest();
  const supplied = Buffer.from(signatureHeader.slice('sha256='.length), 'hex');
  return (
    supplied.length === expected.length && timingSafeEqual(expected, supplied)
  );
}

export function parseWhatsAppWebhookLimits(
  env: NodeJS.ProcessEnv,
): WhatsAppWebhookLimits {
  return {
    rateLimit: parseOptionalPositiveInteger(env.WHATSAPP_WEBHOOK_RATE_LIMIT),
    rateWindowMs: parseOptionalPositiveInteger(
      env.WHATSAPP_WEBHOOK_RATE_WINDOW_MS,
    ),
    maxConcurrentRequests: parseOptionalPositiveInteger(
      env.WHATSAPP_WEBHOOK_MAX_CONCURRENT_REQUESTS,
    ),
    concurrencyLeaseMs: parseOptionalPositiveInteger(
      env.WHATSAPP_WEBHOOK_CONCURRENCY_LEASE_MS,
    ),
    maxPendingPerIntegration: parseOptionalPositiveInteger(
      env.WHATSAPP_WEBHOOK_MAX_PENDING_PER_INTEGRATION,
    ),
    maxRetainedInboxRowsPerIntegration: parseOptionalPositiveInteger(
      env.WHATSAPP_WEBHOOK_MAX_RETAINED_INBOX_ROWS_PER_INTEGRATION,
    ),
    workerBatchSize: parseOptionalPositiveInteger(
      env.WHATSAPP_WEBHOOK_WORKER_BATCH_SIZE,
    ),
  };
}

function parseOptionalPositiveInteger(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  if (typeof value === 'string' && !/^\d+$/.test(value.trim())) return null;
  const parsed = typeof value === 'number' ? value : Number(value.trim());
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}
