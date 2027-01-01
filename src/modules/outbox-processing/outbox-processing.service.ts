import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OutboxEventStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { OUTBOX_RETRY_ATTEMPTS } from '../../jobs/outbox.constants';
import { FraudService } from '../fraud/fraud.service';
import { OutboxWorkerRuntime } from '../../jobs/outbox-worker.runtime';
import { WhatsAppOutboxDispatchService } from './whatsapp-outbox-dispatch.service';

const DEFAULT_BATCH_SIZE = 10;
const MAX_BATCH_SIZE = 25;

export type OutboxBatchResult = {
  claimed: number;
  completed: number;
  retried: number;
  deadLettered: number;
};

type ClaimedOutboxEvent = {
  id: string;
  tenantId: string;
  attempts: number;
  updatedAt: Date;
};

type ClaimedBatch = {
  events: ClaimedOutboxEvent[];
  deadLettered: number;
};

export type ScheduledOutboxEventType =
  'sms.send' | 'fraud.evaluate' | 'report.refresh' | 'whatsapp.send';

@Injectable()
export class OutboxProcessingService {
  private readonly logger = new Logger(OutboxProcessingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly fraudService: FraudService,
    private readonly legacyHandler?: OutboxWorkerRuntime,
    @Optional()
    private readonly whatsappDispatcher?: WhatsAppOutboxDispatchService,
  ) {}

  async processBatch(
    eventType: ScheduledOutboxEventType = 'fraud.evaluate',
    now = new Date(),
  ): Promise<OutboxBatchResult> {
    if (
      (eventType === 'sms.send' && this.smsIsDisabled()) ||
      (eventType === 'whatsapp.send' &&
        this.config.get<boolean>('WHATSAPP_ENABLED') !== true)
    ) {
      return { claimed: 0, completed: 0, retried: 0, deadLettered: 0 };
    }

    const batchSize = this.batchSize(eventType);
    const staleCutoff = new Date(
      now.getTime() -
        this.config.get<number>('OUTBOX_RECOVERY_THRESHOLD_MS', 60_000),
    );
    const retryDelayMs = this.config.get<number>(
      'OUTBOX_RETRY_DELAY_MS',
      30_000,
    );
    const smsNotBefore =
      eventType === 'sms.send' ? this.smsNotBeforeCutoff() : undefined;

    const batch = await this.claimBatch(
      eventType,
      now,
      staleCutoff,
      batchSize,
      smsNotBefore,
    );
    const result: OutboxBatchResult = {
      claimed: batch.events.length + batch.deadLettered,
      completed: 0,
      retried: 0,
      deadLettered: batch.deadLettered,
    };

    for (const event of batch.events) {
      try {
        if (eventType === 'fraud.evaluate') {
          await this.fraudService.processOutboxEvent(event.tenantId, event.id);
        } else if (eventType === 'whatsapp.send') {
          if (!this.whatsappDispatcher) {
            throw new Error('WhatsApp dispatch processor is not configured');
          }
          await this.whatsappDispatcher.processOutboxEvent(event);
          const finalState = await this.prisma.outboxEvent.findUnique({
            where: { tenantId_id: { tenantId: event.tenantId, id: event.id } },
            select: { status: true, processedAt: true, deadLetteredAt: true },
          });
          if (finalState?.deadLetteredAt) result.deadLettered += 1;
          else if (
            finalState?.processedAt ||
            finalState?.status === OutboxEventStatus.COMPLETED
          ) {
            result.completed += 1;
          }
          continue;
        } else {
          if (!this.legacyHandler) {
            throw new Error(`No scheduled handler configured for ${eventType}`);
          }
          await this.legacyHandler.processOutboxEvent(event);
          const finalState = await this.prisma.outboxEvent.findUnique({
            where: { tenantId_id: { tenantId: event.tenantId, id: event.id } },
            select: { status: true, processedAt: true, deadLetteredAt: true },
          });
          if (finalState?.deadLetteredAt) {
            result.deadLettered += 1;
          } else if (
            finalState?.processedAt ||
            finalState?.status === OutboxEventStatus.COMPLETED
          ) {
            result.completed += 1;
          } else if (finalState?.status === OutboxEventStatus.FAILED) {
            result.retried += 1;
          }
          continue;
        }
        result.completed += 1;
      } catch (error) {
        const deadLettered = await this.recordFailure(
          event,
          retryDelayMs,
          eventType,
        );
        if (eventType === 'whatsapp.send') {
          const state = await this.prisma.outboxEvent.findUnique({
            where: { tenantId_id: { tenantId: event.tenantId, id: event.id } },
            select: { status: true, processedAt: true, deadLetteredAt: true },
          });
          if (deadLettered || state?.deadLetteredAt) {
            result.deadLettered += 1;
          } else if (
            state?.processedAt ||
            state?.status === OutboxEventStatus.COMPLETED
          ) {
            result.completed += 1;
          }
        } else if (deadLettered) result.deadLettered += 1;
        else result.retried += 1;
        this.logger.warn(
          `Fraud outbox event ${event.id} failed (${safeErrorName(error)}).`,
        );
      }
    }

    return result;
  }

