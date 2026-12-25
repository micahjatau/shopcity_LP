import { randomUUID } from 'node:crypto';
import { WhatsAppCapacityAlertLevel } from '@prisma/client';
import { Injectable, Logger, Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module';
import { PrismaService } from '../../database/prisma.service';
import {
  WhatsAppOperationsSignals,
  WhatsAppOperationsSignalsModule,
} from './whatsapp-operations.signals';

export const WHATSAPP_CAPACITY_ALERT_SINK = Symbol(
  'WHATSAPP_CAPACITY_ALERT_SINK',
);
export const WHATSAPP_CAPACITY_ALERT_STATE_STORE = Symbol(
  'WHATSAPP_CAPACITY_ALERT_STATE_STORE',
);

export type WhatsAppCapacityAlertState = WhatsAppCapacityAlertLevel;

export type WhatsAppCapacityAlert = Readonly<{
  idempotencyKey: string;
  tenantId: string;
  integrationId: string;
  policyVersion: string;
  state: WhatsAppCapacityAlertState;
  pendingCount: number;
  retainedCount: number;
  pendingLimit: number;
  retainedLimit: number;
  pendingPercent: number;
  retainedPercent: number;
}>;

export type WhatsAppCapacityAlertObservation = Omit<
  WhatsAppCapacityAlert,
  'idempotencyKey'
>;

export interface WhatsAppCapacityAlertSink {
  publish(alert: WhatsAppCapacityAlert): Promise<void>;
}

export interface WhatsAppCapacityAlertStateStore {
  observe(
    input: WhatsAppCapacityAlertObservation,
  ): Promise<WhatsAppCapacityAlert | null>;
}

/**
 * Structured redacted log event; it is supplementary, not durable delivery.
 * A failed write is not retried after the durable state transition commits.
 */
@Injectable()
export class StructuredLogWhatsAppCapacityAlertSink implements WhatsAppCapacityAlertSink {
  private readonly logger = new Logger('WhatsAppCapacityAlert');

  publish(alert: WhatsAppCapacityAlert): Promise<void> {
    this.logger.warn(JSON.stringify(alert));
    return Promise.resolve();
  }
}

/**
 * Stores one current state per tenant integration and serializes replica-local
 * observations with PostgreSQL row locking. Only state transitions publish an
 * alert; current counts and limits are refreshed without advancing generation.
 */
@Injectable()
export class PrismaWhatsAppCapacityAlertStateStore implements WhatsAppCapacityAlertStateStore {
  constructor(private readonly prisma: PrismaService) {}

  async observe(
    input: WhatsAppCapacityAlertObservation,
  ): Promise<WhatsAppCapacityAlert | null> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`
          INSERT INTO "WhatsAppCapacityAlertState" (
            "id", "tenantId", "integrationId", "policyVersion", "state",
            "generation", "pendingCount", "retainedCount", "pendingLimit",
            "retainedLimit", "updatedAt"
          ) VALUES (
            ${randomUUID()}, ${input.tenantId}, ${input.integrationId},
            ${input.policyVersion}, 'NORMAL', 0, ${input.pendingCount},
            ${input.retainedCount}, ${input.pendingLimit},
            ${input.retainedLimit}, clock_timestamp()
          )
          ON CONFLICT ("tenantId", "integrationId") DO NOTHING
        `;

        const rows = await tx.$queryRaw<
          Array<{ state: WhatsAppCapacityAlertState; generation: number }>
        >`
          SELECT "state", "generation"
          FROM "WhatsAppCapacityAlertState"
          WHERE "tenantId" = ${input.tenantId}
            AND "integrationId" = ${input.integrationId}
          FOR UPDATE
        `;
        const current = rows[0];
        if (!current) {
          throw new Error('Capacity alert state row was not available');
        }

        if (current.state === input.state) {
          await tx.$executeRaw`
            UPDATE "WhatsAppCapacityAlertState"
            SET "policyVersion" = ${input.policyVersion},
                "pendingCount" = ${input.pendingCount},
                "retainedCount" = ${input.retainedCount},
                "pendingLimit" = ${input.pendingLimit},
                "retainedLimit" = ${input.retainedLimit},
                "updatedAt" = clock_timestamp()
            WHERE "tenantId" = ${input.tenantId}
              AND "integrationId" = ${input.integrationId}
          `;
          return null;
        }

        const transitioned = await tx.$queryRaw<Array<{ generation: number }>>`
          UPDATE "WhatsAppCapacityAlertState"
          SET "state" = ${input.state}::"WhatsAppCapacityAlertLevel",
              "policyVersion" = ${input.policyVersion},
              "generation" = "generation" + 1,
              "pendingCount" = ${input.pendingCount},
              "retainedCount" = ${input.retainedCount},
              "pendingLimit" = ${input.pendingLimit},
              "retainedLimit" = ${input.retainedLimit},
              "lastTransitionAt" = clock_timestamp(),
              "updatedAt" = clock_timestamp()
          WHERE "tenantId" = ${input.tenantId}
            AND "integrationId" = ${input.integrationId}
          RETURNING "generation"
        `;
        const generation = transitioned[0]?.generation;
        if (!Number.isSafeInteger(generation) || generation === undefined) {
          throw new Error('Capacity alert state transition was not recorded');
        }

        return {
          ...input,
          idempotencyKey: `whatsapp-capacity:${input.tenantId}:${input.integrationId}:${generation}:${input.state}`,
        };
      },
      { timeout: 10_000 },
    );
  }
}

