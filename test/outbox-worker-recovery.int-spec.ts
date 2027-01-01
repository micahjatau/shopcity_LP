import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { Prisma, UserRole } from '@prisma/client';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { AuditService } from '../src/modules/audit/audit.service';
import { LoyaltyService } from '../src/modules/loyalty/loyalty.service';
import type { AuthContext } from '../src/common/auth/session.types';
import { PrismaService } from '../src/database/prisma.service';
import { createAttestedDeviceData } from './support/device-attestation';
import { createRedisTestEnvironment } from './support/redis-testcontainer';
import {
  loadWorkerConfig,
  OutboxWorkerRuntime,
  type WorkerConfig,
} from '../src/jobs/outbox-worker.runtime';
import {
  AfricaTalkingSmsProvider,
  ArkeselSmsProvider,
  DeterministicSmsProvider,
  EbulkSmsProvider,
  ScriptedSmsProvider,
} from '../src/jobs/sms.provider';
import { ReportMaterializerService } from '../src/modules/reports/report-materializer.service';
import { FraudRulesService } from '../src/modules/fraud/fraud-rules.service';
import { FraudService } from '../src/modules/fraud/fraud.service';
import { OutboxProcessingService } from '../src/modules/outbox-processing/outbox-processing.service';
import { expireOverdueApprovals } from '../src/jobs/approval-expiry.worker';
import { ScheduledJobsService } from '../src/modules/scheduled-jobs/scheduled-jobs.service';

