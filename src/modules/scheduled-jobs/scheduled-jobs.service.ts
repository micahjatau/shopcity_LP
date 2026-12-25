import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, type ScheduledJobRun } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { expireOverdueApprovals } from '../../jobs/approval-expiry.worker';
import { CreditExpiryService } from '../credit-expiry/credit-expiry.service';
import { ExpiryReminderService } from '../credit-expiry/expiry-reminder.service';
import { OutboxProcessingService } from '../outbox-processing/outbox-processing.service';
import { ReportsService } from '../reports/reports.service';
import { ReportMaterializerService } from '../reports/report-materializer.service';

const MAX_JOB_BATCH = 25;
const REPORT_BATCH_SIZE = 1;
const PILOT_HISTORY_BATCH_SIZE = 10;
const PILOT_HISTORY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const SCHEDULED_CURSOR_LEASE_MS = 7 * 60_000;
const F7_DEFAULT_EXECUTION_BUDGET_MS = 240_000;
const F7_MAX_EXECUTION_BUDGET_MS = 240_000;
const F7_MINIMUM_SAFE_WORK_MS = 35_000; // 30s transaction + 5s scheduler finalization
const F7_FAILURE_ALERT_THRESHOLD = 8;
const FLOW_IDS = [
  'F0',
  'F1',
  'F2',
  'F3',
  'F4',
  'F5',
  'F6',
  'F7',
  'F8',
  'F9',
  'F10',
  'F11',
] as const;
export type ScheduledFlowId = (typeof FLOW_IDS)[number];

export interface ScheduledFlowResult {
  flow: ScheduledFlowId;
  counters: Record<string, number | string | boolean | null>;
}

class ScheduledJobExecutionFailure extends Error {
  constructor(readonly safeResult: Prisma.InputJsonObject) {
    super('Scheduled job execution failed.');
    this.name = 'ScheduledJobExecutionFailure';
  }
}

@Injectable()
export class ScheduledJobsService {
  private readonly logger = new Logger(ScheduledJobsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    private readonly creditExpiry: CreditExpiryService,
    private readonly expiryReminder: ExpiryReminderService,
    private readonly outbox: OutboxProcessingService,
    private readonly reports: ReportsService,
    private readonly reportMaterializer: ReportMaterializerService,
  ) {}

  isFlow(value: string): value is ScheduledFlowId {
    return FLOW_IDS.includes(value as ScheduledFlowId);
  }

  async run(
    flow: ScheduledFlowId,
    idempotencyKey: string,
    requestStartedAt = performance.now(),
  ): Promise<ScheduledJobRun> {
    const environment = this.config
      .get<string>('SCHEDULER_ENVIRONMENT')
      ?.trim();
    if (!environment)
      throw new Error('SCHEDULER_ENVIRONMENT is not configured');

    const existing = await this.prisma.scheduledJobRun.findUnique({
      where: {
        environment_flow_idempotencyKey: { environment, flow, idempotencyKey },
      },
    });
    if (existing?.status === 'COMPLETED' || existing?.status === 'FAILED') {
      return existing;
    }
    const staleRunCutoff = new Date(Date.now() - 10 * 60_000);
    if (existing?.status === 'RUNNING' && existing.startedAt > staleRunCutoff)
      return existing;

    let run: ScheduledJobRun;
    if (existing) {
      const reclaimed = await this.prisma.scheduledJobRun.updateMany({
        where: {
          id: existing.id,
          status: 'RUNNING',
          startedAt: { lte: staleRunCutoff },
        },
        data: {
          status: 'RUNNING',
          startedAt: new Date(),
          finishedAt: null,
          failureCategory: null,
          result: Prisma.JsonNull,
        },
      });
      if (reclaimed.count !== 1)
        return await this.prisma.scheduledJobRun.findUniqueOrThrow({
          where: { id: existing.id },
        });
      run = await this.prisma.scheduledJobRun.findUniqueOrThrow({
        where: { id: existing.id },
      });
    } else {
      try {
        run = await this.prisma.scheduledJobRun.create({
          data: { environment, flow, idempotencyKey, status: 'RUNNING' },
        });
      } catch (error) {
        if (!isUniqueConflict(error)) throw error;
        return this.prisma.scheduledJobRun.findUniqueOrThrow({
          where: {
            environment_flow_idempotencyKey: {
              environment,
              flow,
              idempotencyKey,
            },
          },
        });
      }
    }

    try {
      const result = await this.execute(flow, requestStartedAt);
      return await this.prisma.scheduledJobRun.update({
        where: { id: run.id },
        data: {
          status: 'COMPLETED',
          finishedAt: new Date(),
          result: result as unknown as Prisma.InputJsonValue,
          failureCategory: null,
        },
      });
    } catch (error) {
      this.logger.error(
        `Scheduled flow ${flow} failed (${safeErrorName(error)}).`,
      );
      return this.prisma.scheduledJobRun.update({
        where: { id: run.id },
        data: {
          status: 'FAILED',
          finishedAt: new Date(),
          failureCategory: safeErrorName(error),
          result:
            error instanceof ScheduledJobExecutionFailure
              ? error.safeResult
              : Prisma.JsonNull,
        },
      });
    }
  }

