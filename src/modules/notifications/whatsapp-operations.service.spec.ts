import {
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import type { AuthContext } from '../../common/auth/session.types';
import { WhatsAppOperationsService } from './whatsapp-operations.service';
import { WhatsAppOperationsSignals } from './whatsapp-operations.signals';

const TENANT_ID = 'tenant-a';
const OPERATOR_ID = 'operator-a';
const INTEGRATION_ID = 'integration-a';

function context(userId = OPERATOR_ID, tenantId = TENANT_ID): AuthContext {
  return {
    session: {} as AuthContext['session'],
    user: {
      id: userId,
      tenantId,
      role: UserRole.ADMIN,
    } as AuthContext['user'],
  };
}

function config(values: Record<string, unknown> = {}) {
  return {
    get: jest.fn((key: string, defaultValue?: unknown) =>
      key in values ? values[key] : defaultValue,
    ),
  };
}

function approvedOperatorConfig(values: Record<string, unknown> = {}) {
  return config(values);
}

function policyServiceMock(denied = false) {
  const assert = jest.fn(() =>
    denied
      ? Promise.reject(
          new ForbiddenException('No current WhatsApp operator approval'),
        )
      : Promise.resolve(),
  );
  return {
    assertOperator: assert,
    assertOperatorInTransaction: assert,
    getEffectivePolicyForTenant: jest.fn().mockResolvedValue(null),
  };
}

function basePrisma() {
  const prisma = {
    $queryRaw: jest
      .fn()
      .mockResolvedValue([
        { databaseNow: new Date('2026-12-22T00:00:00.000Z') },
      ]),
    whatsAppTenantIntegration: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    whatsAppMessage: {
      groupBy: jest.fn().mockResolvedValue([]),
    },
    whatsAppSpendPeriod: { findUnique: jest.fn().mockResolvedValue(null) },
    whatsAppSpendReservation: { groupBy: jest.fn().mockResolvedValue([]) },
    whatsAppWebhookInbox: {
      groupBy: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      count: jest.fn<Promise<number>, [unknown]>().mockResolvedValue(0),
      findMany: jest.fn().mockResolvedValue([]),
      deleteMany: jest.fn(),
    },
    whatsAppCapacityAlertState: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    outboxEvent: { count: jest.fn().mockResolvedValue(0) },
    notificationRoutingDecision: { count: jest.fn().mockResolvedValue(0) },
    whatsAppDispatchControl: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn(),
      update: jest.fn(),
    },
    whatsAppDispatchControlEvent: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockResolvedValue({ id: 'control-event-a' }),
    },
    auditLog: { findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation((callback: (tx: unknown) => unknown) =>
    Promise.resolve(callback(prisma)),
  );
  return prisma;
}

describe('WhatsAppOperationsService', () => {
  const previousWebhookEnv = {
    rateLimit: process.env.WHATSAPP_WEBHOOK_RATE_LIMIT,
    rateWindowMs: process.env.WHATSAPP_WEBHOOK_RATE_WINDOW_MS,
    maxConcurrent: process.env.WHATSAPP_WEBHOOK_MAX_CONCURRENT_REQUESTS,
    concurrencyLease: process.env.WHATSAPP_WEBHOOK_CONCURRENCY_LEASE_MS,
    maxPending: process.env.WHATSAPP_WEBHOOK_MAX_PENDING_PER_INTEGRATION,
    maxRetained:
      process.env.WHATSAPP_WEBHOOK_MAX_RETAINED_INBOX_ROWS_PER_INTEGRATION,
    workerBatch: process.env.WHATSAPP_WEBHOOK_WORKER_BATCH_SIZE,
    warning: process.env.WHATSAPP_WEBHOOK_CAPACITY_WARNING_PERCENT,
    critical: process.env.WHATSAPP_WEBHOOK_CAPACITY_CRITICAL_PERCENT,
    operatorIds: process.env.WHATSAPP_OPERATIONS_OPERATOR_USER_IDS,
    retentionAge: process.env.WHATSAPP_EVIDENCE_RETENTION_MIN_AGE_MS,
    retentionApproved: process.env.WHATSAPP_EVIDENCE_RETENTION_POLICY_APPROVED,
  };

  afterEach(() => {
    restoreEnv('WHATSAPP_WEBHOOK_RATE_LIMIT', previousWebhookEnv.rateLimit);
    restoreEnv(
      'WHATSAPP_WEBHOOK_RATE_WINDOW_MS',
      previousWebhookEnv.rateWindowMs,
    );
    restoreEnv(
      'WHATSAPP_WEBHOOK_MAX_CONCURRENT_REQUESTS',
      previousWebhookEnv.maxConcurrent,
    );
    restoreEnv(
      'WHATSAPP_WEBHOOK_CONCURRENCY_LEASE_MS',
      previousWebhookEnv.concurrencyLease,
    );
    restoreEnv(
      'WHATSAPP_WEBHOOK_MAX_PENDING_PER_INTEGRATION',
      previousWebhookEnv.maxPending,
    );
    restoreEnv(
      'WHATSAPP_WEBHOOK_MAX_RETAINED_INBOX_ROWS_PER_INTEGRATION',
      previousWebhookEnv.maxRetained,
    );
    restoreEnv(
      'WHATSAPP_WEBHOOK_WORKER_BATCH_SIZE',
      previousWebhookEnv.workerBatch,
    );
    restoreEnv(
      'WHATSAPP_WEBHOOK_CAPACITY_WARNING_PERCENT',
      previousWebhookEnv.warning,
    );
    restoreEnv(
      'WHATSAPP_WEBHOOK_CAPACITY_CRITICAL_PERCENT',
      previousWebhookEnv.critical,
    );
    restoreEnv(
      'WHATSAPP_OPERATIONS_OPERATOR_USER_IDS',
      previousWebhookEnv.operatorIds,
    );
    restoreEnv(
      'WHATSAPP_EVIDENCE_RETENTION_MIN_AGE_MS',
      previousWebhookEnv.retentionAge,
    );
    restoreEnv(
      'WHATSAPP_EVIDENCE_RETENTION_POLICY_APPROVED',
      previousWebhookEnv.retentionApproved,
    );
  });

  it('fails closed when the operator allowlist is missing', async () => {
    const prisma = basePrisma();
    const service = new WhatsAppOperationsService(
      prisma as never,
      config() as never,
      { recordWithClient: jest.fn() } as never,
      new WhatsAppOperationsSignals(),
      policyServiceMock(true) as never,
    );

    await expect(service.overview(context())).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(prisma.whatsAppTenantIntegration.findMany).not.toHaveBeenCalled();
  });

  it('denies a configured user allowlist without decision evidence', async () => {
    const prisma = basePrisma();
    const service = new WhatsAppOperationsService(
      prisma as never,
      config({ WHATSAPP_OPERATIONS_OPERATOR_USER_IDS: OPERATOR_ID }) as never,
      { recordWithClient: jest.fn() } as never,
      new WhatsAppOperationsSignals(),
      policyServiceMock(true) as never,
    );

    await expect(service.overview(context())).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(prisma.whatsAppTenantIntegration.findMany).not.toHaveBeenCalled();
  });

  it('reports fail-closed readiness and tenant-scoped status without exposing secrets', async () => {
    process.env.WHATSAPP_OPERATIONS_OPERATOR_USER_IDS = OPERATOR_ID;
    const prisma = basePrisma();
    prisma.whatsAppTenantIntegration.findMany.mockResolvedValue([
      {
        id: INTEGRATION_ID,
        enabled: true,
        accessTokenSecretReference: 'ref://must-not-be-returned',
        controls: [{ enabled: false, _count: { events: 0 } }],
        templates: [],
      },
    ]);
    const service = new WhatsAppOperationsService(
      prisma as never,
      approvedOperatorConfig({ WHATSAPP_ENABLED: false }) as never,
      { recordWithClient: jest.fn() } as never,
      new WhatsAppOperationsSignals(),
      policyServiceMock() as never,
    );

    const result = await service.overview(context());

    expect(result.globalDispatchEnabled).toBe(false);
    expect(result.releaseAuthorization).toBe('NOT_GRANTED_BY_THIS_CHECK');
    expect(result.operationalReadiness.status).toBe('NOT_READY');
    expect(result.integrations[0]).toMatchObject({
      integrationId: INTEGRATION_ID,
      tenantDispatchEnabled: false,
      submissionStatus: 'BLOCKED',
    });
    const blockers = result.integrations[0]?.blockers ?? [];
    expect(blockers).toContain('GLOBAL_DISPATCH_DISABLED');
    expect(blockers).toContain('TENANT_DISPATCH_CONTROL_DISABLED');
    expect(blockers).toContain('SECRET_RESOLVER_NOT_CONFIGURED');
    expect(JSON.stringify(result)).not.toContain('ref://must-not-be-returned');
    expect(prisma.whatsAppTenantIntegration.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId: TENANT_ID } }),
    );
    expect(prisma.whatsAppWebhookInbox.count).not.toHaveBeenCalled();
    expect(result.webhooks.intakeState).toBe('BLOCKED_LIMITS_UNCONFIGURED');
    expect(result.retention).toMatchObject({
      mode: 'REPORT_ONLY',
      deletionEnabled: false,
      eligibleRows: null,
    });
  });

  it('surfaces durable capacity state through the tenant-scoped operations overview', async () => {
    process.env.WHATSAPP_WEBHOOK_RATE_LIMIT = '12';
    process.env.WHATSAPP_WEBHOOK_RATE_WINDOW_MS = '60000';
    process.env.WHATSAPP_WEBHOOK_MAX_CONCURRENT_REQUESTS = '4';
    process.env.WHATSAPP_WEBHOOK_CONCURRENCY_LEASE_MS = '30000';
    process.env.WHATSAPP_WEBHOOK_MAX_PENDING_PER_INTEGRATION = '100';
    process.env.WHATSAPP_WEBHOOK_MAX_RETAINED_INBOX_ROWS_PER_INTEGRATION =
      '500';
    process.env.WHATSAPP_WEBHOOK_WORKER_BATCH_SIZE = '20';
    const prisma = basePrisma();
    prisma.whatsAppCapacityAlertState.findMany.mockResolvedValue([
      {
        integrationId: INTEGRATION_ID,
        policyVersion: 'capacity-v2',
        state: 'WARNING',
        generation: 3,
        pendingCount: 85,
        retainedCount: 120,
        pendingLimit: 100,
        retainedLimit: 500,
        lastTransitionAt: new Date('2026-12-24T11:00:00.000Z'),
        updatedAt: new Date('2026-12-24T11:05:00.000Z'),
      },
    ]);
    const service = new WhatsAppOperationsService(
      prisma as never,
      config({ WHATSAPP_ENABLED: false }) as never,
      { recordWithClient: jest.fn() } as never,
      new WhatsAppOperationsSignals(),
      policyServiceMock() as never,
    );

    const result = await service.overview(context());

    expect(result.webhooks.capacityAlertStates).toEqual([
      {
        integrationId: INTEGRATION_ID,
        policyVersion: 'capacity-v2',
        state: 'WARNING',
        generation: 3,
        pendingCount: 85,
        retainedCount: 120,
        pendingLimit: 100,
        retainedLimit: 500,
        lastTransitionAt: '2026-12-24T11:00:00.000Z',
        updatedAt: '2026-12-24T11:05:00.000Z',
      },
    ]);
    expect(prisma.whatsAppCapacityAlertState.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId: TENANT_ID } }),
    );
  });

  it('reports exact integer spend exposure from the tenant ledger', async () => {
    const prisma = basePrisma();
    prisma.whatsAppSpendPeriod.findUnique.mockResolvedValue({ id: 'period-a' });
    prisma.whatsAppSpendReservation.groupBy.mockResolvedValue([
      {
        status: 'AWAITING_ACTUAL',
        _count: { _all: 1 },
        _sum: { estimatedMinorUnits: 125n, actualChargeMinorUnits: null },
      },
      {
        status: 'ACTUAL_RECONCILED',
        _count: { _all: 1 },
        _sum: { estimatedMinorUnits: 100n, actualChargeMinorUnits: 75n },
      },
    ]);
    const policies = policyServiceMock();
    policies.getEffectivePolicyForTenant.mockImplementation(
      (policyType: string) =>
        Promise.resolve(
          policyType === 'SPEND'
            ? {
                id: 'policy-a',
                version: 'spend-v1',
                policyDocument: {
                  currency: 'NGN',
                  priceSourceVersion: 'price-v1',
                  periodStart: '2026-12-21T00:00:00.000Z',
                  periodEnd: '2026-12-23T00:00:00.000Z',
                  unitPriceMinorUnits: '100',
                  softLimitMinorUnits: '200',
                  hardLimitMinorUnits: '500',
                },
              }
            : null,
        ),
    );
    const service = new WhatsAppOperationsService(
      prisma as never,
      config({ WHATSAPP_ENABLED: false }) as never,
      { recordWithClient: jest.fn() } as never,
      new WhatsAppOperationsSignals(),
      policies as never,
    );

    const result = await service.overview(context());

    expect(result.spending).toMatchObject({
      status: 'POLICY_APPROVED_LEDGER_READY',
      periodId: 'period-a',
      currency: 'NGN',
      unitPriceMinorUnits: '100',
      softLimitMinorUnits: '200',
      hardLimitMinorUnits: '500',
      reservedMinorUnits: '125',
      actualChargeMinorUnits: '75',
      projectedMinorUnits: '200',
      softThresholdReached: true,
      hardLimitExceeded: false,
      reservationCounts: { AWAITING_ACTUAL: 1, ACTUAL_RECONCILED: 1 },
    });
    expect(prisma.whatsAppSpendPeriod.findUnique).toHaveBeenCalledWith({
      where: {
        tenantId_policyId: { tenantId: TENANT_ID, policyId: 'policy-a' },
      },
    });
  });

  it('reports retention eligibility without deleting or evicting evidence', async () => {
    const prisma = basePrisma();
    prisma.whatsAppWebhookInbox.count.mockResolvedValue(4);
    const policies = policyServiceMock();
    policies.getEffectivePolicyForTenant.mockImplementation(
      (policyType: string) =>
        Promise.resolve(
          policyType === 'RETENTION'
            ? {
                version: 'retention-v1',
                policyDocument: { minimumAgeMs: 86_400_000 },
              }
            : null,
        ),
    );
    const service = new WhatsAppOperationsService(
      prisma as never,
      config({ WHATSAPP_ENABLED: false }) as never,
      { recordWithClient: jest.fn() } as never,
      new WhatsAppOperationsSignals(),
      policies as never,
    );

    const result = await service.overview(context());

    expect(result.retention).toMatchObject({
      mode: 'REPORT_ONLY',
      deletionEnabled: false,
      policyState: 'APPROVED_POLICY_CONFIGURED',
      policyVersion: 'retention-v1',
      eligibleRows: 4,
    });
    const countCall: unknown =
      prisma.whatsAppWebhookInbox.count.mock.calls[0]?.[0];
    expect(countCall).toMatchObject({
      where: {
        tenantId: TENANT_ID,
        processingState: { in: ['PROCESSED', 'QUARANTINED'] },
      },
    });
    expect(prisma.whatsAppWebhookInbox.deleteMany).not.toHaveBeenCalled();
  });

  it('serializes tenant control changes and appends scoped audit evidence', async () => {
    process.env.WHATSAPP_OPERATIONS_OPERATOR_USER_IDS = OPERATOR_ID;
    const prisma = basePrisma();
    const tx = {
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce([{ id: TENANT_ID }])
        .mockResolvedValueOnce([{ id: INTEGRATION_ID }])
        .mockResolvedValueOnce([
          { databaseNow: new Date('2026-12-22T00:00:00.000Z') },
        ]),
      whatsAppDispatchControl: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'control-a', enabled: false }),
        create: jest.fn(),
        update: jest.fn().mockResolvedValue({ id: 'control-a', enabled: true }),
      },
      whatsAppDispatchControlEvent: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockResolvedValue({ id: 'control-event-a' }),
      },
    };
    const audit = { recordWithClient: jest.fn().mockResolvedValue({}) };
    prisma.$transaction.mockImplementation(
      (callback: (client: typeof tx) => unknown) => callback(tx),
    );
    const service = new WhatsAppOperationsService(
      prisma as never,
      approvedOperatorConfig({ WHATSAPP_ENABLED: false }) as never,
      audit as never,
      new WhatsAppOperationsSignals(),
      policyServiceMock() as never,
    );

    const result = await service.updateDispatchControl(
      context(),
      INTEGRATION_ID,
      {
        enabled: true,
        expectedRevision: 0,
        reasonCode: 'EMERGENCY_ACTION',
      },
    );

    expect(result).toMatchObject({
      changed: true,
      enabled: true,
      revision: 1,
      globalDispatchEnabled: false,
    });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(3);
    expect(tx.whatsAppDispatchControl.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId_integrationId: {
            tenantId: TENANT_ID,
            integrationId: INTEGRATION_ID,
          },
        },
      }),
    );
    expect(tx.whatsAppDispatchControlEvent.create).toHaveBeenCalledTimes(1);
    const eventCalls = tx.whatsAppDispatchControlEvent.create.mock
      .calls as unknown[][];
    const eventArgs: unknown = eventCalls[0]?.[0];
    expect(eventArgs).toMatchObject({
      data: {
        tenantId: TENANT_ID,
        controlId: 'control-a',
        enabled: true,
        actorReference: OPERATOR_ID,
        reason: 'EMERGENCY_ACTION',
      },
    });
    expect(audit.recordWithClient).toHaveBeenCalledWith(tx, expect.anything());
    const auditCalls = audit.recordWithClient.mock.calls as unknown[][];
    const auditArgs: unknown = auditCalls[0]?.[1];
    expect(auditArgs).toMatchObject({
      tenantId: TENANT_ID,
      actorId: OPERATOR_ID,
    });
    expect(isRecord(auditArgs) && typeof auditArgs.requestId === 'string').toBe(
      true,
    );
  });

  it('treats a replay after the requested state committed as an idempotent no-op', async () => {
    process.env.WHATSAPP_OPERATIONS_OPERATOR_USER_IDS = OPERATOR_ID;
    const prisma = basePrisma();
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: INTEGRATION_ID }]),
      whatsAppDispatchControl: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'control-a', enabled: true }),
        create: jest.fn(),
        update: jest.fn(),
      },
      whatsAppDispatchControlEvent: {
        count: jest.fn().mockResolvedValue(1),
        create: jest.fn(),
      },
    };
    prisma.$transaction.mockImplementation(
      (callback: (client: typeof tx) => unknown) => callback(tx),
    );
    const service = new WhatsAppOperationsService(
      prisma as never,
      approvedOperatorConfig({ WHATSAPP_ENABLED: false }) as never,
      { recordWithClient: jest.fn() } as never,
      new WhatsAppOperationsSignals(),
      policyServiceMock() as never,
    );

    const result = await service.updateDispatchControl(
      context(),
      INTEGRATION_ID,
      {
        enabled: true,
        expectedRevision: 0,
        reasonCode: 'EMERGENCY_ACTION',
      },
    );

    expect(result).toMatchObject({
      changed: false,
      enabled: true,
      revision: 1,
    });
    expect(tx.whatsAppDispatchControl.update).not.toHaveBeenCalled();
    expect(tx.whatsAppDispatchControlEvent.create).not.toHaveBeenCalled();
  });

  it('fails closed without trusted database time and does not update control state', async () => {
    process.env.WHATSAPP_OPERATIONS_OPERATOR_USER_IDS = OPERATOR_ID;
    const prisma = basePrisma();
    const tx = {
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce([{ id: TENANT_ID }])
        .mockResolvedValueOnce([{ id: INTEGRATION_ID }])
        .mockResolvedValueOnce([]),
      whatsAppDispatchControl: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'control-a', enabled: false }),
        create: jest.fn(),
        update: jest.fn(),
      },
      whatsAppDispatchControlEvent: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn(),
      },
    };
    const audit = { recordWithClient: jest.fn() };
    prisma.$transaction.mockImplementation(
      (callback: (client: typeof tx) => unknown) => callback(tx),
    );
    const service = new WhatsAppOperationsService(
      prisma as never,
      approvedOperatorConfig() as never,
      audit as never,
      new WhatsAppOperationsSignals(),
      policyServiceMock() as never,
    );

    await expect(
      service.updateDispatchControl(context(), INTEGRATION_ID, {
        enabled: true,
        expectedRevision: 0,
        reasonCode: 'EMERGENCY_ACTION',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(tx.whatsAppDispatchControl.update).not.toHaveBeenCalled();
    expect(tx.whatsAppDispatchControlEvent.create).not.toHaveBeenCalled();
    expect(audit.recordWithClient).not.toHaveBeenCalled();
  });

  it('rejects a stale control revision when the desired state conflicts with current state', async () => {
    process.env.WHATSAPP_OPERATIONS_OPERATOR_USER_IDS = OPERATOR_ID;
    const prisma = basePrisma();
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: INTEGRATION_ID }]),
      whatsAppDispatchControl: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'control-a', enabled: false }),
        create: jest.fn(),
        update: jest.fn(),
      },
      whatsAppDispatchControlEvent: {
        count: jest.fn().mockResolvedValue(1),
        create: jest.fn(),
      },
    };
    prisma.$transaction.mockImplementation(
      (callback: (client: typeof tx) => unknown) => callback(tx),
    );
    const service = new WhatsAppOperationsService(
      prisma as never,
      approvedOperatorConfig() as never,
      { recordWithClient: jest.fn() } as never,
      new WhatsAppOperationsSignals(),
      policyServiceMock() as never,
    );

    await expect(
      service.updateDispatchControl(context(), INTEGRATION_ID, {
        enabled: true,
        expectedRevision: 0,
        reasonCode: 'EMERGENCY_ACTION',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.whatsAppDispatchControl.update).not.toHaveBeenCalled();
  });

  it('returns tenant-scoped immutable old/new audit transitions', async () => {
    process.env.WHATSAPP_OPERATIONS_OPERATOR_USER_IDS = OPERATOR_ID;
    const prisma = basePrisma();
    prisma.whatsAppTenantIntegration.findFirst.mockResolvedValue({
      id: INTEGRATION_ID,
      controls: [{ id: 'control-a' }],
    });
    prisma.whatsAppDispatchControlEvent.findMany.mockResolvedValue([
      {
        id: 'control-event-a',
        actorReference: OPERATOR_ID,
        enabled: true,
        reason: 'EMERGENCY_ACTION',
        changedAt: new Date('2026-12-22T00:00:00.000Z'),
      },
    ]);
    prisma.auditLog.findMany.mockResolvedValue([
      {
        actorId: OPERATOR_ID,
        requestId: 'request-a',
        metadata: {
          controlEventId: 'control-event-a',
          previousEnabled: false,
          nextEnabled: true,
          revision: 1,
          reasonCode: 'EMERGENCY_ACTION',
        },
        createdAt: new Date('2026-12-22T00:00:00.000Z'),
      },
    ]);
    const service = new WhatsAppOperationsService(
      prisma as never,
      approvedOperatorConfig() as never,
      { recordWithClient: jest.fn() } as never,
      new WhatsAppOperationsSignals(),
      policyServiceMock() as never,
    );

    const result = await service.controlHistory(context(), INTEGRATION_ID);

    expect(result.auditTransitions).toEqual([
      expect.objectContaining({
        actorId: OPERATOR_ID,
        previousEnabled: false,
        nextEnabled: true,
        revision: 1,
        reasonCode: 'EMERGENCY_ACTION',
      }),
    ]);
    expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: TENANT_ID,
          entityType: 'WhatsAppDispatchControl',
          entityId: 'control-a',
          action: 'notification.whatsapp.dispatch_control.updated',
        },
      }),
    );
  });

  it('does not disclose or access another tenant control history', async () => {
    process.env.WHATSAPP_OPERATIONS_OPERATOR_USER_IDS = OPERATOR_ID;
    const prisma = basePrisma();
    prisma.whatsAppTenantIntegration.findFirst.mockResolvedValue(null);
    const service = new WhatsAppOperationsService(
      prisma as never,
      approvedOperatorConfig() as never,
      { recordWithClient: jest.fn() } as never,
      new WhatsAppOperationsSignals(),
      policyServiceMock() as never,
    );

    await expect(
      service.controlHistory(context(OPERATOR_ID, TENANT_ID), INTEGRATION_ID),
    ).rejects.toMatchObject({ status: 404 });
    expect(prisma.whatsAppTenantIntegration.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: TENANT_ID, id: INTEGRATION_ID },
      }),
    );
  });
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
