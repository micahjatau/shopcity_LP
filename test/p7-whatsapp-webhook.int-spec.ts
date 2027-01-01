import { createHmac, randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { performance } from 'node:perf_hooks';
import type { FastifyInstance } from 'fastify';
import type { HttpAdapterHost } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../src/database/prisma.service';
import { WhatsAppWebhookRoutes } from '../src/modules/notifications/whatsapp-webhook.routes';
import { WhatsAppWebhookService } from '../src/modules/notifications/whatsapp-webhook.service';
import type {
  WhatsAppWebhookIntegration,
  WhatsAppWebhookSecretResolver,
} from '../src/modules/notifications/whatsapp-webhook.service';

const p9DatabaseUrl = process.env.SHOPCITY_P9_P7_DATABASE_URL;
const databaseUrl = p9DatabaseUrl ?? process.env.SHOPCITY_P7_DATABASE_URL;
const describeP7 = databaseUrl ? describe : describe.skip;
const isP9Target = p9DatabaseUrl !== undefined;
const expectedHost = isP9Target ? '172.28.254.2' : '172.30.253.2';
const expectedDatabase = isP9Target ? 'shopcity_p9_integrated' : 'shopcity_p7';
const expectedUser = 'p9p6b';

const limits = {
  rateLimit: 10,
  rateWindowMs: 60_000,
  maxConcurrentRequests: 2,
  concurrencyLeaseMs: 30_000,
  maxPendingPerIntegration: 100,
  maxRetainedInboxRowsPerIntegration: 500,
  workerBatchSize: 20,
};

let prisma: PrismaService;
let previousDatabaseUrl: string | undefined;

const syntheticSecrets: WhatsAppWebhookSecretResolver = {
  resolveSecret: () => Promise.resolve(null),
};

describeP7(
  'P7 WhatsApp status webhook persistence (task-owned PostgreSQL)',
  () => {
    beforeAll(async () => {
      if (!databaseUrl)
        throw new Error('P7 disposable database URL is required');
      const parsed = new URL(databaseUrl);
      const queryParameters = [...parsed.searchParams.keys()];
      const isAuthorizedP9Target =
        isP9Target &&
        p9DatabaseUrl === databaseUrl &&
        parsed.protocol === 'postgresql:' &&
        parsed.hostname === expectedHost &&
        parsed.port === '5432' &&
        parsed.pathname === `/${expectedDatabase}` &&
        parsed.username === expectedUser &&
        parsed.password.length > 0 &&
        queryParameters.length === 1 &&
        queryParameters[0] === 'schema' &&
        parsed.searchParams.get('schema') === 'public';
      const isLegacyTarget =
        !isP9Target &&
        parsed.hostname === expectedHost &&
        parsed.port === '5432' &&
        parsed.pathname === `/${expectedDatabase}`;
      if (!isAuthorizedP9Target && !isLegacyTarget) {
        throw new Error('P7 tests require the exact task-owned database');
      }
      previousDatabaseUrl = process.env.DATABASE_URL;
      process.env.DATABASE_URL = databaseUrl;
      prisma = new PrismaService();
      await prisma.$connect();
      if (isAuthorizedP9Target) {
        const identity = await prisma.$queryRaw<
          Array<{
            databaseName: string;
            databaseUser: string;
            serverAddress: string | null;
            isStandby: boolean;
          }>
        >`SELECT current_database() AS "databaseName",
            current_user AS "databaseUser",
            host(inet_server_addr()) AS "serverAddress",
            pg_is_in_recovery() AS "isStandby"`;
        if (
          identity[0]?.databaseName !== expectedDatabase ||
          identity[0]?.databaseUser !== expectedUser ||
          identity[0]?.serverAddress !== expectedHost ||
          identity[0]?.isStandby !== false
        ) {
          await prisma.$disconnect();
          throw new Error('P7 tests connected outside the exact P9 database');
        }
      }
      await dropFailureTrigger();
      await dropInsertFailureTrigger();
    });

    afterAll(async () => {
      await dropFailureTrigger();
      await dropInsertFailureTrigger();
      await prisma?.$disconnect();
      if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previousDatabaseUrl;
    });

    it('measures task-owned synthetic raw ingress, duplicate batches, and bounded worker backlog', async () => {
      const sampleCount = 10;
      const eventsPerBatch = 40;
      const ingestionMs: number[] = [];
      const duplicateMs: number[] = [];
      const drainMs: number[] = [];
      const payloadBytesSamples: number[] = [];

      for (let sample = 0; sample < sampleCount; sample += 1) {
        const fixture = await createFixture(
          `wamid.p8_capacity_seed_${sample}=`,
        );
        const secrets: WhatsAppWebhookSecretResolver = {
          resolveSecret: () => Promise.resolve('synthetic-app-secret'),
        };
        const service = new WhatsAppWebhookService(prisma, secrets, limits);
        const app = Fastify({ logger: false });
        const gate = {
          acquire: () =>
            Promise.resolve({
              release: () => Promise.resolve(undefined),
              assertValid: () => Promise.resolve(undefined),
            }),
        };
        const host = {
          httpAdapter: { getInstance: () => app },
        } as unknown as HttpAdapterHost;
        new WhatsAppWebhookRoutes(
          host,
          service,
          gate as never,
        ).onApplicationBootstrap();
        await app.ready();

        try {
          const payload = statusPayload(
            fixture,
            'sent',
            `wamid.p8_capacity_seed_${sample}=`,
          );
          payload.entry[0].changes[0].value.statuses = Array.from(
            { length: eventsPerBatch },
            (_, index) => {
              const status = ['sent', 'delivered', 'read', 'failed'][index % 4];
              return {
                id: `wamid.p8_capacity_${sample}_${index}=`,
                status,
                timestamp: String(1749416383 + index),
                ...(status === 'failed'
                  ? {
                      errors: [
                        { code: 131049, title: 'synthetic provider text' },
                      ],
                    }
                  : {}),
              };
            },
          );
          if (sample === 0) {
            Object.assign(payload, { syntheticPadding: 'x'.repeat(2_900_000) });
          }
          const rawBody = Buffer.from(JSON.stringify(payload));
          payloadBytesSamples.push(rawBody.byteLength);
          expect(rawBody.byteLength).toBeLessThan(3_000_000);
          if (sample === 0)
            expect(rawBody.byteLength).toBeGreaterThan(2_900_000);
          const signature = `sha256=${createHmac(
            'sha256',
            'synthetic-app-secret',
          )
            .update(rawBody)
            .digest('hex')}`;
          const request = () =>
            app.inject({
              method: 'POST',
              url: `/api/v1/webhooks/whatsapp/phone/${fixture.integration.phoneNumberId}`,
              headers: {
                'content-type': 'application/json',
                'x-hub-signature-256': signature,
              },
              payload: rawBody,
            });

          const ingestionStart = performance.now();
          const accepted = await request();
          ingestionMs.push(performance.now() - ingestionStart);
          expect(accepted.statusCode).toBe(200);
          if (sample === 0) {
            const storedInbox = await prisma.whatsAppWebhookInbox.findMany({
              where: {
                tenantId: fixture.tenantId,
                integrationId: fixture.integration.id,
              },
            });
            expect(JSON.stringify(storedInbox)).not.toContain(
              'syntheticPadding',
            );
          }

          const duplicateStart = performance.now();
          const duplicate = await request();
          duplicateMs.push(performance.now() - duplicateStart);
          expect(duplicate.statusCode).toBe(200);

          const drainStart = performance.now();
          const firstBatch = await service.processPendingBatch({
            tenantId: fixture.tenantId,
            integrationId: fixture.integration.id,
          });
          const secondBatch = await service.processPendingBatch({
            tenantId: fixture.tenantId,
            integrationId: fixture.integration.id,
          });
          drainMs.push(performance.now() - drainStart);
          expect(
            firstBatch.processed +
              firstBatch.unresolved +
              firstBatch.conflicts +
              secondBatch.processed +
              secondBatch.unresolved +
              secondBatch.conflicts,
          ).toBe(eventsPerBatch);
        } finally {
          await app.close();
        }
      }

      const percentile = (values: number[], fraction: number): number => {
        const sorted = [...values].sort((left, right) => left - right);
        return sorted[Math.ceil(fraction * sorted.length) - 1] ?? 0;
      };
      const p50IngestMs = percentile(ingestionMs, 0.5);
      console.info(
        `[P8-SYNTHETIC-CAPACITY] ${JSON.stringify({
          environment:
            'task-owned PostgreSQL 17.6; single process; mocked concurrency gate; no provider calls',
          samples: sampleCount,
          eventsPerMixedBatch: eventsPerBatch,
          payloadBytesMin: Math.min(...payloadBytesSamples),
          payloadBytesMax: Math.max(...payloadBytesSamples),
          rawBodyLimitBytes: 3_000_000,
          ingestionP50Ms: Number(p50IngestMs.toFixed(2)),
          ingestionP95Ms: Number(percentile(ingestionMs, 0.95).toFixed(2)),
          ingestionP50EventsPerSecond: Math.round(
            eventsPerBatch / (p50IngestMs / 1000),
          ),
          duplicateAckP50Ms: Number(percentile(duplicateMs, 0.5).toFixed(2)),
          duplicateAckP95Ms: Number(percentile(duplicateMs, 0.95).toFixed(2)),
          twoBatchWorkerDrainP50Ms: Number(percentile(drainMs, 0.5).toFixed(2)),
          twoBatchWorkerDrainP95Ms: Number(
            percentile(drainMs, 0.95).toFixed(2),
          ),
          workerBatchSize: limits.workerBatchSize,
          deploymentSloOrReplicaClaim: false,
        })}`,
      );
    });

    it('durably persists normalized events before projection and links exact provider IDs', async () => {
      const fixture = await createFixture('wamid.p7_delivered_1=');
      const service = createService();
      const payload = statusPayload(
        fixture,
        'delivered',
        'wamid.p7_delivered_1=',
      );
      Object.assign(payload.entry[0].changes[0].value, {
        messages: [
          { from: '+2348000000000', text: { body: 'synthetic inbound body' } },
        ],
      });
      const raw = Buffer.from(JSON.stringify(payload));

      const accepted = await service.acceptAuthenticatedPayload(
        fixture.integration,
        payload,
        raw,
      );
      expect(accepted).toEqual({ persisted: 1, quarantined: 0 });
      const inbox = await prisma.whatsAppWebhookInbox.findFirstOrThrow({
        where: {
          tenantId: fixture.tenantId,
          integrationId: fixture.integration.id,
        },
      });
      expect(inbox).toMatchObject({
        messageId: fixture.messageId,
        providerMessageId: 'wamid.p7_delivered_1=',
        normalizedStatus: 'DELIVERED',
        authenticated: true,
        processingState: 'PENDING',
      });
      expect(JSON.stringify(inbox)).not.toContain('synthetic inbound body');
      expect(JSON.stringify(inbox)).not.toContain('+2348000000000');

      await expect(
        service.processPendingBatch({
          tenantId: fixture.tenantId,
          integrationId: fixture.integration.id,
        }),
      ).resolves.toEqual({ processed: 1, unresolved: 0, conflicts: 0 });
      const message = await prisma.whatsAppMessage.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: fixture.messageId },
        },
      });
      expect(message.deliveryStatus).toBe('DELIVERED');
      expect(message.deliveredAt?.toISOString()).toBe(
        '2025-06-08T20:59:43.000Z',
      );
    });

    it('deduplicates repeats and preserves monotonic read/sent evidence', async () => {
      const fixture = await createFixture('wamid.p7_read_2=');
      const service = createService();
      const read = statusPayload(fixture, 'read', 'wamid.p7_read_2=');
      const sent = statusPayload(fixture, 'sent', 'wamid.p7_read_2=');

      await service.acceptAuthenticatedPayload(
        fixture.integration,
        read,
        Buffer.from(JSON.stringify(read)),
      );
      await service.acceptAuthenticatedPayload(
        fixture.integration,
        sent,
        Buffer.from(JSON.stringify(sent)),
      );
      await expect(
        service.processPendingBatch({
          tenantId: fixture.tenantId,
          integrationId: fixture.integration.id,
        }),
      ).resolves.toEqual({ processed: 2, unresolved: 0, conflicts: 0 });
      const repeated = await service.acceptAuthenticatedPayload(
        fixture.integration,
        read,
        Buffer.from(JSON.stringify(read)),
      );
      expect(repeated).toEqual({ persisted: 0, quarantined: 0 });

      const message = await prisma.whatsAppMessage.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: fixture.messageId },
        },
      });
      expect(message.deliveryStatus).toBe('READ');
      expect(message.readAt?.toISOString()).toBe('2025-06-08T20:59:43.000Z');
      expect(message.sentAt?.toISOString()).toBe('2025-06-08T20:59:43.000Z');
      expect(message.deliveredAt).toBeNull();
      expect(
        await prisma.whatsAppWebhookInbox.count({
          where: {
            tenantId: fixture.tenantId,
            integrationId: fixture.integration.id,
          },
        }),
      ).toBe(2);
    });

    it('retains contradictory failure evidence and marks reconciliation without downgrade', async () => {
      const fixture = await createFixture('wamid.p7_conflict_3=');
      const service = createService();
      const delivered = statusPayload(
        fixture,
        'delivered',
        'wamid.p7_conflict_3=',
      );
      const failed = statusPayload(fixture, 'failed', 'wamid.p7_conflict_3=', {
        errors: [{ code: 131049, title: 'private provider text' }],
      });
      await service.acceptAuthenticatedPayload(
        fixture.integration,
        delivered,
        Buffer.from(JSON.stringify(delivered)),
      );
      await service.processPendingBatch({
        tenantId: fixture.tenantId,
        integrationId: fixture.integration.id,
      });
      await service.acceptAuthenticatedPayload(
        fixture.integration,
        failed,
        Buffer.from(JSON.stringify(failed)),
      );
      await expect(
        service.processPendingBatch({
          tenantId: fixture.tenantId,
          integrationId: fixture.integration.id,
        }),
      ).resolves.toEqual({ processed: 1, unresolved: 0, conflicts: 1 });

      const message = await prisma.whatsAppMessage.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: fixture.messageId },
        },
      });
      expect(message.deliveryStatus).toBe('DELIVERED');
      expect(message.reconciliationRequired).toBe(true);
      expect(message.reconciliationState).toBe('REQUIRED');
      const rows = await prisma.whatsAppWebhookInbox.findMany({
        where: {
          tenantId: fixture.tenantId,
          integrationId: fixture.integration.id,
        },
        orderBy: { receivedAt: 'asc' },
      });
      expect(rows).toHaveLength(2);
      expect(JSON.stringify(rows)).not.toContain('private provider text');
    });

    it('leaves unknown provider IDs unresolved, then rechecks exact acceptance evidence', async () => {
      const fixture = await createFixture(null);
      const service = createService();
      const providerMessageId = 'wamid.p7_late_acceptance_4=';
      const sent = statusPayload(fixture, 'sent', providerMessageId);
      await service.acceptAuthenticatedPayload(
        fixture.integration,
        sent,
        Buffer.from(JSON.stringify(sent)),
      );
      await expect(
        service.processPendingBatch({
          tenantId: fixture.tenantId,
          integrationId: fixture.integration.id,
        }),
      ).resolves.toEqual({ processed: 0, unresolved: 1, conflicts: 0 });

      const inboxBefore = await prisma.whatsAppWebhookInbox.findFirstOrThrow({
        where: {
          tenantId: fixture.tenantId,
          integrationId: fixture.integration.id,
        },
      });
      expect(inboxBefore.processingState).toBe('RECONCILIATION_REQUIRED');
      await prisma.whatsAppMessage.update({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: fixture.messageId },
        },
        data: {
          providerMessageId,
          submissionState: 'PROVIDER_ACCEPTED',
          deliveryStatus: 'ACCEPTED',
          acceptedAt: new Date(),
        },
      });
      await prisma.notificationRoutingDecision.update({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: fixture.routeId },
        },
        data: { submissionState: 'PROVIDER_ACCEPTED' },
      });

      await expect(
        service.reconcileUnmatchedBatch({
          tenantId: fixture.tenantId,
          integrationId: fixture.integration.id,
        }),
      ).resolves.toEqual({ processed: 1, unresolved: 0, conflicts: 0 });
      const message = await prisma.whatsAppMessage.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: fixture.messageId },
        },
      });
      expect(message.deliveryStatus).toBe('SENT');
      const inboxAfter = await prisma.whatsAppWebhookInbox.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: inboxBefore.id },
        },
      });
      expect(inboxAfter.processingState).toBe('PROCESSED');
      expect(inboxAfter.messageId).toBeNull();
    });

    it('keeps ambiguous exact provider IDs unresolved without mutating either message', async () => {
      const providerMessageId = 'wamid.p7_ambiguous_9=';
      const fixture = await createFixture(providerMessageId);
      const duplicateMessageId = await createDuplicateProviderMessage(
        fixture,
        providerMessageId,
      );
      const service = createService();
      const sent = statusPayload(fixture, 'sent', providerMessageId);
      await service.acceptAuthenticatedPayload(
        fixture.integration,
        sent,
        Buffer.from(JSON.stringify(sent)),
      );

      await expect(
        service.processPendingBatch({
          tenantId: fixture.tenantId,
          integrationId: fixture.integration.id,
        }),
      ).resolves.toEqual({ processed: 0, unresolved: 1, conflicts: 0 });
      const inbox = await prisma.whatsAppWebhookInbox.findFirstOrThrow({
        where: {
          tenantId: fixture.tenantId,
          integrationId: fixture.integration.id,
        },
      });
      expect(inbox).toMatchObject({
        messageId: null,
        processingState: 'RECONCILIATION_REQUIRED',
        safeProcessingErrorCategory: 'whatsapp.provider_message_ambiguous',
      });
      const messages = await prisma.whatsAppMessage.findMany({
        where: {
          tenantId: fixture.tenantId,
          integrationId: fixture.integration.id,
          id: { in: [fixture.messageId, duplicateMessageId] },
        },
        select: { deliveryStatus: true, sentAt: true },
      });
      expect(messages).toHaveLength(2);
      expect(
        messages.every((message) => message.deliveryStatus === 'ACCEPTED'),
      ).toBe(true);
      expect(messages.every((message) => message.sentAt === null)).toBe(true);
    });

    it('rolls back message projection and inbox state together after worker interruption', async () => {
      const fixture = await createFixture('wamid.p7_recovery_5=');
      const service = createService();
      const sent = statusPayload(fixture, 'sent', 'wamid.p7_recovery_5=');
      await service.acceptAuthenticatedPayload(
        fixture.integration,
        sent,
        Buffer.from(JSON.stringify(sent)),
      );
      await installFailureTrigger();

      await expect(
        service.processPendingBatch({
          tenantId: fixture.tenantId,
          integrationId: fixture.integration.id,
        }),
      ).rejects.toThrow();
      const afterFailure = await prisma.whatsAppMessage.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: fixture.messageId },
        },
      });
      const pending = await prisma.whatsAppWebhookInbox.findFirstOrThrow({
        where: {
          tenantId: fixture.tenantId,
          integrationId: fixture.integration.id,
        },
      });
      expect(afterFailure.deliveryStatus).toBe('ACCEPTED');
      expect(afterFailure.sentAt).toBeNull();
      expect(pending.processingState).toBe('PENDING');

      await dropFailureTrigger();
      await expect(
        service.processPendingBatch({
          tenantId: fixture.tenantId,
          integrationId: fixture.integration.id,
        }),
      ).resolves.toEqual({ processed: 1, unresolved: 0, conflicts: 0 });
      const recovered = await prisma.whatsAppMessage.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: fixture.messageId },
        },
      });
      expect(recovered.deliveryStatus).toBe('SENT');
    });

    it('returns non-2xx when real inbox persistence fails before acknowledgement', async () => {
      const providerMessageId = 'wamid.p7_route_persistence_failure_10=';
      const fixture = await createFixture(providerMessageId);
      const app: FastifyInstance = Fastify({ logger: false });
      const release = jest.fn();
      const gate = {
        acquire: jest.fn().mockResolvedValue({
          release,
          assertValid: jest.fn().mockResolvedValue(undefined),
        }),
      };
      const host = {
        httpAdapter: { getInstance: () => app },
      } as unknown as HttpAdapterHost;
      new WhatsAppWebhookRoutes(
        host,
        createService(),
        gate as never,
      ).onApplicationBootstrap();
      await app.ready();
      const payload = statusPayload(fixture, 'sent', providerMessageId);
      const rawBody = Buffer.from(JSON.stringify(payload));
      const signature = `sha256=${createHmac('sha256', 'synthetic-app-secret')
        .update(rawBody)
        .digest('hex')}`;

      try {
        await installInsertFailureTrigger();
        const response = await app.inject({
          method: 'POST',
          url: `/api/v1/webhooks/whatsapp/phone/${fixture.integration.phoneNumberId}`,
          headers: {
            'content-type': 'application/json',
            'x-hub-signature-256': signature,
          },
          payload: rawBody,
        });
        expect(response.statusCode).toBe(503);
        expect(response.body).not.toContain('synthetic P7 inbox write failure');
        expect(
          await prisma.whatsAppWebhookInbox.count({
            where: {
              tenantId: fixture.tenantId,
              integrationId: fixture.integration.id,
            },
          }),
        ).toBe(0);
      } finally {
        await dropInsertFailureTrigger();
        await app.close();
      }
    });

    it('checks deduplication before rejecting new evidence at capacity', async () => {
      const fixture = await createFixture('wamid.p7_capacity_6=');
      const capacityOne = new WhatsAppWebhookService(prisma, syntheticSecrets, {
        ...limits,
        maxPendingPerIntegration: 1,
        maxRetainedInboxRowsPerIntegration: 1,
      });
      const sent = statusPayload(fixture, 'sent', 'wamid.p7_capacity_6=');
      await capacityOne.acceptAuthenticatedPayload(
        fixture.integration,
        sent,
        Buffer.from(JSON.stringify(sent)),
      );
      await expect(
        capacityOne.acceptAuthenticatedPayload(
          fixture.integration,
          sent,
          Buffer.from(JSON.stringify(sent)),
        ),
      ).resolves.toEqual({ persisted: 0, quarantined: 0 });
      const delivered = statusPayload(
        fixture,
        'delivered',
        'wamid.p7_capacity_6=',
      );
      await expect(
        capacityOne.acceptAuthenticatedPayload(
          fixture.integration,
          delivered,
          Buffer.from(JSON.stringify(delivered)),
        ),
      ).rejects.toMatchObject({ statusCode: 503 });
      await capacityOne.processPendingBatch({
        tenantId: fixture.tenantId,
        integrationId: fixture.integration.id,
      });
      await expect(
        capacityOne.acceptAuthenticatedPayload(
          fixture.integration,
          delivered,
          Buffer.from(JSON.stringify(delivered)),
        ),
      ).rejects.toMatchObject({ statusCode: 503 });
    });

    it('counts quarantine rows against the retained inbox cap while duplicates bypass it', async () => {
      const fixture = await createFixture('wamid.p7_quarantine_capacity_8=');
      const capacityOne = new WhatsAppWebhookService(prisma, syntheticSecrets, {
        ...limits,
        maxRetainedInboxRowsPerIntegration: 1,
      });
      const unsupported = statusPayload(
        fixture,
        'played',
        'wamid.p7_quarantine_capacity_8=',
      );
      await expect(
        capacityOne.acceptAuthenticatedPayload(
          fixture.integration,
          unsupported,
          Buffer.from(JSON.stringify(unsupported)),
        ),
      ).resolves.toEqual({ persisted: 1, quarantined: 1 });
      await expect(
        capacityOne.acceptAuthenticatedPayload(
          fixture.integration,
          unsupported,
          Buffer.from(JSON.stringify(unsupported)),
        ),
      ).resolves.toEqual({ persisted: 0, quarantined: 0 });
      const sent = statusPayload(
        fixture,
        'sent',
        'wamid.p7_quarantine_capacity_8=',
      );
      await expect(
        capacityOne.acceptAuthenticatedPayload(
          fixture.integration,
          sent,
          Buffer.from(JSON.stringify(sent)),
        ),
      ).rejects.toMatchObject({ statusCode: 503 });
    });

    it('serializes competing intake at the retained inbox capacity boundary', async () => {
      const fixture = await createFixture(null);
      const capacityOne = new WhatsAppWebhookService(prisma, syntheticSecrets, {
        ...limits,
        maxRetainedInboxRowsPerIntegration: 1,
      });
      const first = statusPayload(fixture, 'sent', 'wamid.p7_capacity_race_a=');
      const second = statusPayload(
        fixture,
        'sent',
        'wamid.p7_capacity_race_b=',
      );
      const outcomes = await Promise.allSettled([
        capacityOne.acceptAuthenticatedPayload(
          fixture.integration,
          first,
          Buffer.from(JSON.stringify(first)),
        ),
        capacityOne.acceptAuthenticatedPayload(
          fixture.integration,
          second,
          Buffer.from(JSON.stringify(second)),
        ),
      ]);
      expect(
        outcomes.filter((outcome) => outcome.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(
        outcomes.filter((outcome) => outcome.status === 'rejected'),
      ).toHaveLength(1);
      expect(
        await prisma.whatsAppWebhookInbox.count({
          where: {
            tenantId: fixture.tenantId,
            integrationId: fixture.integration.id,
          },
        }),
      ).toBe(1);
    });

    it('stores unsupported statuses as normalized quarantine without message mutation', async () => {
      const fixture = await createFixture('wamid.p7_quarantine_7=');
      const service = createService();
      const unsupported = statusPayload(
        fixture,
        'played',
        'wamid.p7_quarantine_7=',
      );
      const result = await service.acceptAuthenticatedPayload(
        fixture.integration,
        unsupported,
        Buffer.from(JSON.stringify(unsupported)),
      );
      expect(result).toEqual({ persisted: 1, quarantined: 1 });
      const event = await prisma.whatsAppWebhookInbox.findFirstOrThrow({
        where: {
          tenantId: fixture.tenantId,
          integrationId: fixture.integration.id,
        },
      });
      expect(event).toMatchObject({
        normalizedStatus: 'UNSUPPORTED',
        processingState: 'QUARANTINED',
        authenticated: true,
      });
      const message = await prisma.whatsAppMessage.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: fixture.messageId },
        },
      });
      expect(message.deliveryStatus).toBe('ACCEPTED');
    });
  },
);

