import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  Prisma,
  WhatsAppPolicyType,
  WhatsAppSpendLedgerEventType,
  WhatsAppSpendReservationStatus,
} from '@prisma/client';
import type { NotificationSubmissionOutcome } from '../../common/notifications/notification-submission.service';
import type { AuthContext } from '../../common/auth/session.types';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { WhatsAppPolicyService } from './whatsapp-policy.service';

export const WHATSAPP_SPEND_GUARD = Symbol('WHATSAPP_SPEND_GUARD');

export type WhatsAppSpendGuardResult =
  | Readonly<{
      allowed: true;
      policyVersion: string;
      reservationId: string;
    }>
  | Readonly<{
      allowed: false;
      reasonCode:
        'whatsapp.spend_policy_unavailable' | 'whatsapp.spend_limit_reached';
    }>;

export interface WhatsAppSpendGuard {
  authorize(input: {
    tenantId: string;
    messageId: string;
  }): Promise<WhatsAppSpendGuardResult>;
  recordOutcomeInTransaction?(
    tx: Prisma.TransactionClient,
    input: {
      tenantId: string;
      messageId: string;
      outcome: NotificationSubmissionOutcome;
    },
  ): Promise<void>;
}

/** No owner-approved pricing ledger is wired; runtime authorization stays closed. */
@Injectable()
export class FailClosedWhatsAppSpendGuard implements WhatsAppSpendGuard {
  authorize(_input: {
    tenantId: string;
    messageId: string;
  }): Promise<WhatsAppSpendGuardResult> {
    void _input;
    return Promise.resolve({
      allowed: false,
      reasonCode: 'whatsapp.spend_policy_unavailable',
    });
  }
}

