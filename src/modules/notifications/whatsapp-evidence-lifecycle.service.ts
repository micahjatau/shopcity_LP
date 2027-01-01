import { createHash, randomUUID } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma, WhatsAppPolicyType } from '@prisma/client';
import type { AuthContext } from '../../common/auth/session.types';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { WhatsAppPolicyService } from './whatsapp-policy.service';

const MAX_EVIDENCE_EXPORT_ROWS = 100;
const SAFE_STATUSES = new Set([
  'SENT',
  'DELIVERED',
  'READ',
  'FAILED',
  'UNKNOWN',
  'UNSUPPORTED',
]);
const SAFE_PROCESSING_STATES = new Set([
  'PENDING',
  'PROCESSED',
  'RECONCILIATION_REQUIRED',
  'QUARANTINED',
  'UNMATCHED',
]);
const SAFE_SOURCE_REFERENCE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/;

type Tx = Prisma.TransactionClient;

type RetentionDryRunStatus =
  'READY' | 'BLOCKED_NO_EFFECTIVE_POLICY' | 'BLOCKED_INVALID_POLICY';

@Injectable()
export class WhatsAppEvidenceLifecycleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policies: WhatsAppPolicyService,
    private readonly audit: AuditService,
  ) {}

  async exportEvidence(context: AuthContext) {
    const tenantId = context.user.tenantId;
    return this.prisma.$transaction(
      async (tx) => {
        await this.policies.assertOperatorInTransaction(tx, context);
        const exportPolicy = await this.policies.getEffectivePolicyForTenant(
          WhatsAppPolicyType.EVIDENCE_EXPORT,
          tenantId,
          tx,
        );
        if (
          !exportPolicy ||
          !isEnabledExportPolicy(exportPolicy.policyDocument)
        ) {
          throw new ForbiddenException(
            'No current WhatsApp evidence export approval',
          );
        }

        const generatedAt = await this.databaseNow(tx);
        const where = { tenantId };
        const totalAvailableCount = await tx.whatsAppWebhookInbox.count({
          where,
        });
        const rows = await tx.whatsAppWebhookInbox.findMany({
          where,
          orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
          take: MAX_EVIDENCE_EXPORT_ROWS,
          select: {
            id: true,
            normalizedStatus: true,
            providerEventAt: true,
            receivedAt: true,
            authenticated: true,
            processingState: true,
            processedAt: true,
            safeProcessingErrorCategory: true,
          },
        });
        const records = rows.map((row) => ({
          recordReference: recordReference(tenantId, row.id),
          normalizedStatus: safeStatus(row.normalizedStatus),
          providerEventAt: row.providerEventAt,
          receivedAt: row.receivedAt,
          authenticated: row.authenticated,
          processingState: safeProcessingState(row.processingState),
          processedAt: row.processedAt,
          safeProcessingErrorCategory: safeErrorCategory(
            row.safeProcessingErrorCategory,
          ),
        }));
        const requestId = randomUUID();
        const truncated = totalAvailableCount > records.length;
        await this.audit.recordWithClient(tx, {
          tenantId,
          actorId: context.user.id,
          action: 'notification.whatsapp.evidence.exported',
          entityType: 'WhatsAppEvidenceExport',
          requestId,
          metadata: {
            exportPolicyVersion: exportPolicy.version,
            redactionVersion: 'p8-evidence-v1',
            recordCount: records.length,
            totalAvailableCount,
            truncated,
            maximumRows: MAX_EVIDENCE_EXPORT_ROWS,
          },
        });

        return {
          requestId,
          generatedAt,
          exportPolicyVersion: exportPolicy.version,
          recordCount: records.length,
          totalAvailableCount,
          truncated,
          records,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async runRetentionDryRun(context: AuthContext) {
    const tenantId = context.user.tenantId;
    return this.prisma.$transaction(
      async (tx) => {
        await this.policies.assertOperatorInTransaction(tx, context);
        const policy = await this.policies.getEffectivePolicyForTenant(
          WhatsAppPolicyType.RETENTION,
          tenantId,
          tx,
        );
        const generatedAt = await this.databaseNow(tx);
        const minimumAgeMs = minimumAgeFromPolicy(
          policy?.policyDocument ?? null,
        );
        const requestId = randomUUID();

        if (!policy || minimumAgeMs === null) {
          const status: RetentionDryRunStatus = policy
            ? 'BLOCKED_INVALID_POLICY'
            : 'BLOCKED_NO_EFFECTIVE_POLICY';
          await this.audit.recordWithClient(tx, {
            tenantId,
            actorId: context.user.id,
            action: 'notification.whatsapp.retention.dry_run.blocked',
            entityType: 'WhatsAppEvidenceRetentionDryRun',
            requestId,
            metadata: {
              status,
              retentionPolicyVersion: policy?.version ?? null,
              countsWithheld: true,
              deletionExecuted: false,
            },
          });
          return {
            requestId,
            generatedAt,
            status,
            retentionPolicyVersion: policy?.version ?? null,
            minimumAgeMs: null,
            cutoffAt: null,
            ageEligibleCount: null,
            heldCount: null,
            eligibleCount: null,
            deletionExecuted: false as const,
          };
        }

        const cutoffAt = new Date(generatedAt.getTime() - minimumAgeMs);
        if (!Number.isFinite(cutoffAt.getTime())) {
          const status: RetentionDryRunStatus = 'BLOCKED_INVALID_POLICY';
          await this.audit.recordWithClient(tx, {
            tenantId,
            actorId: context.user.id,
            action: 'notification.whatsapp.retention.dry_run.blocked',
            entityType: 'WhatsAppEvidenceRetentionDryRun',
            requestId,
            metadata: {
              status,
              retentionPolicyVersion: policy.version,
              countsWithheld: true,
              deletionExecuted: false,
            },
          });
          return {
            requestId,
            generatedAt,
            status,
            retentionPolicyVersion: policy.version,
            minimumAgeMs: null,
            cutoffAt: null,
            ageEligibleCount: null,
            heldCount: null,
            eligibleCount: null,
            deletionExecuted: false as const,
          };
        }

        const counts = await tx.$queryRaw<
          Array<{ ageEligibleCount: bigint; heldCount: bigint }>
        >`
          SELECT
            COUNT(*)::bigint AS "ageEligibleCount",
            COUNT(*) FILTER (
              WHERE EXISTS (
                SELECT 1
                FROM "WhatsAppEvidenceLegalHold" hold
                WHERE hold."tenantId" = inbox."tenantId"
                  AND hold."webhookInboxId" = inbox."id"
              )
            )::bigint AS "heldCount"
          FROM "WhatsAppWebhookInbox" inbox
          WHERE inbox."tenantId" = ${tenantId}
            AND inbox."receivedAt" < ${cutoffAt}
            AND inbox."processingState" IN ('PROCESSED', 'QUARANTINED')
        `;
        const countRow = counts[0];
        if (!countRow) {
          throw new ServiceUnavailableException(
            'Retention evidence count is unavailable',
          );
        }
        const ageEligibleCount = safeCount(countRow.ageEligibleCount);
        const heldCount = safeCount(countRow.heldCount);
        if (heldCount > ageEligibleCount) {
          throw new ServiceUnavailableException(
            'Retention evidence count is inconsistent',
          );
        }
        const eligibleCount = ageEligibleCount - heldCount;
        const status: RetentionDryRunStatus = 'READY';
        await this.audit.recordWithClient(tx, {
          tenantId,
          actorId: context.user.id,
          action: 'notification.whatsapp.retention.dry_run.completed',
          entityType: 'WhatsAppEvidenceRetentionDryRun',
          requestId,
          metadata: {
            status,
            retentionPolicyVersion: policy.version,
            minimumAgeMs,
            cutoffAt: cutoffAt.toISOString(),
            ageEligibleCount,
            heldCount,
            eligibleCount,
            deletionExecuted: false,
          },
        });

        return {
          requestId,
          generatedAt,
          status,
          retentionPolicyVersion: policy.version,
          minimumAgeMs,
          cutoffAt,
          ageEligibleCount,
          heldCount,
          eligibleCount,
          deletionExecuted: false as const,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async placeLegalHold(
    context: AuthContext,
    input: { webhookInboxId: string; sourceReference: string },
  ) {
    if (
      !isUuid(input.webhookInboxId) ||
      !SAFE_SOURCE_REFERENCE.test(input.sourceReference)
    ) {
      throw new UnprocessableEntityException('Invalid legal hold input');
    }

    const tenantId = context.user.tenantId;
    return this.prisma.$transaction(
      async (tx) => {
        await this.policies.assertOperatorInTransaction(tx, context);
        const placedAt = await this.databaseNow(tx);
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id"
          FROM "WhatsAppWebhookInbox"
          WHERE "tenantId" = ${tenantId}
            AND "id" = ${input.webhookInboxId}
          FOR UPDATE
        `;
        if (locked.length !== 1) {
          throw new NotFoundException('WhatsApp evidence not found');
        }

        const existing = await tx.whatsAppEvidenceLegalHold.findUnique({
          where: {
            tenantId_webhookInboxId: {
              tenantId,
              webhookInboxId: input.webhookInboxId,
            },
          },
          select: {
            id: true,
            sourceReference: true,
            placedAt: true,
            requestId: true,
          },
        });
        if (existing) {
          if (existing.sourceReference !== input.sourceReference) {
            throw new ConflictException(
              'A different legal hold is already active for this evidence',
            );
          }
          return {
            holdId: existing.id,
            recordReference: recordReference(tenantId, input.webhookInboxId),
            status: 'ACTIVE' as const,
            placedAt: existing.placedAt,
            requestId: existing.requestId,
            created: false,
          };
        }

        const requestId = randomUUID();
        const hold = await tx.whatsAppEvidenceLegalHold.create({
          data: {
            tenantId,
            webhookInboxId: input.webhookInboxId,
            sourceReference: input.sourceReference,
            placedByUserId: context.user.id,
            placedAt,
            requestId,
          },
          select: { id: true, placedAt: true, requestId: true },
        });
        await this.audit.recordWithClient(tx, {
          tenantId,
          actorId: context.user.id,
          action: 'notification.whatsapp.evidence.hold.placed',
          entityType: 'WhatsAppEvidenceLegalHold',
          entityId: hold.id,
          requestId: hold.requestId,
          metadata: {
            scope: 'WEBHOOK_INBOX_ROW',
            reasonCode: 'LEGAL_HOLD',
            recordReference: recordReference(tenantId, input.webhookInboxId),
          },
        });
        return {
          holdId: hold.id,
          recordReference: recordReference(tenantId, input.webhookInboxId),
          status: 'ACTIVE' as const,
          placedAt: hold.placedAt,
          requestId: hold.requestId,
          created: true,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  private async databaseNow(tx: Tx): Promise<Date> {
    const rows = await tx.$queryRaw<Array<{ databaseNow: Date }>>`
      SELECT clock_timestamp() AS "databaseNow"
    `;
    const now = rows[0]?.databaseNow;
    if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
      throw new ServiceUnavailableException(
        'Trusted database time is unavailable',
      );
    }
    return now;
  }
}

function isEnabledExportPolicy(document: Prisma.JsonValue): boolean {
  return (
    isRecord(document) &&
    Object.keys(document).length === 1 &&
    document.enabled === true
  );
}

function minimumAgeFromPolicy(document: Prisma.JsonValue): number | null {
  if (!isRecord(document)) return null;
  const value = document.minimumAgeMs;
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : null;
}

function isRecord(value: Prisma.JsonValue): value is Prisma.JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeCount(value: bigint): number {
  if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new ServiceUnavailableException(
      'Retention evidence count exceeds safe bounds',
    );
  }
  return Number(value);
}

function safeStatus(value: string): string {
  return SAFE_STATUSES.has(value) ? value : 'UNKNOWN';
}

function safeProcessingState(value: string): string {
  return SAFE_PROCESSING_STATES.has(value) ? value : 'OTHER';
}

function safeErrorCategory(value: string | null): string | null {
  return value && /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(value)
    ? value
    : null;
}

function recordReference(tenantId: string, recordId: string): string {
  return createHash('sha256')
    .update(`${tenantId}:${recordId}`)
    .digest('hex')
    .slice(0, 24);
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}