  private async execute(
    flow: ScheduledFlowId,
    requestStartedAt: number,
  ): Promise<ScheduledFlowResult> {
    const now = new Date();
    const batchSize = this.batchSize();
    switch (flow) {
      case 'F0': {
        const expired = await expireOverdueApprovals(
          this.prisma,
          this.audit,
          batchSize,
        );
        return { flow, counters: { expired } };
      }
      case 'F1': {
        const result = await this.creditExpiry.expireDueCredit({
          now,
          batchSize,
        });
        return {
          flow,
          counters: {
            examined: result.examined,
            expiredLots: result.expiredLots,
            expiredAmountKobo: result.expiredAmountKobo.toString(),
          },
        };
      }
      case 'F2': {
        const result = await this.expiryReminder.enqueueDueReminders({
          now,
          reminderDays: this.positiveConfig('CREDIT_EXPIRY_REMINDER_DAYS', 7),
          batchSize,
        });
        return {
          flow,
          counters: {
            customers: result.customers,
            amountKobo: result.amountKobo.toString(),
          },
        };
      }
      case 'F3': {
        const result = await this.outbox.processBatch('sms.send');
        return { flow, counters: { ...result } };
      }
      case 'F4': {
        const result = await this.outbox.processBatch('fraud.evaluate');
        return { flow, counters: { ...result } };
      }
      case 'F7': {
        const executionBudgetMs = this.f7ExecutionBudgetMs();
        return this.materializeNextTenant(
          flow,
          now,
          requestStartedAt,
          requestStartedAt + executionBudgetMs,
          executionBudgetMs,
        );
      }
      case 'F8':
        return this.captureNextPilotSnapshot(flow, now);
      case 'F9': {
        const cutoff = new Date(now.getTime() - PILOT_HISTORY_RETENTION_MS);
        const pruned = await this.prisma.$executeRaw(Prisma.sql`
          WITH stale AS (
            SELECT "id"
            FROM "PilotOperationsSnapshot"
            WHERE "capturedAt" < (${cutoff}::timestamptz AT TIME ZONE 'UTC')
            ORDER BY "capturedAt" ASC, "id" ASC
            LIMIT ${batchSize}
            FOR UPDATE SKIP LOCKED
          )
          DELETE FROM "PilotOperationsSnapshot" AS snapshot
          USING stale
          WHERE snapshot."id" = stale."id"
        `);
        return { flow, counters: { pruned } };
      }
      case 'F5': {
        const result = await this.outbox.processBatch('report.refresh');
        return { flow, counters: { ...result } };
      }
      case 'F6': {
        const polled = await this.outbox.pollDeliveryReportsOnce();
        return { flow, counters: { polled } };
      }
      case 'F10': {
        const result = await this.outbox.processAllBatches();
        return { flow, counters: { ...result } };
      }
      case 'F11': {
        const result = await this.outbox.processBatch('whatsapp.send');
        return { flow, counters: { ...result } };
      }
    }
  }

