import { ForbiddenException } from '@nestjs/common';
import {
  Prisma,
  UserRole,
  WhatsAppPolicyDecisionStatus,
  WhatsAppPolicyScopeType,
  WhatsAppPolicyType,
} from '@prisma/client';
import type { AuthContext } from '../../common/auth/session.types';
import type { PrismaService } from '../../database/prisma.service';
import type { AuditService } from '../audit/audit.service';
import { WhatsAppPolicyService } from './whatsapp-policy.service';

const TENANT_ID = 'tenant-p8-boundary';
const ADMIN_ID = 'admin-p8-boundary';
const FIXED_NOW = new Date('2026-12-22T12:00:00.000Z');

const adminContext: AuthContext = {
  session: {} as AuthContext['session'],
  user: {
    id: ADMIN_ID,
    tenantId: TENANT_ID,
    role: UserRole.ADMIN,
  } as AuthContext['user'],
};

type PolicyEventFixture = Readonly<{
  status: WhatsAppPolicyDecisionStatus;
  effectiveFrom: Date;
  effectiveUntil: Date | null;
  occurredAt: Date;
}>;

type GrantFindFirstQuery = Readonly<{
  where: Record<string, unknown>;
}>;

function policyFixture(event: PolicyEventFixture) {
  return {
    id: 'policy-p8-boundary',
    policyType: WhatsAppPolicyType.OPERATIONS_ACCESS,
    scopeType: WhatsAppPolicyScopeType.TENANT,
    scopeKey: `TENANT:${TENANT_ID}`,
    version: 'ops-v1',
    policyDocument: { operatorUserIds: [ADMIN_ID] },
    decisionEvents: [
      {
        id: 'event-p8-boundary',
        revision: 1,
        status: event.status,
        effectiveFrom: event.effectiveFrom,
        effectiveUntil: event.effectiveUntil,
        occurredAt: event.occurredAt,
        approverUserId: ADMIN_ID,
        sourceReference: 'synthetic:p8-policy-boundary',
      },
    ],
  };
}

function policyServiceFixture(
  policyRows: ReturnType<typeof policyFixture>[],
  databaseNow: Date = FIXED_NOW,
) {
  const policyFindMany = jest.fn().mockResolvedValue(policyRows);
  const transactionClient = {
    $queryRaw: jest.fn().mockResolvedValue([{ now: databaseNow }]),
    whatsAppOperationalPolicy: { findMany: policyFindMany },
  } as unknown as Prisma.TransactionClient;
  const transaction = jest.fn(
    (callback: (client: Prisma.TransactionClient) => Promise<unknown>) =>
      Promise.resolve(callback(transactionClient)),
  );
  const prisma = { $transaction: transaction } as unknown as PrismaService;
  const service = new WhatsAppPolicyService(prisma, {} as AuditService);
  return { service, transactionClient, transaction, policyFindMany };
}