describe('outbox worker recovery (int)', () => {
  let pgContainer: Awaited<ReturnType<PostgreSqlContainer['start']>>;
  let prisma: PrismaService;
  let loyaltyService: LoyaltyService;
  let auditService: AuditService;
  let fraudProcessor: FraudService;

  beforeAll(async () => {
    pgContainer = await new PostgreSqlContainer('postgres:16-alpine')
      .withResourcesQuota({ memory: 0.75, cpu: 1 })
      .start();
    const databaseUrl = pgContainer.getConnectionUri();

    process.env.DATABASE_URL = databaseUrl;
    process.env.REDIS_URL = 'redis://127.0.0.1:6379';

    execSync('npx prisma migrate deploy', {
      stdio: 'inherit',
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
      },
    });

    prisma = new PrismaService();
    await prisma.$connect();

    auditService = new AuditService(prisma);
    const configService = {
      get: (key: string) => {
        const values: Record<string, number> = {
          DEFAULT_EARN_RATE_BPS: 200,
          PURCHASE_FLAG_THRESHOLD_KOBO: 10_000_000,
          PURCHASE_APPROVAL_THRESHOLD_KOBO: 20_000_000,
          PURCHASE_AMOUNT_CEILING_KOBO: 100_000_000,
        };

        return values[key];
      },
    } as never;

    loyaltyService = new LoyaltyService(prisma, auditService, configService);
    fraudProcessor = new FraudService(
      prisma,
      new FraudRulesService(configService),
      auditService,
    );
  }, 120000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await pgContainer?.stop();
  }, 120000);

  it('executes fraud.evaluate through the worker processor and persists completion', async () => {
    const tenant = await prisma.tenant.create({
      data: { name: `worker-fraud-${randomUUID()}` },
    });
    const event = await prisma.outboxEvent.create({
      data: {
        id: randomUUID(),
        tenantId: tenant.id,
        aggregateType: 'auth-user',
        aggregateId: randomUUID(),
        eventType: 'fraud.evaluate',
        payload: {},
      },
    });
    const fraudService = new FraudService(
      prisma,
      new FraudRulesService(new ConfigService()),
      auditService,
    );
    const processOutboxEvent = jest.spyOn(fraudService, 'processOutboxEvent');
    const runtime = new OutboxWorkerRuntime(
      prisma,
      {
        redisUrl: 'redis://127.0.0.1:1',
        publishBatchSize: 10,
        publishIntervalMs: 1_000,
        deliveryReportPollIntervalMs: 1_000,
        deliveryReportPollBatchSize: 5,
        retryDelayMs: 30_000,
        recoveryThresholdMs: 60_000,
      },
      new DeterministicSmsProvider(),
      undefined,
      undefined,
      fraudService,
    );

    try {
      await runtime.processOutboxEvent({ id: event.id, tenantId: tenant.id });

      expect(processOutboxEvent).toHaveBeenCalledWith(tenant.id, event.id);
      await expect(
        prisma.outboxEvent.findUniqueOrThrow({
          where: { tenantId_id: { tenantId: tenant.id, id: event.id } },
        }),
      ).resolves.toMatchObject({
        status: 'COMPLETED',
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        publishedAt: expect.any(Date),
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        processedAt: expect.any(Date),
      });
    } finally {
      processOutboxEvent.mockRestore();
    }
  });

  it('keeps F0/F10 SQL and Nest eligibility UTC-invariant across session timezones and DST boundaries', async () => {
    const timezones = [
      'UTC',
      'Africa/Lagos',
      'Europe/Berlin',
      'Pacific/Auckland',
      'America/New_York',
    ];
    // These are the 2026 IANA spring-forward and fall-back transition instants.
    const referenceInstants = [
      new Date('2026-11-01T06:00:00.000Z'),
      new Date('2026-03-29T01:00:00.000Z'),
    ];
    const databaseUrl = pgContainer.getConnectionUri();
    const approvalIds: string[] = [];
    const outboxIds: string[] = [];
    const controlRows = await prisma.$queryRaw<
      Array<{
        smsEnabled: boolean;
        providerReady: boolean;
        smsNotBefore: Date | null;
        updatedAt: Date;
      }>
    >`
      SELECT sms_enabled AS "smsEnabled",
        provider_ready AS "providerReady",
        sms_not_before AS "smsNotBefore",
        updated_at AS "updatedAt"
      FROM shopcity_scheduler.sms_dispatch_control
      WHERE singleton = 1
    `;
    const smsControlBefore = controlRows[0];
    if (!smsControlBefore) {
      throw new Error('F10 SMS dispatch control row is required');
    }

    try {
      for (const asOf of referenceInstants) {
        for (const timezone of timezones) {
          await prisma.$executeRawUnsafe(
            `ALTER ROLE CURRENT_USER SET TimeZone TO '${timezone}'`,
          );
          const primary = await createTimezonePrisma(databaseUrl);
          const concurrent = await createTimezonePrisma(databaseUrl);
          try {
            const [session] = await primary.$queryRaw<
              Array<{ timezone: string }>
            >`
            SELECT current_setting('TimeZone') AS timezone
          `;
            expect(session.timezone).toBe(timezone);
            const [serialized] = await primary.$queryRaw<
              Array<{ parameter_type: string; utc_value: string }>
            >`
            SELECT pg_typeof(${asOf})::text AS parameter_type,
                   (${asOf}::timestamptz AT TIME ZONE 'UTC')::text AS utc_value
          `;
            expect(serialized.parameter_type).toBe('timestamp with time zone');
            expect(
              new Date(
                `${serialized.utc_value.replace(' ', 'T')}Z`,
              ).toISOString(),
            ).toBe(asOf.toISOString());

            const suffix = randomUUID().replace(/-/g, '');
            const fixture = await createEarnFixture(prisma, suffix);
            const overdueBacklog = await createPendingApproval(
              prisma,
              fixture,
              `${suffix}-backlog`,
              new Date(asOf.getTime() - 30 * 24 * 60 * 60 * 1000),
            );
            const overdueBefore = await createPendingApproval(
              prisma,
              fixture,
              `${suffix}-before`,
              new Date(asOf.getTime() - 1),
            );
            const overdueAtBoundary = await createPendingApproval(
              prisma,
              fixture,
              `${suffix}-exact`,
              asOf,
            );
            const validAfterBoundary = await createPendingApproval(
              prisma,
              fixture,
              `${suffix}-after`,
              new Date(asOf.getTime() + 1),
            );
            approvalIds.push(
              overdueBacklog.id,
              overdueBefore.id,
              overdueAtBoundary.id,
              validAfterBoundary.id,
            );

            const f0Before = await primary.$queryRaw<
              Array<{ eligible: boolean }>
            >`
            SELECT shopcity_scheduler.f0_has_eligible_work(${asOf}) AS eligible
          `;
            expect(f0Before[0].eligible).toBe(true);
            const [firstSweep, secondSweep] = await Promise.all([
              expireOverdueApprovals(
                primary,
                new AuditService(primary),
                100,
                asOf,
              ),
              expireOverdueApprovals(
                concurrent,
                new AuditService(concurrent),
                100,
                asOf,
              ),
            ]);
            expect(firstSweep + secondSweep).toBe(3);
            const approvalStates = await prisma.approval.findMany({
              where: {
                id: {
                  in: [
                    overdueBacklog.id,
                    overdueBefore.id,
                    overdueAtBoundary.id,
                    validAfterBoundary.id,
                  ],
                },
              },
              select: { id: true, status: true },
            });
            expect(approvalStates).toEqual(
              expect.arrayContaining([
                { id: overdueBacklog.id, status: 'EXPIRED' },
                { id: overdueBefore.id, status: 'EXPIRED' },
                { id: overdueAtBoundary.id, status: 'EXPIRED' },
                { id: validAfterBoundary.id, status: 'PENDING' },
              ]),
            );
            const f0After = await primary.$queryRaw<
              Array<{ eligible: boolean }>
            >`
            SELECT shopcity_scheduler.f0_has_eligible_work(${asOf}) AS eligible
          `;
            expect(f0After[0].eligible).toBe(false);

            const smsOnlyTenant = await prisma.tenant.create({
              data: { name: `f10-sms-only-${suffix}` },
            });
            const smsOnly = await createScheduledOutboxEvent(
              prisma,
              smsOnlyTenant.id,
              'sms.send',
              `${suffix}-sms-only`,
              {
                status: 'PENDING',
                createdAt: new Date(asOf.getTime() - 24 * 60 * 60 * 1000),
                nextAttemptAt: new Date(asOf.getTime() - 1),
              },
            );
            outboxIds.push(smsOnly.id);
            const f10SmsOnly = await primary.$queryRaw<
              Array<{ eligible: boolean }>
            >`
            SELECT shopcity_scheduler.f10_has_eligible_non_sms_work(${asOf}, 60000) AS eligible
          `;
            expect(f10SmsOnly[0].eligible).toBe(false);
            const disabledProcessor = createTimezoneOutboxProcessor(
              primary,
              asOf,
              'disabled',
            );
            expect(
              await disabledProcessor.processBatch('sms.send', asOf),
            ).toEqual({
              claimed: 0,
              completed: 0,
              retried: 0,
              deadLettered: 0,
            });
            const smsOnlyAfter = await prisma.outboxEvent.findUniqueOrThrow({
              where: {
                tenantId_id: { tenantId: smsOnlyTenant.id, id: smsOnly.id },
              },
            });
            expect(smsOnlyAfter).toMatchObject({
              status: 'PENDING',
              attempts: 0,
            });
            expect(smsOnlyAfter.nextAttemptAt).toEqual(smsOnly.nextAttemptAt);
            expect(smsOnlyAfter.updatedAt).toEqual(smsOnly.updatedAt);

            const mixedTenant = await prisma.tenant.create({
              data: { name: `f10-mixed-${suffix}` },
            });
            const staleCutoff = new Date(asOf.getTime() - 60_000);
            const fraudDue = await Promise.all([
              createScheduledOutboxEvent(
                prisma,
                mixedTenant.id,
                'fraud.evaluate',
                `${suffix}-fraud-backlog`,
                {
                  status: 'PENDING',
                  nextAttemptAt: new Date(asOf.getTime() - 24 * 60 * 60 * 1000),
                },
              ),
              createScheduledOutboxEvent(
                prisma,
                mixedTenant.id,
                'fraud.evaluate',
                `${suffix}-fraud-before`,
                {
                  status: 'PENDING',
                  nextAttemptAt: new Date(asOf.getTime() - 1),
                },
              ),
              createScheduledOutboxEvent(
                prisma,
                mixedTenant.id,
                'fraud.evaluate',
                `${suffix}-fraud-exact`,
                {
                  status: 'FAILED',
                  nextAttemptAt: asOf,
                },
              ),
              createScheduledOutboxEvent(
                prisma,
                mixedTenant.id,
                'fraud.evaluate',
                `${suffix}-fraud-queued`,
                {
                  status: 'QUEUED',
                  updatedAt: staleCutoff,
                },
              ),
              createScheduledOutboxEvent(
                prisma,
                mixedTenant.id,
                'fraud.evaluate',
                `${suffix}-fraud-published`,
                {
                  status: 'PUBLISHED',
                  publishedAt: staleCutoff,
                  updatedAt: new Date(staleCutoff.getTime() + 1),
                },
              ),
              createScheduledOutboxEvent(
                prisma,
                mixedTenant.id,
                'fraud.evaluate',
                `${suffix}-fraud-published-fallback`,
                {
                  status: 'PUBLISHED',
                  publishedAt: null,
                  updatedAt: staleCutoff,
                },
              ),
            ]);
            const exhaustedFraud = await createScheduledOutboxEvent(
              prisma,
              mixedTenant.id,
              'fraud.evaluate',
              `${suffix}-fraud-exhausted`,
              { status: 'FAILED', attempts: 5, nextAttemptAt: asOf },
            );
            const fraudFuture = await Promise.all([
              createScheduledOutboxEvent(
                prisma,
                mixedTenant.id,
                'fraud.evaluate',
                `${suffix}-fraud-future-retry`,
                {
                  status: 'PENDING',
                  nextAttemptAt: new Date(asOf.getTime() + 1),
                },
              ),
              createScheduledOutboxEvent(
                prisma,
                mixedTenant.id,
                'fraud.evaluate',
                `${suffix}-fraud-future-queued`,
                {
                  status: 'QUEUED',
                  updatedAt: new Date(staleCutoff.getTime() + 1),
                },
              ),
              createScheduledOutboxEvent(
                prisma,
                mixedTenant.id,
                'fraud.evaluate',
                `${suffix}-fraud-future-published`,
                {
                  status: 'PUBLISHED',
                  publishedAt: new Date(staleCutoff.getTime() + 1),
                },
              ),
            ]);
            const reportDue = await createScheduledOutboxEvent(
              prisma,
              mixedTenant.id,
              'report.refresh',
              `${suffix}-report-due`,
              { status: 'FAILED', nextAttemptAt: asOf },
            );
            const mixedSms = await createScheduledOutboxEvent(
              prisma,
              mixedTenant.id,
              'sms.send',
              `${suffix}-mixed-sms`,
              {
                status: 'PENDING',
                createdAt: new Date(asOf.getTime() - 24 * 60 * 60 * 1000),
                nextAttemptAt: new Date(asOf.getTime() - 1),
              },
            );
            outboxIds.push(
              ...fraudDue.map(({ id }) => id),
              ...fraudFuture.map(({ id }) => id),
              exhaustedFraud.id,
              reportDue.id,
              mixedSms.id,
            );

            const f10Before = await primary.$queryRaw<
              Array<{ eligible: boolean }>
            >`
            SELECT shopcity_scheduler.f10_has_eligible_non_sms_work(${asOf}, 60000) AS eligible
          `;
            expect(f10Before[0].eligible).toBe(true);
            const processorA = createTimezoneOutboxProcessor(
              primary,
              asOf,
              'disabled',
            );
            const processorB = createTimezoneOutboxProcessor(
              concurrent,
              asOf,
              'disabled',
            );
            const [fraudA, fraudB] = await Promise.all([
              processorA.processBatch('fraud.evaluate', asOf),
              processorB.processBatch('fraud.evaluate', asOf),
            ]);
            expect(fraudA.claimed + fraudB.claimed).toBe(fraudDue.length + 1);
            const [reportA, reportB] = await Promise.all([
              processorA.processBatch('report.refresh', asOf),
              processorB.processBatch('report.refresh', asOf),
            ]);
            expect(reportA.claimed + reportB.claimed).toBe(1);
            expect(
              await processorA.processBatch('sms.send', asOf),
            ).toMatchObject({ claimed: 0, completed: 0 });
            const nonSmsAfter = await prisma.outboxEvent.findMany({
              where: {
                id: { in: [...fraudDue, reportDue].map(({ id }) => id) },
              },
              select: { id: true, status: true, processedAt: true },
            });
            expect(nonSmsAfter).toHaveLength(fraudDue.length + 1);
            expect(
              nonSmsAfter.every(
                ({ status, processedAt }) =>
                  status === 'COMPLETED' && processedAt !== null,
              ),
            ).toBe(true);
            const exhaustedAfter = await prisma.outboxEvent.findUniqueOrThrow({
              where: {
                tenantId_id: {
                  tenantId: mixedTenant.id,
                  id: exhaustedFraud.id,
                },
              },
            });
            expect(exhaustedAfter).toMatchObject({
              status: 'FAILED',
              attempts: 5,
              failureCategory: 'retry-budget-exhausted',
            });
            expect(exhaustedAfter.deadLetteredAt?.toISOString()).toBe(
              asOf.toISOString(),
            );
            expect(exhaustedAfter.updatedAt.toISOString()).toBe(
              asOf.toISOString(),
            );
            const smsMixedAfter = await prisma.outboxEvent.findUniqueOrThrow({
              where: {
                tenantId_id: { tenantId: mixedTenant.id, id: mixedSms.id },
              },
            });
            expect(smsMixedAfter).toMatchObject({
              status: 'PENDING',
              attempts: 0,
            });
            const f10After = await primary.$queryRaw<
              Array<{ eligible: boolean }>
            >`
            SELECT shopcity_scheduler.f10_has_eligible_non_sms_work(${asOf}, 60000) AS eligible
          `;
            expect(f10After[0].eligible).toBe(false);
            // Cleanup happens only after proving the disabled lane leaves these synthetic SMS rows unchanged.
            await prisma.outboxEvent.updateMany({
              where: { id: { in: [smsOnly.id, mixedSms.id] } },
              data: { status: 'COMPLETED', processedAt: asOf },
            });

            const workerTenant = await prisma.tenant.create({
              data: { name: `worker-recovery-${suffix}` },
            });
            const workerStaleCutoff = new Date(asOf.getTime() - 60_000);
            const workerEligible = await Promise.all([
              createScheduledOutboxEvent(
                prisma,
                workerTenant.id,
                'fraud.evaluate',
                `${suffix}-worker-due`,
                {
                  status: 'PENDING',
                  nextAttemptAt: new Date(asOf.getTime() - 1),
                },
              ),
              createScheduledOutboxEvent(
                prisma,
                workerTenant.id,
                'report.refresh',
                `${suffix}-worker-queued`,
                { status: 'QUEUED', updatedAt: workerStaleCutoff },
              ),
              createScheduledOutboxEvent(
                prisma,
                workerTenant.id,
                'fraud.evaluate',
                `${suffix}-worker-published`,
                { status: 'PUBLISHED', publishedAt: workerStaleCutoff },
              ),
            ]);
            const workerFuture = await Promise.all([
              createScheduledOutboxEvent(
                prisma,
                workerTenant.id,
                'fraud.evaluate',
                `${suffix}-worker-future`,
                {
                  status: 'PENDING',
                  nextAttemptAt: new Date(asOf.getTime() + 1),
                },
              ),
              createScheduledOutboxEvent(
                prisma,
                workerTenant.id,
                'report.refresh',
                `${suffix}-worker-recent-queued`,
                {
                  status: 'QUEUED',
                  updatedAt: new Date(workerStaleCutoff.getTime() + 1),
                },
              ),
              createScheduledOutboxEvent(
                prisma,
                workerTenant.id,
                'fraud.evaluate',
                `${suffix}-worker-recent-published`,
                {
                  status: 'PUBLISHED',
                  publishedAt: new Date(workerStaleCutoff.getTime() + 1),
                },
              ),
            ]);
            outboxIds.push(
              ...workerEligible.map(({ id }) => id),
              ...workerFuture.map(({ id }) => id),
            );
            const queuedIds: string[] = [];
            const workerQueue = {
              getJob: () => null,
              add: (_name: string, payload: { id: string }) => {
                queuedIds.push(payload.id);
                return {};
              },
            };
            const workerConfig: WorkerConfig = {
              redisUrl: 'redis://127.0.0.1:1',
              publishBatchSize: 25,
              publishIntervalMs: 1_000,
              deliveryReportPollIntervalMs: 1_000,
              deliveryReportPollBatchSize: 5,
              retryDelayMs: 30_000,
              recoveryThresholdMs: 60_000,
            };
            const recoveryRuntime = new OutboxWorkerRuntime(
              primary,
              workerConfig,
              {} as never,
              undefined,
              undefined,
              { processOutboxEvent: () => undefined } as never,
            );
            const runtimeInternals = recoveryRuntime as unknown as {
              queue: unknown;
              recoverAndPublishOnce(now: Date): Promise<void>;
            };
            runtimeInternals.queue = workerQueue;
            await runtimeInternals.recoverAndPublishOnce(asOf);
            expect(queuedIds.sort()).toEqual(
              workerEligible.map(({ id }) => id).sort(),
            );
            const workerResults = await prisma.outboxEvent.findMany({
              where: {
                id: {
                  in: [...workerEligible, ...workerFuture].map(({ id }) => id),
                },
              },
              select: { id: true, status: true, publishedAt: true },
            });
            const workerResult = (id: string) =>
              workerResults.find((row) => row.id === id);
            for (const event of workerEligible) {
              expect(workerResult(event.id)?.status).toBe('PUBLISHED');
              expect(workerResult(event.id)?.publishedAt?.toISOString()).toBe(
                asOf.toISOString(),
              );
            }
            expect(workerResult(workerFuture[0].id)?.status).toBe('PENDING');
            expect(workerResult(workerFuture[1].id)?.status).toBe('QUEUED');
            expect(workerResult(workerFuture[2].id)?.status).toBe('PUBLISHED');
            expect(
              workerResult(workerFuture[2].id)?.publishedAt?.toISOString(),
            ).toBe(new Date(workerStaleCutoff.getTime() + 1).toISOString());

            // The handler is deliberately a no-op: this exercises the real cutoff query without a provider.
            const smsCutoff = new Date('2030-01-01T00:00:00.000Z');
            const smsNow = new Date(smsCutoff.getTime() + 60_000);
            const cutoffTenant = await prisma.tenant.create({
              data: { name: `sms-cutoff-${suffix}` },
            });
            const beforeCutoff = await createScheduledOutboxEvent(
              prisma,
              cutoffTenant.id,
              'sms.send',
              `${suffix}-sms-before-cutoff`,
              {
                status: 'PENDING',
                createdAt: new Date(smsCutoff.getTime() - 1),
                nextAttemptAt: new Date(smsNow.getTime() - 1),
              },
            );
            const exactlyAtCutoff = await createScheduledOutboxEvent(
              prisma,
              cutoffTenant.id,
              'sms.send',
              `${suffix}-sms-at-cutoff`,
              {
                status: 'PENDING',
                createdAt: smsCutoff,
                nextAttemptAt: new Date(smsNow.getTime() - 1),
              },
            );
            const afterCutoff = await createScheduledOutboxEvent(
              prisma,
              cutoffTenant.id,
              'sms.send',
              `${suffix}-sms-after-cutoff`,
              {
                status: 'PENDING',
                createdAt: new Date(smsCutoff.getTime() + 1),
                nextAttemptAt: new Date(smsNow.getTime() - 1),
              },
            );
            outboxIds.push(beforeCutoff.id, exactlyAtCutoff.id, afterCutoff.id);
            await prisma.$executeRaw`
              UPDATE shopcity_scheduler.sms_dispatch_control
              SET sms_enabled = true,
                  provider_ready = true,
                  sms_not_before = ${smsCutoff},
                  updated_at = statement_timestamp()
              WHERE singleton = 1
            `;
            const cutoffProcessor = createTimezoneOutboxProcessor(
              primary,
              smsNow,
              'deterministic',
              smsCutoff,
              false,
            );
            expect(
              (await cutoffProcessor.processBatch('sms.send', smsNow)).claimed,
            ).toBe(1);
            const claimedAtCutoff = await prisma.outboxEvent.findUniqueOrThrow({
              where: {
                tenantId_id: {
                  tenantId: cutoffTenant.id,
                  id: exactlyAtCutoff.id,
                },
              },
            });
            expect(claimedAtCutoff.status).toBe('QUEUED');
            expect(claimedAtCutoff.updatedAt.toISOString()).toBe(
              smsNow.toISOString(),
            );
            await prisma.outboxEvent.update({
              where: {
                tenantId_id: {
                  tenantId: cutoffTenant.id,
                  id: exactlyAtCutoff.id,
                },
              },
              data: { status: 'COMPLETED', processedAt: smsNow },
            });
            expect(
              (await cutoffProcessor.processBatch('sms.send', smsNow)).claimed,
            ).toBe(1);
            const cutoffStates = await prisma.outboxEvent.findMany({
              where: {
                id: {
                  in: [beforeCutoff.id, exactlyAtCutoff.id, afterCutoff.id],
                },
              },
              select: { id: true, status: true },
            });
            expect(cutoffStates).toEqual(
              expect.arrayContaining([
                { id: beforeCutoff.id, status: 'PENDING' },
                { id: exactlyAtCutoff.id, status: 'COMPLETED' },
                { id: afterCutoff.id, status: 'QUEUED' },
              ]),
            );
            await prisma.outboxEvent.update({
              where: {
                tenantId_id: { tenantId: cutoffTenant.id, id: afterCutoff.id },
              },
              data: { status: 'COMPLETED', processedAt: smsNow },
            });
          } finally {
            await Promise.all([
              primary.$disconnect(),
              concurrent.$disconnect(),
            ]);
          }
        }
      }
    } finally {
      if (approvalIds.length > 0) {
        await prisma.approval.updateMany({
          where: { id: { in: approvalIds } },
          data: {
            status: 'EXPIRED',
            decisionReason: 'timezone-test-cleanup',
            decidedAt: new Date('2030-01-01T00:00:00.000Z'),
            executedAt: null,
          },
        });
      }
      if (outboxIds.length > 0) {
        await prisma.outboxEvent.updateMany({
          where: { id: { in: outboxIds } },
          data: {
            status: 'COMPLETED',
            processedAt: new Date('2030-01-01T00:01:00.000Z'),
          },
        });
      }
      await prisma.$executeRaw`
        UPDATE shopcity_scheduler.sms_dispatch_control
        SET sms_enabled = ${smsControlBefore.smsEnabled},
            provider_ready = ${smsControlBefore.providerReady},
            sms_not_before = ${smsControlBefore.smsNotBefore},
            updated_at = ${smsControlBefore.updatedAt}
        WHERE singleton = 1
      `;
      await prisma.$executeRawUnsafe('ALTER ROLE CURRENT_USER RESET TimeZone');
    }
  }, 120000);

  it('uses the F10 non-SMS preflight for retry, exhausted, and stale states', async () => {
    const tenant = await prisma.tenant.create({
      data: { name: `f10-preflight-${randomUUID()}` },
    });
    const asOf = new Date('2026-11-27T12:00:00.000Z');
    const staleCutoff = new Date(asOf.getTime() - 60_000);
    const smsEvent = await prisma.outboxEvent.create({
      data: {
        tenantId: tenant.id,
        aggregateType: 'receipt',
        aggregateId: randomUUID(),
        eventType: 'sms.send',
        payload: {},
      },
    });
    const delayedEvent = await prisma.outboxEvent.create({
      data: {
        tenantId: tenant.id,
        aggregateType: 'fraud',
        aggregateId: randomUUID(),
        eventType: 'fraud.evaluate',
        payload: {},
        status: 'FAILED',
        nextAttemptAt: new Date(asOf.getTime() + 1),
      },
    });
    const sequenceName = `scheduler_f10_${randomUUID().replace(/-/g, '')}`;
    await prisma.$executeRawUnsafe(`CREATE SEQUENCE public."${sequenceName}"`);

    const eligible = async () => {
      const rows = await prisma.$queryRaw<Array<{ eligible: boolean }>>`
        SELECT shopcity_scheduler.f10_has_eligible_non_sms_work(
          ${asOf}, 60000
        ) AS eligible
      `;
      return rows[0]?.eligible ?? false;
    };
    const conditionalDispatch = async () => {
      const rows = await prisma.$queryRaw<
        Array<{ dispatch_id: bigint | null }>
      >`
        SELECT CASE
          WHEN shopcity_scheduler.f10_has_eligible_non_sms_work(${asOf}, 60000)
          THEN pg_catalog.nextval(${`public."${sequenceName}"`}::regclass)
          ELSE NULL
        END AS dispatch_id
      `;
      return rows[0]?.dispatch_id ?? null;
    };
    const markTerminal = (id: string) =>
      prisma.outboxEvent.update({
        where: { tenantId_id: { tenantId: tenant.id, id } },
        data: { status: 'COMPLETED', processedAt: asOf },
      });

    try {
      const smsBefore = await prisma.outboxEvent.findUniqueOrThrow({
        where: { tenantId_id: { tenantId: tenant.id, id: smsEvent.id } },
      });
      expect(await eligible()).toBe(false);
      expect(await conditionalDispatch()).toBeNull();
      expect(
        await prisma.outboxEvent.findUniqueOrThrow({
          where: { tenantId_id: { tenantId: tenant.id, id: delayedEvent.id } },
        }),
      ).toMatchObject({ status: 'FAILED', attempts: 0 });

      const dueRetry = await prisma.outboxEvent.create({
        data: {
          tenantId: tenant.id,
          aggregateType: 'fraud',
          aggregateId: randomUUID(),
          eventType: 'fraud.evaluate',
          payload: {},
          status: 'FAILED',
          attempts: 1,
          nextAttemptAt: asOf,
        },
      });
      expect(await eligible()).toBe(true);
      expect(await conditionalDispatch()).toBe(1n);
      await markTerminal(dueRetry.id);

      const exhausted = await prisma.outboxEvent.create({
        data: {
          tenantId: tenant.id,
          aggregateType: 'fraud',
          aggregateId: randomUUID(),
          eventType: 'fraud.evaluate',
          payload: {},
          status: 'FAILED',
          attempts: 5,
          nextAttemptAt: asOf,
        },
      });
      expect(await eligible()).toBe(true);
      await markTerminal(exhausted.id);

      const staleQueued = await prisma.outboxEvent.create({
        data: {
          tenantId: tenant.id,
          aggregateType: 'report',
          aggregateId: randomUUID(),
          eventType: 'report.refresh',
          payload: {},
          status: 'QUEUED',
        },
      });
      await prisma.$executeRaw`
        UPDATE "OutboxEvent" SET "updatedAt" = ${staleCutoff}
        WHERE "tenantId" = ${tenant.id} AND "id" = ${staleQueued.id}
      `;
      expect(await eligible()).toBe(true);
      await markTerminal(staleQueued.id);

      const stalePublished = await prisma.outboxEvent.create({
        data: {
          tenantId: tenant.id,
          aggregateType: 'report',
          aggregateId: randomUUID(),
          eventType: 'report.refresh',
          payload: {},
          status: 'PUBLISHED',
          publishedAt: staleCutoff,
        },
      });
      expect(await eligible()).toBe(true);
      await markTerminal(stalePublished.id);

      const updatedAtFallback = await prisma.outboxEvent.create({
        data: {
          tenantId: tenant.id,
          aggregateType: 'report',
          aggregateId: randomUUID(),
          eventType: 'report.refresh',
          payload: {},
          status: 'PUBLISHED',
          publishedAt: null,
        },
      });
      await prisma.$executeRaw`
        UPDATE "OutboxEvent" SET "updatedAt" = ${staleCutoff}
        WHERE "tenantId" = ${tenant.id} AND "id" = ${updatedAtFallback.id}
      `;
      expect(await eligible()).toBe(true);
      await markTerminal(updatedAtFallback.id);

      const recentQueued = await prisma.outboxEvent.create({
        data: {
          tenantId: tenant.id,
          aggregateType: 'report',
          aggregateId: randomUUID(),
          eventType: 'report.refresh',
          payload: {},
          status: 'QUEUED',
        },
      });
      await prisma.$executeRaw`
        UPDATE "OutboxEvent" SET "updatedAt" = ${new Date(staleCutoff.getTime() + 1)}
        WHERE "tenantId" = ${tenant.id} AND "id" = ${recentQueued.id}
      `;
      expect(await eligible()).toBe(false);

      const recentPublished = await prisma.outboxEvent.create({
        data: {
          tenantId: tenant.id,
          aggregateType: 'report',
          aggregateId: randomUUID(),
          eventType: 'report.refresh',
          payload: {},
          status: 'PUBLISHED',
          publishedAt: new Date(staleCutoff.getTime() + 1),
        },
      });
      await prisma.$executeRaw`
        UPDATE "OutboxEvent" SET "updatedAt" = ${staleCutoff}
        WHERE "tenantId" = ${tenant.id} AND "id" = ${recentPublished.id}
      `;
      expect(await eligible()).toBe(false);
      await expect(
        prisma.$queryRaw`
          SELECT shopcity_scheduler.f10_has_eligible_non_sms_work(${asOf}, 0)
        `,
      ).rejects.toThrow('at least 1000 milliseconds');
      expect(
        await prisma.outboxEvent.findUniqueOrThrow({
          where: { tenantId_id: { tenantId: tenant.id, id: smsEvent.id } },
        }),
      ).toEqual(smsBefore);
    } finally {
      await prisma.$executeRawUnsafe(
        `DROP SEQUENCE IF EXISTS public."${sequenceName}"`,
      );
      // Isolate disposable synthetic work from later tests that use default timestamps.
      await prisma.outboxEvent.updateMany({
        where: {
          tenantId: tenant.id,
          eventType: { in: ['fraud.evaluate', 'report.refresh'] },
          processedAt: null,
          deadLetteredAt: null,
        },
        data: { status: 'COMPLETED', processedAt: asOf, nextAttemptAt: null },
      });
      await prisma.outboxEvent.delete({
        where: { tenantId_id: { tenantId: tenant.id, id: smsEvent.id } },
      });
    }
  }, 120000);

  it('uses the F0 expiry boundary as an advisory gate without mutating approval or audit state', async () => {
    const fixture = await createEarnFixture(
      prisma,
      `f0-preflight-${randomUUID()}`,
    );
    const approval = await createPendingApproval(
      prisma,
      fixture,
      `f0-preflight-${randomUUID()}`,
      new Date(Date.now() + 60_000),
    );
    const approvalBefore = approval;
    const auditCountBefore = await prisma.auditLog.count({
      where: { tenantId: fixture.tenant.id },
    });
    const justBeforeExpiry = new Date(approval.expiresAt.getTime() - 1);
    const sequenceName = `scheduler_f0_${randomUUID().replace(/-/g, '')}`;
    await prisma.$executeRawUnsafe(`CREATE SEQUENCE public."${sequenceName}"`);

    try {
      const beforeExpiry = await prisma.$queryRaw<
        Array<{ eligible: boolean; dispatch_id: bigint | null }>
      >`
        SELECT
          shopcity_scheduler.f0_has_eligible_work(${justBeforeExpiry}) AS eligible,
          CASE
            WHEN shopcity_scheduler.f0_has_eligible_work(${justBeforeExpiry})
            THEN pg_catalog.nextval(${`public."${sequenceName}"`}::regclass)
            ELSE NULL
          END AS dispatch_id
      `;
      expect(beforeExpiry[0]).toEqual({ eligible: false, dispatch_id: null });

      const atExpiry = await prisma.$queryRaw<
        Array<{ eligible: boolean; dispatch_id: bigint | null }>
      >`
        SELECT
          shopcity_scheduler.f0_has_eligible_work(${approval.expiresAt}) AS eligible,
          CASE
            WHEN shopcity_scheduler.f0_has_eligible_work(${approval.expiresAt})
            THEN pg_catalog.nextval(${`public."${sequenceName}"`}::regclass)
            ELSE NULL
          END AS dispatch_id
      `;
      expect(atExpiry[0]).toEqual({ eligible: true, dispatch_id: 1n });
      const afterExpiry = await prisma.$queryRaw<Array<{ eligible: boolean }>>`
        SELECT shopcity_scheduler.f0_has_eligible_work(
          ${new Date(approval.expiresAt.getTime() + 1)}
        ) AS eligible
      `;
      expect(afterExpiry[0]?.eligible).toBe(true);
    } finally {
      await prisma.$executeRawUnsafe(
        `DROP SEQUENCE IF EXISTS public."${sequenceName}"`,
      );
    }

    expect(
      await prisma.approval.findUniqueOrThrow({ where: { id: approval.id } }),
    ).toEqual(approvalBefore);
    expect(
      await prisma.auditLog.count({ where: { tenantId: fixture.tenant.id } }),
    ).toBe(auditCountBefore);
    // Keep the synthetic pending row outside later default-time F0 sweeps.
    await prisma.approval.update({
      where: { id: approval.id },
      data: { expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) },
    });
  }, 120000);

  it('F0 catches up overdue approvals after a missed invocation and serializes overlapping sweeps', async () => {
    const fixture = await createEarnFixture(
      prisma,
      `f0-catchup-${randomUUID()}`,
    );
    const overdueAt = new Date(Date.now() - 60_000);
    const missedApprovals = await Promise.all(
      Array.from({ length: 2 }, (_, index) =>
        createPendingApproval(
          prisma,
          fixture,
          `f0-catchup-${index}-${randomUUID()}`,
          overdueAt,
        ),
      ),
    );
    const scheduler = new ScheduledJobsService(
      prisma,
      {
        get: (key: string) =>
          key === 'SCHEDULER_ENVIRONMENT' ? 'preview' : undefined,
      } as never,
      auditService,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const catchupRun = await scheduler.run(
      'F0',
      `preview:F0:missed:${randomUUID()}`,
    );
    expect(catchupRun.status).toBe('COMPLETED');
    expect(catchupRun.result).toMatchObject({
      flow: 'F0',
      counters: { expired: 2 },
    });
    await expect(
      prisma.approval.findMany({
        where: { id: { in: missedApprovals.map(({ id }) => id) } },
        select: { status: true },
      }),
    ).resolves.toEqual([{ status: 'EXPIRED' }, { status: 'EXPIRED' }]);

    const concurrentFixture = await createEarnFixture(
      prisma,
      `f0-overlap-${randomUUID()}`,
    );
    const concurrentApprovals = await Promise.all(
      Array.from({ length: 2 }, (_, index) =>
        createPendingApproval(
          prisma,
          concurrentFixture,
          `f0-overlap-${index}-${randomUUID()}`,
          overdueAt,
        ),
      ),
    );
    const concurrentSweeps = await Promise.all([
      expireOverdueApprovals(prisma, auditService, 1),
      expireOverdueApprovals(prisma, auditService, 1),
    ]);
    expect(concurrentSweeps.reduce((total, count) => total + count, 0)).toBe(2);
    expect(
      await prisma.approval.count({
        where: {
          id: { in: concurrentApprovals.map(({ id }) => id) },
          status: 'EXPIRED',
        },
      }),
    ).toBe(2);
    expect(
      await prisma.auditLog.count({
        where: {
          tenantId: concurrentFixture.tenant.id,
          action: 'approval.expire',
        },
      }),
    ).toBe(2);
  }, 120000);

  it('skips SMS claims in disabled F10 while processing fraud and report work', async () => {
    const fixture = await createEarnFixture(
      prisma,
      `f10-disabled-${randomUUID()}`,
    );
    const tenant = fixture.tenant;
    const receipt = await createPendingReceipt(
      prisma,
      fixture,
      `f10-disabled-${randomUUID()}`,
    );
    const smsOutbox = await prisma.outboxEvent.create({
      data: {
        tenantId: tenant.id,
        aggregateType: 'receipt',
        aggregateId: receipt.id,
        eventType: 'sms.send',
        payload: {},
      },
    });
    await prisma.smsMessage.create({
      data: {
        tenantId: tenant.id,
        receiptId: receipt.id,
        outboxEventId: smsOutbox.id,
        cardId: fixture.card.id,
        phoneE164: '+2348000000000',
        template: 'test-only',
        payload: { synthetic: true },
      },
    });
    const fraudEvent = await prisma.outboxEvent.create({
      data: {
        tenantId: tenant.id,
        aggregateType: 'fraud',
        aggregateId: randomUUID(),
        eventType: 'fraud.evaluate',
        payload: {},
      },
    });
    const reportEvent = await prisma.outboxEvent.create({
      data: {
        tenantId: tenant.id,
        aggregateType: 'report',
        aggregateId: randomUUID(),
        eventType: 'report.refresh',
        payload: {},
      },
    });
    const smsOutboxBefore = await prisma.outboxEvent.findUniqueOrThrow({
      where: { tenantId_id: { tenantId: tenant.id, id: smsOutbox.id } },
    });
    const smsMessageBefore = await prisma.smsMessage.findUniqueOrThrow({
      where: {
        tenantId_outboxEventId: {
          tenantId: tenant.id,
          outboxEventId: smsOutbox.id,
        },
      },
    });
    const completeEvent = (id: string) =>
      prisma.outboxEvent.update({
        where: { tenantId_id: { tenantId: tenant.id, id } },
        data: { status: 'COMPLETED', processedAt: new Date() },
      });
    const processFraud = jest.fn((_tenantId: string, id: string) =>
      completeEvent(id),
    );
    const processReport = jest.fn((event: { id: string }) =>
      completeEvent(event.id),
    );
    const disabledConfig = {
      get: (key: string, fallback?: number) =>
        key === 'SMS_PROVIDER_MODE' ? 'disabled' : fallback,
    } as never;
    const processor = new OutboxProcessingService(
      prisma,
      disabledConfig,
      { processOutboxEvent: processFraud } as never,
      { processOutboxEvent: processReport } as never,
    );

    await expect(processor.processAllBatches()).resolves.toEqual({
      claimed: 2,
      completed: 2,
      retried: 0,
      deadLettered: 0,
    });
    expect(processFraud).toHaveBeenCalledWith(tenant.id, fraudEvent.id);
    expect(processReport).toHaveBeenCalledWith(
      expect.objectContaining({
        id: reportEvent.id,
        tenantId: tenant.id,
      }),
    );
    await expect(
      prisma.outboxEvent.findUniqueOrThrow({
        where: { tenantId_id: { tenantId: tenant.id, id: fraudEvent.id } },
      }),
    ).resolves.toMatchObject({ status: 'COMPLETED', attempts: 1 });
    await expect(
      prisma.outboxEvent.findUniqueOrThrow({
        where: { tenantId_id: { tenantId: tenant.id, id: reportEvent.id } },
      }),
    ).resolves.toMatchObject({ status: 'COMPLETED', attempts: 1 });
    await expect(
      prisma.outboxEvent.findUniqueOrThrow({
        where: { tenantId_id: { tenantId: tenant.id, id: smsOutbox.id } },
      }),
    ).resolves.toEqual(smsOutboxBefore);
    await expect(
      prisma.smsMessage.findUniqueOrThrow({
        where: {
          tenantId_outboxEventId: {
            tenantId: tenant.id,
            outboxEventId: smsOutbox.id,
          },
        },
      }),
    ).resolves.toEqual(smsMessageBefore);
    // Remove only this synthetic Testcontainers fixture after proving it was untouched.
    await prisma.smsMessage.delete({
      where: {
        tenantId_outboxEventId: {
          tenantId: tenant.id,
          outboxEventId: smsOutbox.id,
        },
      },
    });
    await prisma.outboxEvent.delete({
      where: { tenantId_id: { tenantId: tenant.id, id: smsOutbox.id } },
    });
  }, 120000);

  it('claims fraud events once under overlapping schedules without touching SMS', async () => {
    const fixture = await createEarnFixture(prisma, `cron-${randomUUID()}`);
    const fraudEvent = await prisma.outboxEvent.create({
      data: {
        tenantId: fixture.tenant.id,
        aggregateType: 'auth-user',
        aggregateId: randomUUID(),
        eventType: 'fraud.evaluate',
        payload: {},
      },
    });
    const smsEvent = await prisma.outboxEvent.create({
      data: {
        tenantId: fixture.tenant.id,
        aggregateType: 'receipt',
        aggregateId: randomUUID(),
        eventType: 'sms.send',
        payload: {},
      },
    });
    const config = {
      get: (_key: string, fallback?: number) => fallback ?? 1,
    } as never;
    const fraudService = new FraudService(
      prisma,
      new FraudRulesService(config),
      auditService,
    );
    const processor = new OutboxProcessingService(prisma, config, fraudService);

    const results = await Promise.all([
      processor.processBatch(),
      processor.processBatch(),
    ]);

    expect(results.reduce((total, result) => total + result.claimed, 0)).toBe(
      1,
    );
    expect(results.reduce((total, result) => total + result.completed, 0)).toBe(
      1,
    );
    await expect(
      prisma.outboxEvent.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenant.id, id: fraudEvent.id },
        },
      }),
    ).resolves.toMatchObject({ status: 'COMPLETED' });
    await expect(
      prisma.outboxEvent.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenant.id, id: smsEvent.id },
        },
      }),
    ).resolves.toMatchObject({ status: 'PENDING' });
  }, 120000);

  it('keeps multi-tenant fraud outbox dispatch scoped to each tenant', async () => {
    const tenantA = await prisma.tenant.create({
      data: { name: `tenant-isolation-a-${randomUUID()}` },
    });
    const tenantB = await prisma.tenant.create({
      data: { name: `tenant-isolation-b-${randomUUID()}` },
    });
    const aggregateId = randomUUID();
    const [eventA, eventB] = await Promise.all([
      prisma.outboxEvent.create({
        data: {
          tenantId: tenantA.id,
          aggregateType: 'tenant-isolation',
          aggregateId,
          eventType: 'fraud.evaluate',
          payload: {},
        },
      }),
      prisma.outboxEvent.create({
        data: {
          tenantId: tenantB.id,
          aggregateType: 'tenant-isolation',
          aggregateId,
          eventType: 'fraud.evaluate',
          payload: {},
        },
      }),
    ]);
    const processedPairs: string[] = [];
    const processOutboxEvent = jest.fn(
      (tenantId: string, eventId: string): void => {
        processedPairs.push(`${tenantId}:${eventId}`);
      },
    );
    const processor = new OutboxProcessingService(
      prisma,
      { get: (_key: string, fallback?: number) => fallback ?? 10 } as never,
      { processOutboxEvent } as never,
    );

    await expect(
      processor.processBatch('fraud.evaluate'),
    ).resolves.toMatchObject({
      claimed: 2,
      completed: 2,
      retried: 0,
      deadLettered: 0,
    });
    expect(processedPairs.sort()).toEqual(
      [`${tenantA.id}:${eventA.id}`, `${tenantB.id}:${eventB.id}`].sort(),
    );
    const persisted = await prisma.outboxEvent.findMany({
      where: { id: { in: [eventA.id, eventB.id] } },
      select: { tenantId: true, id: true, status: true, attempts: true },
    });
    expect(persisted).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tenantId: tenantA.id,
          id: eventA.id,
          status: 'QUEUED',
          attempts: 1,
        }),
        expect.objectContaining({
          tenantId: tenantB.id,
          id: eventB.id,
          status: 'QUEUED',
          attempts: 1,
        }),
      ]),
    );
  }, 120000);

  it('dead-letters a tenant-scoped outbox event at the retry limit', async () => {
    const tenant = await prisma.tenant.create({
      data: { name: `retry-budget-${randomUUID()}` },
    });
    const event = await prisma.outboxEvent.create({
      data: {
        tenantId: tenant.id,
        aggregateType: 'retry-budget',
        aggregateId: randomUUID(),
        eventType: 'fraud.evaluate',
        payload: {},
        status: 'FAILED',
        attempts: 4,
        nextAttemptAt: new Date(Date.now() - 1_000),
      },
    });
    const processOutboxEvent = jest
      .fn()
      .mockRejectedValue(new Error('synthetic retry failure'));
    const processor = new OutboxProcessingService(
      prisma,
      { get: (_key: string, fallback?: number) => fallback ?? 10 } as never,
      { processOutboxEvent } as never,
    );

    await expect(
      processor.processBatch('fraud.evaluate'),
    ).resolves.toMatchObject({
      claimed: 1,
      completed: 0,
      retried: 0,
      deadLettered: 1,
    });
    expect(processOutboxEvent).toHaveBeenCalledWith(tenant.id, event.id);
    const persisted = await prisma.outboxEvent.findUniqueOrThrow({
      where: { tenantId_id: { tenantId: tenant.id, id: event.id } },
    });
    expect(persisted).toMatchObject({
      status: 'FAILED',
      attempts: 5,
      failureCategory: 'retry-budget-exhausted',
      nextAttemptAt: null,
    });
    expect(persisted.deadLetteredAt).toBeInstanceOf(Date);
  }, 120000);

  it('keeps Redis empty until the worker publishes committed outbox rows', async () => {
    const redisEnv = await createRedisTestEnvironment();

    try {
      const fixture = await createEarnFixture(prisma, 'receipt-worker-1');
      const response = await loyaltyService.earn(
        fixture.tenant.id,
        fixture.actor,
        'worker-earn-key-1',
        {
          posReceiptNumber: fixture.posReceiptNumber,
          cardSerialNumber: fixture.card.barcodeValue,
          purchaseAmountKobo: 1_000_000,
          occurredAt: recentOccurredAt(),
        },
      );

      expect(response.smsStatus).toBe('QUEUED');

      const outboxEvent = await prisma.outboxEvent.findFirst({
        where: {
          tenantId: fixture.tenant.id,
          aggregateId: response.receiptId,
          eventType: 'sms.send',
        },
        orderBy: { createdAt: 'desc' },
      });
      const smsMessage = await findSmsMessageByReceipt(
        prisma,
        fixture.tenant.id,
        response.receiptId,
      );

      expect(outboxEvent?.status).toBe('PENDING');
      expect(smsMessage?.status).toBe('QUEUED');
      expect(await redisEnv.getKeys('*')).toEqual([]);
    } finally {
      await redisEnv.close();
    }
  }, 120000);

  it('publishes pending outbox rows and delivers sms after worker recovery', async () => {
    const redisEnv = await createRedisTestEnvironment();
    const runtime = new OutboxWorkerRuntime(
      prisma,
      loadWorkerConfig({
        ...process.env,
        REDIS_URL: redisEnv.redisUrl,
      }),
      new DeterministicSmsProvider(),
      undefined,
      undefined,
      fraudProcessor,
    );

    try {
      await runtime.start();

      const fixture = await createEarnFixture(prisma, 'receipt-worker-2');
      const response = await loyaltyService.earn(
        fixture.tenant.id,
        fixture.actor,
        'worker-earn-key-2',
        {
          posReceiptNumber: fixture.posReceiptNumber,
          cardSerialNumber: fixture.card.barcodeValue,
          purchaseAmountKobo: 1_000_000,
          occurredAt: recentOccurredAt(),
        },
      );

      await waitFor(async () => {
        const smsMessage = await findSmsMessageByReceipt(
          prisma,
          fixture.tenant.id,
          response.receiptId,
        );

        const outboxEvent = await prisma.outboxEvent.findFirst({
          where: {
            tenantId: fixture.tenant.id,
            aggregateId: response.receiptId,
            eventType: 'sms.send',
          },
          orderBy: { createdAt: 'desc' },
        });

        return (
          smsMessage?.status === 'DELIVERED' &&
          outboxEvent?.status === 'COMPLETED'
        );
      });

      const smsMessage = await findSmsMessageByReceipt(
        prisma,
        fixture.tenant.id,
        response.receiptId,
      );

      const outboxEvent = await prisma.outboxEvent.findFirst({
        where: {
          tenantId: fixture.tenant.id,
          aggregateId: response.receiptId,
          eventType: 'sms.send',
        },
        orderBy: { createdAt: 'desc' },
      });

      expect(smsMessage?.status).toBe('DELIVERED');
      expect(smsMessage?.providerMessageId).toBeDefined();
      expect(outboxEvent?.status).toBe('COMPLETED');
    } finally {
      await runtime.stop();
      await redisEnv.close();
    }
  }, 120000);

  it('recovers and completes durable report refresh work', async () => {
    const redisEnv = await createRedisTestEnvironment();
    const reportMaterializer = new ReportMaterializerService(
      prisma,
      new ConfigService({ SHOPCITY_TIMEZONE: 'Africa/Lagos' }),
    );
    const runtime = new OutboxWorkerRuntime(
      prisma,
      loadWorkerConfig({
        ...process.env,
        REDIS_URL: redisEnv.redisUrl,
      }),
      new DeterministicSmsProvider(),
      undefined,
      reportMaterializer,
      fraudProcessor,
    );

    try {
      const { tenant, branch, outboxEvent } = await createReportRefreshFixture(
        prisma,
        'durable',
      );

      await runtime.start();

      await waitFor(async () => {
        const [event, materializationState] = await Promise.all([
          prisma.outboxEvent.findUnique({
            where: {
              tenantId_id: { tenantId: tenant.id, id: outboxEvent.id },
            },
          }),
          prisma.reportMaterializationState.findUnique({
            where: {
              tenantId_scope_scopeKey: {
                tenantId: tenant.id,
                scope: 'TENANT',
                scopeKey: tenant.id,
              },
            },
          }),
        ]);

        return Boolean(
          event?.status === 'COMPLETED' &&
          event.processedAt &&
          materializationState?.status === 'COMPLETED',
        );
      });

      await prisma.outboxEvent.update({
        where: { tenantId_id: { tenantId: tenant.id, id: outboxEvent.id } },
        data: {
          status: 'PUBLISHED',
          processedAt: null,
          publishedAt: new Date(Date.now() - 120_000),
          nextAttemptAt: null,
        },
      });

      await waitFor(async () => {
        const event = await prisma.outboxEvent.findUnique({
          where: { tenantId_id: { tenantId: tenant.id, id: outboxEvent.id } },
        });

        return Boolean(event?.status === 'COMPLETED' && event.processedAt);
      }, 20000);

      const states = await prisma.reportMaterializationState.findMany({
        where: { tenantId: tenant.id },
      });
      expect(states).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            scope: 'TENANT',
            scopeKey: tenant.id,
            status: 'COMPLETED',
          }),
          expect.objectContaining({
            scope: 'BRANCH',
            scopeKey: branch.id,
            status: 'COMPLETED',
          }),
        ]),
      );
    } finally {
      await runtime.stop();
      await redisEnv.close();
    }
  }, 120000);

  it('excludes completed report refresh events from recovery', async () => {
    const redisEnv = await createRedisTestEnvironment();
    const reportMaterializer = new ReportMaterializerService(
      prisma,
      new ConfigService({ SHOPCITY_TIMEZONE: 'Africa/Lagos' }),
    );
    const runtime = new OutboxWorkerRuntime(
      prisma,
      loadWorkerConfig({
        ...process.env,
        REDIS_URL: redisEnv.redisUrl,
      }),
      new DeterministicSmsProvider(),
      undefined,
      reportMaterializer,
      fraudProcessor,
    );

    try {
      const { tenant, outboxEvent } = await createReportRefreshFixture(
        prisma,
        'completed-exclusion',
        {
          status: 'COMPLETED',
          processedAt: new Date(Date.now() - 5_000),
          nextAttemptAt: null,
        },
      );

      await runtime.start();
      await new Promise((resolve) => setTimeout(resolve, 1_000));

      const [event, materializationStates] = await Promise.all([
        prisma.outboxEvent.findUnique({
          where: { tenantId_id: { tenantId: tenant.id, id: outboxEvent.id } },
        }),
        prisma.reportMaterializationState.findMany({
          where: { tenantId: tenant.id },
        }),
      ]);

      expect(event).toMatchObject({
        status: 'COMPLETED',
        processedAt: outboxEvent.processedAt,
      });
      expect(materializationStates).toHaveLength(0);
    } finally {
      await runtime.stop();
      await redisEnv.close();
    }
  }, 120000);

  it('excludes dead-lettered report refresh events from recovery', async () => {
    const redisEnv = await createRedisTestEnvironment();
    const reportMaterializer = new ReportMaterializerService(
      prisma,
      new ConfigService({ SHOPCITY_TIMEZONE: 'Africa/Lagos' }),
    );
    const runtime = new OutboxWorkerRuntime(
      prisma,
      loadWorkerConfig({
        ...process.env,
        REDIS_URL: redisEnv.redisUrl,
      }),
      new DeterministicSmsProvider(),
      undefined,
      reportMaterializer,
      fraudProcessor,
    );

    try {
      const deadLetteredAt = new Date(Date.now() - 5_000);
      const { tenant, outboxEvent } = await createReportRefreshFixture(
        prisma,
        'dead-lettered-exclusion',
        {
          status: 'FAILED',
          deadLetteredAt,
          nextAttemptAt: null,
        },
      );

      await runtime.start();
      await new Promise((resolve) => setTimeout(resolve, 1_000));

      const [event, materializationStates] = await Promise.all([
        prisma.outboxEvent.findUnique({
          where: { tenantId_id: { tenantId: tenant.id, id: outboxEvent.id } },
        }),
        prisma.reportMaterializationState.findMany({
          where: { tenantId: tenant.id },
        }),
      ]);

      expect(event).toMatchObject({
        status: 'FAILED',
        deadLetteredAt,
      });
      expect(materializationStates).toHaveLength(0);
    } finally {
      await runtime.stop();
      await redisEnv.close();
    }
  }, 120000);

  it('recovers queued deliveries after a Redis outage and restart', async () => {
    const redisEnv = await createRedisTestEnvironment();
    let recoveryRuntime: OutboxWorkerRuntime | undefined;

    try {
      const fixture = await createEarnFixture(prisma, 'receipt-worker-redis');
      const response = await loyaltyService.earn(
        fixture.tenant.id,
        fixture.actor,
        'worker-earn-key-redis',
        {
          posReceiptNumber: fixture.posReceiptNumber,
          cardSerialNumber: fixture.card.barcodeValue,
          purchaseAmountKobo: 1_000_000,
          occurredAt: recentOccurredAt(),
        },
      );

      await waitFor(async () => {
        const smsMessage = await findSmsMessageByReceipt(
          prisma,
          fixture.tenant.id,
          response.receiptId,
        );

        const outboxEvent = await prisma.outboxEvent.findFirst({
          where: {
            tenantId: fixture.tenant.id,
            aggregateId: response.receiptId,
            eventType: 'sms.send',
          },
          orderBy: { createdAt: 'desc' },
        });

        return (
          smsMessage?.status === 'QUEUED' && outboxEvent?.status === 'PENDING'
        );
      });

      await redisEnv.restart();

      recoveryRuntime = new OutboxWorkerRuntime(
        prisma,
        loadWorkerConfig({
          ...process.env,
          REDIS_URL: redisEnv.redisUrl,
          OUTBOX_PUBLISH_INTERVAL_MS: '200',
          OUTBOX_RETRY_DELAY_MS: '1000',
        }),
        new DeterministicSmsProvider(),
        undefined,
        undefined,
        fraudProcessor,
      );
      await recoveryRuntime.start();

      await waitFor(async () => {
        const smsMessage = await findSmsMessageByReceipt(
          prisma,
          fixture.tenant.id,
          response.receiptId,
        );

        const outboxEvent = await prisma.outboxEvent.findFirst({
          where: {
            tenantId: fixture.tenant.id,
            aggregateId: response.receiptId,
            eventType: 'sms.send',
          },
          orderBy: { createdAt: 'desc' },
        });

        return (
          smsMessage?.status === 'DELIVERED' &&
          outboxEvent?.status === 'COMPLETED'
        );
      }, 20000);

      const [smsMessage, outboxEvent] = await Promise.all([
        findSmsMessageByReceipt(prisma, fixture.tenant.id, response.receiptId),
        prisma.outboxEvent.findFirst({
          where: {
            tenantId: fixture.tenant.id,
            aggregateId: response.receiptId,
            eventType: 'sms.send',
          },
          orderBy: { createdAt: 'desc' },
        }),
      ]);

      expect(smsMessage?.status).toBe('DELIVERED');
      expect(outboxEvent?.status).toBe('COMPLETED');
    } finally {
      await recoveryRuntime?.stop();
      await redisEnv.close();
    }
  }, 120000);

  it('backfills missing sms rows for published outbox events', async () => {
    const redisEnv = await createRedisTestEnvironment();
    const runtime = new OutboxWorkerRuntime(
      prisma,
      loadWorkerConfig({
        ...process.env,
        REDIS_URL: redisEnv.redisUrl,
      }),
      new DeterministicSmsProvider(),
      undefined,
      undefined,
      fraudProcessor,
    );

    try {
      const fixture = await createEarnFixture(prisma, 'receipt-worker-2b');
      const response = await loyaltyService.earn(
        fixture.tenant.id,
        fixture.actor,
        'worker-earn-key-2b',
        {
          posReceiptNumber: fixture.posReceiptNumber,
          cardSerialNumber: fixture.card.barcodeValue,
          purchaseAmountKobo: 1_000_000,
          occurredAt: recentOccurredAt(),
        },
      );

      await prisma.smsMessage.deleteMany({
        where: { tenantId: fixture.tenant.id, receiptId: response.receiptId },
      });

      await prisma.outboxEvent.updateMany({
        where: {
          tenantId: fixture.tenant.id,
          aggregateId: response.receiptId,
          eventType: 'sms.send',
        },
        data: {
          status: 'PUBLISHED',
          publishedAt: new Date(Date.now() - 5 * 60 * 1000),
          nextAttemptAt: null,
        },
      });

      await runtime.start();

      await waitFor(async () => {
        const smsMessage = await findSmsMessageByReceipt(
          prisma,
          fixture.tenant.id,
          response.receiptId,
        );

        return smsMessage?.status === 'DELIVERED';
      });

      const smsMessage = await findSmsMessageByReceipt(
        prisma,
        fixture.tenant.id,
        response.receiptId,
      );

      expect(smsMessage?.outboxEventId).toBeDefined();
      expect(smsMessage?.status).toBe('DELIVERED');
      expect(smsMessage?.providerMessageId).toBeDefined();
    } finally {
      await runtime.stop();
      await redisEnv.close();
    }
  }, 120000);

  it.each([
    {
      name: 'eBulkSMS',
      create: () =>
        new EbulkSmsProvider({
          url: 'https://ebulksms.example.test/send',
          username: 'synthetic-user',
          apiKey: 'synthetic-key',
          senderId: 'ShopCity',
          timeoutMs: 1_000,
        }),
    },
    {
      name: 'Arkesel',
      create: () =>
        new ArkeselSmsProvider({
          baseUrl: 'https://arkesel.example.test/api/v2',
          apiKey: 'synthetic-key',
          senderId: 'ShopCity',
          timeoutMs: 1_000,
          sandbox: true,
        }),
    },
    {
      name: "Africa's Talking",
      create: () =>
        new AfricaTalkingSmsProvider({
          endpoint: 'https://africastalking.example.test/messaging',
          username: 'synthetic-user',
          apiKey: 'synthetic-key',
          timeoutMs: 1_000,
        }),
    },
  ])(
    '$name durable CAS allows one concurrent provider invocation',
    async ({ create }) => {
      const fixture = await createEarnFixture(
        prisma,
        `receipt-worker-cas-${randomUUID().replace(/\D/g, '').slice(0, 6)}`,
      );
      const response = await loyaltyService.earn(
        fixture.tenant.id,
        fixture.actor,
        `worker-earn-cas-${randomUUID()}`,
        {
          posReceiptNumber: fixture.posReceiptNumber,
          cardSerialNumber: fixture.card.barcodeValue,
          purchaseAmountKobo: 1_000_000,
          occurredAt: recentOccurredAt(),
        },
      );
      const outboxEvent = await prisma.outboxEvent.findFirstOrThrow({
        where: {
          tenantId: fixture.tenant.id,
          aggregateId: response.receiptId,
          eventType: 'sms.send',
        },
      });
      const provider = create();
      const send = jest.fn().mockResolvedValue({
        status: 'SENT',
        providerMessageId: `synthetic-${randomUUID()}`,
      });
      provider.send = send;
      const config = {
        redisUrl: 'redis://127.0.0.1:1',
        publishBatchSize: 10,
        publishIntervalMs: 1_000,
        deliveryReportPollIntervalMs: 1_000,
        deliveryReportPollBatchSize: 5,
        retryDelayMs: 30_000,
        recoveryThresholdMs: 60_000,
      };
      const first = new OutboxWorkerRuntime(prisma, config, provider);
      const second = new OutboxWorkerRuntime(prisma, config, provider);

      await Promise.all([
        first.processOutboxEvent({
          id: outboxEvent.id,
          tenantId: fixture.tenant.id,
        }),
        second.processOutboxEvent({
          id: outboxEvent.id,
          tenantId: fixture.tenant.id,
        }),
      ]);

      const smsMessage = await findSmsMessageByReceipt(
        prisma,
        fixture.tenant.id,
        response.receiptId,
      );
      const persistedEvent = await prisma.outboxEvent.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenant.id, id: outboxEvent.id },
        },
      });
      expect(send).toHaveBeenCalledTimes(1);
      expect(smsMessage).toMatchObject({ status: 'SENT' });
      expect(persistedEvent.status).toBe('COMPLETED');
    },
    120000,
  );

  it('keeps multi-worker recovery to one sms delivery per outbox event', async () => {
    const redisEnv = await createRedisTestEnvironment();
    const runtimeA = new OutboxWorkerRuntime(
      prisma,
      loadWorkerConfig({
        ...process.env,
        REDIS_URL: redisEnv.redisUrl,
      }),
      new DeterministicSmsProvider(),
      undefined,
      undefined,
      fraudProcessor,
    );
    const runtimeB = new OutboxWorkerRuntime(
      prisma,
      loadWorkerConfig({
        ...process.env,
        REDIS_URL: redisEnv.redisUrl,
      }),
      new DeterministicSmsProvider(),
      undefined,
      undefined,
      fraudProcessor,
    );

    try {
      await Promise.all([runtimeA.start(), runtimeB.start()]);

      const fixture = await createEarnFixture(prisma, 'receipt-worker-2c');
      const response = await loyaltyService.earn(
        fixture.tenant.id,
        fixture.actor,
        'worker-earn-key-2c',
        {
          posReceiptNumber: fixture.posReceiptNumber,
          cardSerialNumber: fixture.card.barcodeValue,
          purchaseAmountKobo: 1_000_000,
          occurredAt: recentOccurredAt(),
        },
      );

      await waitFor(async () => {
        const smsMessage = await findSmsMessageByReceipt(
          prisma,
          fixture.tenant.id,
          response.receiptId,
        );

        return smsMessage?.status === 'DELIVERED';
      });

      const [smsCount, outboxCount] = await Promise.all([
        prisma.smsMessage.count({
          where: { tenantId: fixture.tenant.id, receiptId: response.receiptId },
        }),
        prisma.outboxEvent.count({
          where: {
            tenantId: fixture.tenant.id,
            aggregateId: response.receiptId,
            eventType: 'sms.send',
          },
        }),
      ]);

      expect([smsCount, outboxCount]).toEqual([1, 1]);
    } finally {
      await runtimeA.stop();
      await runtimeB.stop();
      await redisEnv.close();
    }
  }, 120000);

  it('records sms delivery failure when the provider rejects a message', async () => {
    const redisEnv = await createRedisTestEnvironment();
    const runtime = new OutboxWorkerRuntime(
      prisma,
      loadWorkerConfig({
        ...process.env,
        REDIS_URL: redisEnv.redisUrl,
      }),
      new ScriptedSmsProvider(() => ({
        status: 'FAILED',
        errorMessage: 'provider offline',
      })),
      undefined,
      undefined,
      fraudProcessor,
    );

    try {
      await runtime.start();

      const fixture = await createEarnFixture(prisma, 'receipt-worker-3');
      const response = await loyaltyService.earn(
        fixture.tenant.id,
        fixture.actor,
        'worker-earn-key-3',
        {
          posReceiptNumber: fixture.posReceiptNumber,
          cardSerialNumber: fixture.card.barcodeValue,
          purchaseAmountKobo: 1_000_000,
          occurredAt: recentOccurredAt(),
        },
      );

      await waitFor(async () => {
        const smsMessage = await findSmsMessageByReceipt(
          prisma,
          fixture.tenant.id,
          response.receiptId,
        );

        return smsMessage?.status === 'FAILED';
      });

      const smsMessage = await findSmsMessageByReceipt(
        prisma,
        fixture.tenant.id,
        response.receiptId,
      );

      expect(smsMessage?.status).toBe('FAILED');
      expect(smsMessage?.lastError).toBe(
        'SMS provider returned a retryable failure',
      );
    } finally {
      await runtime.stop();
      await redisEnv.close();
    }
  }, 120000);
});