  private async materializeNextTenant(
    flow: ScheduledFlowId,
    now: Date,
    requestStartedAt: number,
    deadlineAt: number,
    executionBudgetMs: number,
  ): Promise<ScheduledFlowResult> {
    if (this.remainingF7BudgetMs(deadlineAt) < F7_MINIMUM_SAFE_WORK_MS) {
      return {
        flow,
        counters: {
          skipped: true,
          reason: 'execution-deadline',
          executionBudgetMs,
          elapsedMs: this.elapsedF7Ms(requestStartedAt),
        },
      };
    }

    const eligibilityEnabled = this.f7EligibilityEnabled();
    const configurationFingerprint =
      this.reportMaterializer.f7ConfigurationFingerprint();
    if (eligibilityEnabled) {
      let eligible: boolean | undefined;
      try {
        const [result] = await this.prisma.$queryRaw<
          Array<{ eligible: boolean }>
        >`
          SELECT shopcity_scheduler.f7_has_eligible_work(
            ${now}::timestamptz,
            ${configurationFingerprint}
          ) AS eligible
        `;
        if (typeof result?.eligible !== 'boolean') {
          throw new Error('F7 eligibility result is unavailable.');
        }
        eligible = result.eligible;
      } catch (error) {
        this.logger.warn(
          `F7 eligibility precheck failed (${safeErrorName(error)}); running the unconditional full-processing fallback.`,
        );
        return this.materializeTenantUnconditionally(
          flow,
          now,
          requestStartedAt,
          deadlineAt,
          executionBudgetMs,
        );
      }

      if (eligible === false) {
        return {
          flow,
          counters: {
            skipped: true,
            reason: 'no-eligible-work',
            executionBudgetMs,
            elapsedMs: this.elapsedF7Ms(requestStartedAt),
          },
        };
      }
    }

    const leaseToken = randomUUID();
    let work:
      | { tenantId: string; leaseToken: string; sourceGeneration: bigint }
      | undefined;
    try {
      [work] = await this.prisma.$queryRaw<
        Array<{
          tenantId: string;
          leaseToken: string;
          sourceGeneration: bigint;
        }>
      >`
        SELECT "tenantId", "leaseToken", "sourceGeneration"
        FROM shopcity_scheduler.claim_f7_work(
          ${now}::timestamptz,
          ${configurationFingerprint},
          ${leaseToken},
          ${Math.ceil(SCHEDULED_CURSOR_LEASE_MS / 1000)}::integer
        )
      `;
    } catch (error) {
      this.logger.warn(
        `F7 durable claim failed (${safeErrorName(error)}); running the unconditional full-processing fallback.`,
      );
      return this.materializeTenantUnconditionally(
        flow,
        now,
        requestStartedAt,
        deadlineAt,
        executionBudgetMs,
      );
    }
    if (!work) {
      if (!eligibilityEnabled) {
        return this.materializeTenantUnconditionally(
          flow,
          now,
          requestStartedAt,
          deadlineAt,
          executionBudgetMs,
        );
      }
      return {
        flow,
        counters: {
          skipped: true,
          reason: 'claim-race-or-retry-backoff',
          executionBudgetMs,
          elapsedMs: this.elapsedF7Ms(requestStartedAt),
        },
      };
    }

    try {
      await this.reportMaterializer.rebuildTenant(work.tenantId, {
        materializedAt: now,
        asOf: now,
        f7LeaseToken: leaseToken,
        f7ConfigurationFingerprint: configurationFingerprint,
      });
    } catch (error) {
      try {
        const [retryState] = await this.prisma.$queryRaw<
          Array<{
            recorded: boolean;
            retry_count: number;
            next_attempt_at: Date | null;
          }>
        >`
          SELECT * FROM shopcity_scheduler.fail_f7_work(
            ${work.tenantId},
            ${leaseToken},
            ${new Date()},
            ${safeErrorName(error)}
          )
        `;
        if (!retryState?.recorded) {
          this.logger.warn(
            `F7 failure retry state was not recorded for the claimed tenant (${safeErrorName(error)}).`,
          );
        } else if (retryState.retry_count >= F7_FAILURE_ALERT_THRESHOLD) {
          this.logger.error(
            `F7 report retry threshold reached: tenantId=${work.tenantId}, failures=${retryState.retry_count}, nextAttemptAt=${retryState.next_attempt_at?.toISOString() ?? 'unknown'}, action=investigate-report-materialization-and-source-trigger-health`,
          );
        }
      } catch (recordError) {
        this.logger.error(
          `F7 durable retry update failed (${safeErrorName(recordError)}); lease expiry remains the recovery path.`,
        );
      }
      throw new ScheduledJobExecutionFailure({
        flow,
        failedTenantId: work.tenantId,
        failureCategory: safeErrorName(error),
        retry: 'durable-exponential-backoff-and-expired-lease-recovery',
      });
    }

    return {
      flow,
      counters: {
        tenantCount: 1,
        tenantId: work.tenantId,
        executionBudgetMs,
        elapsedMs: this.elapsedF7Ms(requestStartedAt),
      },
    };
  }