  async processAllBatches(): Promise<OutboxBatchResult> {
    const batches: Promise<OutboxBatchResult>[] = [
      this.processBatch('fraud.evaluate'),
      this.processBatch('report.refresh'),
    ];
    if (!this.smsIsDisabled() && this.readSmsNotBeforeCutoff()) {
      batches.push(this.processBatch('sms.send'));
    }
    const results = await Promise.all(batches);
    return results.reduce(
      (total, result) => ({
        claimed: total.claimed + result.claimed,
        completed: total.completed + result.completed,
        retried: total.retried + result.retried,
        deadLettered: total.deadLettered + result.deadLettered,
      }),
      { claimed: 0, completed: 0, retried: 0, deadLettered: 0 },
    );
  }

  async pollDeliveryReportsOnce(): Promise<number> {
    if (!this.legacyHandler) {
      throw new Error('Delivery-report processor is not configured');
    }
    return this.legacyHandler.pollDeliveryReportsOnce();
  }

  private smsNotBeforeCutoff(): Date {
    const cutoff = this.readSmsNotBeforeCutoff();
    if (!cutoff) {
      throw new Error('Scheduled SMS cutoff is not configured');
    }
    return cutoff;
  }

  private readSmsNotBeforeCutoff(): Date | undefined {
    const configured = this.config.get<string | Date>(
      'SCHEDULED_SMS_NOT_BEFORE',
    );
    const cutoff =
      configured instanceof Date ? configured : new Date(configured ?? '');
    return configured && !Number.isNaN(cutoff.getTime()) ? cutoff : undefined;
  }

  private smsIsDisabled(): boolean {
    return (
      this.config.get<string>('SMS_PROVIDER_MODE', 'deterministic')?.trim() ===
      'disabled'
    );
  }

  private batchSize(eventType: ScheduledOutboxEventType): number {
    const configured = this.config.get<number>(
      'CRON_OUTBOX_BATCH_SIZE',
      DEFAULT_BATCH_SIZE,
    );
    const eventLimit = eventType === 'fraud.evaluate' ? MAX_BATCH_SIZE : 1;
    return Math.max(1, Math.min(eventLimit, Math.trunc(configured)));
  }