/** State store shared between coordinator instances in isolated unit tests. */
export class InMemoryWhatsAppCapacityAlertStateStore implements WhatsAppCapacityAlertStateStore {
  private readonly stateByScope = new Map<
    string,
    { state: WhatsAppCapacityAlertState; generation: number }
  >();
  private readonly pendingByScope = new Map<string, Promise<void>>();

  async observe(
    input: WhatsAppCapacityAlertObservation,
  ): Promise<WhatsAppCapacityAlert | null> {
    const scope = `${input.tenantId}:${input.integrationId}`;
    const previous = this.pendingByScope.get(scope) ?? Promise.resolve();
    let result: WhatsAppCapacityAlert | null = null;
    const current = previous
      .catch(() => undefined)
      .then(() => {
        const state = this.stateByScope.get(scope) ?? {
          state: 'NORMAL' as const,
          generation: 0,
        };
        if (state.state !== input.state) {
          const generation = state.generation + 1;
          this.stateByScope.set(scope, {
            state: input.state,
            generation,
          });
          result = {
            ...input,
            idempotencyKey: `whatsapp-capacity:${input.tenantId}:${input.integrationId}:${generation}:${input.state}`,
          };
        } else {
          this.stateByScope.set(scope, state);
        }
      });
    this.pendingByScope.set(scope, current);
    try {
      await current;
      return result;
    } finally {
      if (this.pendingByScope.get(scope) === current) {
        this.pendingByScope.delete(scope);
      }
    }
  }
}

@Injectable()
export class WhatsAppCapacityAlertCoordinator {
  constructor(
    private readonly stateStore: WhatsAppCapacityAlertStateStore,
    private readonly sink: WhatsAppCapacityAlertSink,
    private readonly signals: WhatsAppOperationsSignals,
  ) {}

  async observe(input: WhatsAppCapacityAlertObservation): Promise<void> {
    const alert = await this.stateStore.observe(input);
    if (!alert) return;
    try {
      await this.sink.publish(alert);
      this.signals.increment('webhook.alert_log_written');
    } catch {
      this.signals.increment('webhook.alert_log_failed');
    }
  }
}

/** Inspectable sink for isolated local/integration tests only. */
export class InMemoryWhatsAppCapacityAlertSink implements WhatsAppCapacityAlertSink {
  readonly alerts: WhatsAppCapacityAlert[] = [];
  private readonly seen = new Set<string>();
  failuresRemaining = 0;

  publish(alert: WhatsAppCapacityAlert): Promise<void> {
    if (this.failuresRemaining > 0) {
      this.failuresRemaining -= 1;
      return Promise.reject(new Error('synthetic alert sink failure'));
    }
    if (this.seen.has(alert.idempotencyKey)) return Promise.resolve();
    this.seen.add(alert.idempotencyKey);
    this.alerts.push(alert);
    return Promise.resolve();
  }
}

@Module({
  imports: [PrismaModule, WhatsAppOperationsSignalsModule],
  providers: [
    PrismaWhatsAppCapacityAlertStateStore,
    StructuredLogWhatsAppCapacityAlertSink,
    {
      provide: WHATSAPP_CAPACITY_ALERT_STATE_STORE,
      useExisting: PrismaWhatsAppCapacityAlertStateStore,
    },
    {
      provide: WHATSAPP_CAPACITY_ALERT_SINK,
      useExisting: StructuredLogWhatsAppCapacityAlertSink,
    },
    {
      provide: WhatsAppCapacityAlertCoordinator,
      useFactory: (
        stateStore: WhatsAppCapacityAlertStateStore,
        sink: WhatsAppCapacityAlertSink,
        signals: WhatsAppOperationsSignals,
      ) => new WhatsAppCapacityAlertCoordinator(stateStore, sink, signals),
      inject: [
        WHATSAPP_CAPACITY_ALERT_STATE_STORE,
        WHATSAPP_CAPACITY_ALERT_SINK,
        WhatsAppOperationsSignals,
      ],
    },
  ],
  exports: [WhatsAppCapacityAlertCoordinator],
})
export class WhatsAppCapacityAlertsModule {}