describe('WhatsAppPolicyService effective approval time boundaries', () => {
  const twoMillisecondsBefore = new Date(FIXED_NOW.getTime() - 2);
  const oneMillisecondBefore = new Date(FIXED_NOW.getTime() - 1);
  const oneMillisecondAfter = new Date(FIXED_NOW.getTime() + 1);

  it.each([
    {
      name: 'rejects an approval that expired before database time',
      event: {
        status: WhatsAppPolicyDecisionStatus.APPROVED,
        effectiveFrom: twoMillisecondsBefore,
        effectiveUntil: oneMillisecondBefore,
        occurredAt: twoMillisecondsBefore,
      },
      expectedEffective: false,
    },
    {
      name: 'rejects an approval with a future effective start',
      event: {
        status: WhatsAppPolicyDecisionStatus.APPROVED,
        effectiveFrom: oneMillisecondAfter,
        effectiveUntil: null,
        occurredAt: FIXED_NOW,
      },
      expectedEffective: false,
    },
    {
      name: 'accepts an approval whose effective start equals database time',
      event: {
        status: WhatsAppPolicyDecisionStatus.APPROVED,
        effectiveFrom: FIXED_NOW,
        effectiveUntil: oneMillisecondAfter,
        occurredAt: FIXED_NOW,
      },
      expectedEffective: true,
    },
    {
      name: 'rejects an approval whose expiry equals database time',
      event: {
        status: WhatsAppPolicyDecisionStatus.APPROVED,
        effectiveFrom: oneMillisecondBefore,
        effectiveUntil: FIXED_NOW,
        occurredAt: oneMillisecondBefore,
      },
      expectedEffective: false,
    },
    {
      name: 'accepts an approval one millisecond before its expiry',
      event: {
        status: WhatsAppPolicyDecisionStatus.APPROVED,
        effectiveFrom: oneMillisecondBefore,
        effectiveUntil: oneMillisecondAfter,
        occurredAt: oneMillisecondBefore,
      },
      expectedEffective: true,
    },
    {
      name: 'rejects a future-dated approval event',
      event: {
        status: WhatsAppPolicyDecisionStatus.APPROVED,
        effectiveFrom: oneMillisecondBefore,
        effectiveUntil: null,
        occurredAt: oneMillisecondAfter,
      },
      expectedEffective: false,
    },
    {
      name: 'rejects a revoked approval',
      event: {
        status: WhatsAppPolicyDecisionStatus.REVOKED,
        effectiveFrom: oneMillisecondBefore,
        effectiveUntil: null,
        occurredAt: oneMillisecondBefore,
      },
      expectedEffective: false,
    },
    {
      name: 'rejects a superseded approval',
      event: {
        status: WhatsAppPolicyDecisionStatus.SUPERSEDED,
        effectiveFrom: oneMillisecondBefore,
        effectiveUntil: null,
        occurredAt: oneMillisecondBefore,
      },
      expectedEffective: false,
    },
  ])('$name', async ({ event, expectedEffective }) => {
    const { service, transaction, policyFindMany } = policyServiceFixture([
      policyFixture(event),
    ]);

    const result = await service.getEffectivePolicyForTenant(
      WhatsAppPolicyType.OPERATIONS_ACCESS,
      TENANT_ID,
    );

    expect(result !== null).toBe(expectedEffective);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    });
    expect(policyFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          policyType: WhatsAppPolicyType.OPERATIONS_ACCESS,
          scopeKey: `TENANT:${TENANT_ID}`,
        },
        include: {
          decisionEvents: { orderBy: { revision: 'desc' }, take: 1 },
        },
      }),
    );
    if (expectedEffective) {
      expect(result?.approvedAt).toEqual(event.occurredAt);
    }
  });

  it('fails closed when the trusted database clock is invalid', async () => {
    const { service } = policyServiceFixture(
      [
        policyFixture({
          status: WhatsAppPolicyDecisionStatus.APPROVED,
          effectiveFrom: new Date(FIXED_NOW.getTime() - 1),
          effectiveUntil: null,
          occurredAt: new Date(FIXED_NOW.getTime() - 1),
        }),
      ],
      new Date(Number.NaN),
    );

    await expect(
      service.getEffectivePolicyForTenant(
        WhatsAppPolicyType.OPERATIONS_ACCESS,
        TENANT_ID,
      ),
    ).rejects.toThrow('Trusted database time is unavailable');
  });

  it('accepts a synthetic grant exactly at validFrom and queries validUntil exclusively', async () => {
    const grantRecord = {
      id: 'grant-p8-boundary',
      validFrom: FIXED_NOW,
      validUntil: oneMillisecondAfter,
      revoked: false,
    };
    const grantFindFirst = jest.fn<
      Promise<{ id: string } | null>,
      [GrantFindFirstQuery]
    >(() =>
      Promise.resolve(
        grantRecord.validFrom <= FIXED_NOW &&
          !grantRecord.revoked &&
          grantRecord.validUntil > FIXED_NOW
          ? { id: grantRecord.id }
          : null,
      ),
    );
    const transactionClient = {
      $queryRaw: jest.fn().mockResolvedValue([{ now: FIXED_NOW }]),
      user: { findFirst: jest.fn().mockResolvedValue({ id: ADMIN_ID }) },
      whatsAppPolicyApproverGrant: { findFirst: grantFindFirst },
    } as unknown as Prisma.TransactionClient;
    const service = new WhatsAppPolicyService(
      {} as PrismaService,
      {} as AuditService,
    );

    await expect(
      service.assertPolicyApproverInTransaction(
        transactionClient,
        adminContext,
        WhatsAppPolicyType.OPERATIONS_ACCESS,
        TENANT_ID,
      ),
    ).resolves.toBeUndefined();

    const query = grantFindFirst.mock.calls[0]?.[0];
    expect(query?.where).toMatchObject({
      approverTenantId: TENANT_ID,
      approverUserId: ADMIN_ID,
      policyType: WhatsAppPolicyType.OPERATIONS_ACCESS,
      scopeType: WhatsAppPolicyScopeType.TENANT,
      scopeKey: `TENANT:${TENANT_ID}`,
      validFrom: { lte: FIXED_NOW },
      AND: [{ OR: [{ validUntil: null }, { validUntil: { gt: FIXED_NOW } }] }],
      revocations: { none: {} },
    });
  });

  it.each([
    {
      name: 'a synthetic grant starting after database time',
      validFrom: oneMillisecondAfter,
      validUntil: oneMillisecondAfter,
      revoked: false,
    },
    {
      name: 'a synthetic grant expiring exactly at database time',
      validFrom: oneMillisecondBefore,
      validUntil: FIXED_NOW,
      revoked: false,
    },
    {
      name: 'a revoked synthetic grant',
      validFrom: oneMillisecondBefore,
      validUntil: oneMillisecondAfter,
      revoked: true,
    },
  ])('rejects $name', async ({ validFrom, validUntil, revoked }) => {
    const grantRecord = {
      id: 'grant-p8-boundary',
      validFrom,
      validUntil,
      revoked,
    };
    const grantFindFirst = jest.fn<
      Promise<{ id: string } | null>,
      [GrantFindFirstQuery]
    >(() =>
      Promise.resolve(
        grantRecord.validFrom <= FIXED_NOW &&
          !grantRecord.revoked &&
          grantRecord.validUntil > FIXED_NOW
          ? { id: grantRecord.id }
          : null,
      ),
    );
    const transactionClient = {
      $queryRaw: jest.fn().mockResolvedValue([{ now: FIXED_NOW }]),
      user: { findFirst: jest.fn().mockResolvedValue({ id: ADMIN_ID }) },
      whatsAppPolicyApproverGrant: { findFirst: grantFindFirst },
    } as unknown as Prisma.TransactionClient;
    const service = new WhatsAppPolicyService(
      {} as PrismaService,
      {} as AuditService,
    );

    await expect(
      service.assertPolicyApproverInTransaction(
        transactionClient,
        adminContext,
        WhatsAppPolicyType.OPERATIONS_ACCESS,
        TENANT_ID,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const query = grantFindFirst.mock.calls[0]?.[0];
    expect(query?.where.validFrom).toEqual({ lte: FIXED_NOW });
    expect(query?.where.AND).toEqual([
      { OR: [{ validUntil: null }, { validUntil: { gt: FIXED_NOW } }] },
    ]);
    expect(validFrom).toBeDefined();
    expect(validUntil).toBeDefined();
    expect(revoked).toBeDefined();
  });
});
