import { RedisClientService } from '../src/common/redis/redis.client.service';
import { RequestThrottleService } from '../src/common/throttle/request-throttle.service';
import { WhatsAppWebhookIngressGate } from '../src/modules/notifications/whatsapp-webhook.routes';
import { WhatsAppWebhookRequestError } from '../src/modules/notifications/whatsapp-webhook.service';
import { createRedisTestEnvironment } from './support/redis-testcontainer';
import type { RedisTestEnvironment } from './support/redis-testcontainer';

const concurrencyKey = 'whatsapp:webhook:concurrency:v1';

describe('deployment-wide WhatsApp webhook semaphore (task-owned Redis)', () => {
  let environment: RedisTestEnvironment;
  let redisA: RedisClientService;
  let redisB: RedisClientService;

  beforeAll(async () => {
    environment = await createRedisTestEnvironment();
  });

  beforeEach(async () => {
    await environment.flushDb();
    const config = {
      get: (key: string) =>
        key === 'REDIS_URL' ? environment.redisUrl : undefined,
    };
    redisA = new RedisClientService(config as never);
    redisB = new RedisClientService(config as never);
  });

  afterEach(async () => {
    await Promise.all([
      redisA?.onModuleDestroy().catch(() => undefined),
      redisB?.onModuleDestroy().catch(() => undefined),
    ]);
  });

  afterAll(async () => {
    await environment?.close();
  });

  it('enforces one deployment-wide cap across independent ingress instances', async () => {
    const first = createGate(redisA, 1, 1_000);
    const second = createGate(redisB, 1, 1_000);
    const firstLease = await first.acquire('synthetic-phone-a', true);

    await expect(
      second.acquire('synthetic-phone-b', true),
    ).rejects.toMatchObject({ statusCode: 503 });
    firstLease.release();
    await waitForLeaseCount(redisB, 0);

    const secondLease = await second.acquire('synthetic-phone-b', true);
    secondLease.release();
    await waitForLeaseCount(redisA, 0);
  });

  it('fails closed when replicas disagree about the active concurrency cap', async () => {
    const firstLease = await createGate(redisA, 2, 1_000).acquire(
      'synthetic-phone-a',
      true,
    );
    await expect(
      createGate(redisB, 3, 1_000).acquire('synthetic-phone-b', true),
    ).rejects.toMatchObject({ statusCode: 503 });
    firstLease.release();
  });

  it('renews live leases, reclaims expired leases, and keeps release token-scoped', async () => {
    const first = createGate(redisA, 1, 300);
    const second = createGate(redisB, 1, 300);
    const firstLease = await first.acquire('synthetic-phone-a', true);

    await delay(450);
    await expect(
      second.acquire('synthetic-phone-b', true),
    ).rejects.toMatchObject({ statusCode: 503 });

    const blockUntil = Date.now() + 400;
    while (Date.now() < blockUntil) {
      // Deliberately model a stalled process event loop; renewal cannot run.
    }
    const replacementLease = await second.acquire('synthetic-phone-b', true);
    await expect(firstLease.assertValid()).rejects.toBeInstanceOf(
      WhatsAppWebhookRequestError,
    );

    firstLease.release();
    await expect(
      first.acquire('synthetic-phone-a', true),
    ).rejects.toMatchObject({ statusCode: 503 });
    await replacementLease.assertValid();
    replacementLease.release();
    await waitForLeaseCount(redisA, 0);
  });
});

function createGate(
  redis: RedisClientService,
  maxConcurrentRequests: number,
  concurrencyLeaseMs: number,
): WhatsAppWebhookIngressGate {
  const limits = {
    rateLimit: 100,
    rateWindowMs: 60_000,
    maxConcurrentRequests,
    concurrencyLeaseMs,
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
    await delay(10);
  }
  throw new Error('Semaphore lease count did not reach expected value');
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
