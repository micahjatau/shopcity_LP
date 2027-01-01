import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  Prisma,
  UserRole,
  UserStatus,
  WhatsAppPolicyDecisionStatus,
  WhatsAppPolicyScopeType,
  WhatsAppPolicyType,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { AuthContext } from '../../common/auth/session.types';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';

type Tx = Prisma.TransactionClient;

type PolicyScope = Readonly<{
  scopeType: WhatsAppPolicyScopeType;
  scopeKey: string;
  tenantId: string;
}>;

export type WhatsAppPolicyApprovalInput = Readonly<{
  policyType: WhatsAppPolicyType;
  scopeType: WhatsAppPolicyScopeType;
  version: string;
  policyDocument: Record<string, unknown>;
  sourceReference: string;
  reasonCode: string;
  expectedCurrentVersion: string | null;
  effectiveUntil?: string;
}>;

export type WhatsAppPolicyRevocationInput = Readonly<{
  expectedRevision: number;
  sourceReference: string;
  reasonCode: string;
}>;

export type EffectiveWhatsAppPolicy = Readonly<{
  id: string;
  policyType: WhatsAppPolicyType;
  scopeType: WhatsAppPolicyScopeType;
  scopeKey: string;
  version: string;
  policyDocument: Prisma.JsonValue;
  revision: number;
  approverUserId: string;
  sourceReference: string;
  approvedAt: Date;
  effectiveFrom: Date;
  effectiveUntil: Date | null;
}>;