  private async materializeTenantUnconditionally(
    flow: ScheduledFlowId,
    now: Date,
    requestStartedAt: number,
    deadlineAt: number,
    executionBudgetMs: number,
  ): Promise<ScheduledFlowResult> {
    if (this.remainingF7BudgetMs(deadlineAt) < F7_MINIMUM_SAFE_WORK_MS) {
      return {
        flow,
        counters: {
          skipped: true,
          reason: 'execution-deadline',
          fallback: 'unconditional-full-processing',
          executionBudgetMs,
          elapsedMs: this.elapsedF7Ms(requestStartedAt),
        },
      };
    }

    const cursor = await this.acquireCursor('report-materialization-fallback');
    if (!cursor) {
      return {
        flow,
        counters: {
          skipped: true,
          reason: 'fallback-lease-held',
          fallback: 'unconditional-full-processing',
          executionBudgetMs,
          elapsedMs: this.elapsedF7Ms(requestStartedAt),
        },
      };
    }

    try {
      const rows = await this.prisma.tenant.findMany({
        ...(cursor.cursor ? { where: { id: { gt: cursor.cursor } } } : {}),
        orderBy: { id: 'asc' },
        take: REPORT_BATCH_SIZE,
        select: { id: true },
      });
      const tenant =
        rows[0] ??
        (cursor.cursor
          ? (
              await this.prisma.tenant.findMany({
                orderBy: { id: 'asc' },
                take: 1,
                select: { id: true },
              })
            )[0]
          : undefined);
      if (!tenant) {
        return {
          flow,
          counters: {
            tenantCount: 0,
            cursor: cursor.cursor,
            fallback: 'unconditional-full-processing',
            executionBudgetMs,
            elapsedMs: this.elapsedF7Ms(requestStartedAt),
          },
        };
      }

      try {
        await this.reportMaterializer.rebuildTenant(tenant.id, {
          materializedAt: now,
          asOf: now,
        });
      } catch (error) {
        try {
          await this.prisma.scheduledJobCursor.updateMany({
            where: {
              jobKey: 'report-materialization-fallback',
              leaseToken: cursor.token,
            },
            data: { cursor: tenant.id },
          });
        } catch (cursorError) {
          this.logger.warn(
            `F7 fallback cursor could not advance after a failed tenant (${safeErrorName(cursorError)}).`,
          );
        }
        throw new ScheduledJobExecutionFailure({
          flow,
          failedTenantId: tenant.id,
          failureCategory: safeErrorName(error),
          fallback: 'unconditional-full-processing',
        });
      }
      await this.prisma.scheduledJobCursor.updateMany({
        where: {
          jobKey: 'report-materialization-fallback',
          leaseToken: cursor.token,
        },
        data: { cursor: tenant.id },
      });
      return {
        flow,
        counters: {
          tenantCount: 1,
          tenantId: tenant.id,
          fallback: 'unconditional-full-processing',
          executionBudgetMs,
          elapsedMs: this.elapsedF7Ms(requestStartedAt),
        },
      };
    } finally {
      await this.releaseCursor('report-materialization-fallback', cursor.token);
    }
  }