  private async claimBatch(
    eventType: ScheduledOutboxEventType,
    now: Date,
    staleCutoff: Date,
    batchSize: number,
    smsNotBefore?: Date,
  ): Promise<ClaimedBatch> {
    return this.prisma.$transaction(async (tx) => {
      const exhausted = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        WITH candidates AS (
          SELECT "id"
          FROM "OutboxEvent"
          WHERE "eventType" = ${eventType}
            AND "deadLetteredAt" IS NULL
            AND "processedAt" IS NULL
            ${eventType === 'sms.send' ? Prisma.sql`AND "createdAt" >= (${smsNotBefore}::timestamptz AT TIME ZONE 'UTC')` : Prisma.empty}
            AND "attempts" >= ${OUTBOX_RETRY_ATTEMPTS}
            AND (
              ("status" IN ('PENDING', 'FAILED') AND ("nextAttemptAt" IS NULL OR "nextAttemptAt" <= (${now}::timestamptz AT TIME ZONE 'UTC')))
              OR ("status" = 'QUEUED' AND "updatedAt" <= (${staleCutoff}::timestamptz AT TIME ZONE 'UTC'))
              OR ("status" = 'PUBLISHED' AND COALESCE("publishedAt", "updatedAt") <= (${staleCutoff}::timestamptz AT TIME ZONE 'UTC'))
            )
          ORDER BY "createdAt" ASC, "id" ASC
          LIMIT ${batchSize}
          FOR UPDATE SKIP LOCKED
        )
        UPDATE "OutboxEvent" AS event
        SET "status" = 'FAILED',
            "deadLetteredAt" = (${now}::timestamptz AT TIME ZONE 'UTC'),
            "nextAttemptAt" = NULL,
            "failureCategory" = 'retry-budget-exhausted',
            "updatedAt" = (${now}::timestamptz AT TIME ZONE 'UTC')
        FROM candidates
        WHERE event."id" = candidates."id"
        RETURNING event."id"
      `);
      const remaining = Math.max(0, batchSize - exhausted.length);
      if (remaining === 0) {
        return { events: [], deadLettered: exhausted.length };
      }

      const events = await tx.$queryRaw<ClaimedOutboxEvent[]>(Prisma.sql`
        WITH candidates AS (
          SELECT "id"
          FROM "OutboxEvent"
          WHERE "eventType" = ${eventType}
            AND "deadLetteredAt" IS NULL
            AND "processedAt" IS NULL
            ${eventType === 'sms.send' ? Prisma.sql`AND "createdAt" >= (${smsNotBefore}::timestamptz AT TIME ZONE 'UTC')` : Prisma.empty}
            AND "attempts" < ${OUTBOX_RETRY_ATTEMPTS}
            AND (
              ("status" IN ('PENDING', 'FAILED') AND ("nextAttemptAt" IS NULL OR "nextAttemptAt" <= (${now}::timestamptz AT TIME ZONE 'UTC')))
              OR ("status" = 'QUEUED' AND "updatedAt" <= (${staleCutoff}::timestamptz AT TIME ZONE 'UTC'))
              OR ("status" = 'PUBLISHED' AND COALESCE("publishedAt", "updatedAt") <= (${staleCutoff}::timestamptz AT TIME ZONE 'UTC'))
            )
          ORDER BY "createdAt" ASC, "id" ASC
          LIMIT ${remaining}
          FOR UPDATE SKIP LOCKED
        )
        UPDATE "OutboxEvent" AS event
        SET "status" = 'QUEUED',
            "attempts" = event."attempts" + 1,
            "nextAttemptAt" = NULL,
            "updatedAt" = (${now}::timestamptz AT TIME ZONE 'UTC')
        FROM candidates
        WHERE event."id" = candidates."id"
        RETURNING event."id", event."tenantId", event."attempts", event."updatedAt"
      `);
      return { events, deadLettered: exhausted.length };
    });
  }

  private async recordFailure(
    event: ClaimedOutboxEvent,
    retryDelayMs: number,
    eventType: ScheduledOutboxEventType,
  ): Promise<boolean> {
    if (eventType === 'whatsapp.send') {
      if (this.whatsappDispatcher) {
        await this.whatsappDispatcher.quarantineOutboxEvent(event);
      }
      const now = new Date();
      const quarantined = await this.prisma.outboxEvent.updateMany({
        where: {
          tenantId: event.tenantId,
          id: event.id,
          eventType: 'whatsapp.send',
          processedAt: null,
          deadLetteredAt: null,
          status: {
            in: [OutboxEventStatus.QUEUED, OutboxEventStatus.PUBLISHED],
          },
        },
        data: {
          status: OutboxEventStatus.FAILED,
          deadLetteredAt: now,
          nextAttemptAt: null,
          failureCategory: 'whatsapp.dispatch_quarantined',
        },
      });
      return quarantined.count === 1;
    }

    const deadLetteredAt =
      (
        await this.prisma.outboxEvent.findUnique({
          where: { tenantId_id: { tenantId: event.tenantId, id: event.id } },
          select: { attempts: true },
        })
      )?.attempts ?? OUTBOX_RETRY_ATTEMPTS;
    const isDeadLetter = deadLetteredAt >= OUTBOX_RETRY_ATTEMPTS;
    const failedAt = new Date();

    const updated = await this.prisma.outboxEvent.updateMany({
      where: {
        tenantId: event.tenantId,
        id: event.id,
        processedAt: null,
        deadLetteredAt: null,
        status: {
          in: [OutboxEventStatus.QUEUED, OutboxEventStatus.PUBLISHED],
        },
      },
      data: {
        status: OutboxEventStatus.FAILED,
        nextAttemptAt: isDeadLetter
          ? null
          : new Date(failedAt.getTime() + retryDelayMs),
        deadLetteredAt: isDeadLetter ? failedAt : null,
        failureCategory: isDeadLetter
          ? 'retry-budget-exhausted'
          : eventType === 'fraud.evaluate'
            ? 'fraud-evaluation'
            : eventType.replace('.', '-'),
      },
    });

    return isDeadLetter && updated.count === 1;
  }
}

function safeErrorName(error: unknown): string {
  return error instanceof Error ? error.name : 'UnknownError';
}
