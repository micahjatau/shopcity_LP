import { performance } from 'node:perf_hooks';
import { createClient } from 'redis';
import { RedisClientService } from '../src/common/redis/redis.client.service';
import { RequestThrottleService } from '../src/common/throttle/request-throttle.service';
import { WhatsAppWebhookIngressGate } from '../src/modules/notifications/whatsapp-webhook.routes';

const rawRedisUrl = process.env.SHOPCITY_P8C_REDIS_URL;
const enabled = rawRedisUrl !== undefined;
if (rawRedisUrl) {
  const target = new URL(rawRedisUrl);
  if (
    process.env.SHOPCITY_P8C_DISPOSABLE !== 'YES' ||
    target.protocol !== 'redis:' ||
    target.hostname !== '172.31.253.3' ||
    target.port !== '6379' ||
    target.username ||
    target.password ||
    target.search
  ) {
    throw new Error(
      'Refusing Redis capacity test outside its task-owned container',
    );
  }
}

const describeDisposable = enabled ? describe : describe.skip;
const concurrencyKey = 'whatsapp:webhook:concurrency:v1';
const attemptCount = 40;
const configuredCap = 2;

describeDisposable(
  'P8 synthetic Redis admission capacity (task-owned container only)',
  () => {
    let clients: RedisClientService[] = [];

    beforeEach(async () => {
      const flush = createClient({ url: rawRedisUrl! });
      await flush.connect();
      try {
        await flush.flushDb();
      } finally {
        await flush.quit();
      }
      const config = {
        get: (key: string) => (key === 'REDIS_URL' ? rawRedisUrl : undefined),
      };
      clients = Array.from(
        { length: 4 },
        () => new RedisClientService(config as never),
      );
    });

    afterEach(async () => {
      await Promise.all(
        clients.map((client) =>
          client.onModuleDestroy().catch(() => undefined),
        ),
      );
      clients = [];
    });

    it('admits exactly the configured concurrent cap across 40 independent clients', async () => {
      const gates = clients.map((client) => createGate(client));
      const startedAt = performance.now();
      const results = await Promise.allSettled(
        Array.from({ length: attemptCount }, (_, index) =>
          gates[index % gates.length].acquire(
            `synthetic-client-${index}`,
            true,
          ),
        ),
      );
      const elapsedMs = performance.now() - startedAt;
      const leases = results.flatMap((result) =>
        result.status === 'fulfilled' ? [result.value] : [],
      );
      const rejected = results.filter((result) => result.status === 'rejected');
      const activeCount = await clients[0].eval<number>(
        "return redis.call('ZCARD', KEYS[1])",
        [concurrencyKey],
        [],
      );

      expect(leases).toHaveLength(configuredCap);
      expect(rejected).toHaveLength(attemptCount - configuredCap);
      for (const result of rejected) {
        expect(result).toMatchObject({
          status: 'rejected',
          reason: { statusCode: 503 },
        });
      }
      expect(activeCount).toBe(configuredCap);

      console.log(
        `[P8-SYNTHETIC-REDIS-CAPACITY] ${JSON.stringify({
          attempts: attemptCount,
          independentRedisClients: clients.length,
          configuredConcurrencyCap: configuredCap,
          admitted: leases.length,
          rejected: rejected.length,
          activeLeasesAtPeak: activeCount,
          elapsedMs: Number(elapsedMs.toFixed(2)),
          scope:
            'task-owned internal Redis; not an SLO or process/replica test',
        })}`,
      );

      for (const lease of leases) lease.release();
      await waitForLeaseCount(clients[0], 0);
    });
  },
);

function createGate(redis: RedisClientService): WhatsAppWebhookIngressGate {
  const limits = {
    rateLimit: 100,
    rateWindowMs: 60_000,
    maxConcurrentRequests: configuredCap,
    concurrencyLeaseMs: 30_000,
    maxPendingPerIntegration: 100,
    maxRetainedInboxRowsPerIntegration: 500,
    workerBatchSize: 20,
  };
  return new WhatsAppWebhookIngressGate(
    new RequestThrottleService(redis),
    redis,
    limits,
  );
}

async function waitForLeaseCount(
  redis: RedisClientService,
  expected: number,
): Promise<void> {
  const deadline = Date.now() + 2_000;
  while (Date.now() < deadline) {
    const count = await redis.eval<number>(
      "return redis.call('ZCARD', KEYS[1])",
      [concurrencyKey],
      [],
    );
    if (count === expected) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('Semaphore lease count did not reach expected value');
}