  private async captureNextPilotSnapshot(
    flow: ScheduledFlowId,
    now: Date,
  ): Promise<ScheduledFlowResult> {
    const cursor = await this.acquireCursor('pilot-operations-history');
    if (!cursor)
      return { flow, counters: { skipped: true, reason: 'lease-held' } };
    try {
      const tenants = await this.prisma.tenant.findMany({
        ...(cursor.cursor ? { where: { id: { gt: cursor.cursor } } } : {}),
        orderBy: { id: 'asc' },
        take: PILOT_HISTORY_BATCH_SIZE,
        select: { id: true },
      });
      const selected =
        tenants.length > 0
          ? tenants
          : cursor.cursor
            ? await this.prisma.tenant.findMany({
                orderBy: { id: 'asc' },
                take: PILOT_HISTORY_BATCH_SIZE,
                select: { id: true },
              })
            : [];
      let captured = 0;
      let failures = 0;
      for (const tenant of selected) {
        try {
          await this.reports.recordPilotOperationsSnapshot(tenant.id, now);
          captured += 1;
        } catch {
          failures += 1;
        }
      }
      if (selected.length > 0) {
        await this.prisma.scheduledJobCursor.updateMany({
          where: {
            jobKey: 'pilot-operations-history',
            leaseToken: cursor.token,
          },
          data: { cursor: selected.at(-1)?.id ?? cursor.cursor },
        });
      }
      return {
        flow,
        counters: {
          tenantCount: selected.length,
          captured,
          failures,
          cursor: selected.at(-1)?.id ?? cursor.cursor,
        },
      };
    } finally {
      await this.releaseCursor('pilot-operations-history', cursor.token);
    }
  }

  private async acquireCursor(
    jobKey: string,
  ): Promise<{ cursor: string | null; token: string } | null> {
    const now = new Date();
    const token = randomUUID();
    try {
      await this.prisma.scheduledJobCursor.create({
        data: {
          jobKey,
          cursor: null,
          leaseToken: token,
          leaseExpiresAt: new Date(now.getTime() + SCHEDULED_CURSOR_LEASE_MS),
        },
      });
      return { cursor: null, token };
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
    }
    const acquired = await this.prisma.scheduledJobCursor.updateMany({
      where: {
        jobKey,
        OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lte: now } }],
      },
      data: {
        leaseToken: token,
        leaseExpiresAt: new Date(now.getTime() + SCHEDULED_CURSOR_LEASE_MS),
      },
    });
    if (acquired.count !== 1) return null;
    const state = await this.prisma.scheduledJobCursor.findUniqueOrThrow({
      where: { jobKey },
    });
    return { cursor: state.cursor, token };
  }

  private releaseCursor(jobKey: string, token: string) {
    return this.prisma.scheduledJobCursor.updateMany({
      where: { jobKey, leaseToken: token },
      data: { leaseToken: null, leaseExpiresAt: null },
    });
  }

  private batchSize(): number {
    return Math.max(
      1,
      Math.min(
        MAX_JOB_BATCH,
        this.positiveConfig('SCHEDULED_JOB_BATCH_SIZE', 10),
      ),
    );
  }

  private positiveConfig(key: string, fallback: number): number {
    const value = Number(this.config.get(key, fallback));
    return Number.isInteger(value) && value > 0 ? value : fallback;
  }

  private f7EligibilityEnabled(): boolean {
    return (
      this.config.get<boolean>('SCHEDULED_F7_ELIGIBILITY_ENABLED', false) ===
      true
    );
  }

  private f7ExecutionBudgetMs(): number {
    const value = Number(
      this.config.get(
        'SCHEDULED_F7_EXECUTION_BUDGET_MS',
        F7_DEFAULT_EXECUTION_BUDGET_MS,
      ),
    );
    return Number.isInteger(value) &&
      value >= 1_000 &&
      value <= F7_MAX_EXECUTION_BUDGET_MS
      ? value
      : F7_DEFAULT_EXECUTION_BUDGET_MS;
  }

  private remainingF7BudgetMs(deadlineAt: number): number {
    return deadlineAt - performance.now();
  }

  private elapsedF7Ms(requestStartedAt: number): number {
    return Math.max(0, Math.round(performance.now() - requestStartedAt));
  }
}

function isUniqueConflict(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

function safeErrorName(error: unknown): string {
  return error instanceof Error ? error.name : 'UnknownError';
}