function createService(): WhatsAppWebhookService {
  return new WhatsAppWebhookService(prisma, syntheticSecrets, limits);
}

async function createFixture(providerMessageId: string | null): Promise<{
  tenantId: string;
  customerId: string;
  routeId: string;
  messageId: string;
  integration: WhatsAppWebhookIntegration;
}> {
  const tenantId = randomUUID();
  const branchId = randomUUID();
  const customerId = randomUUID();
  const integrationId = randomUUID();
  const routeId = randomUUID();
  const messageId = randomUUID();
  const wabaId = `${Date.now()}${Math.floor(Math.random() * 1_000_000)}`;
  const phoneNumberId = `${Date.now()}${Math.floor(Math.random() * 1_000_000)}`;
  const phoneE164 = `+234${String(Date.now()).slice(-10)}${Math.floor(Math.random() * 10)}`;

  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "Tenant" ("id", "name", "createdAt", "updatedAt")
    VALUES (${tenantId}, ${`p7-${tenantId.slice(0, 8)}`}, now(), now())
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "Branch" ("id", "tenantId", "name", "createdAt", "updatedAt")
    VALUES (${branchId}, ${tenantId}, 'P7 synthetic branch', now(), now())
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "Customer" (
      "id", "tenantId", "branchId", "fullName", "phoneE164", "createdAt", "updatedAt"
    ) VALUES (
      ${customerId}, ${tenantId}, ${branchId}, 'P7 synthetic customer', ${phoneE164}, now(), now()
    )
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "WhatsAppTenantIntegration" (
      "id", "tenantId", "wabaId", "phoneNumberId", "enabled",
      "appSecretReference", "verificationTokenReference", "createdAt"
    ) VALUES (
      ${integrationId}, ${tenantId}, ${wabaId}, ${phoneNumberId}, FALSE,
      'synthetic://app-secret', 'synthetic://verification-token', now()
    )
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "NotificationRoutingDecision" (
      "id", "tenantId", "customerId", "notificationType", "occurrenceId",
      "channel", "decision", "action", "reason", "submissionState", "intentDisposition"
    ) VALUES (
      ${routeId}, ${tenantId}, ${customerId}, 'earn-confirmed'::"NotificationType",
      ${randomUUID()}, 'WHATSAPP'::"NotificationChannel", 'ALLOW', 'SEND',
      'p7.synthetic', ${providerMessageId ? 'PROVIDER_ACCEPTED' : 'IN_FLIGHT'}::"NotificationSubmissionState",
      'OPEN'::"NotificationIntentDisposition"
    )
  `);
  await prisma.whatsAppMessage.create({
    data: {
      id: messageId,
      tenantId,
      customerId,
      routingDecisionId: routeId,
      integrationId,
      providerMessageId,
      submissionState: providerMessageId ? 'PROVIDER_ACCEPTED' : 'IN_FLIGHT',
      deliveryStatus: providerMessageId ? 'ACCEPTED' : 'QUEUED',
      acceptedAt: providerMessageId ? new Date() : null,
    },
  });
  return {
    tenantId,
    customerId,
    routeId,
    messageId,
    integration: {
      id: integrationId,
      tenantId,
      wabaId,
      phoneNumberId,
      appSecretReference: 'synthetic://app-secret',
      verificationTokenReference: 'synthetic://verification-token',
    },
  };
}

async function createDuplicateProviderMessage(
  fixture: {
    tenantId: string;
    customerId: string;
    integration: WhatsAppWebhookIntegration;
  },
  providerMessageId: string,
): Promise<string> {
  const routeId = randomUUID();
  const messageId = randomUUID();
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "NotificationRoutingDecision" (
      "id", "tenantId", "customerId", "notificationType", "occurrenceId",
      "channel", "decision", "action", "reason", "submissionState", "intentDisposition"
    ) VALUES (
      ${routeId}, ${fixture.tenantId}, ${fixture.customerId}, 'earn-confirmed'::"NotificationType",
      ${randomUUID()}, 'WHATSAPP'::"NotificationChannel", 'ALLOW', 'SEND',
      'p7.synthetic.ambiguous', 'PROVIDER_ACCEPTED'::"NotificationSubmissionState",
      'OPEN'::"NotificationIntentDisposition"
    )
  `);
  await prisma.whatsAppMessage.create({
    data: {
      id: messageId,
      tenantId: fixture.tenantId,
      customerId: fixture.customerId,
      routingDecisionId: routeId,
      integrationId: fixture.integration.id,
      providerMessageId,
      submissionState: 'PROVIDER_ACCEPTED',
      deliveryStatus: 'ACCEPTED',
      acceptedAt: new Date(),
    },
  });
  return messageId;
}

