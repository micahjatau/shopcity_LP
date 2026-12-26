import { createHmac } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import {
  normalizeWebhookPayload,
  parseWhatsAppWebhookLimits,
  verifyWhatsAppWebhookSignature,
  WhatsAppWebhookRequestError,
  WhatsAppWebhookService,
} from './whatsapp-webhook.service';
import type {
  WhatsAppWebhookIntegration,
  WhatsAppWebhookSecretResolver,
} from './whatsapp-webhook.service';

const integration: WhatsAppWebhookIntegration = {
  id: 'integration-1',
  tenantId: 'tenant-1',
  wabaId: '102290129340398',
  phoneNumberId: '106540352242922',
  appSecretReference: 'secret://app/1',
  verificationTokenReference: 'secret://verify/1',
};

function payload(statuses: unknown, overrides: Record<string, unknown> = {}) {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: integration.wabaId,
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { phone_number_id: integration.phoneNumberId },
              statuses,
              ...overrides,
            },
          },
        ],
      },
    ],
  };
}

function signed(raw: Buffer, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`;
}

describe('WhatsApp webhook contract', () => {
  it('validates GET mode and challenge with a separate verification-token reference', async () => {
    const resolveSecret = jest.fn().mockResolvedValue('synthetic-verify-token');
    const secrets: WhatsAppWebhookSecretResolver = { resolveSecret };
    const service = new WhatsAppWebhookService({} as PrismaService, secrets, {
      rateLimit: null,
      rateWindowMs: null,
      maxConcurrentRequests: null,
      concurrencyLeaseMs: null,
      maxPendingPerIntegration: null,
      maxRetainedInboxRowsPerIntegration: null,
      workerBatchSize: null,
    });

    await expect(
      service.verifyChallenge(
        integration,
        'subscribe',
        'synthetic-challenge',
        'synthetic-verify-token',
      ),
    ).resolves.toBe('synthetic-challenge');
    expect(resolveSecret).toHaveBeenCalledWith({
      reference: integration.verificationTokenReference,
      tenantId: integration.tenantId,
      integrationId: integration.id,
      purpose: 'VERIFICATION_TOKEN',
    });
    await expect(
      service.verifyChallenge(integration, 'subscribe', 'challenge', 'wrong'),
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      service.verifyChallenge(integration, 'unsubscribe', 'challenge', 'wrong'),
    ).rejects.toThrow(WhatsAppWebhookRequestError);
  });

  it('resolves App Secret with exact tenant scope and authenticates raw request bytes', async () => {
    const appSecret = 'synthetic-app-secret-value-never-real';
    const resolveSecret = jest.fn().mockResolvedValue(appSecret);
    const service = new WhatsAppWebhookService(
      {} as PrismaService,
      { resolveSecret },
      {
        rateLimit: null,
        rateWindowMs: null,
        maxConcurrentRequests: null,
        concurrencyLeaseMs: null,
        maxPendingPerIntegration: null,
        maxRetainedInboxRowsPerIntegration: null,
        workerBatchSize: null,
      },
    );
    const raw = Buffer.from('{ "object": "whatsapp_business_account" }');

    await expect(
      service.verifyRawSignature(integration, raw, signed(raw, appSecret)),
    ).resolves.toBe(true);
    expect(resolveSecret).toHaveBeenCalledWith({
      reference: integration.appSecretReference,
      tenantId: integration.tenantId,
      integrationId: integration.id,
      purpose: 'APP_SECRET',
    });
    await expect(
      service.verifyRawSignature(
        integration,
        Buffer.from('{"object":"whatsapp_business_account"}'),
        signed(raw, appSecret),
      ),
    ).resolves.toBe(false);
  });

  it('fails with 503 when a referenced webhook secret is not resolvable', async () => {
    const resolveSecret = jest.fn().mockResolvedValue(null);
    const service = new WhatsAppWebhookService(
      {} as PrismaService,
      { resolveSecret },
      {
        rateLimit: null,
        rateWindowMs: null,
        maxConcurrentRequests: null,
        concurrencyLeaseMs: null,
        maxPendingPerIntegration: null,
        maxRetainedInboxRowsPerIntegration: null,
        workerBatchSize: null,
      },
    );

    await expect(
      service.verifyChallenge(
        integration,
        'subscribe',
        'synthetic-challenge',
        'synthetic-token',
      ),
    ).rejects.toMatchObject({ statusCode: 503 });
    await expect(
      service.verifyRawSignature(
        integration,
        Buffer.from('{}'),
        `sha256=${'a'.repeat(64)}`,
      ),
    ).rejects.toMatchObject({ statusCode: 503 });
    expect(resolveSecret).toHaveBeenNthCalledWith(1, {
      reference: integration.verificationTokenReference,
      tenantId: integration.tenantId,
      integrationId: integration.id,
      purpose: 'VERIFICATION_TOKEN',
    });
    expect(resolveSecret).toHaveBeenNthCalledWith(2, {
      reference: integration.appSecretReference,
      tenantId: integration.tenantId,
      integrationId: integration.id,
      purpose: 'APP_SECRET',
    });
  });

  it('authenticates the exact raw bytes, not a parsed and re-serialized body', () => {
    const secret = 'synthetic-app-secret';
    const raw = Buffer.from('{ "object": "whatsapp_business_account" }');
    const signature = signed(raw, secret);

    expect(verifyWhatsAppWebhookSignature(raw, secret, signature)).toBe(true);
    expect(
      verifyWhatsAppWebhookSignature(
        Buffer.from('{"object":"whatsapp_business_account"}'),
        secret,
        signature,
      ),
    ).toBe(false);
    expect(
      verifyWhatsAppWebhookSignature(raw, secret, 'sha256=not-a-signature'),
    ).toBe(false);
  });

  it('normalizes only supported statuses and discards inbound content fields', () => {
    const body = payload(
      [
        {
          id: 'wamid.synthetic_123=',
          status: 'read',
          timestamp: '1749416383',
          recipient_id: '15555550123',
        },
      ],
      {
        messages: [
          { from: '15555550123', text: { body: 'private inbound text' } },
        ],
      },
    );
    const events = normalizeWebhookPayload(integration, body, 'a'.repeat(64));

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      providerMessageId: 'wamid.synthetic_123=',
      normalizedStatus: 'READ',
      quarantine: false,
    });
    expect(events[0].providerEventAt?.toISOString()).toBe(
      '2025-06-08T20:59:43.000Z',
    );
    expect(JSON.stringify(events)).not.toContain('private inbound text');
    expect(JSON.stringify(events)).not.toContain('15555550123');
  });

  it('retains only a safe numeric provider failure category', () => {
    const events = normalizeWebhookPayload(
      integration,
      payload([
        {
          id: 'wamid.synthetic_123=',
          status: 'failed',
          timestamp: '1749416383',
          errors: [
            {
              code: 131049,
              title: 'synthetic provider text',
              message: 'synthetic provider text',
            },
          ],
        },
      ]),
      'b'.repeat(64),
    );

    expect(events[0]).toMatchObject({
      normalizedStatus: 'FAILED',
      safeProcessingErrorCategory: 'whatsapp.provider_error_131049',
    });
    expect(JSON.stringify(events)).not.toContain('synthetic provider text');
  });

  it('quarantines unsupported statuses without persisting their raw value', () => {
    const events = normalizeWebhookPayload(
      integration,
      payload([
        {
          id: 'wamid.synthetic_123=',
          status: 'played',
          timestamp: '1749416383',
        },
      ]),
      'c'.repeat(64),
    );

    expect(events[0]).toMatchObject({
      providerMessageId: 'wamid.synthetic_123=',
      normalizedStatus: 'UNSUPPORTED',
      safeProcessingErrorCategory: 'whatsapp.webhook_status_unsupported',
      quarantine: true,
    });
    expect(JSON.stringify(events)).not.toContain('played');
  });

  it('quarantines a signed, bound batch above Meta’s documented update bound', () => {
    const statuses = Array.from({ length: 1_001 }, () => ({
      id: 'wamid.synthetic_123=',
      status: 'sent',
      timestamp: '1749416383',
    }));
    const events = normalizeWebhookPayload(
      integration,
      payload(statuses),
      'd'.repeat(64),
    );

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      normalizedStatus: 'UNSUPPORTED',
      safeProcessingErrorCategory: 'whatsapp.webhook_batch_limit',
      quarantine: true,
    });
  });

  it('acknowledges a valid inbound-only payload without producing status evidence', () => {
    const inboundOnly = payload([], {
      messages: [{ from: '15555550123', text: { body: 'not stored' } }],
    });
    Reflect.deleteProperty(inboundOnly.entry[0].changes[0].value, 'statuses');
    const events = normalizeWebhookPayload(
      integration,
      inboundOnly,
      'e'.repeat(64),
    );

    expect(events).toEqual([]);
  });

  it('rejects WABA or phone-number mismatches before creating status evidence', () => {
    const wrongWaba = payload([
      { id: 'wamid.synthetic_123=', status: 'sent', timestamp: '1749416383' },
    ]);
    wrongWaba.entry[0].id = 'different-waba';

    expect(() =>
      normalizeWebhookPayload(integration, wrongWaba, 'f'.repeat(64)),
    ).toThrow(WhatsAppWebhookRequestError);

    const wrongPhone = payload(
      [{ id: 'wamid.synthetic_123=', status: 'sent', timestamp: '1749416383' }],
      { metadata: { phone_number_id: 'different-phone' } },
    );
    expect(() =>
      normalizeWebhookPayload(integration, wrongPhone, 'f'.repeat(64)),
    ).toThrow(WhatsAppWebhookRequestError);
  });

  it('quarantines malformed status arrays only after account and phone binding', () => {
    const events = normalizeWebhookPayload(
      integration,
      payload('not-an-array'),
      '1'.repeat(64),
    );
    expect(events).toHaveLength(1);
    expect(events[0].safeProcessingErrorCategory).toBe(
      'whatsapp.webhook_statuses_invalid',
    );
  });

  it('does not invent runtime rate, queue, concurrency, or worker defaults', () => {
    expect(parseWhatsAppWebhookLimits({})).toEqual({
      rateLimit: null,
      rateWindowMs: null,
      maxConcurrentRequests: null,
      concurrencyLeaseMs: null,
      maxPendingPerIntegration: null,
      maxRetainedInboxRowsPerIntegration: null,
      workerBatchSize: null,
    });
    expect(
      parseWhatsAppWebhookLimits({
        WHATSAPP_WEBHOOK_RATE_LIMIT: '12',
        WHATSAPP_WEBHOOK_RATE_WINDOW_MS: '60000',
        WHATSAPP_WEBHOOK_MAX_CONCURRENT_REQUESTS: '3',
        WHATSAPP_WEBHOOK_CONCURRENCY_LEASE_MS: '30000',
        WHATSAPP_WEBHOOK_MAX_PENDING_PER_INTEGRATION: '100',
        WHATSAPP_WEBHOOK_MAX_RETAINED_INBOX_ROWS_PER_INTEGRATION: '500',
        WHATSAPP_WEBHOOK_WORKER_BATCH_SIZE: '20',
      }),
    ).toEqual({
      rateLimit: 12,
      rateWindowMs: 60_000,
      maxConcurrentRequests: 3,
      concurrencyLeaseMs: 30_000,
      maxPendingPerIntegration: 100,
      maxRetainedInboxRowsPerIntegration: 500,
      workerBatchSize: 20,
    });
    expect(
      parseWhatsAppWebhookLimits({
        WHATSAPP_WEBHOOK_RATE_LIMIT: '1.5',
        WHATSAPP_WEBHOOK_RATE_WINDOW_MS: '-1',
        WHATSAPP_WEBHOOK_MAX_CONCURRENT_REQUESTS: '0',
        WHATSAPP_WEBHOOK_CONCURRENCY_LEASE_MS: '0',
        WHATSAPP_WEBHOOK_MAX_PENDING_PER_INTEGRATION: 'NaN',
        WHATSAPP_WEBHOOK_MAX_RETAINED_INBOX_ROWS_PER_INTEGRATION: 'NaN',
        WHATSAPP_WEBHOOK_WORKER_BATCH_SIZE: '9007199254740992',
      }),
    ).toMatchObject({
      rateLimit: null,
      rateWindowMs: null,
      maxConcurrentRequests: null,
      concurrencyLeaseMs: null,
      maxPendingPerIntegration: null,
      maxRetainedInboxRowsPerIntegration: null,
      workerBatchSize: null,
    });
  });
});