async function findSmsMessageByReceipt(
  prismaService: PrismaService,
  tenantId: string,
  receiptId: string,
) {
  return prismaService.smsMessage.findFirst({
    where: { tenantId, receiptId },
    orderBy: { createdAt: 'desc' },
  });
}

async function createReportRefreshFixture(
  prismaService: PrismaService,
  suffix: string,
  eventOverrides: Partial<{
    status: 'PENDING' | 'FAILED' | 'PUBLISHED' | 'COMPLETED';
    processedAt: Date | null;
    publishedAt: Date | null;
    nextAttemptAt: Date | null;
    deadLetteredAt: Date | null;
  }> = {},
) {
  const tenant = await prismaService.tenant.create({
    data: {
      id: randomUUID(),
      name: `Report Refresh Tenant ${suffix}`,
      status: 'ACTIVE',
    },
  });

  const branch = await prismaService.branch.create({
    data: {
      id: randomUUID(),
      tenantId: tenant.id,
      name: `Report Refresh Branch ${suffix}`,
      timezone: 'Africa/Lagos',
      receiptWeekStartDay: 1,
      status: 'ACTIVE',
    },
  });

  const outboxEvent = await prismaService.outboxEvent.create({
    data: {
      tenantId: tenant.id,
      aggregateType: 'report',
      aggregateId: 'executive-summary',
      eventType: 'report.refresh',
      payload: {
        version: 1,
        report: 'executive-summary',
        branchId: null,
        timezone: 'Africa/Lagos',
      },
      status: eventOverrides.status ?? 'PENDING',
      processedAt: eventOverrides.processedAt,
      publishedAt: eventOverrides.publishedAt,
      nextAttemptAt:
        eventOverrides.nextAttemptAt ?? new Date(Date.now() - 1_000),
      deadLetteredAt: eventOverrides.deadLetteredAt ?? null,
    },
  });

  return { tenant, branch, outboxEvent };
}

