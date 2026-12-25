import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaService } from '../src/database/prisma.service';
import { PrismaWhatsAppCapacityAlertStateStore } from '../src/modules/notifications/whatsapp-capacity-alerts';
import {
  WhatsAppWebhookRequestError,
  WhatsAppWebhookService,
} from '../src/modules/notifications/whatsapp-webhook.service';

let container: Awaited<ReturnType<PostgreSqlContainer['start']>>;
let prisma: PrismaService;
let previousDatabaseUrl: string | undefined;

describe('P8 durable WhatsApp capacity state (task-owned PostgreSQL)', () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:17.6-alpine')
      .withResourcesQuota({ memory: 0.75, cpu: 1 })
      .start();
    previousDatabaseUrl = process.env.DATABASE_URL;
    const databaseUrl = new URL(container.getConnectionUri());
    databaseUrl.searchParams.set('schema', 'public');
    process.env.DATABASE_URL = databaseUrl.toString();

    try {
      execFileSync(
        resolve(process.cwd(), 'node_modules/.bin/prisma'),
        ['migrate', 'deploy', '--schema', 'prisma/schema.prisma'],
        {
          cwd: process.cwd(),
          env: { ...process.env, DATABASE_URL: databaseUrl.toString() },
          stdio: 'pipe',
        },
      );
    } catch {
      throw new Error('Task-owned capacity-state migration deploy failed');
    }

    prisma = new PrismaService();
    await prisma.$connect();
    const migration = await prisma.$queryRaw<Array<{ applied: boolean }>>`
      SELECT EXISTS (
        SELECT 1 FROM "_prisma_migrations"
        WHERE "migration_name" = '20261224150000_p8_webhook_capacity_state'
          AND "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL
      ) AS "applied"
    `;
    if (!migration[0]?.applied) {
      throw new Error('Task-owned capacity-state migration is not applied');
    }
  }, 300_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabaseUrl;
    await container?.stop();
  });

  it('serializes replica observations and keeps generation durable across restart', async () => {
    const tenantId = randomUUID();
    const integrationId = randomUUID();
    await prisma.tenant.create({
      data: { id: tenantId, name: `capacity-${tenantId.slice(0, 8)}` },
    });
    await prisma.whatsAppTenantIntegration.create({
      data: {
        id: integrationId,
        tenantId,
        wabaId: randomUUID(),
        phoneNumberId: randomUUID(),
        appSecretReference: 'synthetic-app-secret-reference',
        verificationTokenReference: 'synthetic-verification-reference',
      },
    });

    const input = {
      tenantId,
      integrationId,
      policyVersion: 'capacity-local-v1',
      state: 'WARNING' as const,
      pendingCount: 85,
      retainedCount: 200,
      pendingLimit: 100,
      retainedLimit: 500,
      pendingPercent: 85,
      retainedPercent: 40,
    };
    const firstReplica = new PrismaWhatsAppCapacityAlertStateStore(prisma);
    const secondReplica = new PrismaWhatsAppCapacityAlertStateStore(prisma);
    const results = await Promise.all([
      firstReplica.observe(input),
      secondReplica.observe(input),
    ]);

    expect(results.filter(Boolean)).toHaveLength(1);
    expect(results.find(Boolean)?.idempotencyKey).toBe(
      `whatsapp-capacity:${tenantId}:${integrationId}:1:WARNING`,
    );

    const persisted = await prisma.whatsAppCapacityAlertState.findUniqueOrThrow(
      {
        where: { tenantId_integrationId: { tenantId, integrationId } },
      },
    );
    expect(persisted).toMatchObject({
      state: 'WARNING',
      policyVersion: 'capacity-local-v1',
      generation: 1,
      pendingCount: 85,
      retainedCount: 200,
      pendingLimit: 100,
      retainedLimit: 500,
    });

    const restartedReplica = new PrismaWhatsAppCapacityAlertStateStore(prisma);
    await expect(restartedReplica.observe(input)).resolves.toBeNull();
    await expect(
      restartedReplica.observe({
        ...input,
        state: 'NORMAL',
        pendingCount: 0,
        retainedCount: 0,
        pendingPercent: 0,
        retainedPercent: 0,
      }),
    ).resolves.toMatchObject({
      state: 'NORMAL',
      idempotencyKey: `whatsapp-capacity:${tenantId}:${integrationId}:2:NORMAL`,
    });

    const otherTenantId = randomUUID();
    await prisma.tenant.create({
      data: {
        id: otherTenantId,
        name: `capacity-${otherTenantId.slice(0, 8)}`,
      },
    });
    expect(
      await prisma.whatsAppCapacityAlertState.findMany({
        where: { tenantId: otherTenantId },
      }),
    ).toEqual([]);
  });

  it('rolls back inbox evidence when a final pre-commit lease check fails', async () => {
    const tenantId = randomUUID();
    const integrationId = randomUUID();
    const wabaId = randomUUID();
    const phoneNumberId = randomUUID();
    const appSecretReference = 'synthetic-app-secret-reference';
    await prisma.tenant.create({
      data: { id: tenantId, name: `webhook-${tenantId.slice(0, 8)}` },
    });
    await prisma.whatsAppTenantIntegration.create({
      data: {
        id: integrationId,
        tenantId,
        wabaId,
        phoneNumberId,
        appSecretReference,
      },
    });

    const service = new WhatsAppWebhookService(
      prisma,
      { resolveSecret: () => Promise.resolve('synthetic-secret') },
      {
        rateLimit: 10,
        rateWindowMs: 60_000,
        maxConcurrentRequests: 2,
        concurrencyLeaseMs: 30_000,
        maxPendingPerIntegration: 100,
        maxRetainedInboxRowsPerIntegration: 500,
        workerBatchSize: 20,
      },
    );
    const body = {
      object: 'whatsapp_business_account',
      entry: [
        {
          id: wabaId,
          changes: [
            {
              field: 'messages',
              value: {
                messaging_product: 'whatsapp',
                metadata: { phone_number_id: phoneNumberId },
                statuses: [
                  {
                    id: `wamid.synthetic-${randomUUID()}`,
                    status: 'sent',
                    timestamp: '1766600000',
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const providerMessageId = body.entry[0].changes[0].value.statuses[0].id;
    let leaseChecks = 0;
    const assertLeaseValid = jest.fn(() => {
      leaseChecks += 1;
      return leaseChecks === 2
        ? Promise.reject(new WhatsAppWebhookRequestError(503))
        : Promise.resolve();
    });

    await expect(
      service.acceptAuthenticatedPayload(
        {
          id: integrationId,
          tenantId,
          wabaId,
          phoneNumberId,
          appSecretReference,
          verificationTokenReference: null,
        },
        body,
        Buffer.from(JSON.stringify(body)),
        assertLeaseValid,
      ),
    ).rejects.toMatchObject({ statusCode: 503 });

    expect(assertLeaseValid).toHaveBeenCalledTimes(2);
    await expect(
      prisma.whatsAppWebhookInbox.count({
        where: { tenantId, integrationId, providerMessageId },
      }),
    ).resolves.toBe(0);
  });
});