@Injectable()
export class PrismaWhatsAppSpendLedgerGuard implements WhatsAppSpendGuard {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policies: WhatsAppPolicyService,
    private readonly audit: AuditService,
  ) {}

  async authorize(input: {
    tenantId: string;
    messageId: string;
  }): Promise<WhatsAppSpendGuardResult> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const tenant = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT "id" FROM "Tenant" WHERE "id" = ${input.tenantId} FOR UPDATE
        `);
        if (!tenant[0]) return denied('whatsapp.spend_policy_unavailable');
        const message = await tx.whatsAppMessage.findFirst({
          where: {
            tenantId: input.tenantId,
            id: input.messageId,
            submissionState: 'IN_FLIGHT',
            reservationState: 'ACTIVE',
          },
          select: { id: true },
        });
        if (!message) return denied('whatsapp.spend_policy_unavailable');
        const policy = await this.policies.getEffectivePolicyForTenant(
          WhatsAppPolicyType.SPEND,
          input.tenantId,
          tx,
        );
        const parsed = parsePersistedSpendPolicy(policy?.policyDocument);
        if (!policy || !parsed)
          return denied('whatsapp.spend_policy_unavailable');
        const nowRows = await tx.$queryRaw<Array<{ now: Date }>>`
          SELECT clock_timestamp() AS "now"
        `;
        const now = nowRows[0]?.now;
        if (
          !(now instanceof Date) ||
          !Number.isFinite(now.getTime()) ||
          now < parsed.periodStart ||
          now >= parsed.periodEnd
        ) {
          return denied('whatsapp.spend_policy_unavailable');
        }
        const existing = await tx.whatsAppSpendReservation.findUnique({
          where: {
            tenantId_messageId: {
              tenantId: input.tenantId,
              messageId: input.messageId,
            },
          },
          select: { id: true },
        });
        if (existing) return denied('whatsapp.spend_policy_unavailable');
        await tx.whatsAppSpendPeriod.createMany({
          data: [
            {
              tenantId: input.tenantId,
              policyId: policy.id,
              policyVersion: policy.version,
              periodStart: parsed.periodStart,
              periodEnd: parsed.periodEnd,
              currency: parsed.currency,
              priceSourceVersion: parsed.priceSourceVersion,
              unitPriceMinorUnits: parsed.unitPriceMinorUnits,
              softLimitMinorUnits: parsed.softLimitMinorUnits,
              hardLimitMinorUnits: parsed.hardLimitMinorUnits,
            },
          ],
          skipDuplicates: true,
        });
        const periods = await tx.$queryRaw<
          Array<{ id: string; policyVersion: string }>
        >(Prisma.sql`
          SELECT "id", "policyVersion"
          FROM "WhatsAppSpendPeriod"
          WHERE "tenantId" = ${input.tenantId} AND "policyId" = ${policy.id}
          FOR UPDATE
        `);
        const period = periods[0];
        if (!period || period.policyVersion !== policy.version) {
          return denied('whatsapp.spend_policy_unavailable');
        }
        const totals = await tx.$queryRaw<
          Array<{ reserved: bigint; actual: bigint }>
        >(Prisma.sql`
          SELECT
            COALESCE(SUM(CASE
              WHEN "status" IN ('RESERVED', 'OUTCOME_UNKNOWN', 'AWAITING_ACTUAL')
              THEN "estimatedMinorUnits" ELSE 0 END), 0)::bigint AS "reserved",
            COALESCE(SUM(CASE
              WHEN "status" = 'ACTUAL_RECONCILED'
              THEN "actualChargeMinorUnits" ELSE 0 END), 0)::bigint AS "actual"
          FROM "WhatsAppSpendReservation"
          WHERE "tenantId" = ${input.tenantId} AND "periodId" = ${period.id}
        `);
        const reserved = totals[0]?.reserved;
        const actual = totals[0]?.actual;
        if (typeof reserved !== 'bigint' || typeof actual !== 'bigint') {
          return denied('whatsapp.spend_policy_unavailable');
        }
        const projected = reserved + actual + parsed.unitPriceMinorUnits;
        if (projected > parsed.hardLimitMinorUnits) {
          return denied('whatsapp.spend_limit_reached');
        }
        const reservation = await tx.whatsAppSpendReservation.create({
          data: {
            tenantId: input.tenantId,
            periodId: period.id,
            messageId: input.messageId,
            policyVersion: policy.version,
            priceSourceVersion: parsed.priceSourceVersion,
            currency: parsed.currency,
            estimatedMinorUnits: parsed.unitPriceMinorUnits,
            status: WhatsAppSpendReservationStatus.RESERVED,
            revision: 1,
          },
          select: { id: true },
        });
        await tx.whatsAppSpendLedgerEvent.create({
          data: {
            tenantId: input.tenantId,
            reservationId: reservation.id,
            revision: 1,
            eventType: WhatsAppSpendLedgerEventType.RESERVED,
            currency: parsed.currency,
            estimatedMinorUnits: parsed.unitPriceMinorUnits,
            sourceVersion: parsed.priceSourceVersion,
            deduplicationKey: `reserve:${reservation.id}`,
          },
        });
        return {
          allowed: true as const,
          policyVersion: policy.version,
          reservationId: reservation.id,
        };
      });
    } catch {
      return denied('whatsapp.spend_policy_unavailable');
    }
  }

  async reconcileActual(
    context: AuthContext,
    reservationId: string,
    input: {
      expectedRevision: number;
      actualChargeMinorUnits: string;
      currency: string;
      sourceEventReference: string;
      sourceVersion: string;
      reasonCode: string;
    },
  ): Promise<{
    reservationId: string;
    status: 'ACTUAL_RECONCILED';
    revision: number;
    changed: boolean;
    hardLimitExceeded: boolean;
  }> {
    if (
      !Number.isSafeInteger(input.expectedRevision) ||
      input.expectedRevision < 1 ||
      !/^(0|[1-9][0-9]{0,17})$/.test(input.actualChargeMinorUnits) ||
      !/^[A-Z]{3}$/.test(input.currency) ||
      !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/.test(
        input.sourceEventReference,
      ) ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(input.sourceVersion) ||
      !/^[A-Z][A-Z0-9_]{2,63}$/.test(input.reasonCode)
    ) {
      throw new UnprocessableEntityException(
        'Invalid actual-spend reconciliation',
      );
    }
    const actual = BigInt(input.actualChargeMinorUnits);
    return this.prisma.$transaction(
      async (tx) => {
        const tenant = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT "id" FROM "Tenant" WHERE "id" = ${context.user.tenantId} FOR UPDATE
        `);
        if (!tenant[0]) throw new NotFoundException('Spend tenant not found');
        await this.policies.assertPolicyApproverInTransaction(
          tx,
          context,
          WhatsAppPolicyType.SPEND,
          context.user.tenantId,
        );
        const rows = await tx.$queryRaw<
          Array<{
            id: string;
            status: string;
            revision: number;
            currency: string;
            actualChargeMinorUnits: bigint | null;
            actualSourceReference: string | null;
            actualSourceVersion: string | null;
            periodId: string;
            hardLimitMinorUnits: bigint;
          }>
        >(Prisma.sql`
          SELECT r."id", r."status"::text AS "status", r."revision",
            r."currency", r."actualChargeMinorUnits", r."actualSourceReference",
            r."actualSourceVersion", p."id" AS "periodId", p."hardLimitMinorUnits"
          FROM "WhatsAppSpendReservation" r
          JOIN "WhatsAppSpendPeriod" p
            ON p."tenantId" = r."tenantId" AND p."id" = r."periodId"
          WHERE r."tenantId" = ${context.user.tenantId} AND r."id" = ${reservationId}
          FOR UPDATE OF r
        `);
        const row = rows[0];
        if (!row) throw new NotFoundException('Spend reservation not found');
        if (row.currency !== input.currency) {
          throw new ConflictException(
            'Actual charge currency does not match reservation',
          );
        }
        if (row.status === WhatsAppSpendReservationStatus.ACTUAL_RECONCILED) {
          if (
            row.actualChargeMinorUnits === actual &&
            row.actualSourceReference === input.sourceEventReference &&
            row.actualSourceVersion === input.sourceVersion
          ) {
            return {
              reservationId,
              status: 'ACTUAL_RECONCILED',
              revision: row.revision,
              changed: false,
              hardLimitExceeded: await this.isHardLimitExceeded(
                tx,
                context.user.tenantId,
                row.periodId,
                row.hardLimitMinorUnits,
              ),
            };
          }
          throw new ConflictException(
            'Reservation already has a different actual charge',
          );
        }
        const reconcilableStatuses = new Set<WhatsAppSpendReservationStatus>([
          WhatsAppSpendReservationStatus.AWAITING_ACTUAL,
          WhatsAppSpendReservationStatus.OUTCOME_UNKNOWN,
          WhatsAppSpendReservationStatus.RELEASED_NON_SUBMISSION,
        ]);
        if (
          row.revision !== input.expectedRevision ||
          !reconcilableStatuses.has(
            row.status as WhatsAppSpendReservationStatus,
          )
        ) {
          throw new ConflictException(
            'Spend reservation revision or state is stale',
          );
        }
        const deduplicationKey = `actual:${input.sourceVersion}:${input.sourceEventReference}`;
        const updated = await tx.whatsAppSpendReservation.updateMany({
          where: {
            tenantId: context.user.tenantId,
            id: reservationId,
            revision: input.expectedRevision,
            status: row.status as WhatsAppSpendReservationStatus,
          },
          data: {
            status: WhatsAppSpendReservationStatus.ACTUAL_RECONCILED,
            actualChargeMinorUnits: actual,
            actualSourceReference: input.sourceEventReference,
            actualSourceVersion: input.sourceVersion,
            revision: { increment: 1 },
          },
        });
        if (updated.count !== 1) {
          throw new ConflictException('Spend reservation revision is stale');
        }
        const event = await tx.whatsAppSpendLedgerEvent.create({
          data: {
            tenantId: context.user.tenantId,
            reservationId,
            revision: input.expectedRevision + 1,
            eventType: WhatsAppSpendLedgerEventType.ACTUAL_CHARGE_RECONCILED,
            currency: input.currency,
            estimatedMinorUnits: null,
            actualChargeMinorUnits: actual,
            sourceEventReference: input.sourceEventReference,
            sourceVersion: input.sourceVersion,
            deduplicationKey,
            reasonCode: input.reasonCode,
            actorTenantId: context.user.tenantId,
            actorUserId: context.user.id,
          },
          select: { id: true },
        });
        await this.audit.recordWithClient(tx, {
          tenantId: context.user.tenantId,
          actorId: context.user.id,
          action: 'notification.whatsapp.spend.actual_reconciled',
          entityType: 'WhatsAppSpendReservation',
          entityId: reservationId,
          requestId: event.id,
          metadata: {
            ledgerEventId: event.id,
            revision: input.expectedRevision + 1,
            actualChargeMinorUnits: input.actualChargeMinorUnits,
            currency: input.currency,
            sourceEventReference: input.sourceEventReference,
            sourceVersion: input.sourceVersion,
            reasonCode: input.reasonCode,
          },
        });
        const hardLimitExceeded = await this.isHardLimitExceeded(
          tx,
          context.user.tenantId,
          row.periodId,
          row.hardLimitMinorUnits,
        );
        return {
          reservationId,
          status: 'ACTUAL_RECONCILED',
          revision: input.expectedRevision + 1,
          changed: true,
          hardLimitExceeded,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async reservationHistory(context: AuthContext, reservationId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        await this.policies.assertOperatorInTransaction(tx, context);
        const reservation = await tx.whatsAppSpendReservation.findFirst({
          where: { tenantId: context.user.tenantId, id: reservationId },
          select: {
            id: true,
            tenantId: true,
            periodId: true,
            messageId: true,
            policyVersion: true,
            priceSourceVersion: true,
            currency: true,
            estimatedMinorUnits: true,
            actualChargeMinorUnits: true,
            actualSourceReference: true,
            actualSourceVersion: true,
            status: true,
            revision: true,
            createdAt: true,
            updatedAt: true,
          },
        });
        if (!reservation)
          throw new NotFoundException('Spend reservation not found');
        const [events, auditRows] = await Promise.all([
          tx.whatsAppSpendLedgerEvent.findMany({
            where: { tenantId: context.user.tenantId, reservationId },
            orderBy: { revision: 'asc' },
            select: {
              id: true,
              revision: true,
              eventType: true,
              currency: true,
              estimatedMinorUnits: true,
              actualChargeMinorUnits: true,
              sourceEventReference: true,
              sourceVersion: true,
              reasonCode: true,
              actorTenantId: true,
              actorUserId: true,
              occurredAt: true,
            },
          }),
          tx.auditLog.findMany({
            where: {
              tenantId: context.user.tenantId,
              entityType: 'WhatsAppSpendReservation',
              entityId: reservationId,
              action: 'notification.whatsapp.spend.actual_reconciled',
            },
            orderBy: { createdAt: 'asc' },
            take: 100,
            select: {
              actorId: true,
              requestId: true,
              metadata: true,
              createdAt: true,
            },
          }),
        ]);
        const auditByEvent = new Map<string, (typeof auditRows)[number]>();
        for (const audit of auditRows) {
          if (
            isJsonObject(audit.metadata) &&
            typeof audit.metadata.ledgerEventId === 'string'
          ) {
            auditByEvent.set(audit.metadata.ledgerEventId, audit);
          }
        }
        return {
          reservation: {
            ...reservation,
            estimatedMinorUnits: reservation.estimatedMinorUnits.toString(),
            actualChargeMinorUnits:
              reservation.actualChargeMinorUnits?.toString() ?? null,
          },
          events: events.map((event) => {
            const audit = auditByEvent.get(event.id);
            return {
              ...event,
              estimatedMinorUnits:
                event.estimatedMinorUnits?.toString() ?? null,
              actualChargeMinorUnits:
                event.actualChargeMinorUnits?.toString() ?? null,
              auditCorrelation: audit
                ? {
                    status: 'CORRELATED',
                    actorId: audit.actorId,
                    requestId: audit.requestId,
                    createdAt: audit.createdAt,
                  }
                : { status: 'NOT_APPLICABLE_OR_MISSING' },
            };
          }),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  private async isHardLimitExceeded(
    tx: Prisma.TransactionClient,
    tenantId: string,
    periodId: string,
    hardLimit: bigint,
  ): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ total: bigint }>>(Prisma.sql`
      SELECT COALESCE(SUM(CASE
        WHEN "status" IN ('RESERVED', 'OUTCOME_UNKNOWN', 'AWAITING_ACTUAL')
          THEN "estimatedMinorUnits"
        WHEN "status" = 'ACTUAL_RECONCILED' THEN "actualChargeMinorUnits"
        ELSE 0 END), 0)::bigint AS "total"
      FROM "WhatsAppSpendReservation"
      WHERE "tenantId" = ${tenantId} AND "periodId" = ${periodId}
    `);
    return typeof rows[0]?.total === 'bigint' && rows[0].total > hardLimit;
  }

  async recordOutcomeInTransaction(
    tx: Prisma.TransactionClient,
    input: {
      tenantId: string;
      messageId: string;
      outcome: NotificationSubmissionOutcome;
    },
  ): Promise<void> {
    const reservation = await tx.whatsAppSpendReservation.findUnique({
      where: {
        tenantId_messageId: {
          tenantId: input.tenantId,
          messageId: input.messageId,
        },
      },
    });
    if (!reservation) return;
    const transition = spendTransition(input.outcome);
    if (reservation.status === transition.status) return;
    if (reservation.status !== WhatsAppSpendReservationStatus.RESERVED) {
      throw new ConflictException('Spend reservation is not transitionable');
    }
    const updated = await tx.whatsAppSpendReservation.updateMany({
      where: {
        tenantId: input.tenantId,
        id: reservation.id,
        status: WhatsAppSpendReservationStatus.RESERVED,
        revision: reservation.revision,
      },
      data: {
        status: transition.status,
        revision: { increment: 1 },
      },
    });
    if (updated.count !== 1) {
      throw new ConflictException('Spend reservation revision is stale');
    }
    await tx.whatsAppSpendLedgerEvent.create({
      data: {
        tenantId: input.tenantId,
        reservationId: reservation.id,
        revision: reservation.revision + 1,
        eventType: transition.eventType,
        currency: reservation.currency,
        estimatedMinorUnits: reservation.estimatedMinorUnits,
        reasonCode: transition.reasonCode,
        sourceVersion: reservation.priceSourceVersion,
        deduplicationKey: `outcome:${reservation.id}:${transition.status}`,
      },
    });
  }
}

