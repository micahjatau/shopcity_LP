import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { PrismaService } from '../src/database/prisma.service';
import { ReportMaterializerService } from '../src/modules/reports/report-materializer.service';
import { ScheduledJobsService } from '../src/modules/scheduled-jobs/scheduled-jobs.service';

describe('scheduled job persistence (int)', () => {
  let pgContainer: Awaited<ReturnType<PostgreSqlContainer['start']>>;
  let prisma: PrismaService;
  let databaseUrl: string;

  beforeAll(async () => {
    pgContainer = await new PostgreSqlContainer('postgres:16-alpine').start();
    databaseUrl = pgContainer.getConnectionUri();
    process.env.DATABASE_URL = databaseUrl;
    execSync('npx prisma migrate deploy', {
      stdio: 'inherit',
      env: { ...process.env, DATABASE_URL: databaseUrl },
    });
    prisma = new PrismaService();
    await prisma.$connect();
  }, 120_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await pgContainer?.stop();
  }, 120_000);

  it('protects internal scheduler tables with RLS and no user-facing policies', async () => {
    const security = await prisma.$queryRaw<
      Array<{
        table_name: string;
        rls_enabled: boolean;
        policy_count: number;
      }>
    >`
      SELECT
        table_row.relname AS table_name,
        table_row.relrowsecurity AS rls_enabled,
        COUNT(policy.oid)::int AS policy_count
      FROM pg_class AS table_row
      JOIN pg_namespace AS schema_row ON schema_row.oid = table_row.relnamespace
      LEFT JOIN pg_policy AS policy ON policy.polrelid = table_row.oid
      WHERE schema_row.nspname = 'public'
        AND table_row.relname IN ('ScheduledJobRun', 'ScheduledJobCursor')
      GROUP BY table_row.relname, table_row.relrowsecurity
    `;

    expect(security).toEqual(
      expect.arrayContaining([
        {
          table_name: 'ScheduledJobRun',
          rls_enabled: true,
          policy_count: 0,
        },
        {
          table_name: 'ScheduledJobCursor',
          rls_enabled: true,
          policy_count: 0,
        },
      ]),
    );
  });

  it('serializes overlapping report sweeps with the durable tenant lease', async () => {
    const tenant = await prisma.tenant.create({
      data: { name: `scheduler-${randomUUID()}` },
    });
    const reportMaterializer = createF7ReportMaterializer(prisma);
    const fingerprint = reportMaterializer.f7ConfigurationFingerprint();
    expect(fingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(createF7ReportMaterializer().f7ConfigurationFingerprint()).toBe(
      fingerprint,
    );
    let rebuildCount = 0;
    const materializer = createF7MaterializerDouble(
      reportMaterializer,
      async () => {
        rebuildCount += 1;
        await new Promise((resolve) => setTimeout(resolve, 50));
      },
    );
    const service = new ScheduledJobsService(
      prisma,
      {
        get: jest.fn((key: string) => {
          if (key === 'SCHEDULER_ENVIRONMENT') return 'preview';
          if (key === 'SCHEDULED_F7_ELIGIBILITY_ENABLED') return true;
          return undefined;
        }),
      } as unknown as ConfigService,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      materializer as never,
    );

    const [first, second] = await Promise.all([
      service.run('F7', `preview:F7:${randomUUID()}`),
      service.run('F7', `preview:F7:${randomUUID()}`),
    ]);

    expect(first.status).toBe('COMPLETED');
    expect(second.status).toBe('COMPLETED');
    expect(rebuildCount).toBe(1);
    expect(materializer.rebuildTenant).toHaveBeenCalledTimes(1);
    const work = await prisma.reportMaterializationWork.findUniqueOrThrow({
      where: { tenantId: tenant.id },
    });
    expect(work.leaseToken).toBeNull();
    expect(work.leaseExpiresAt).toBeNull();
    expect(work.materializedGeneration).toBe(work.sourceGeneration);
    expect(work.configurationFingerprint).toBe(fingerprint);
  });

  it('records a failed report tenant without acknowledging its generation or leaking errors', async () => {
    const tenant = await prisma.tenant.create({
      data: { name: `materialize-failure-${randomUUID()}` },
    });
    const workBefore = await prisma.reportMaterializationWork.findUniqueOrThrow(
      { where: { tenantId: tenant.id } },
    );
    const fingerprint =
      createF7ReportMaterializer().f7ConfigurationFingerprint();
    const materializer = {
      f7ConfigurationFingerprint: jest.fn(() => fingerprint),
      rebuildTenant: jest
        .fn()
        .mockRejectedValue(new Error('sensitive provider detail')),
    };
    const service = new ScheduledJobsService(
      prisma,
      {
        get: jest
          .fn()
          .mockImplementation((key: string) =>
            key === 'SCHEDULER_ENVIRONMENT' ? 'preview' : undefined,
          ),
      } as unknown as ConfigService,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      materializer as never,
    );

    const run = await service.run('F7', `preview:F7:${randomUUID()}`);

    expect(run.status).toBe('FAILED');
    expect(run.failureCategory).toBe('ScheduledJobExecutionFailure');
    expect(run.result).toEqual({
      flow: 'F7',
      failedTenantId: tenant.id,
      failureCategory: 'Error',
      retry: 'durable-exponential-backoff-and-expired-lease-recovery',
    });
    expect(JSON.stringify(run.result)).not.toContain(
      'sensitive provider detail',
    );
    expect(materializer.rebuildTenant).toHaveBeenCalledTimes(1);
    const workAfter = await prisma.reportMaterializationWork.findUniqueOrThrow({
      where: { tenantId: tenant.id },
    });
    expect(workAfter.sourceGeneration).toBe(workBefore.sourceGeneration);
    expect(workAfter.materializedGeneration).toBe(
      workBefore.materializedGeneration,
    );
    expect(workAfter.consecutiveFailures).toBe(
      workBefore.consecutiveFailures + 1,
    );
    expect(workAfter.lastFailureCategory).toBe('Error');
    expect(workAfter.nextAttemptAt?.getTime()).toBeGreaterThan(Date.now());
    expect(workAfter.leaseToken).toBeNull();
    expect(workAfter.leaseExpiresAt).toBeNull();
  });

  it('matches strict F9 cutoff across timezone sessions and uses the existing index', async () => {
    const timezones = [
      'UTC',
      'Africa/Lagos',
      'Europe/Berlin',
      'Pacific/Auckland',
      'America/New_York',
    ];
    const instants = [
      new Date('2026-03-29T01:00:00.000Z'),
      new Date('2026-11-01T06:00:00.000Z'),
    ];
    let bucketOrdinal = 0;

    for (const [timezoneIndex, timezone] of timezones.entries()) {
      const timezoneUrl = new URL(databaseUrl);
      timezoneUrl.searchParams.set('options', `-c TimeZone=${timezone}`);
      const timezonePrisma = new PrismaClient({
        datasources: { db: { url: timezoneUrl.toString() } },
      });
      await timezonePrisma.$connect();

      try {
        const [session] = await timezonePrisma.$queryRaw<
          Array<{ timezone: string }>
        >`SELECT current_setting('TimeZone') AS timezone`;
        expect(session.timezone).toBe(timezone);

        for (const now of instants) {
          const tenant = await prisma.tenant.create({
            data: { name: `f9-cutoff-${randomUUID()}` },
          });
          const cutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
          const createSnapshot = (capturedAt: Date) =>
            prisma.pilotOperationsSnapshot.create({
              data: {
                tenantId: tenant.id,
                bucketStart: new Date(Date.UTC(2025, 0, 1, bucketOrdinal++)),
                capturedAt,
                outboxBacklogCount: 0,
                outboxStaleCount: 0,
                smsFailedCount: 0,
                offlineSyncFailureCount: 0,
                fraudOpenCount: 0,
                staleReportCount: 0,
                reconciliationHealthy: true,
                reconciliationMismatchCount: 0,
              },
            });
          const older = await createSnapshot(new Date(cutoff.getTime() - 1));
          await createSnapshot(cutoff);
          await createSnapshot(new Date(cutoff.getTime() + 1));

          const [eligible] = await timezonePrisma.$queryRaw<
            Array<{ eligible: boolean }>
          >`SELECT shopcity_scheduler.f9_has_eligible_work(${now}) AS eligible`;
          expect(eligible.eligible).toBe(true);

          if (timezoneIndex === 0 && now === instants[0]) {
            await timezonePrisma.$executeRaw`SET enable_seqscan = off`;
            try {
              const plan = await timezonePrisma.$queryRaw<
                Array<{ 'QUERY PLAN': string }>
              >`
                EXPLAIN (ANALYZE, BUFFERS)
                SELECT "id"
                FROM public."PilotOperationsSnapshot"
                WHERE "capturedAt" < (${now}::timestamptz AT TIME ZONE 'UTC' - interval '30 days')
                ORDER BY "capturedAt" ASC, "id" ASC
                LIMIT 1
              `;
              const planText = plan
                .map((line) => line['QUERY PLAN'])
                .join('\n');
              expect(planText).toContain(
                'PilotOperationsSnapshot_capturedAt_idx',
              );
              console.info('F9 forced synthetic eligibility plan:\n', planText);
            } finally {
              await timezonePrisma.$executeRaw`SET enable_seqscan = on`;
            }
          }

          await prisma.pilotOperationsSnapshot.delete({
            where: { id: older.id },
          });
          const [atCutoffOnly] = await timezonePrisma.$queryRaw<
            Array<{ eligible: boolean }>
          >`SELECT shopcity_scheduler.f9_has_eligible_work(${now}) AS eligible`;
          expect(atCutoffOnly.eligible).toBe(false);
          await prisma.pilotOperationsSnapshot.deleteMany({
            where: { tenantId: tenant.id },
          });
        }
      } finally {
        await timezonePrisma.$disconnect();
      }
    }
  }, 120000);

  it('prunes pilot history in a configured bounded batch', async () => {
    const tenant = await prisma.tenant.create({
      data: { name: `prune-${randomUUID()}` },
    });
    const oldCapturedAt = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
    await prisma.pilotOperationsSnapshot.createMany({
      data: Array.from({ length: 3 }, (_, index) => ({
        tenantId: tenant.id,
        bucketStart: new Date(oldCapturedAt.getTime() + index * 60 * 60 * 1000),
        capturedAt: oldCapturedAt,
        outboxBacklogCount: 0,
        outboxStaleCount: 0,
        smsFailedCount: 0,
        offlineSyncFailureCount: 0,
        fraudOpenCount: 0,
        staleReportCount: 0,
        reconciliationHealthy: true,
        reconciliationMismatchCount: 0,
      })),
    });
    const service = new ScheduledJobsService(
      prisma,
      {
        get: jest
          .fn()
          .mockImplementation((key: string) =>
            key === 'SCHEDULER_ENVIRONMENT' ? 'preview' : 2,
          ),
      } as unknown as ConfigService,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const helperNow = new Date();
    const [eligibleBefore] = await prisma.$queryRaw<
      Array<{ eligible: boolean }>
    >`SELECT shopcity_scheduler.f9_has_eligible_work(${helperNow}) AS eligible`;
    expect(eligibleBefore.eligible).toBe(true);

    const run = await service.run('F9', `preview:F9:${randomUUID()}`);

    expect(run.status).toBe('COMPLETED');
    expect(run.result).toMatchObject({ counters: { pruned: 2 } });
    expect(
      await prisma.pilotOperationsSnapshot.count({
        where: { tenantId: tenant.id },
      }),
    ).toBe(1);
    const [stillEligible] = await prisma.$queryRaw<
      Array<{ eligible: boolean }>
    >`SELECT shopcity_scheduler.f9_has_eligible_work(${new Date()}) AS eligible`;
    expect(stillEligible.eligible).toBe(true);

    const secondRun = await service.run('F9', `preview:F9:${randomUUID()}`);
    expect(secondRun.result).toMatchObject({ counters: { pruned: 1 } });
    expect(
      await prisma.pilotOperationsSnapshot.count({
        where: { tenantId: tenant.id },
      }),
    ).toBe(0);
    const [noLongerEligible] = await prisma.$queryRaw<
      Array<{ eligible: boolean }>
    >`SELECT shopcity_scheduler.f9_has_eligible_work(${new Date()}) AS eligible`;
    expect(noLongerEligible.eligible).toBe(false);
  });

  it('keeps overlapping F9 cleanup runs within disjoint bounded batches', async () => {
    const tenant = await prisma.tenant.create({
      data: { name: `prune-concurrent-${randomUUID()}` },
    });
    const oldCapturedAt = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
    await prisma.pilotOperationsSnapshot.createMany({
      data: Array.from({ length: 4 }, (_, index) => ({
        tenantId: tenant.id,
        bucketStart: new Date(oldCapturedAt.getTime() + index * 60 * 60 * 1000),
        capturedAt: oldCapturedAt,
        outboxBacklogCount: 0,
        outboxStaleCount: 0,
        smsFailedCount: 0,
        offlineSyncFailureCount: 0,
        fraudOpenCount: 0,
        staleReportCount: 0,
        reconciliationHealthy: true,
        reconciliationMismatchCount: 0,
      })),
    });
    const service = new ScheduledJobsService(
      prisma,
      {
        get: jest
          .fn()
          .mockImplementation((key: string) =>
            key === 'SCHEDULER_ENVIRONMENT' ? 'preview' : 2,
          ),
      } as unknown as ConfigService,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const runs = await Promise.all([
      service.run('F9', `preview:F9:${randomUUID()}`),
      service.run('F9', `preview:F9:${randomUUID()}`),
    ]);
    const pruned = runs.map(
      (run) => (run.result as { counters: { pruned: number } }).counters.pruned,
    );

    expect(pruned.every((count) => count >= 0 && count <= 2)).toBe(true);
    expect(pruned.reduce((sum, count) => sum + count, 0)).toBe(4);
    expect(
      await prisma.pilotOperationsSnapshot.count({
        where: { tenantId: tenant.id },
      }),
    ).toBe(0);
  });

  it('leaves F9 rows intact when the bounded delete statement fails', async () => {
    const tenant = await prisma.tenant.create({
      data: { name: `prune-failure-${randomUUID()}` },
    });
    await prisma.pilotOperationsSnapshot.create({
      data: {
        tenantId: tenant.id,
        bucketStart: new Date('2025-01-01T00:00:00.000Z'),
        capturedAt: new Date(Date.now() - 45 * 24 * 60 * 60 * 1000),
        outboxBacklogCount: 0,
        outboxStaleCount: 0,
        smsFailedCount: 0,
        offlineSyncFailureCount: 0,
        fraudOpenCount: 0,
        staleReportCount: 0,
        reconciliationHealthy: true,
        reconciliationMismatchCount: 0,
      },
    });
    await prisma.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION public.reject_pilot_snapshot_delete()
      RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'synthetic F9 delete failure';
      END;
      $$
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TRIGGER reject_pilot_snapshot_delete
      BEFORE DELETE ON public."PilotOperationsSnapshot"
      FOR EACH ROW EXECUTE FUNCTION public.reject_pilot_snapshot_delete()
    `);

    try {
      const service = new ScheduledJobsService(
        prisma,
        {
          get: jest
            .fn()
            .mockImplementation((key: string) =>
              key === 'SCHEDULER_ENVIRONMENT' ? 'preview' : 2,
            ),
        } as unknown as ConfigService,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      const run = await service.run('F9', `preview:F9:${randomUUID()}`);

      expect(run.status).toBe('FAILED');
      expect(
        await prisma.pilotOperationsSnapshot.count({
          where: { tenantId: tenant.id },
        }),
      ).toBe(1);
    } finally {
      await prisma.$executeRawUnsafe(`
        DROP TRIGGER IF EXISTS reject_pilot_snapshot_delete
        ON public."PilotOperationsSnapshot"
      `);
      await prisma.$executeRawUnsafe(
        'DROP FUNCTION IF EXISTS public.reject_pilot_snapshot_delete()',
      );
    }

    const [stillEligible] = await prisma.$queryRaw<
      Array<{ eligible: boolean }>
    >`SELECT shopcity_scheduler.f9_has_eligible_work(${new Date()}) AS eligible`;
    expect(stillEligible.eligible).toBe(true);
    const recoveryService = new ScheduledJobsService(
      prisma,
      {
        get: jest
          .fn()
          .mockImplementation((key: string) =>
            key === 'SCHEDULER_ENVIRONMENT' ? 'preview' : 2,
          ),
      } as unknown as ConfigService,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const recovered = await recoveryService.run(
      'F9',
      `preview:F9:${randomUUID()}`,
    );
    expect(recovered.status).toBe('COMPLETED');
    expect(recovered.result).toMatchObject({ counters: { pruned: 1 } });
    expect(
      await prisma.pilotOperationsSnapshot.count({
        where: { tenantId: tenant.id },
      }),
    ).toBe(0);
  });

  it('keeps the scheduled invocation idempotency key unique by environment and flow', async () => {
    const idempotencyKey = `preview:F0:${randomUUID()}`;
    const created = await prisma.scheduledJobRun.create({
      data: {
        environment: 'preview',
        flow: 'F0',
        idempotencyKey,
        status: 'COMPLETED',
      },
    });
    await expect(
      prisma.scheduledJobRun.create({
        data: {
          environment: 'preview',
          flow: 'F0',
          idempotencyKey,
          status: 'RUNNING',
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    expect(created.status).toBe('COMPLETED');
  });

  it('executes a concurrent duplicate invocation key once', async () => {
    let signalEntered!: () => void;
    let releaseWork!: () => void;
    const entered = new Promise<void>((resolve) => {
      signalEntered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      releaseWork = resolve;
    });
    const expireDueCredit = jest.fn(async () => {
      signalEntered();
      await gate;
      return { examined: 1, expiredLots: 1, expiredAmountKobo: 250n };
    });
    const service = new ScheduledJobsService(
      prisma,
      { get: jest.fn().mockReturnValue('preview') } as unknown as ConfigService,
      {} as never,
      { expireDueCredit } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const key = `preview:F1:${randomUUID()}`;
    const first = service.run('F1', key);
    await entered;

    const concurrent = await service.run('F1', key);
    expect(concurrent.status).toBe('RUNNING');
    expect(expireDueCredit).toHaveBeenCalledTimes(1);
    releaseWork();

    await expect(first).resolves.toMatchObject({ status: 'COMPLETED' });
    expect(
      await prisma.scheduledJobRun.count({
        where: { environment: 'preview', flow: 'F1', idempotencyKey: key },
      }),
    ).toBe(1);
    expect(expireDueCredit).toHaveBeenCalledTimes(1);
  });

  it('reclaims an invocation stranded in RUNNING after the stale-run window', async () => {
    const key = `preview:F1:${randomUUID()}`;
    const staleStartedAt = new Date(Date.now() - 11 * 60_000);
    await prisma.scheduledJobRun.create({
      data: {
        environment: 'preview',
        flow: 'F1',
        idempotencyKey: key,
        status: 'RUNNING',
        startedAt: staleStartedAt,
      },
    });
    const expireDueCredit = jest.fn().mockResolvedValue({
      examined: 1,
      expiredLots: 1,
      expiredAmountKobo: 250n,
    });
    const service = new ScheduledJobsService(
      prisma,
      { get: jest.fn().mockReturnValue('preview') } as unknown as ConfigService,
      {} as never,
      { expireDueCredit } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const result = await service.run('F1', key);
    const persisted = await prisma.scheduledJobRun.findUniqueOrThrow({
      where: {
        environment_flow_idempotencyKey: {
          environment: 'preview',
          flow: 'F1',
          idempotencyKey: key,
        },
      },
    });

    expect(result.status).toBe('COMPLETED');
    expect(persisted.startedAt.getTime()).toBeGreaterThan(
      staleStartedAt.getTime(),
    );
    expect(persisted.finishedAt).not.toBeNull();
    expect(expireDueCredit).toHaveBeenCalledTimes(1);
  });

  it('reclaims an expired durable F7 tenant lease and releases it after materialization', async () => {
    const tenant = await prisma.tenant.create({
      data: { name: `expired-f7-lease-${randomUUID()}` },
    });
    await prisma.reportMaterializationWork.updateMany({
      where: { tenantId: { not: tenant.id } },
      data: { nextAttemptAt: new Date(Date.now() + 60_000) },
    });
    await prisma.reportMaterializationWork.update({
      where: { tenantId: tenant.id },
      data: {
        leaseToken: 'expired-lease-token',
        leaseExpiresAt: new Date(Date.now() - 1_000),
      },
    });
    const reportMaterializer = createF7ReportMaterializer(prisma);
    const materializer = createF7MaterializerDouble(reportMaterializer);
    const rebuildTenant = materializer.rebuildTenant;
    const fingerprint = reportMaterializer.f7ConfigurationFingerprint();
    const service = new ScheduledJobsService(
      prisma,
      { get: jest.fn().mockReturnValue('preview') } as unknown as ConfigService,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {
        f7ConfigurationFingerprint: jest.fn(() => fingerprint),
        rebuildTenant,
      } as never,
    );

    const result = await service.run('F7', `preview:F7:${randomUUID()}`);
    const work = await prisma.reportMaterializationWork.findUniqueOrThrow({
      where: { tenantId: tenant.id },
    });

    expect(result.status).toBe('COMPLETED');
    expect(rebuildTenant).toHaveBeenCalledTimes(1);
    expect(work.leaseToken).toBeNull();
    expect(work.leaseExpiresAt).toBeNull();
    expect(work.materializedGeneration).toBe(work.sourceGeneration);
    expect(work.configurationFingerprint).toBe(fingerprint);
  });
});

function createF7ReportMaterializer(
  prisma: PrismaService = {} as PrismaService,
): ReportMaterializerService {
  const config = {
    get: (key: string) =>
      key === 'SHOPCITY_TIMEZONE' ? 'Africa/Lagos' : undefined,
  } as unknown as ConfigService;
  return new ReportMaterializerService(prisma, config);
}

function createF7MaterializerDouble(
  reportMaterializer: ReportMaterializerService,
  beforeRebuild?: () => Promise<void>,
) {
  return {
    f7ConfigurationFingerprint: jest.fn(() =>
      reportMaterializer.f7ConfigurationFingerprint(),
    ),
    rebuildTenant: jest.fn(
      async (
        ...args: Parameters<ReportMaterializerService['rebuildTenant']>
      ) => {
        await beforeRebuild?.();
        await reportMaterializer.rebuildTenant(...args);
      },
    ),
  };
}