async function createPendingApproval(
  prismaService: PrismaService,
  fixture: Awaited<ReturnType<typeof createEarnFixture>>,
  suffix: string,
  expiresAt: Date,
) {
  const receipt = await createPendingReceipt(prismaService, fixture, suffix);

  return prismaService.approval.create({
    data: {
      tenantId: fixture.tenant.id,
      receiptId: receipt.id,
      targetType: 'EARN',
      status: 'PENDING',
      requestedByTenantId: fixture.tenant.id,
      requestedBy: fixture.cashier.id,
      policyVersion: 'preflight-test-v1',
      expiresAt,
    },
  });
}

async function createPendingReceipt(
  prismaService: PrismaService,
  fixture: Awaited<ReturnType<typeof createEarnFixture>>,
  suffix: string,
) {
  const occurredAt = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
  const posReceiptNumber = `POS-${suffix}`;

  return prismaService.receipt.create({
    data: {
      tenantId: fixture.tenant.id,
      branchId: fixture.branch.id,
      customerId: fixture.customer.id,
      cardId: fixture.card.id,
      deviceId: fixture.device.id,
      posReceiptNumber,
      normalizedPosReceiptNumber: posReceiptNumber.toUpperCase(),
      receiptWeekStart: new Date('2026-11-23T00:00:00.000Z'),
      purchaseAmountKobo: 1_000_000n,
      occurredAt,
      capturedByTenantId: fixture.tenant.id,
      capturedBy: fixture.cashier.id,
      captureStatus: 'PENDING_APPROVAL',
      reviewStatus: 'PENDING',
    },
  });
}

