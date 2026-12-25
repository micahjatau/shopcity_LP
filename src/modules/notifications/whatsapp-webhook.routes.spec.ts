import Fastify, { FastifyInstance } from 'fastify';
import { HttpAdapterHost } from '@nestjs/core';
import {
  WhatsAppWebhookIngressGate,
  WhatsAppWebhookRoutes,
} from './whatsapp-webhook.routes';
import {
  WHATSAPP_WEBHOOK_BODY_LIMIT_BYTES,
  WhatsAppWebhookIntegration,
  WhatsAppWebhookRequestError,
} from './whatsapp-webhook.service';

const integration: WhatsAppWebhookIntegration = {
  id: 'integration-1',
  tenantId: 'tenant-1',
  wabaId: '102290129340398',
  phoneNumberId: '106540352242922',
  appSecretReference: 'secret://app/1',
  verificationTokenReference: 'secret://verify/1',
};

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('WhatsAppWebhookRoutes', () => {
  let app: FastifyInstance;
  let service: {
    findIntegrationByPhoneNumber: jest.Mock;
    verifyChallenge: jest.Mock;
    verifyRawSignature: jest.Mock;
    acceptAuthenticatedPayload: jest.Mock;
  };
  let gate: { acquire: jest.Mock };
  let release: jest.Mock;
  let assertLeaseValid: jest.Mock;

  beforeEach(async () => {
    app = Fastify({ logger: false });
    release = jest.fn();
    assertLeaseValid = jest.fn().mockResolvedValue(undefined);
    service = {
      findIntegrationByPhoneNumber: jest.fn().mockResolvedValue(integration),
      verifyChallenge: jest.fn().mockResolvedValue('synthetic-challenge'),
      verifyRawSignature: jest.fn().mockResolvedValue(true),
      acceptAuthenticatedPayload: jest.fn().mockResolvedValue({
        persisted: 1,
        quarantined: 0,
      }),
    };
    gate = {
      acquire: jest.fn().mockResolvedValue({
        release,
        assertValid: assertLeaseValid,
      }),
    };
    const host = {
      httpAdapter: {
        getInstance: () => app,
      },
    } as unknown as HttpAdapterHost;
    new WhatsAppWebhookRoutes(
      host,
      service as never,
      gate as unknown as WhatsAppWebhookIngressGate,
    ).onApplicationBootstrap();
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it('applies ingress bounds before database lookup and releases unknown IDs', async () => {
    service.findIntegrationByPhoneNumber.mockResolvedValue(null);
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/webhooks/whatsapp/phone/unknown-phone-id?hub.mode=subscribe&hub.challenge=synthetic-challenge&hub.verify_token=synthetic-token',
    });

    expect(response.statusCode).toBe(404);
    expect(gate.acquire).toHaveBeenCalledWith('unknown-phone-id', false);
    expect(gate.acquire.mock.invocationCallOrder[0]).toBeLessThan(
      service.findIntegrationByPhoneNumber.mock.invocationCallOrder[0],
    );
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('does not query the registry when the ingress gate rejects', async () => {
    gate.acquire.mockRejectedValue(new WhatsAppWebhookRequestError(503));
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/webhooks/whatsapp/phone/106540352242922?hub.mode=subscribe&hub.challenge=synthetic-challenge&hub.verify_token=synthetic-token',
    });

    expect(response.statusCode).toBe(503);
    expect(service.findIntegrationByPhoneNumber).not.toHaveBeenCalled();
  });

  it('returns only the verified GET challenge as plain text', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/webhooks/whatsapp/phone/106540352242922?hub.mode=subscribe&hub.challenge=synthetic-challenge&hub.verify_token=synthetic-token',
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/plain');
    expect(response.body).toBe('synthetic-challenge');
    expect(service.verifyChallenge).toHaveBeenCalledWith(
      integration,
      'subscribe',
      'synthetic-challenge',
      'synthetic-token',
    );
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('verifies exact bytes before passing the parsed body to durable intake', async () => {
    const raw = Buffer.from(
      '{ "object":"whatsapp_business_account", "entry":[] }',
      'utf8',
    );
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/whatsapp/phone/106540352242922',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': `sha256=${'a'.repeat(64)}`,
      },
      payload: raw,
    });

    expect(response.statusCode).toBe(200);
    expect(service.verifyRawSignature).toHaveBeenCalledWith(
      integration,
      raw,
      `sha256=${'a'.repeat(64)}`,
    );
    expect(service.acceptAuthenticatedPayload).toHaveBeenCalledWith(
      integration,
      { object: 'whatsapp_business_account', entry: [] },
      raw,
      expect.any(Function),
    );
    expect(assertLeaseValid).toHaveBeenCalled();
    expect(response.body).toBe('EVENT_RECEIVED');
  });

  it('rejects lease loss before intake and does not commit webhook evidence', async () => {
    assertLeaseValid.mockRejectedValue(new WhatsAppWebhookRequestError(503));
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/whatsapp/phone/106540352242922',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': `sha256=${'a'.repeat(64)}`,
      },
      payload: Buffer.from('{"object":"whatsapp_business_account","entry":[]}'),
    });

    expect(response.statusCode).toBe(503);
    expect(service.acceptAuthenticatedPayload).not.toHaveBeenCalled();
  });

  it('does not acknowledge until durable intake has completed', async () => {
    const intake = deferred<{ persisted: number; quarantined: number }>();
    const entered = deferred<void>();
    service.acceptAuthenticatedPayload.mockImplementation(() => {
      entered.resolve();
      return intake.promise;
    });
    const raw = Buffer.from(
      '{"object":"whatsapp_business_account","entry":[]}',
    );
    let completed = false;
    const responsePromise = app
      .inject({
        method: 'POST',
        url: '/api/v1/webhooks/whatsapp/phone/106540352242922',
        headers: {
          'content-type': 'application/json',
          'x-hub-signature-256': `sha256=${'b'.repeat(64)}`,
        },
        payload: raw,
      })
      .then((response) => {
        completed = true;
        return response;
      });

    await entered.promise;
    expect(completed).toBe(false);
    intake.resolve({ persisted: 1, quarantined: 0 });
    expect((await responsePromise).statusCode).toBe(200);
  });

  it('rejects invalid signatures without calling intake', async () => {
    service.verifyRawSignature.mockResolvedValue(false);
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/whatsapp/phone/106540352242922',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': `sha256=${'c'.repeat(64)}`,
      },
      payload: Buffer.from('{"object":"whatsapp_business_account","entry":[]}'),
    });

    expect(response.statusCode).toBe(401);
    expect(service.acceptAuthenticatedPayload).not.toHaveBeenCalled();
  });

  it('enforces the route-scoped raw body limit', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/whatsapp/phone/106540352242922',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': `sha256=${'d'.repeat(64)}`,
      },
      payload: Buffer.alloc(WHATSAPP_WEBHOOK_BODY_LIMIT_BYTES + 1, 0x20),
    });

    expect(response.statusCode).toBe(413);
    expect(service.verifyRawSignature).not.toHaveBeenCalled();
    expect(service.acceptAuthenticatedPayload).not.toHaveBeenCalled();
  });

  it('does not expose internal errors from intake', async () => {
    service.acceptAuthenticatedPayload.mockRejectedValue(
      new Error('synthetic database detail'),
    );
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/whatsapp/phone/106540352242922',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': `sha256=${'e'.repeat(64)}`,
      },
      payload: Buffer.from('{"object":"whatsapp_business_account","entry":[]}'),
    });

    expect(response.statusCode).toBe(503);
    expect(response.body).not.toContain('synthetic database detail');
  });
});

