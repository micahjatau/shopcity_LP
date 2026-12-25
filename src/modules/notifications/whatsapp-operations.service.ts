import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  NotificationChannel,
  Prisma,
  WhatsAppPolicyType,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../../common/auth/session.types';
import { assessWhatsAppOperationalReadiness } from '../../common/notifications/whatsapp-operational-readiness';
import { PrismaService } from '../../database/prisma.service';
import { parseWhatsAppWebhookLimits } from './whatsapp-webhook.service';
import { WhatsAppOperationsSignals } from './whatsapp-operations.signals';
import { WhatsAppPolicyService } from './whatsapp-policy.service';

const MAX_AUDIT_EVENTS = 100;
const SAFE_CONTROL_REASONS = new Set([
  'EMERGENCY_ACTION',
  'CAPACITY_CONTAINMENT',
  'CREDENTIAL_CONCERN',
  'TEMPLATE_CONCERN',
  'POLICY_PAUSE',
  'OTHER',
]);

@Injectable()
export class WhatsAppOperationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    private readonly signals: WhatsAppOperationsSignals,
    private readonly policies: WhatsAppPolicyService,
  ) {}

  async overview(context: AuthContext) {
    await this.policies.assertOperator(context);
    const tenantId = context.user.tenantId;
    const databaseClock = await this.prisma.$queryRaw<
      Array<{ databaseNow: Date }>
    >`
      SELECT clock_timestamp() AS "databaseNow"
    `;
    const now = databaseClock[0]?.databaseNow;
    if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
      throw new ServiceUnavailableException(
        'Trusted database time is unavailable',
      );
    }
    const [accessPolicy, capacityPolicy, retentionPolicy, spendPolicy] =
      await Promise.all([
        this.policies.getEffectivePolicyForTenant(
          WhatsAppPolicyType.OPERATIONS_ACCESS,
          tenantId,
        ),
        this.policies.getEffectivePolicyForTenant(
          WhatsAppPolicyType.CAPACITY,
          tenantId,
        ),
        this.policies.getEffectivePolicyForTenant(
          WhatsAppPolicyType.RETENTION,
          tenantId,
        ),
        this.policies.getEffectivePolicyForTenant(
          WhatsAppPolicyType.SPEND,
          tenantId,
        ),
      ]);
    const webhookLimits = parseWhatsAppWebhookLimits(process.env);
    const capacityDocument = isRecord(capacityPolicy?.policyDocument)
      ? capacityPolicy.policyDocument
      : null;
    const warning = parsePercentValue(capacityDocument?.warningPercent);
    const critical = parsePercentValue(capacityDocument?.criticalPercent);
    const capacityThresholds =
      warning !== null && critical !== null && warning < critical
        ? { warning, critical }
        : null;
    const retentionDocument = isRecord(retentionPolicy?.policyDocument)
      ? retentionPolicy.policyDocument
      : null;
    const retentionMinAgeMs = parsePositiveInt(retentionDocument?.minimumAgeMs);
    const retentionPolicyApproved =
      retentionPolicy !== null && retentionMinAgeMs !== null;
    const parsedSpendPolicy = parseSpendPolicyDocument(
      spendPolicy?.policyDocument,
    );
    const spendPolicyInPeriod =
      parsedSpendPolicy !== null &&
      now >= parsedSpendPolicy.periodStart &&
      now < parsedSpendPolicy.periodEnd;
    const spendPeriod =
      spendPolicy && parsedSpendPolicy
        ? await this.prisma.whatsAppSpendPeriod.findUnique({
            where: {
              tenantId_policyId: { tenantId, policyId: spendPolicy.id },
            },
          })
        : null;
    const spendReservationGroups = spendPeriod
      ? await this.prisma.whatsAppSpendReservation.groupBy({
          by: ['status'],
          where: { tenantId, periodId: spendPeriod.id },
          _count: { _all: true },
          _sum: { estimatedMinorUnits: true, actualChargeMinorUnits: true },
        })
      : [];
    let reservedSpendMinorUnits = 0n;
    let actualSpendMinorUnits = 0n;
    for (const row of spendReservationGroups) {
      if (
        row.status === 'RESERVED' ||
        row.status === 'OUTCOME_UNKNOWN' ||
        row.status === 'AWAITING_ACTUAL'
      ) {
        reservedSpendMinorUnits += row._sum.estimatedMinorUnits ?? 0n;
      } else if (row.status === 'ACTUAL_RECONCILED') {
        actualSpendMinorUnits += row._sum.actualChargeMinorUnits ?? 0n;
      }
    }
    const projectedSpendMinorUnits =
      reservedSpendMinorUnits + actualSpendMinorUnits;
    const spendReservationCounts = toCountMap(
      spendReservationGroups,
      (row) => row.status,
    );
    const webhookLimitsConfigured = hasCompleteWebhookLimits(webhookLimits);
    const globalDispatchEnabled =
      this.config.get<boolean>('WHATSAPP_ENABLED', false) === true;

    const [
      integrations,
      deliveryStatuses,
      submissionStates,
      reconciliationStates,
      inboxStates,
      inboxByIntegration,
      capacityAlertStates,
      pendingOutboxCount,
      staleReservationCount,
      oldestPendingInbox,
      retentionCandidateCount,
    ] = await Promise.all([
      this.prisma.whatsAppTenantIntegration.findMany({
        where: { tenantId },
        orderBy: { id: 'asc' },
        select: {
          id: true,
          enabled: true,
          accessTokenSecretReference: true,
          controls: {
            select: {
              enabled: true,
              changedAt: true,
              _count: { select: { events: true } },
            },
          },
          templates: {
            select: {
              notificationType: true,
              status: true,
              enabled: true,
              approvedAt: true,
              statusVerifiedAt: true,
            },
          },
        },
      }),
      this.prisma.whatsAppMessage.groupBy({
        by: ['deliveryStatus'],
        where: { tenantId },
        _count: { _all: true },
      }),
      this.prisma.whatsAppMessage.groupBy({
        by: ['submissionState'],
        where: { tenantId },
        _count: { _all: true },
      }),
      this.prisma.whatsAppMessage.groupBy({
        by: ['reconciliationState'],
        where: { tenantId },
        _count: { _all: true },
      }),
      this.prisma.whatsAppWebhookInbox.groupBy({
        by: ['processingState'],
        where: { tenantId },
        _count: { _all: true },
      }),
      this.prisma.whatsAppWebhookInbox.groupBy({
        by: ['integrationId', 'processingState'],
        where: { tenantId },
        _count: { _all: true },
      }),
      this.prisma.whatsAppCapacityAlertState.findMany({
        where: { tenantId },
        orderBy: { integrationId: 'asc' },
        select: {
          integrationId: true,
          policyVersion: true,
          state: true,
          generation: true,
          pendingCount: true,
          retainedCount: true,
          pendingLimit: true,
          retainedLimit: true,
          lastTransitionAt: true,
          updatedAt: true,
        },
      }),
      this.prisma.outboxEvent.count({
        where: {
          tenantId,
          eventType: 'whatsapp.send',
          status: { in: ['PENDING', 'QUEUED'] },
        },
      }),
      this.prisma.notificationRoutingDecision.count({
        where: {
          tenantId,
          channel: NotificationChannel.WHATSAPP,
          reservationState: 'ACTIVE',
          reservationExpiresAt: { lt: now },
        },
      }),
      this.prisma.whatsAppWebhookInbox.findFirst({
        where: {
          tenantId,
          processingState: { in: ['PENDING', 'RECONCILIATION_REQUIRED'] },
        },
        orderBy: { receivedAt: 'asc' },
        select: { receivedAt: true },
      }),
      retentionPolicyApproved
        ? this.prisma.whatsAppWebhookInbox.count({
            where: {
              tenantId,
              receivedAt: {
                lt: new Date(now.getTime() - (retentionMinAgeMs ?? 0)),
              },
              processingState: { in: ['PROCESSED', 'QUARANTINED'] },
            },
          })
        : Promise.resolve(null),
    ]);

    const messageStatusCounts = toCountMap(
      deliveryStatuses,
      (row) => row.deliveryStatus,
    );
    const submissionStateCounts = toCountMap(
      submissionStates,
      (row) => row.submissionState,
    );
    const reconciliationStateCounts = toCountMap(
      reconciliationStates,
      (row) => row.reconciliationState,
    );
    const inboxStateCounts = toCountMap(
      inboxStates,
      (row) => row.processingState,
    );
    const pendingInboxCount =
      (inboxStateCounts.PENDING ?? 0) +
      (inboxStateCounts.RECONCILIATION_REQUIRED ?? 0);
    const retainedInboxCount = Object.values(inboxStateCounts).reduce(
      (sum, count) => sum + count,
      0,
    );
    const maxRetained =
      webhookLimits?.maxRetainedInboxRowsPerIntegration ?? null;
    const maxPending = webhookLimits?.maxPendingPerIntegration ?? null;
    const occupancyByIntegration = new Map<
      string,
      { pending: number; retained: number }
    >();
    for (const row of inboxByIntegration) {
      const current = occupancyByIntegration.get(row.integrationId) ?? {
        pending: 0,
        retained: 0,
      };
      current.retained += row._count._all;
      if (
        row.processingState === 'PENDING' ||
        row.processingState === 'RECONCILIATION_REQUIRED'
      ) {
        current.pending += row._count._all;
      }
      occupancyByIntegration.set(row.integrationId, current);
    }
    const perIntegrationCapacity = Array.from(occupancyByIntegration.values());
    const pendingCapacityPercent = maxPending
      ? Math.max(
          ...perIntegrationCapacity.map(
            (item) => percentage(item.pending, maxPending) ?? 0,
          ),
          0,
        )
      : null;
    const retainedCapacityPercent = maxRetained
      ? Math.max(
          ...perIntegrationCapacity.map(
            (item) => percentage(item.retained, maxRetained) ?? 0,
          ),
          0,
        )
      : null;
    const capacityPercent = Math.max(
      pendingCapacityPercent ?? 0,
      retainedCapacityPercent ?? 0,
    );
    const capacityState = getCapacityState(
      pendingCapacityPercent,
      retainedCapacityPercent,
      perIntegrationCapacity.some(
        (item) => maxPending !== null && item.pending >= maxPending,
      )
        ? (maxPending ?? 0)
        : 0,
      perIntegrationCapacity.some(
        (item) => maxRetained !== null && item.retained >= maxRetained,
      )
        ? (maxRetained ?? 0)
        : 0,
      maxPending,
      maxRetained,
      capacityThresholds,
    );

    const templateMaxAgeMs = parsePositiveInt(
      this.config.get<string | number>('WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS'),
    );
    const integrationStatus = integrations.map((integration) => {
      const dispatchControlEnabled =
        integration.controls.length === 1 && integration.controls[0]?.enabled;
      const readyTemplateCount = integration.templates.filter(
        (template) =>
          template.enabled &&
          template.status === 'APPROVED' &&
          template.approvedAt !== null &&
          template.statusVerifiedAt !== null &&
          templateMaxAgeMs !== null &&
          now.getTime() - template.statusVerifiedAt.getTime() <=
            templateMaxAgeMs,
      ).length;
      const blockers: string[] = [];
      if (!globalDispatchEnabled) blockers.push('GLOBAL_DISPATCH_DISABLED');
      if (!integration.enabled) blockers.push('TENANT_INTEGRATION_DISABLED');
      if (!dispatchControlEnabled)
        blockers.push('TENANT_DISPATCH_CONTROL_DISABLED');
      if (!integration.accessTokenSecretReference) {
        blockers.push('ACCESS_TOKEN_REFERENCE_MISSING');
      }
      if (readyTemplateCount === 0) blockers.push('NO_FRESH_APPROVED_TEMPLATE');
      if (templateMaxAgeMs === null)
        blockers.push('TEMPLATE_FRESHNESS_LIMIT_UNCONFIGURED');
      blockers.push('SECRET_RESOLVER_NOT_CONFIGURED');
      if (!spendPolicy || !parsedSpendPolicy || !spendPolicyInPeriod) {
        blockers.push('SPEND_POLICY_OR_LEDGER_UNAVAILABLE');
      }
      return {
        integrationId: integration.id,
        integrationEnabled: integration.enabled,
        tenantDispatchEnabled: dispatchControlEnabled,
        controlRevision: integration.controls[0]?._count.events ?? 0,
        templateBindingCount: integration.templates.length,
        freshApprovedTemplateCount: readyTemplateCount,
        submissionStatus: blockers.length === 0 ? 'AVAILABLE' : 'BLOCKED',
        blockers,
      } as const;
    });

    const asDecision = (policy: typeof accessPolicy) =>
      policy
        ? {
            approverId: policy.approverUserId,
            approvedAt: policy.approvedAt,
            decisionValue: policy.version,
            sourceReference: policy.sourceReference,
          }
        : null;
    const readiness = assessWhatsAppOperationalReadiness({
      decisions: {
        CONTROL_OPERATORS_AND_SCOPE: asDecision(accessPolicy),
        PRIVACY_PURPOSE_ACCESS_AND_RETENTION: asDecision(retentionPolicy),
        CAPACITY_SLO_ALERTING_AND_RECOVERY: asDecision(capacityPolicy),
        PRICING_CURRENCY_AND_SPEND_LIMITS: asDecision(spendPolicy),
        SECRET_CUSTODY_AND_ROTATION: null,
        INCIDENT_AUTHORITY_AND_RESPONSE: null,
      },
      outboundDispatchEnabled: globalDispatchEnabled,
      secretResolutionAvailable: false,
      webhookLimits,
      retentionPolicyApproved,
    });

    return {
      generatedAt: now.toISOString(),
      releaseAuthorization: 'NOT_GRANTED_BY_THIS_CHECK',
      globalDispatchEnabled,
      outboundDisableDoesNotDisableStatusIntake: true,
      integrations: integrationStatus,
      operationalReadiness: readiness,
      queues: {
        pendingOutboxCount,
        messageDeliveryStatuses: messageStatusCounts,
        submissionStates: submissionStateCounts,
        reconciliationStates: reconciliationStateCounts,
        staleReservationCount,
      },
      webhooks: {
        intakeState: webhookLimitsConfigured
          ? 'CONFIGURED_LIMITS'
          : 'BLOCKED_LIMITS_UNCONFIGURED',
        pendingInboxCount,
        retainedInboxCount,
        pendingCapacityPercent,
        retainedCapacityPercent,
        capacityPercent,
        capacityState,
        configuredLimits: webhookLimits,
        capacityAlertStates: capacityAlertStates.map((state) => ({
          integrationId: state.integrationId,
          policyVersion: state.policyVersion,
          state: state.state,
          generation: state.generation,
          pendingCount: state.pendingCount,
          retainedCount: state.retainedCount,
          pendingLimit: state.pendingLimit,
          retainedLimit: state.retainedLimit,
          lastTransitionAt: state.lastTransitionAt?.toISOString() ?? null,
          updatedAt: state.updatedAt.toISOString(),
        })),
        oldestPendingAgeMs: oldestPendingInbox
          ? Math.max(0, now.getTime() - oldestPendingInbox.receivedAt.getTime())
          : null,
        processingStates: inboxStateCounts,
      },
      spending: {
        status: !spendPolicy
          ? 'BLOCKED_APPROVAL_REQUIRED'
          : !parsedSpendPolicy
            ? 'BLOCKED_INVALID_POLICY'
            : !spendPolicyInPeriod
              ? 'BLOCKED_OUTSIDE_PERIOD'
              : 'POLICY_APPROVED_LEDGER_READY',
        policyVersion: spendPolicy?.version ?? null,
        periodId: spendPeriod?.id ?? null,
        currency: parsedSpendPolicy?.currency ?? null,
        priceSourceVersion: parsedSpendPolicy?.priceSourceVersion ?? null,
        periodStart: parsedSpendPolicy?.periodStart.toISOString() ?? null,
        periodEnd: parsedSpendPolicy?.periodEnd.toISOString() ?? null,
        unitPriceMinorUnits:
          parsedSpendPolicy?.unitPriceMinorUnits.toString() ?? null,
        softLimitMinorUnits: parsedSpendPolicy
          ? (parsedSpendPolicy.softLimitMinorUnits?.toString() ?? null)
          : null,
        hardLimitMinorUnits:
          parsedSpendPolicy?.hardLimitMinorUnits.toString() ?? null,
        reservedMinorUnits: reservedSpendMinorUnits.toString(),
        actualChargeMinorUnits: actualSpendMinorUnits.toString(),
        projectedMinorUnits: projectedSpendMinorUnits.toString(),
        softThresholdReached:
          parsedSpendPolicy?.softLimitMinorUnits !== null &&
          parsedSpendPolicy?.softLimitMinorUnits !== undefined &&
          projectedSpendMinorUnits >= parsedSpendPolicy.softLimitMinorUnits,
        hardLimitExceeded:
          parsedSpendPolicy !== null &&
          projectedSpendMinorUnits > parsedSpendPolicy.hardLimitMinorUnits,
        reservationCounts: spendReservationCounts,
        automaticRetryAllowed: false,
        currencyOrAmountAssumed: false,
      },
      retention: {
        mode: 'REPORT_ONLY',
        deletionEnabled: false,
        policyState: retentionPolicyApproved
          ? 'APPROVED_POLICY_CONFIGURED'
          : 'UNCONFIGURED_OR_UNAPPROVED',
        policyVersion: retentionPolicy?.version ?? null,
        minAgeMs: retentionMinAgeMs,
        eligibleRows: retentionCandidateCount,
      },
      signals: this.signals.snapshot(),
    };
  }

  async updateDispatchControl(
    context: AuthContext,
    integrationId: string,
    input: {
      enabled: boolean;
      expectedRevision: number;
      reasonCode: string;
    },
  ) {
    if (!SAFE_CONTROL_REASONS.has(input.reasonCode)) {
      throw new ForbiddenException(
        'A supported operational reason code is required',
      );
    }

    const tenantId = context.user.tenantId;
    const requestId = randomUUID();
    const result = await this.prisma.$transaction(async (transaction) => {
      // Serialize with the spend guard's tenant FOR UPDATE lock while allowing
      // FK KEY SHARE locks from P6 submission-state inserts to avoid deadlock.
      const lockedTenants = await transaction.$queryRaw<Array<{ id: string }>>(
        Prisma.sql`
          SELECT "id" FROM "Tenant" WHERE "id" = ${tenantId} FOR NO KEY UPDATE
        `,
      );
      if (lockedTenants.length !== 1) {
        throw new NotFoundException('Tenant scope not found');
      }
      await this.policies.assertOperatorInTransaction(transaction, context);
      const lockedIntegrations = await transaction.$queryRaw<
        Array<{ id: string }>
      >(Prisma.sql`
        SELECT "id"
        FROM "WhatsAppTenantIntegration"
        WHERE "tenantId" = ${tenantId} AND "id" = ${integrationId}
        FOR UPDATE
      `);
      if (lockedIntegrations.length !== 1) {
        throw new NotFoundException('WhatsApp integration not found');
      }

      const where = { tenantId_integrationId: { tenantId, integrationId } };
      const current = await transaction.whatsAppDispatchControl.findUnique({
        where,
        select: { id: true, enabled: true },
      });
      const currentEnabled = current?.enabled ?? false;
      const revision = current
        ? await transaction.whatsAppDispatchControlEvent.count({
            where: { tenantId, controlId: current.id },
          })
        : 0;
      if (
        revision !== input.expectedRevision &&
        currentEnabled !== input.enabled
      ) {
        throw new ConflictException(
          'WhatsApp dispatch-control revision is stale',
        );
      }
      if (currentEnabled === input.enabled) {
        return {
          changed: false,
          enabled: currentEnabled,
          revision,
          requestId,
          globalDispatchEnabled:
            this.config.get<boolean>('WHATSAPP_ENABLED', false) === true,
        } as const;
      }

      if (!current) {
        await transaction.whatsAppDispatchControl.create({
          data: {
            tenantId,
            integrationId,
            enabled: false,
            actorReference: context.user.id,
            reason: input.reasonCode,
          },
          select: { id: true },
        });
      }
      const [databaseClock] = await transaction.$queryRaw<
        Array<{ databaseNow: Date }>
      >(Prisma.sql`SELECT clock_timestamp() AS "databaseNow"`);
      if (
        !(databaseClock?.databaseNow instanceof Date) ||
        !Number.isFinite(databaseClock.databaseNow.getTime())
      ) {
        throw new ServiceUnavailableException(
          'Trusted database time is unavailable',
        );
      }
      const changedAt = databaseClock.databaseNow;
      const updated = await transaction.whatsAppDispatchControl.update({
        where,
        data: {
          enabled: input.enabled,
          changedAt,
          actorReference: context.user.id,
          reason: input.reasonCode,
        },
        select: { id: true, enabled: true },
      });
      const controlEvent =
        await transaction.whatsAppDispatchControlEvent.create({
          data: {
            tenantId,
            controlId: updated.id,
            actorReference: context.user.id,
            enabled: updated.enabled,
            changedAt,
            reason: input.reasonCode,
          },
          select: { id: true },
        });
      await this.audit.recordWithClient(transaction, {
        tenantId,
        actorId: context.user.id,
        action: 'notification.whatsapp.dispatch_control.updated',
        entityType: 'WhatsAppDispatchControl',
        entityId: updated.id,
        requestId,
        metadata: {
          previousEnabled: currentEnabled,
          nextEnabled: updated.enabled,
          revision: revision + 1,
          reasonCode: input.reasonCode,
          controlEventId: controlEvent.id,
        },
      });

      return {
        changed: true,
        enabled: updated.enabled,
        revision: revision + 1,
        requestId,
        globalDispatchEnabled:
          this.config.get<boolean>('WHATSAPP_ENABLED', false) === true,
      } as const;
    });
    if (result.changed) this.signals.increment('control.changed');
    return result;
  }

  async controlHistory(context: AuthContext, integrationId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        await this.policies.assertOperatorInTransaction(tx, context);
        const integration = await tx.whatsAppTenantIntegration.findFirst({
          where: { tenantId: context.user.tenantId, id: integrationId },
          select: {
            id: true,
            controls: { select: { id: true, enabled: true, changedAt: true } },
          },
        });
        if (!integration)
          throw new NotFoundException('WhatsApp integration not found');
        const control = integration.controls[0] ?? null;
        const controlId = control?.id;
        if (!controlId) {
          return {
            control: null,
            events: [] as const,
            auditTransitions: [] as const,
          };
        }
        const [events, auditRows] = await Promise.all([
          tx.whatsAppDispatchControlEvent.findMany({
            where: { tenantId: context.user.tenantId, controlId },
            orderBy: { changedAt: 'desc' },
            take: MAX_AUDIT_EVENTS,
            select: {
              id: true,
              actorReference: true,
              enabled: true,
              reason: true,
              changedAt: true,
            },
          }),
          tx.auditLog.findMany({
            where: {
              tenantId: context.user.tenantId,
              entityType: 'WhatsAppDispatchControl',
              entityId: controlId,
              action: 'notification.whatsapp.dispatch_control.updated',
            },
            orderBy: { createdAt: 'desc' },
            take: MAX_AUDIT_EVENTS,
            select: {
              actorId: true,
              requestId: true,
              metadata: true,
              createdAt: true,
            },
          }),
        ]);
        const auditTransitions = auditRows.map((entry) => {
          const metadata = isRecord(entry.metadata) ? entry.metadata : {};
          return {
            controlEventId:
              typeof metadata.controlEventId === 'string'
                ? metadata.controlEventId
                : null,
            actorId: entry.actorId,
            requestId: entry.requestId,
            previousEnabled:
              typeof metadata.previousEnabled === 'boolean'
                ? metadata.previousEnabled
                : null,
            nextEnabled:
              typeof metadata.nextEnabled === 'boolean'
                ? metadata.nextEnabled
                : null,
            revision:
              typeof metadata.revision === 'number' &&
              Number.isSafeInteger(metadata.revision)
                ? metadata.revision
                : null,
            reasonCode:
              typeof metadata.reasonCode === 'string'
                ? metadata.reasonCode
                : null,
            createdAt: entry.createdAt,
          };
        });
        const auditByEventId = new Map(
          auditTransitions
            .filter((entry) => entry.controlEventId !== null)
            .map((entry) => [entry.controlEventId as string, entry]),
        );
        return {
          control: {
            id: control.id,
            enabled: control.enabled,
            changedAt: control.changedAt,
          },
          events: events.map((event) => ({
            ...event,
            auditTransition: auditByEventId.get(event.id) ?? null,
          })),
          auditTransitions,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
}

function hasCompleteWebhookLimits(
  limits: ReturnType<typeof parseWhatsAppWebhookLimits> | null,
): boolean {
  return (
    limits !== null &&
    Object.values(limits).every(
      (value) =>
        Number.isSafeInteger(value) && typeof value === 'number' && value > 0,
    )
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

type ParsedSpendPolicyDocument = Readonly<{
  currency: string;
  priceSourceVersion: string;
  periodStart: Date;
  periodEnd: Date;
  unitPriceMinorUnits: bigint;
  softLimitMinorUnits: bigint | null;
  hardLimitMinorUnits: bigint;
}>;

function parseSpendPolicyDocument(
  value: unknown,
): ParsedSpendPolicyDocument | null {
  if (!isRecord(value)) return null;
  const periodStart = new Date(
    typeof value.periodStart === 'string' ? value.periodStart : '',
  );
  const periodEnd = new Date(
    typeof value.periodEnd === 'string' ? value.periodEnd : '',
  );
  const unitPriceMinorUnits = parseMinorUnits(value.unitPriceMinorUnits);
  const hardLimitMinorUnits = parseMinorUnits(value.hardLimitMinorUnits);
  const softLimitMinorUnits =
    value.softLimitMinorUnits === null
      ? null
      : parseMinorUnits(value.softLimitMinorUnits);
  if (
    typeof value.currency !== 'string' ||
    !/^[A-Z]{3}$/.test(value.currency) ||
    typeof value.priceSourceVersion !== 'string' ||
    value.priceSourceVersion.trim() === '' ||
    !Number.isFinite(periodStart.getTime()) ||
    !Number.isFinite(periodEnd.getTime()) ||
    periodStart >= periodEnd ||
    unitPriceMinorUnits === null ||
    unitPriceMinorUnits <= 0n ||
    hardLimitMinorUnits === null ||
    hardLimitMinorUnits <= 0n ||
    (value.softLimitMinorUnits !== null &&
      (softLimitMinorUnits === null ||
        softLimitMinorUnits <= 0n ||
        softLimitMinorUnits > hardLimitMinorUnits))
  )
    return null;
  return {
    currency: value.currency,
    priceSourceVersion: value.priceSourceVersion,
    periodStart,
    periodEnd,
    unitPriceMinorUnits,
    softLimitMinorUnits,
    hardLimitMinorUnits,
  };
}

function parseMinorUnits(value: unknown): bigint | null {
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]{0,17})$/.test(value))
    return null;
  try {
    return BigInt(value);
  } catch {
    return null;
  }
}

