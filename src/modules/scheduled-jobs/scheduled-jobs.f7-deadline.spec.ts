import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { performance } from 'node:perf_hooks';
import { ScheduledJobsService } from './scheduled-jobs.service';

describe('ScheduledJobsService F7 deadline and durable work gate', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('stops before querying eligibility when the remaining budget is unsafe', async () => {
    const { prisma, service, rebuildTenant } = createF7Harness(30_000);

    const result = await service.run('F7', 'local:F7:early-stop', 0);

    expect(result.status).toBe('COMPLETED');
    expect(result.result).toMatchObject({
      flow: 'F7',
      counters: { skipped: true, reason: 'execution-deadline' },
    });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(rebuildTenant).not.toHaveBeenCalled();
  });

  it('processes durable claims without skipping when eligibility has not been enabled', async () => {
    const { prisma, service, rebuildTenant } = createF7Harness(240_000, {
      eligibilityEnabled: false,
    });

    const result = await service.run('F7', 'local:F7:default-unconditional', 0);

    expect(result.status).toBe('COMPLETED');
    expect(result.result).toMatchObject({
      flow: 'F7',
      counters: { tenantCount: 1, tenantId: 'tenant-1' },
    });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    const [claimedTenant, claimedOptions] = rebuildTenant.mock.calls[0] ?? [];
    expect(claimedTenant).toBe('tenant-1');
    expect(claimedOptions?.asOf).toBeInstanceOf(Date);
    expect(claimedOptions?.materializedAt).toBeInstanceOf(Date);
    expect(claimedOptions?.f7LeaseToken).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('keeps doing a full tenant rebuild if the default-off durable gate finds no work', async () => {
    const { prisma, service, rebuildTenant } = createF7Harness(240_000, {
      eligibilityEnabled: false,
      claimEmpty: true,
    });

    const result = await service.run('F7', 'local:F7:no-claim-fallback', 0);

    expect(result.status).toBe('COMPLETED');
    expect(result.result).toMatchObject({
      flow: 'F7',
      counters: {
        fallback: 'unconditional-full-processing',
        tenantId: 'tenant-1',
      },
    });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    const [fallbackTenant, fallbackOptions] = rebuildTenant.mock.calls[0] ?? [];
    expect(fallbackTenant).toBe('tenant-1');
    expect(fallbackOptions?.asOf).toBeInstanceOf(Date);
    expect(fallbackOptions?.materializedAt).toBeInstanceOf(Date);
    expect(fallbackOptions).not.toHaveProperty('f7LeaseToken');
  });

  it('skips materialization only when the advisory helper proves there is no eligible work', async () => {
    const { prisma, service, rebuildTenant } = createF7Harness(240_000, {
      eligible: false,
    });

    const result = await service.run('F7', 'local:F7:clean-skip', 0);

    expect(result.status).toBe('COMPLETED');
    expect(result.result).toMatchObject({
      flow: 'F7',
      counters: { skipped: true, reason: 'no-eligible-work' },
    });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(rebuildTenant).not.toHaveBeenCalled();
  });

  it('claims one durable tenant and treats committed materialization as success after the soft deadline', async () => {
    let monotonicNow = 0;
    jest.spyOn(performance, 'now').mockImplementation(() => monotonicNow);
    const { prisma, service, rebuildTenant } = createF7Harness(40_000);
    rebuildTenant.mockImplementationOnce((tenantId, options) => {
      expect(tenantId).toBe('tenant-1');
      expect(options.f7LeaseToken).toMatch(/^[0-9a-f-]{36}$/);
      expect(options.f7ConfigurationFingerprint).toMatch(/^[a-f0-9]{64}$/);
      monotonicNow = 36_000;
      return Promise.resolve();
    });

    const result = await service.run('F7', 'local:F7:committed-late', 0);

    expect(result.status).toBe('COMPLETED');
    const [claimedTenant, claimedOptions] = rebuildTenant.mock.calls[0] ?? [];
    expect(claimedTenant).toBe('tenant-1');
    expect(claimedOptions?.asOf).toBeInstanceOf(Date);
    expect(claimedOptions?.materializedAt).toBeInstanceOf(Date);
    expect(claimedOptions?.f7LeaseToken).toMatch(/^[0-9a-f-]{36}$/);
    expect(claimedOptions?.f7ConfigurationFingerprint).toMatch(
      /^[a-f0-9]{64}$/,
    );
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    expect(prisma.scheduledJobCursor.create).not.toHaveBeenCalled();
  });

  it('runs an unconditional full tenant materializer if the eligibility helper errors', async () => {
    const { prisma, service, rebuildTenant } = createF7Harness(240_000, {
      eligibilityError: new Error('read-only helper unavailable'),
    });

    const result = await service.run('F7', 'local:F7:helper-error', 0);

    expect(result.status).toBe('COMPLETED');
    const [fallbackTenant, fallbackOptions] = rebuildTenant.mock.calls[0] ?? [];
    expect(fallbackTenant).toBe('tenant-1');
    expect(fallbackOptions?.asOf).toBeInstanceOf(Date);
    expect(fallbackOptions?.materializedAt).toBeInstanceOf(Date);
    expect(fallbackOptions).not.toHaveProperty('f7LeaseToken');
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('advances the unconditional fallback cursor after a tenant failure', async () => {
    const { prisma, service, rebuildTenant } = createF7Harness(240_000, {
      eligibilityError: new Error('eligibility unavailable'),
    });
    rebuildTenant.mockRejectedValueOnce(
      new Error('tenant materialization failed'),
    );

    const result = await service.run('F7', 'local:F7:fallback-failure', 0);

    expect(result.status).toBe('FAILED');
    expect(result.result).toMatchObject({
      failedTenantId: 'tenant-1',
      fallback: 'unconditional-full-processing',
    });
    const cursorCalls = prisma.scheduledJobCursor.updateMany.mock.calls.map(
      ([args]) => args,
    );
    expect(
      cursorCalls.some(
        ({ where, data }) =>
          where.jobKey === 'report-materialization-fallback' &&
          data.cursor === 'tenant-1',
      ),
    ).toBe(true);
  });

  it('records a bounded durable retry category and alerts at the retry threshold', async () => {
    const loggerError = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation();
    const { prisma, service, rebuildTenant } = createF7Harness(240_000);
    rebuildTenant.mockRejectedValueOnce(new Error('sensitive error detail'));

    const result = await service.run('F7', 'local:F7:retry', 0);

    expect(result.status).toBe('FAILED');
    expect(result.failureCategory).toBe('ScheduledJobExecutionFailure');
    expect(result.result).toMatchObject({
      flow: 'F7',
      failedTenantId: 'tenant-1',
      failureCategory: 'Error',
      retry: 'durable-exponential-backoff-and-expired-lease-recovery',
    });
    expect(JSON.stringify(result.result)).not.toContain(
      'sensitive error detail',
    );
    expect(
      loggerError.mock.calls.some(([message]) =>
        String(message).includes('F7 report retry threshold reached'),
      ),
    ).toBe(true);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(3);
  });
});

function createF7Harness(
  executionBudgetMs: number,
  options: {
    eligible?: boolean;
    eligibilityError?: Error;
    eligibilityEnabled?: boolean;
    claimEmpty?: boolean;
  } = {},
) {
  const runRecord = {
    id: 'run-f7',
    environment: 'local',
    flow: 'F7',
    idempotencyKey: 'local:F7:run',
    status: 'RUNNING',
    startedAt: new Date(),
    finishedAt: null,
    result: null,
    failureCategory: null,
  };
  const queryRaw = jest
    .fn()
    .mockImplementation(
      (strings: TemplateStringsArray, ...values: unknown[]) => {
        const sql = strings.join(' ');
        if (sql.includes('f7_has_eligible_work')) {
          if (options.eligibilityError) throw options.eligibilityError;
          return [{ eligible: options.eligible ?? true }];
        }
        if (sql.includes('claim_f7_work')) {
          if (options.claimEmpty) return [];
          return [
            {
              tenantId: 'tenant-1',
              leaseToken: values[2] as string,
              sourceGeneration: 1n,
            },
          ];
        }
        if (sql.includes('fail_f7_work')) {
          return [
            {
              recorded: true,
              retry_count: 8,
              next_attempt_at: new Date(),
            },
          ];
        }
        throw new Error(`Unexpected F7 SQL: ${sql}`);
      },
    );
  const cursorUpdateMany = jest
    .fn<
      Promise<{ count: number }>,
      [{ where: Record<string, unknown>; data: Record<string, unknown> }]
    >()
    .mockResolvedValue({ count: 1 });
  const prisma = {
    scheduledJobRun: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue(runRecord),
      update: jest
        .fn()
        .mockImplementation(({ data }) =>
          Promise.resolve({ ...runRecord, ...data }),
        ),
    },
    scheduledJobCursor: {
      create: jest.fn().mockResolvedValue({}),
      updateMany: cursorUpdateMany,
      findUniqueOrThrow: jest.fn().mockResolvedValue({ cursor: null }),
    },
    tenant: { findMany: jest.fn().mockResolvedValue([{ id: 'tenant-1' }]) },
    $queryRaw: queryRaw,
  };
  const rebuildTenant = jest
    .fn<Promise<void>, [string, Record<string, unknown>]>()
    .mockResolvedValue(undefined);
  const materializer = {
    rebuildTenant,
    f7ConfigurationFingerprint: jest.fn().mockReturnValue('a'.repeat(64)),
  };
  const service = new ScheduledJobsService(
    prisma as never,
    {
      get: jest.fn((key: string, fallback?: unknown) => {
        if (key === 'SCHEDULER_ENVIRONMENT') return 'local';
        if (key === 'SCHEDULED_F7_EXECUTION_BUDGET_MS')
          return executionBudgetMs;
        if (key === 'SCHEDULED_F7_ELIGIBILITY_ENABLED')
          return options.eligibilityEnabled ?? true;
        return fallback;
      }),
    } as unknown as ConfigService,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    materializer as never,
  );

  return { prisma, service, rebuildTenant };
}