async function createEarnFixture(prismaService: PrismaService, suffix: string) {
  const tenant = await prismaService.tenant.create({
    data: {
      id: randomUUID(),
      name: `Worker Tenant ${suffix}`,
      status: 'ACTIVE',
    },
  });

  const branch = await prismaService.branch.create({
    data: {
      id: randomUUID(),
      tenantId: tenant.id,
      name: `Branch ${suffix}`,
      timezone: 'Africa/Lagos',
      receiptWeekStartDay: 1,
      status: 'ACTIVE',
    },
  });

  const cashier = await prismaService.user.create({
    data: {
      id: randomUUID(),
      tenantId: tenant.id,
      branchId: branch.id,
      username: `cashier.${suffix}@worker.local`,
      role: UserRole.CASHIER,
      status: 'ACTIVE',
    },
  });

  const device = await prismaService.device.create({
    data: createAttestedDeviceData({
      id: randomUUID(),
      tenantId: tenant.id,
      branchId: branch.id,
      name: `Device ${suffix}`,
      fingerprintHash: `fingerprint-${suffix}`,
      status: 'ACTIVE',
    }),
  });

  const customer = await prismaService.customer.create({
    data: {
      id: randomUUID(),
      tenantId: tenant.id,
      branchId: branch.id,
      fullName: `Customer ${suffix}`,
      phoneE164: `+23480123${suffix.replace(/\D/g, '').padStart(6, '0') || '000001'}`,
      isStaff: false,
      status: 'ACTIVE',
      registeredByTenantId: tenant.id,
      registeredBy: cashier.id,
    },
  });

  const card = await prismaService.card.create({
    data: {
      id: randomUUID(),
      tenantId: tenant.id,
      customerId: customer.id,
      barcodeValue: `CARD-${suffix}`,
      status: 'ACTIVE',
      issuedByTenantId: tenant.id,
      issuedBy: cashier.id,
    },
  });

  return {
    tenant,
    branch,
    cashier,
    device,
    customer,
    card,
    posReceiptNumber: `POS-${suffix}`,
    actor: makeContext(cashier.id, tenant.id, branch.id, device.id),
  };
}