function statusPayload(
  fixture: { integration: WhatsAppWebhookIntegration },
  status: string,
  providerMessageId: string,
  extra: Record<string, unknown> = {},
) {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: fixture.integration.wabaId,
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: {
                phone_number_id: fixture.integration.phoneNumberId,
              },
              statuses: [
                {
                  id: providerMessageId,
                  status,
                  timestamp: '1749416383',
                  ...extra,
                },
              ],
            },
          },
        ],
      },
    ],
  };
}

async function installFailureTrigger(): Promise<void> {
  await dropFailureTrigger();
  await prisma.$executeRawUnsafe(`
    CREATE FUNCTION p7_test_fail_webhook_projection() RETURNS trigger AS $$
    BEGIN
      IF NEW."processingState" = 'PROCESSED' THEN
        RAISE EXCEPTION 'synthetic P7 worker interruption';
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER p7_test_fail_webhook_projection_trigger
    BEFORE UPDATE ON "WhatsAppWebhookInbox"
    FOR EACH ROW EXECUTE FUNCTION p7_test_fail_webhook_projection()
  `);
}

async function dropFailureTrigger(): Promise<void> {
  if (!prisma) return;
  await prisma.$executeRawUnsafe(
    'DROP TRIGGER IF EXISTS p7_test_fail_webhook_projection_trigger ON "WhatsAppWebhookInbox"',
  );
  await prisma.$executeRawUnsafe(
    'DROP FUNCTION IF EXISTS p7_test_fail_webhook_projection()',
  );
}

async function installInsertFailureTrigger(): Promise<void> {
  await dropInsertFailureTrigger();
  await prisma.$executeRawUnsafe(`
    CREATE FUNCTION p7_test_fail_webhook_insert() RETURNS trigger AS $$
    BEGIN
      RAISE EXCEPTION 'synthetic P7 inbox write failure';
    END;
    $$ LANGUAGE plpgsql
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER p7_test_fail_webhook_insert_trigger
    BEFORE INSERT ON "WhatsAppWebhookInbox"
    FOR EACH ROW EXECUTE FUNCTION p7_test_fail_webhook_insert()
  `);
}

async function dropInsertFailureTrigger(): Promise<void> {
  if (!prisma) return;
  await prisma.$executeRawUnsafe(
    'DROP TRIGGER IF EXISTS p7_test_fail_webhook_insert_trigger ON "WhatsAppWebhookInbox"',
  );
  await prisma.$executeRawUnsafe(
    'DROP FUNCTION IF EXISTS p7_test_fail_webhook_insert()',
  );
}
