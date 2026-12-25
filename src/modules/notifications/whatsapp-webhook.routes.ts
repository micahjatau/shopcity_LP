import {
  Inject,
  Injectable,
  OnApplicationBootstrap,
  Optional,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type {
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
  preParsingHookHandler,
} from 'fastify';
import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { RedisClientService } from '../../common/redis/redis.client.service';
import { RequestThrottleService } from '../../common/throttle/request-throttle.service';
import { WhatsAppOperationsSignals } from './whatsapp-operations.signals';
import {
  WHATSAPP_WEBHOOK_BODY_LIMIT_BYTES,
  WHATSAPP_WEBHOOK_LIMITS,
  WhatsAppWebhookRequestError,
  WhatsAppWebhookService,
} from './whatsapp-webhook.service';
import type {
  WhatsAppWebhookIntegration,
  WhatsAppWebhookLimits,
} from './whatsapp-webhook.service';

type WebhookParams = { phoneNumberId: string };
type WebhookQuery = Record<string, unknown>;
type WebhookRequest = FastifyRequest<{
  Params: WebhookParams;
  Querystring: WebhookQuery;
}> & {
  shopcityWhatsAppWebhook?: RequestContext;
};

type IngressLease = {
  release: () => void;
  assertValid: () => Promise<void>;
};

type RequestContext = IngressLease & {
  integration: WhatsAppWebhookIntegration;
  rawBody?: Buffer;
};

const CONCURRENCY_LEASE_KEY = 'whatsapp:webhook:concurrency:v1';
const CONCURRENCY_CONFIG_KEY = 'whatsapp:webhook:concurrency-config:v1';

@Injectable()
export class WhatsAppWebhookIngressGate {
  constructor(
    private readonly throttle: RequestThrottleService,
    private readonly redis: RedisClientService,
    @Inject(WHATSAPP_WEBHOOK_LIMITS)
    private readonly limits: WhatsAppWebhookLimits,
    @Optional() private readonly signals?: WhatsAppOperationsSignals,
  ) {}

  async acquire(
    phoneNumberId: string,
    requireProcessingLimits: boolean,
  ): Promise<IngressLease> {
    const {
      rateLimit,
      rateWindowMs,
      maxConcurrentRequests,
      concurrencyLeaseMs,
    } = this.limits;
    if (
      !isPositiveInteger(rateLimit) ||
      !isPositiveInteger(rateWindowMs) ||
      !isPositiveInteger(maxConcurrentRequests) ||
      !isPositiveInteger(concurrencyLeaseMs) ||
      (requireProcessingLimits &&
        (!isPositiveInteger(this.limits.maxPendingPerIntegration) ||
          !isPositiveInteger(this.limits.maxRetainedInboxRowsPerIntegration) ||
          !isPositiveInteger(this.limits.workerBatchSize)))
    ) {
      throw new WhatsAppWebhookRequestError(503);
    }

    const lease = await this.acquireDistributedLease(
      maxConcurrentRequests,
      concurrencyLeaseMs,
    );
    try {
      const limiterKey = createHash('sha256')
        .update(phoneNumberId, 'utf8')
        .digest('hex')
        .slice(0, 32);
      const result = await this.throttle.consume(
        `whatsapp:webhook:rate:v1:${limiterKey}`,
        rateLimit,
        rateWindowMs,
      );
      if (!result.allowed) {
        this.signals?.increment('webhook.rate_limited');
        lease.release();
        throw new WhatsAppWebhookRequestError(429);
      }
      return lease;
    } catch (error) {
      lease.release();
      if (error instanceof WhatsAppWebhookRequestError) throw error;
      this.signals?.increment('webhook.dependency_failure');
      throw new WhatsAppWebhookRequestError(503);
    }
  }

  private async acquireDistributedLease(
    maxConcurrentRequests: number,
    leaseMs: number,
  ): Promise<IngressLease> {
    const token = randomUUID();
    let acquired: number;
    try {
      acquired = await this.redis.eval<number>(
        ACQUIRE_CONCURRENCY_LEASE_SCRIPT,
        [CONCURRENCY_LEASE_KEY, CONCURRENCY_CONFIG_KEY],
        [maxConcurrentRequests, leaseMs, token],
      );
    } catch {
      this.signals?.increment('webhook.dependency_failure');
      throw new WhatsAppWebhookRequestError(503);
    }
    if (acquired !== 1) {
      this.signals?.increment(
        acquired === -1
          ? 'webhook.concurrency_configuration_mismatch'
          : 'webhook.concurrency_rejected',
      );
      throw new WhatsAppWebhookRequestError(503);
    }

    let released = false;
    let lost = false;
    const renew = async (): Promise<boolean> => {
      try {
        const renewed = await this.redis.eval<number>(
          RENEW_CONCURRENCY_LEASE_SCRIPT,
          [CONCURRENCY_LEASE_KEY, CONCURRENCY_CONFIG_KEY],
          [maxConcurrentRequests, leaseMs, token],
        );
        lost = renewed !== 1;
        if (lost) this.signals?.increment('webhook.concurrency_lease_lost');
        return !lost;
      } catch {
        lost = true;
        this.signals?.increment('webhook.dependency_failure');
        return false;
      }
    };
    const renewalTimer = setInterval(
      () => void renew(),
      Math.max(10, Math.floor(leaseMs / 3)),
    );
    renewalTimer.unref?.();

    return {
      release: () => {
        if (released) return;
        released = true;
        clearInterval(renewalTimer);
        void this.redis
          .eval<number>(
            RELEASE_CONCURRENCY_LEASE_SCRIPT,
            [CONCURRENCY_LEASE_KEY, CONCURRENCY_CONFIG_KEY],
            [token],
          )
          .catch(() => this.signals?.increment('webhook.dependency_failure'));
      },
      assertValid: async () => {
        if (released || !(await renew())) {
          throw new WhatsAppWebhookRequestError(503);
        }
      },
    };
  }
}

@Injectable()
export class WhatsAppWebhookRoutes implements OnApplicationBootstrap {
  constructor(
    private readonly httpAdapterHost: HttpAdapterHost,
    private readonly service: WhatsAppWebhookService,
    private readonly gate: WhatsAppWebhookIngressGate,
    @Optional() private readonly signals?: WhatsAppOperationsSignals,
  ) {}

  onApplicationBootstrap(): void {
    const fastify =
      this.httpAdapterHost.httpAdapter.getInstance<FastifyInstance>();
    const url = '/api/v1/webhooks/whatsapp/phone/:phoneNumberId';
    fastify.route({
      method: 'GET',
      url,
      handler: (request, reply) =>
        this.handleVerification(request as WebhookRequest, reply),
      onRequest: (request, _reply, done) =>
        this.admitWithCallback(request as WebhookRequest, done, false),
      onResponse: (request) => this.release(request as WebhookRequest),
      onRequestAbort: (request) => this.release(request as WebhookRequest),
      errorHandler: (error, _request, reply) => {
        this.sendSafeError(error, reply);
      },
    });
    fastify.route({
      method: 'POST',
      url,
      bodyLimit: WHATSAPP_WEBHOOK_BODY_LIMIT_BYTES,
      onRequest: (request, _reply, done) =>
        this.admitWithCallback(request as WebhookRequest, done, true),
      preParsing: this.authenticateRawBody,
      onResponse: (request) => this.release(request as WebhookRequest),
      onRequestAbort: (request) => this.release(request as WebhookRequest),
      errorHandler: (error, _request, reply) => {
        this.sendSafeError(error, reply);
      },
      handler: (request, reply) =>
        this.handleStatus(request as WebhookRequest, reply),
    });
  }

  private readonly authenticateRawBody: preParsingHookHandler = async (
    request,
    _reply,
    payload,
  ) => {
    const typedRequest = request as WebhookRequest;
    const context = typedRequest.shopcityWhatsAppWebhook;
    if (!context) throw new WhatsAppWebhookRequestError(503);

    const contentEncoding = typedRequest.headers['content-encoding'];
    if (contentEncoding && contentEncoding !== 'identity') {
      throw new WhatsAppWebhookRequestError(415);
    }
    const contentLength = typedRequest.headers['content-length'];
    if (typeof contentLength === 'string' && /^\d+$/.test(contentLength)) {
      if (Number(contentLength) > WHATSAPP_WEBHOOK_BODY_LIMIT_BYTES) {
        throw new WhatsAppWebhookRequestError(413);
      }
    }
    const rawBody = await readBoundedBody(payload);
    const valid = await this.service.verifyRawSignature(
      context.integration,
      rawBody,
      typedRequest.headers['x-hub-signature-256'],
    );
    if (!valid) {
      this.signals?.increment('webhook.signature_rejected');
      throw new WhatsAppWebhookRequestError(401);
    }

    context.rawBody = rawBody;
    const replay = Readable.from([rawBody]) as Readable & {
      receivedEncodedLength: number;
    };
    replay.receivedEncodedLength = rawBody.length;
    return replay;
  };

  private admitWithCallback(
    request: WebhookRequest,
    done: (error?: Error | null) => void,
    requireProcessingLimits: boolean,
  ): void {
    void this.admit(request, requireProcessingLimits)
      .then(() => done())
      .catch((error: unknown) =>
        done(
          error instanceof Error ? error : new WhatsAppWebhookRequestError(503),
        ),
      );
  }

  private async admit(
    request: WebhookRequest,
    requireProcessingLimits: boolean,
  ): Promise<void> {
    const phoneNumberId = request.params.phoneNumberId;
    const lease = await this.gate.acquire(
      phoneNumberId,
      requireProcessingLimits,
    );
    try {
      const integration =
        await this.service.findIntegrationByPhoneNumber(phoneNumberId);
      if (!integration) throw new WhatsAppWebhookRequestError(404);
      request.shopcityWhatsAppWebhook = { ...lease, integration };
    } catch (error) {
      lease.release();
      throw error;
    }
  }

  private release(request: WebhookRequest): void {
    request.shopcityWhatsAppWebhook?.release();
  }

  private handleVerification(
    request: WebhookRequest,
    reply: FastifyReply,
  ): void {
    const context = request.shopcityWhatsAppWebhook;
    if (!context) {
      this.sendSafeError(new WhatsAppWebhookRequestError(503), reply);
      return;
    }
    const query = request.query;
    void this.service
      .verifyChallenge(
        context.integration,
        query['hub.mode'],
        query['hub.challenge'],
        query['hub.verify_token'],
      )
      .then((challenge) =>
        reply
          .code(200)
          .header('cache-control', 'no-store')
          .type('text/plain')
          .send(challenge),
      )
      .catch((error: unknown) =>
        this.sendSafeError(
          error instanceof Error
            ? error
            : new Error('Webhook verification failed'),
          reply,
        ),
      );
  }

  private handleStatus(request: WebhookRequest, reply: FastifyReply): void {
    const context = request.shopcityWhatsAppWebhook;
    if (!context?.rawBody) {
      this.sendSafeError(new WhatsAppWebhookRequestError(400), reply);
      return;
    }
    void context
      .assertValid()
      .then(() =>
        this.service.acceptAuthenticatedPayload(
          context.integration,
          request.body,
          context.rawBody as Buffer,
          () => context.assertValid(),
        ),
      )
      .then(() =>
        reply
          .code(200)
          .header('cache-control', 'no-store')
          .type('text/plain')
          .send('EVENT_RECEIVED'),
      )
      .catch((error: unknown) =>
        this.sendSafeError(
          error instanceof Error ? error : new Error('Webhook intake failed'),
          reply,
        ),
      );
  }

  private sendSafeError(
    error: Error & { statusCode?: number },
    reply: FastifyReply,
  ) {
    const statusCode =
      error instanceof WhatsAppWebhookRequestError
        ? error.statusCode
        : error.statusCode === 413
          ? 413
          : error.statusCode === 415
            ? 415
            : 503;
    if (!(error instanceof WhatsAppWebhookRequestError) && statusCode === 503) {
      this.signals?.increment('webhook.dependency_failure');
    }
    return reply.code(statusCode).header('cache-control', 'no-store').send();
  }
}

async function readBoundedBody(
  payload: NodeJS.ReadableStream,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of payload as AsyncIterable<Buffer | string>) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += bytes.length;
    if (length > WHATSAPP_WEBHOOK_BODY_LIMIT_BYTES) {
      throw new WhatsAppWebhookRequestError(413);
    }
    chunks.push(bytes);
  }
  return Buffer.concat(chunks, length);
}