function makeContext(
  userId: string,
  tenantId: string,
  branchId: string,
  deviceId: string,
): AuthContext {
  const now = new Date();

  return {
    session: {
      id: randomUUID(),
      userId,
      deviceId,
      sessionTokenHash: 'session-token-hash',
      csrfTokenHash: 'csrf-token-hash',
      status: 'ACTIVE',
      expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
      revokedAt: null,
      lastUsedAt: now,
      createdAt: now,
      updatedAt: now,
    },
    user: {
      id: userId,
      tenantId,
      branchId,
      username: 'cashier.worker.local',
      role: UserRole.CASHIER,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      lastLoginAt: now,
      supabaseAuthId: null,
      tenant: null,
      branch: null,
    },
  };
}

async function waitFor(predicate: () => Promise<boolean>, timeoutMs = 15000) {
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    if (await predicate()) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  throw new Error('Timed out waiting for worker state change');
}

function recentOccurredAt(): string {
  return new Date(Date.now() - 60_000).toISOString();
}

async function createTimezonePrisma(
  databaseUrl: string,
): Promise<PrismaService> {
  const previousUrl = process.env.DATABASE_URL;
  const url = new URL(databaseUrl);
  url.searchParams.set('connection_limit', '1');
  let client: PrismaService | undefined;

  try {
    process.env.DATABASE_URL = url.toString();
    client = new PrismaService();
  } finally {
    if (previousUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = previousUrl;
    }
  }

  if (!client) {
    throw new Error('Failed to create Prisma client');
  }
  await client.$connect();
  return client;
}