function spendTransition(outcome: NotificationSubmissionOutcome): {
  status: WhatsAppSpendReservationStatus;
  eventType: WhatsAppSpendLedgerEventType;
  reasonCode: string;
} {
  if (outcome.kind === 'provider-accepted') {
    return {
      status: WhatsAppSpendReservationStatus.AWAITING_ACTUAL,
      eventType: WhatsAppSpendLedgerEventType.AWAITING_ACTUAL,
      reasonCode: 'PROVIDER_ACCEPTED',
    };
  }
  if (outcome.kind === 'outcome-unknown') {
    return {
      status: WhatsAppSpendReservationStatus.OUTCOME_UNKNOWN,
      eventType: WhatsAppSpendLedgerEventType.OUTCOME_UNKNOWN,
      reasonCode: outcome.safeFailureCategory,
    };
  }
  return {
    status: WhatsAppSpendReservationStatus.RELEASED_NON_SUBMISSION,
    eventType: WhatsAppSpendLedgerEventType.CONFIRMED_NON_SUBMISSION_RELEASED,
    reasonCode: outcome.safeFailureCategory,
  };
}

function parsePersistedSpendPolicy(value: Prisma.JsonValue | undefined): {
  currency: string;
  priceSourceVersion: string;
  periodStart: Date;
  periodEnd: Date;
  unitPriceMinorUnits: bigint;
  softLimitMinorUnits: bigint | null;
  hardLimitMinorUnits: bigint;
} | null {
  if (!isJsonObject(value)) return null;
  const start = new Date(
    typeof value.periodStart === 'string' ? value.periodStart : '',
  );
  const end = new Date(
    typeof value.periodEnd === 'string' ? value.periodEnd : '',
  );
  const unit = parseLedgerMinorUnits(value.unitPriceMinorUnits);
  const hard = parseLedgerMinorUnits(value.hardLimitMinorUnits);
  const soft =
    value.softLimitMinorUnits === null
      ? null
      : parseLedgerMinorUnits(value.softLimitMinorUnits);
  if (
    typeof value.currency !== 'string' ||
    !/^[A-Z]{3}$/.test(value.currency) ||
    typeof value.priceSourceVersion !== 'string' ||
    value.priceSourceVersion.length === 0 ||
    !Number.isFinite(start.getTime()) ||
    !Number.isFinite(end.getTime()) ||
    start >= end ||
    unit === null ||
    unit <= 0n ||
    hard === null ||
    hard <= 0n ||
    (value.softLimitMinorUnits !== null &&
      (soft === null || soft <= 0n || soft > hard))
  )
    return null;
  return {
    currency: value.currency,
    priceSourceVersion: value.priceSourceVersion,
    periodStart: start,
    periodEnd: end,
    unitPriceMinorUnits: unit,
    softLimitMinorUnits: soft,
    hardLimitMinorUnits: hard,
  };
}