function toCountMap<T extends { _count: { _all: number } }>(
  rows: T[],
  getKey: (row: T) => string,
): Record<string, number> {
  return Object.fromEntries(rows.map((row) => [getKey(row), row._count._all]));
}

function parsePositiveInt(value: unknown): number | null {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN;
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function parsePercentValue(value: unknown): number | null {
  return typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= 100
    ? value
    : null;
}

function percentage(count: number, limit: number | null): number | null {
  if (limit === null || limit <= 0) return null;
  return Math.min(100, (count / limit) * 100);
}

function getCapacityState(
  pendingPercent: number | null,
  retainedPercent: number | null,
  pendingCount: number,
  retainedCount: number,
  pendingLimit: number | null,
  retainedLimit: number | null,
  thresholds: { warning: number; critical: number } | null,
) {
  if (!thresholds || pendingLimit === null || retainedLimit === null) {
    return 'UNKNOWN_UNCONFIGURED' as const;
  }
  if (pendingCount >= pendingLimit || retainedCount >= retainedLimit) {
    return 'SATURATED' as const;
  }
  const peak = Math.max(pendingPercent ?? 0, retainedPercent ?? 0);
  if (peak >= thresholds.critical) return 'CRITICAL' as const;
  if (peak >= thresholds.warning) return 'WARNING' as const;
  return 'NORMAL' as const;
}