async function createScheduledOutboxEvent(
  prismaService: PrismaService,
  tenantId: string,
  eventType: string,
  aggregateId: string,
  overrides: Partial<Prisma.OutboxEventUncheckedCreateInput> = {},
) {
  return prismaService.outboxEvent.create({
    data: {
      tenantId,
      aggregateType: 'timezone-test',
      aggregateId,
      eventType,
      payload: {},
      ...overrides,
    },
  });
}

function createTimezoneOutboxProcessor(
  prismaService: PrismaService,
  asOf: Date,
  smsMode: string,
  smsNotBefore?: Date,
  completeLegacyEvents = true,
): OutboxProcessingService {
  const configValues: Record<string, unknown> = {
    OUTBOX_RECOVERY_THRESHOLD_MS: 60_000,
    OUTBOX_RETRY_DELAY_MS: 30_000,
    CRON_OUTBOX_BATCH_SIZE: 25,
    SMS_PROVIDER_MODE: smsMode,
    ...(smsNotBefore
      ? { SCHEDULED_SMS_NOT_BEFORE: smsNotBefore.toISOString() }
      : {}),
  };
  const config = {
    get: (key: string, fallback?: unknown) => configValues[key] ?? fallback,
  } as never;
  const markCompleted = async (tenantId: string, id: string) =>
    prismaService.outboxEvent.update({
      where: { tenantId_id: { tenantId, id } },
      data: { status: 'COMPLETED', processedAt: asOf },
    });
  const fraudService = {
    processOutboxEvent: async (tenantId: string, id: string) =>
      markCompleted(tenantId, id),
  };
  const legacyHandler = {
    processOutboxEvent: async (event: { tenantId: string; id: string }) => {
      if (completeLegacyEvents) {
        await markCompleted(event.tenantId, event.id);
      }
    },
  };

  return new OutboxProcessingService(
    prismaService,
    config,
    fraudService as never,
    legacyHandler as never,
  );
}