describe('WhatsAppWebhookIngressGate', () => {
  const configuredLimits = {
    rateLimit: 10,
    rateWindowMs: 60_000,
    maxConcurrentRequests: 1,
    concurrencyLeaseMs: 30_000,
    maxPendingPerIntegration: 100,
    maxRetainedInboxRowsPerIntegration: 500,
    workerBatchSize: 20,
  };
  let consume: jest.MockedFunction<
    (
      key: string,
      limit: number,
      windowMs: number,
    ) => Promise<{ allowed: boolean }>
  >;
  type RedisEval = (
    script: string,
    keys: string[],
    args: Array<string | number>,
  ) => Promise<number>;
  let redisEval: jest.MockedFunction<RedisEval>;
  let gate: WhatsAppWebhookIngressGate;

  beforeEach(() => {
    consume = jest.fn().mockResolvedValue({ allowed: true });
    redisEval = jest
      .fn<Promise<number>, Parameters<RedisEval>>()
      .mockResolvedValue(1);
    gate = new WhatsAppWebhookIngressGate(
      { consume } as never,
      { eval: redisEval } as never,
      configuredLimits,
    );
  });

  it('fails closed when finite POST limits are absent', async () => {
    gate = new WhatsAppWebhookIngressGate(
      { consume } as never,
      { eval: redisEval } as never,
      {
        ...configuredLimits,
        concurrencyLeaseMs: null,
        maxRetainedInboxRowsPerIntegration: null,
      },
    );
    await expect(
      gate.acquire(integration.phoneNumberId, true),
    ).rejects.toMatchObject({ statusCode: 503 });
    expect(consume).not.toHaveBeenCalled();
    expect(redisEval).not.toHaveBeenCalled();
  });

  it('takes, renews and token-releases a Redis lease around rate limiting', async () => {
    const lease = await gate.acquire(integration.phoneNumberId, true);
    expect(redisEval).toHaveBeenCalledTimes(1);
    expect(redisEval.mock.calls[0][0]).toContain('ZREMRANGEBYSCORE');
    expect(redisEval.mock.calls[0][1]).toEqual([
      'whatsapp:webhook:concurrency:v1',
      'whatsapp:webhook:concurrency-config:v1',
    ]);
    expect(consume).toHaveBeenCalledTimes(1);
    expect(consume.mock.calls[0][0]).toMatch(/^whatsapp:webhook:rate:v1:/);
    expect(consume.mock.calls[0][0]).not.toContain(integration.phoneNumberId);

    await lease.assertValid();
    expect(redisEval).toHaveBeenCalledTimes(2);
    expect(redisEval.mock.calls[1][0]).toContain('ZSCORE');
    lease.release();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(redisEval).toHaveBeenCalledTimes(3);
    expect(redisEval.mock.calls[2][0]).toContain('ZREM');
    await expect(lease.assertValid()).rejects.toMatchObject({
      statusCode: 503,
    });
  });

  it('fails closed when another replica configured a different concurrency cap', async () => {
    redisEval.mockResolvedValueOnce(-1);
    await expect(
      gate.acquire(integration.phoneNumberId, true),
    ).rejects.toMatchObject({ statusCode: 503 });
    expect(consume).not.toHaveBeenCalled();
  });

  it('fails closed when a lease is lost before intake', async () => {
    redisEval.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    const lease = await gate.acquire(integration.phoneNumberId, true);
    await expect(lease.assertValid()).rejects.toMatchObject({
      statusCode: 503,
    });
    lease.release();
  });

  it('returns 429 when the Redis rate limit denies and releases the lease', async () => {
    consume.mockResolvedValueOnce({ allowed: false });
    await expect(
      gate.acquire(integration.phoneNumberId, true),
    ).rejects.toMatchObject({ statusCode: 429 });
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(redisEval.mock.calls.some((call) => call[0].includes('ZREM'))).toBe(
      true,
    );
  });

  it('fails closed on Redis errors without calling the rate limiter', async () => {
    redisEval.mockRejectedValueOnce(new Error('synthetic Redis detail'));
    await expect(
      gate.acquire(integration.phoneNumberId, true),
    ).rejects.toBeInstanceOf(WhatsAppWebhookRequestError);
    expect(consume).not.toHaveBeenCalled();
  });
});