@Injectable()
export class WhatsAppPolicyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async assertOperator(context: AuthContext): Promise<void> {
    await this.prisma.$transaction(
      (tx) => this.assertOperatorInTransaction(tx, context),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async assertOperatorInTransaction(
    tx: Tx,
    context: AuthContext,
  ): Promise<void> {
    this.assertAdmin(context);
    const user = await tx.user.findFirst({
      where: {
        id: context.user.id,
        tenantId: context.user.tenantId,
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
      },
      select: { id: true },
    });
    if (!user) throw new ForbiddenException('Operator is not an active admin');
    const now = await this.databaseNow(tx);
    const policy = await this.findEffectivePolicy(
      tx,
      WhatsAppPolicyType.OPERATIONS_ACCESS,
      this.tenantScope(context.user.tenantId).scopeKey,
      now,
    );
    const document = policy?.policyDocument;
    if (
      !policy ||
      !isRecord(document) ||
      !Array.isArray(document.operatorUserIds) ||
      !document.operatorUserIds.includes(context.user.id)
    ) {
      throw new ForbiddenException('No current WhatsApp operator approval');
    }
  }

  async assertPolicyApproverInTransaction(
    tx: Tx,
    context: AuthContext,
    policyType: WhatsAppPolicyType,
    tenantId: string,
  ): Promise<void> {
    this.assertAdmin(context);
    if (context.user.tenantId !== tenantId) {
      throw new ForbiddenException(
        'Policy scope is outside the operator tenant',
      );
    }
    const now = await this.databaseNow(tx);
    await this.assertApproverGrant(
      tx,
      context,
      policyType,
      this.tenantScope(tenantId),
      now,
    );
  }

  async getEffectivePolicyForTenant(
    policyType: WhatsAppPolicyType,
    tenantId: string,
    tx?: Tx,
  ): Promise<EffectiveWhatsAppPolicy | null> {
    const get = async (client: Tx): Promise<EffectiveWhatsAppPolicy | null> => {
      const now = await this.databaseNow(client);
      return this.findEffectivePolicy(
        client,
        policyType,
        this.tenantScope(tenantId).scopeKey,
        now,
      );
    };
    if (tx) return get(tx);
    return this.prisma.$transaction(get, {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    });
  }

  async approve(
    context: AuthContext,
    input: WhatsAppPolicyApprovalInput,
  ): Promise<{
    policyId: string;
    version: string;
    status: 'APPROVED';
    revision: number;
    effectiveFrom: Date;
    effectiveUntil: Date | null;
  }> {
    this.assertAdmin(context);
    this.validateApprovalInput(input);
    const scope = this.resolveScope(context, input.scopeType);
    this.validatePolicyDocument(input.policyType, input.policyDocument);
    const effectiveUntil = input.effectiveUntil
      ? new Date(input.effectiveUntil)
      : null;
    if (effectiveUntil && !Number.isFinite(effectiveUntil.getTime())) {
      throw new UnprocessableEntityException('Invalid policy expiry');
    }

    return this.prisma.$transaction(
      async (tx) => {
        await this.lockScope(tx, scope, input.policyType);
        const now = await this.databaseNow(tx);
        if (effectiveUntil && effectiveUntil <= now) {
          throw new UnprocessableEntityException(
            'Policy expiry must be in the future',
          );
        }
        await this.assertApproverGrant(
          tx,
          context,
          input.policyType,
          scope,
          now,
        );
        const current = await this.findEffectivePolicy(
          tx,
          input.policyType,
          scope.scopeKey,
          now,
        );
        if ((current?.version ?? null) !== input.expectedCurrentVersion) {
          throw new ConflictException('Current policy version changed');
        }

        const policy = await tx.whatsAppOperationalPolicy.create({
          data: {
            policyType: input.policyType,
            scopeType: scope.scopeType,
            scopeKey: scope.scopeKey,
            tenantId: scope.tenantId,
            version: input.version,
            policyDocument: input.policyDocument as Prisma.InputJsonValue,
            createdByTenantId: context.user.tenantId,
            createdByUserId: context.user.id,
          },
        });
        if (current) {
          const grant = await this.assertApproverGrant(
            tx,
            context,
            input.policyType,
            scope,
            now,
          );
          const priorRevision = await this.latestRevision(tx, current.id);
          const supersedeEvent = await tx.whatsAppPolicyApprovalEvent.create({
            data: {
              tenantId: context.user.tenantId,
              policyId: current.id,
              revision: priorRevision + 1,
              status: WhatsAppPolicyDecisionStatus.SUPERSEDED,
              approverTenantId: context.user.tenantId,
              approverUserId: context.user.id,
              approverGrantId: grant.id,
              sourceReference: input.sourceReference,
              reasonCode: input.reasonCode,
              requestId: randomUUID(),
              effectiveFrom: now,
              supersededById: policy.id,
              occurredAt: now,
            },
          });
          await this.recordAudit(
            tx,
            context,
            current.id,
            supersedeEvent.id,
            'superseded',
            {
              policyVersion: current.version,
              supersededByPolicyId: policy.id,
              revision: priorRevision + 1,
            },
          );
        }
        const grant = await this.assertApproverGrant(
          tx,
          context,
          input.policyType,
          scope,
          now,
        );
        const event = await tx.whatsAppPolicyApprovalEvent.create({
          data: {
            tenantId: context.user.tenantId,
            policyId: policy.id,
            revision: 1,
            status: WhatsAppPolicyDecisionStatus.APPROVED,
            approverTenantId: context.user.tenantId,
            approverUserId: context.user.id,
            approverGrantId: grant.id,
            sourceReference: input.sourceReference,
            reasonCode: input.reasonCode,
            requestId: randomUUID(),
            effectiveFrom: now,
            effectiveUntil,
            occurredAt: now,
          },
        });
        await this.recordAudit(tx, context, policy.id, event.id, 'approved', {
          policyVersion: input.version,
          scopeKey: scope.scopeKey,
          revision: 1,
        });
        return {
          policyId: policy.id,
          version: policy.version,
          status: 'APPROVED',
          revision: 1,
          effectiveFrom: now,
          effectiveUntil,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async history(context: AuthContext, policyType: WhatsAppPolicyType) {
    return this.prisma.$transaction(
      async (tx) => {
        await this.assertOperatorInTransaction(tx, context);
        const now = await this.databaseNow(tx);
        const policies = await tx.whatsAppOperationalPolicy.findMany({
          where: { tenantId: context.user.tenantId, policyType },
          include: { decisionEvents: { orderBy: { revision: 'asc' } } },
          orderBy: { createdAt: 'desc' },
          take: 100,
        });
        const policyIds = policies.map((policy) => policy.id);
        const auditRows = policyIds.length
          ? await tx.auditLog.findMany({
              where: {
                tenantId: context.user.tenantId,
                entityType: 'WhatsAppOperationalPolicy',
                entityId: { in: policyIds },
                action: {
                  in: [
                    'notification.whatsapp.policy.approved',
                    'notification.whatsapp.policy.revoked',
                    'notification.whatsapp.policy.superseded',
                  ],
                },
              },
              orderBy: { createdAt: 'desc' },
              take: 300,
              select: {
                actorId: true,
                requestId: true,
                entityId: true,
                action: true,
                metadata: true,
                createdAt: true,
              },
            })
          : [];
        const auditByEventId = new Map<string, (typeof auditRows)[number]>();
        for (const audit of auditRows) {
          const metadata = isRecord(audit.metadata) ? audit.metadata : {};
          if (typeof metadata.policyEventId === 'string') {
            auditByEventId.set(metadata.policyEventId, audit);
          }
        }
        return {
          policies: policies.map((policy) => {
            const latest = policy.decisionEvents.at(-1) ?? null;
            const status = !latest
              ? 'UNAPPROVED'
              : latest.status === WhatsAppPolicyDecisionStatus.APPROVED &&
                  latest.effectiveUntil !== null &&
                  latest.effectiveUntil <= now
                ? 'EXPIRED'
                : latest.status;
            return {
              policyId: policy.id,
              policyType: policy.policyType,
              scopeType: policy.scopeType,
              scopeKey: policy.scopeKey,
              version: policy.version,
              policyDocument: policy.policyDocument,
              createdAt: policy.createdAt,
              effectiveStatus: status,
              decisionEvents: policy.decisionEvents.map((event) => {
                const audit = auditByEventId.get(event.id);
                return {
                  eventId: event.id,
                  revision: event.revision,
                  status: event.status,
                  approverTenantId: event.approverTenantId,
                  approverUserId: event.approverUserId,
                  approverGrantId: event.approverGrantId,
                  sourceReference: event.sourceReference,
                  reasonCode: event.reasonCode,
                  effectiveFrom: event.effectiveFrom,
                  effectiveUntil: event.effectiveUntil,
                  supersededById: event.supersededById,
                  occurredAt: event.occurredAt,
                  auditCorrelation: audit
                    ? {
                        status: 'CORRELATED',
                        actorId: audit.actorId,
                        action: audit.action,
                        requestId: audit.requestId,
                        createdAt: audit.createdAt,
                      }
                    : { status: 'MISSING' },
                };
              }),
            };
          }),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async revoke(
    context: AuthContext,
    policyId: string,
    input: WhatsAppPolicyRevocationInput,
  ): Promise<{ policyId: string; status: 'REVOKED'; revision: number }> {
    this.assertAdmin(context);
    if (
      !isSafeReference(input.sourceReference) ||
      !isSafeReason(input.reasonCode) ||
      !Number.isSafeInteger(input.expectedRevision) ||
      input.expectedRevision < 1
    ) {
      throw new UnprocessableEntityException('Invalid revocation input');
    }
    return this.prisma.$transaction(
      async (tx) => {
        const policy = await tx.whatsAppOperationalPolicy.findUnique({
          where: { id: policyId },
        });
        if (!policy) throw new NotFoundException('WhatsApp policy not found');
        const scope: PolicyScope = {
          scopeType: policy.scopeType,
          scopeKey: policy.scopeKey,
          tenantId: policy.tenantId,
        };
        await this.lockScope(tx, scope, policy.policyType);
        const now = await this.databaseNow(tx);
        const grant = await this.assertApproverGrant(
          tx,
          context,
          policy.policyType,
          scope,
          now,
        );
        const latest = await this.latestEvent(tx, policy.id);
        if (
          !latest ||
          latest.revision !== input.expectedRevision ||
          latest.status !== WhatsAppPolicyDecisionStatus.APPROVED ||
          (latest.effectiveUntil !== null && latest.effectiveUntil <= now)
        ) {
          throw new ConflictException('Policy is stale or no longer active');
        }
        const event = await tx.whatsAppPolicyApprovalEvent.create({
          data: {
            tenantId: context.user.tenantId,
            policyId: policy.id,
            revision: latest.revision + 1,
            status: WhatsAppPolicyDecisionStatus.REVOKED,
            approverTenantId: context.user.tenantId,
            approverUserId: context.user.id,
            approverGrantId: grant.id,
            sourceReference: input.sourceReference,
            reasonCode: input.reasonCode,
            requestId: randomUUID(),
            effectiveFrom: now,
            occurredAt: now,
          },
        });
        await this.recordAudit(tx, context, policy.id, event.id, 'revoked', {
          policyVersion: policy.version,
          revision: event.revision,
        });
        return { policyId, status: 'REVOKED', revision: event.revision };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  private resolveScope(
    context: AuthContext,
    scopeType: WhatsAppPolicyScopeType,
  ): PolicyScope {
    if (scopeType !== WhatsAppPolicyScopeType.TENANT) {
      throw new UnprocessableEntityException(
        'Only tenant-scoped policies are supported',
      );
    }
    return {
      scopeType,
      scopeKey: `TENANT:${context.user.tenantId}`,
      tenantId: context.user.tenantId,
    };
  }

  private tenantScope(tenantId: string): PolicyScope {
    return {
      scopeType: WhatsAppPolicyScopeType.TENANT,
      scopeKey: `TENANT:${tenantId}`,
      tenantId,
    };
  }

  private async lockScope(
    tx: Tx,
    scope: PolicyScope,
    policyType: WhatsAppPolicyType,
  ) {
    void policyType;
    const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT "id" FROM "Tenant" WHERE "id" = ${scope.tenantId} FOR UPDATE
    `);
    if (!rows[0]) throw new NotFoundException('Tenant scope not found');
  }

  private async assertApproverGrant(
    tx: Tx,
    context: AuthContext,
    policyType: WhatsAppPolicyType,
    scope: PolicyScope,
    now: Date,
  ) {
    const user = await tx.user.findFirst({
      where: {
        id: context.user.id,
        tenantId: context.user.tenantId,
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
      },
      select: { id: true },
    });
    if (!user) throw new ForbiddenException('Approver is not an active admin');
    const grant = await tx.whatsAppPolicyApproverGrant.findFirst({
      where: {
        approverTenantId: context.user.tenantId,
        approverUserId: context.user.id,
        policyType,
        scopeType: scope.scopeType,
        scopeKey: scope.scopeKey,
        validFrom: { lte: now },
        AND: [{ OR: [{ validUntil: null }, { validUntil: { gt: now } }] }],
        revocations: { none: {} },
      },
    });
    if (!grant)
      throw new ForbiddenException('No current policy-approver grant');
    return grant;
  }

  private async findEffectivePolicy(
    tx: Tx,
    policyType: WhatsAppPolicyType,
    scopeKey: string,
    now: Date,
  ): Promise<EffectiveWhatsAppPolicy | null> {
    const policies = await tx.whatsAppOperationalPolicy.findMany({
      where: { policyType, scopeKey },
      include: {
        decisionEvents: { orderBy: { revision: 'desc' }, take: 1 },
      },
      orderBy: { createdAt: 'desc' },
    });
    for (const policy of policies) {
      const event = policy.decisionEvents[0];
      if (
        event?.status === WhatsAppPolicyDecisionStatus.APPROVED &&
        event.effectiveFrom !== null &&
        event.occurredAt <= now &&
        event.effectiveFrom <= now &&
        (event.effectiveUntil === null || event.effectiveUntil > now)
      ) {
        return {
          id: policy.id,
          policyType: policy.policyType,
          scopeType: policy.scopeType,
          scopeKey: policy.scopeKey,
          version: policy.version,
          policyDocument: policy.policyDocument,
          revision: event.revision,
          approverUserId: event.approverUserId,
          sourceReference: event.sourceReference,
          approvedAt: event.occurredAt,
          effectiveFrom: event.effectiveFrom,
          effectiveUntil: event.effectiveUntil,
        };
      }
    }
    return null;
  }

  private async latestEvent(tx: Tx, policyId: string) {
    return tx.whatsAppPolicyApprovalEvent.findFirst({
      where: { policyId },
      orderBy: { revision: 'desc' },
    });
  }

  private async latestRevision(tx: Tx, policyId: string): Promise<number> {
    return (await this.latestEvent(tx, policyId))?.revision ?? 0;
  }

  private async databaseNow(tx: Tx): Promise<Date> {
    const rows = await tx.$queryRaw<Array<{ now: Date }>>`
      SELECT clock_timestamp() AS "now"
    `;
    if (!rows[0]?.now || !Number.isFinite(rows[0].now.getTime())) {
      throw new ConflictException('Trusted database time is unavailable');
    }
    return rows[0].now;
  }

  private async recordAudit(
    tx: Tx,
    context: AuthContext,
    policyId: string,
    eventId: string,
    action: 'approved' | 'revoked' | 'superseded',
    metadata: Record<string, unknown>,
  ): Promise<void> {
    await this.audit.recordWithClient(tx, {
      tenantId: context.user.tenantId,
      actorId: context.user.id,
      action: `notification.whatsapp.policy.${action}`,
      entityType: 'WhatsAppOperationalPolicy',
      entityId: policyId,
      requestId: eventId,
      metadata: { policyEventId: eventId, ...metadata },
    });
  }

  private assertAdmin(context: AuthContext): void {
    if (context.user.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Admin access required');
    }
  }

  private validateApprovalInput(input: WhatsAppPolicyApprovalInput): void {
    if (
      !Object.values(WhatsAppPolicyType).includes(input.policyType) ||
      input.scopeType !== WhatsAppPolicyScopeType.TENANT ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(input.version) ||
      !isSafeReference(input.sourceReference) ||
      !isSafeReason(input.reasonCode) ||
      (input.expectedCurrentVersion !== null &&
        !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(input.expectedCurrentVersion))
    ) {
      throw new UnprocessableEntityException('Invalid policy approval input');
    }
  }

  private validatePolicyDocument(
    type: WhatsAppPolicyType,
    document: Record<string, unknown>,
  ): void {
    if (!isRecord(document)) {
      throw new UnprocessableEntityException(
        'Policy document must be an object',
      );
    }
    const keys = Object.keys(document).sort().join(',');
    let valid = false;
    switch (type) {
      case WhatsAppPolicyType.OPERATIONS_ACCESS:
        valid =
          keys === 'operatorUserIds' &&
          Array.isArray(document.operatorUserIds) &&
          document.operatorUserIds.length > 0 &&
          document.operatorUserIds.length <= 100 &&
          document.operatorUserIds.every(
            (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id),
          ) &&
          new Set(document.operatorUserIds).size ===
            document.operatorUserIds.length;
        break;
      case WhatsAppPolicyType.CAPACITY:
        valid =
          keys === 'criticalPercent,warningPercent' &&
          isPercent(document.warningPercent) &&
          isPercent(document.criticalPercent) &&
          document.warningPercent < document.criticalPercent;
        break;
      case WhatsAppPolicyType.RETENTION:
        valid =
          keys === 'minimumAgeMs' &&
          Number.isSafeInteger(document.minimumAgeMs) &&
          typeof document.minimumAgeMs === 'number' &&
          document.minimumAgeMs > 0;
        break;
      case WhatsAppPolicyType.EVIDENCE_EXPORT:
        valid = keys === 'enabled' && document.enabled === true;
        break;
      case WhatsAppPolicyType.SPEND:
        valid = validateSpendDocument(document, keys);
        break;
    }
    if (!valid)
      throw new UnprocessableEntityException('Invalid policy document');
  }
}

function isPercent(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= 100
  );
}

function validateSpendDocument(
  document: Record<string, unknown>,
  keys: string,
): boolean {
  const expected =
    'currency,hardLimitMinorUnits,periodEnd,periodStart,priceSourceVersion,softLimitMinorUnits,unitPriceMinorUnits';
  if (keys !== expected) return false;
  if (
    typeof document.currency !== 'string' ||
    !/^[A-Z]{3}$/.test(document.currency) ||
    typeof document.priceSourceVersion !== 'string' ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(document.priceSourceVersion) ||
    typeof document.unitPriceMinorUnits !== 'string' ||
    typeof document.hardLimitMinorUnits !== 'string' ||
    (document.softLimitMinorUnits !== null &&
      typeof document.softLimitMinorUnits !== 'string') ||
    typeof document.periodStart !== 'string' ||
    typeof document.periodEnd !== 'string'
  )
    return false;
  const unit = parseMinorUnits(document.unitPriceMinorUnits);
  const hard = parseMinorUnits(document.hardLimitMinorUnits);
  const soft =
    document.softLimitMinorUnits === null
      ? null
      : parseMinorUnits(document.softLimitMinorUnits);
  const start = new Date(document.periodStart);
  const end = new Date(document.periodEnd);
  return (
    unit !== null &&
    unit > 0n &&
    hard !== null &&
    hard > 0n &&
    (soft === null || (soft > 0n && soft <= hard)) &&
    Number.isFinite(start.getTime()) &&
    Number.isFinite(end.getTime()) &&
    start < end
  );
}

function parseMinorUnits(value: string): bigint | null {
  if (!/^(0|[1-9][0-9]{0,17})$/.test(value)) return null;
  try {
    return BigInt(value);
  } catch {
    return null;
  }
}

function isSafeReference(value: string): boolean {
  return (
    typeof value === 'string' &&
    /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/.test(value)
  );
}

function isSafeReason(value: string): boolean {
  return typeof value === 'string' && /^[A-Z][A-Z0-9_]{2,63}$/.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