function isJsonObject(
  value: Prisma.JsonValue | undefined,
): value is Prisma.JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseLedgerMinorUnits(value: unknown): bigint | null {
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]{0,17})$/.test(value))
    return null;
  try {
    return BigInt(value);
  } catch {
    return null;
  }
}

function denied(
  reasonCode:
    'whatsapp.spend_policy_unavailable' | 'whatsapp.spend_limit_reached',
): WhatsAppSpendGuardResult {
  return { allowed: false, reasonCode };
}

export type WhatsAppSpendPolicy = Readonly<{
  approved: boolean;
  currency: string;
  priceSourceVersion: string;
  periodStart: Date;
  periodEnd: Date;
  unitCostMinorUnits: string;
  hardLimitMinorUnits: string;
  softLimitMinorUnits?: string;
}>;

export type WhatsAppSpendAssessment = Readonly<{
  status:
    | 'AUTHORIZED'
    | 'BLOCKED_UNAPPROVED'
    | 'BLOCKED_INVALID_POLICY'
    | 'BLOCKED_OUTSIDE_PERIOD'
    | 'BLOCKED_HARD_LIMIT';
  projectedSpendMinorUnits: string | null;
  softThresholdReached: boolean;
}>;

/** Exact integer arithmetic only; this pure check is not a persisted spend ledger. */
export function assessWhatsAppSpend(input: {
  policy: WhatsAppSpendPolicy | null;
  accruedSpendMinorUnits: string;
  requestedMessages: number;
  now: Date;
}): WhatsAppSpendAssessment {
  const { policy, requestedMessages, now } = input;
  if (!policy || policy.approved !== true) {
    return blocked('BLOCKED_UNAPPROVED');
  }

  const accrued = parseMinorUnits(input.accruedSpendMinorUnits);
  const unitCost = parseMinorUnits(policy.unitCostMinorUnits);
  const hardLimit = parseMinorUnits(policy.hardLimitMinorUnits);
  const softLimit =
    policy.softLimitMinorUnits === undefined
      ? null
      : parseMinorUnits(policy.softLimitMinorUnits);
  if (
    !/^[A-Z]{3}$/.test(policy.currency) ||
    policy.priceSourceVersion.trim().length === 0 ||
    !Number.isSafeInteger(requestedMessages) ||
    requestedMessages <= 0 ||
    accrued === null ||
    unitCost === null ||
    unitCost <= 0n ||
    hardLimit === null ||
    hardLimit <= 0n ||
    (policy.softLimitMinorUnits !== undefined &&
      (softLimit === null || softLimit <= 0n || softLimit > hardLimit)) ||
    !(policy.periodStart instanceof Date) ||
    !(policy.periodEnd instanceof Date) ||
    !Number.isFinite(policy.periodStart.getTime()) ||
    !Number.isFinite(policy.periodEnd.getTime()) ||
    policy.periodStart >= policy.periodEnd ||
    !(now instanceof Date) ||
    !Number.isFinite(now.getTime())
  ) {
    return blocked('BLOCKED_INVALID_POLICY');
  }
  if (now < policy.periodStart || now >= policy.periodEnd) {
    return blocked('BLOCKED_OUTSIDE_PERIOD');
  }

  const projected = accrued + unitCost * BigInt(requestedMessages);
  if (projected > hardLimit) return blocked('BLOCKED_HARD_LIMIT');
  return {
    status: 'AUTHORIZED',
    projectedSpendMinorUnits: projected.toString(),
    softThresholdReached: softLimit !== null && projected >= softLimit,
  };
}

function parseMinorUnits(value: string): bigint | null {
  if (!/^(?:0|[1-9]\d*)$/.test(value)) return null;
  try {
    return BigInt(value);
  } catch {
    return null;
  }
}

function blocked(
  status: Exclude<WhatsAppSpendAssessment['status'], 'AUTHORIZED'>,
): WhatsAppSpendAssessment {
  return {
    status,
    projectedSpendMinorUnits: null,
    softThresholdReached: false,
  };
}