function isPositiveInteger(value: number | null): value is number {
  return value !== null && Number.isSafeInteger(value) && value > 0;
}

const ACQUIRE_CONCURRENCY_LEASE_SCRIPT = `
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
local limit = tonumber(ARGV[1])
local leaseMs = tonumber(ARGV[2])
local token = ARGV[3]
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now)
local active = redis.call('ZCARD', KEYS[1])
local configuredLimit = redis.call('GET', KEYS[2])
if active > 0 and (not configuredLimit or tonumber(configuredLimit) ~= limit) then
  return -1
end
if active >= limit then return 0 end
redis.call('ZADD', KEYS[1], now + leaseMs, token)
redis.call('PEXPIRE', KEYS[1], leaseMs * 2)
redis.call('SET', KEYS[2], tostring(limit), 'PX', leaseMs * 2)
return 1
`;

const RENEW_CONCURRENCY_LEASE_SCRIPT = `
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
local limit = tonumber(ARGV[1])
local leaseMs = tonumber(ARGV[2])
local token = ARGV[3]
local configuredLimit = redis.call('GET', KEYS[2])
if not configuredLimit or tonumber(configuredLimit) ~= limit then return 0 end
local score = redis.call('ZSCORE', KEYS[1], token)
if not score or tonumber(score) <= now then
  redis.call('ZREM', KEYS[1], token)
  return 0
end
redis.call('ZADD', KEYS[1], now + leaseMs, token)
redis.call('PEXPIRE', KEYS[1], leaseMs * 2)
redis.call('PEXPIRE', KEYS[2], leaseMs * 2)
return 1
`;

const RELEASE_CONCURRENCY_LEASE_SCRIPT = `
local removed = redis.call('ZREM', KEYS[1], ARGV[1])
if removed == 0 then return 0 end
if redis.call('ZCARD', KEYS[1]) == 0 then
  redis.call('DEL', KEYS[2])
end
return 1
`;
