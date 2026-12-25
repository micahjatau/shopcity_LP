import type { PrismaService } from '../database/prisma.service';
import {
  AfricaTalkingSmsProvider,
  ArkeselSmsProvider,
  EbulkSmsProvider,
} from './sms.provider';
import { loadWorkerConfig, OutboxWorkerRuntime } from './outbox-worker.runtime';
import type { OutboxJobPayload } from './outbox.worker';

describe('OutboxWorkerRuntime', () => {
  it('loads Termii worker configuration without device-attestation KEK', () => {
    const config = loadWorkerConfig({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://example',
      REDIS_URL: 'redis://127.0.0.1:6379',
      SESSION_SECRET: 'session-secret',
      CSRF_SECRET: 'csrf-secret',
      DEFAULT_PUBLIC_TENANT_ID: '00000000-0000-4000-8000-000000000001',
      DEFAULT_PUBLIC_BRANCH_ID: '00000000-0000-4000-8000-000000000002',
      CORS_ORIGIN_ALLOWLIST: 'http://localhost:3000',
      SUPABASE_URL: 'http://127.0.0.1:54321',
      SUPABASE_ANON_KEY: 'anon',
      SUPABASE_SERVICE_ROLE_KEY: 'service',
      SMS_PROVIDER_MODE: 'real',
      SMS_PROVIDER_VENDOR: 'termii',
      TERMII_API_KEY: 'termii-test-key',
      TERMII_SENDER_ID: 'ShopCity',
      TERMII_API_URL: 'https://v4.api.termii.com/api/sms/send',
    });

    expect(config.redisUrl).toBe('redis://127.0.0.1:6379');
  });

  it('keeps provider DLR lookups off the outbox recovery path', async () => {
    const findMany = jest.fn();
    const runtime = runtimeWithRecovery(
      new OutboxWorkerRuntime(
        { smsMessage: { findMany } } as never,
        runtimeConfig(),
        {
          send: jest.fn(),
          getDeliveryReport: jest.fn(),
        },
      ),
    );
    const recover = jest
      .spyOn(runtime, 'recoverAndPublishOnce')
      .mockResolvedValue(undefined);

    await runtime.runRecoveryCycle();

    expect(recover).toHaveBeenCalledTimes(1);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('polls SMS DLRs and applies monotonic delivery updates', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      smsMessage: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'sms-1',
            providerMessageId: 'provider-1',
            nextDeliveryReportPollAt: null,
          },
        ]),
        updateMany,
      },
    };
    const smsProvider = {
      send: jest.fn(),
      getDeliveryReport: jest.fn().mockResolvedValue({
        status: 'DELIVERED',
        providerMessageId: 'provider-1',
        occurredAt: new Date('2026-09-11T10:00:00.000Z'),
      }),
    };
    const runtime = new OutboxWorkerRuntime(
      prisma as never,
      runtimeConfig(),
      smsProvider,
    );

    await runtimeWithRecovery(runtime).pollDeliveryReports();

    expect(prisma.smsMessage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        where: expect.objectContaining({
          OR: [
            { nextDeliveryReportPollAt: null },
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
            { nextDeliveryReportPollAt: { lte: expect.any(Date) } },
          ],
        }),
        orderBy: [
          { nextDeliveryReportPollAt: { sort: 'asc', nulls: 'first' } },
          { sentAt: 'asc' },
          { id: 'asc' },
        ],
        take: 10,
      }),
    );
    expect(smsProvider.getDeliveryReport).toHaveBeenCalledWith('provider-1');
    expect(smsProvider.send).not.toHaveBeenCalled();
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        // Jest's matcher helpers are dynamically typed.
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        where: expect.objectContaining({ id: 'sms-1', status: 'SENT' }),
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        data: expect.objectContaining({ status: 'DELIVERED' }),
      }),
    );
  });

  it('schedules a later DLR poll when the provider has no report or throws', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      smsMessage: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'sms-1',
            providerMessageId: 'provider-1',
            nextDeliveryReportPollAt: null,
          },
        ]),
        updateMany,
      },
    };
    const smsProvider = {
      send: jest.fn(),
      getDeliveryReport: jest
        .fn()
        .mockRejectedValue(new Error('provider response contains secrets')),
    };
    const runtime = new OutboxWorkerRuntime(
      prisma as never,
      runtimeConfig(),
      smsProvider,
    );

    await runtimeWithRecovery(runtime).pollDeliveryReports();

    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        where: expect.objectContaining({
          id: 'sms-1',
          providerMessageId: 'provider-1',
          status: 'SENT',
        }),
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        data: { nextDeliveryReportPollAt: expect.any(Date) },
      }),
    );
  });

  it('does not apply a DLR whose provider message ID does not match', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      smsMessage: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'sms-1',
            providerMessageId: 'provider-1',
            nextDeliveryReportPollAt: null,
          },
        ]),
        updateMany,
      },
    };
    const smsProvider = {
      send: jest.fn(),
      getDeliveryReport: jest.fn().mockResolvedValue({
        status: 'DELIVERED',
        providerMessageId: 'provider-other',
      }),
    };
    const runtime = new OutboxWorkerRuntime(
      prisma as never,
      runtimeConfig(),
      smsProvider,
    );

    await runtimeWithRecovery(runtime).pollDeliveryReports();

    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        data: { nextDeliveryReportPollAt: expect.any(Date) },
      }),
    );
  });

  it('skips a DLR row another worker has already claimed', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 0 });
    const prisma = {
      smsMessage: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'sms-1',
            providerMessageId: 'provider-1',
            nextDeliveryReportPollAt: null,
          },
        ]),
        updateMany,
      },
    };
    const smsProvider = {
      send: jest.fn(),
      getDeliveryReport: jest.fn(),
    };
    const runtime = new OutboxWorkerRuntime(
      prisma as never,
      runtimeConfig(),
      smsProvider,
    );

    await runtimeWithRecovery(runtime).pollDeliveryReports();

    expect(smsProvider.getDeliveryReport).not.toHaveBeenCalled();
  });

  it('stops retrying when an SMS row is already dead-lettered', async () => {
    const prisma = prismaStub({
      outboxEvent: {
        id: 'outbox-1',
        tenantId: 'tenant-1',
        aggregateType: 'receipt',
        aggregateId: 'receipt-1',
        eventType: 'sms.send',
        payload: { receiptId: 'receipt-1' },
        publishedAt: null,
        smsMessage: {
          id: 'sms-1',
          tenantId: 'tenant-1',
          receiptId: 'receipt-1',
          outboxEventId: 'outbox-1',
          phoneE164: '+2348000000000',
          template: 'earn-confirmed',
          payload: {},
          status: 'FAILED',
          attempts: 4,
          deadLetteredAt: new Date(),
        },
      },
    });
    const smsProvider = { send: jest.fn() };
    const job: TestJob = {
      data: { id: 'outbox-1', tenantId: 'tenant-1' },
      discard: jest.fn(),
    };
    const runtime = new OutboxWorkerRuntime(
      prisma,
      runtimeConfig(),
      smsProvider,
    );
    const { outboxEventUpdate } = prisma;

    await runtimeWithHandleJob(runtime).handleJob(job);

    expect(smsProvider.send).not.toHaveBeenCalled();
    expect(job.discard).toHaveBeenCalledTimes(1);
    expect(outboxEventUpdate).toHaveBeenCalledTimes(1);
  });

  it('stops retrying when the persisted retry budget is exhausted', async () => {
    const prisma = prismaStub({
      outboxEvent: {
        id: 'outbox-1',
        tenantId: 'tenant-1',
        aggregateType: 'receipt',
        aggregateId: 'receipt-1',
        eventType: 'sms.send',
        payload: { receiptId: 'receipt-1' },
        publishedAt: null,
        smsMessage: {
          id: 'sms-1',
          tenantId: 'tenant-1',
          receiptId: 'receipt-1',
          outboxEventId: 'outbox-1',
          phoneE164: '+2348000000000',
          template: 'earn-confirmed',
          payload: {},
          status: 'FAILED',
          attempts: 5,
        },
      },
    });
    const smsProvider = { send: jest.fn() };
    const job: TestJob = {
      data: { id: 'outbox-1', tenantId: 'tenant-1' },
      discard: jest.fn(),
    };
    const runtime = new OutboxWorkerRuntime(
      prisma,
      runtimeConfig(),
      smsProvider,
    );

    await runtimeWithHandleJob(runtime).handleJob(job);

    expect(smsProvider.send).not.toHaveBeenCalled();
    expect(job.discard).toHaveBeenCalledTimes(1);
    expect(prisma.outboxEventUpdate).toHaveBeenCalledTimes(1);
  });

  it('does not resend SMS messages that are already SENT', async () => {
    const prisma = prismaStub({
      outboxEvent: {
        id: 'outbox-1',
        tenantId: 'tenant-1',
        aggregateType: 'receipt',
        aggregateId: 'receipt-1',
        eventType: 'sms.send',
        payload: { receiptId: 'receipt-1' },
        publishedAt: null,
        smsMessage: {
          id: 'sms-1',
          tenantId: 'tenant-1',
          receiptId: 'receipt-1',
          outboxEventId: 'outbox-1',
          phoneE164: '+2348000000000',
          template: 'earn-confirmed',
          payload: {},
          status: 'SENT',
          attempts: 1,
        },
      },
    });
    const smsProvider = { send: jest.fn() };
    const runtime = new OutboxWorkerRuntime(
      prisma,
      runtimeConfig(),
      smsProvider,
    );

    await runtimeWithHandleJob(runtime).handleJob({
      data: { id: 'outbox-1', tenantId: 'tenant-1' },
    });

    expect(smsProvider.send).not.toHaveBeenCalled();
    expect(prisma.outboxEventUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId_id: { tenantId: 'tenant-1', id: 'outbox-1' },
        },
      }),
    );
    expect(prisma.outboxEventUpdate).toHaveBeenCalledTimes(2);
  });

  it('dead-letters exhausted SMS retries', async () => {
    const prisma = prismaStub({
      outboxEvent: {
        id: 'outbox-1',
        tenantId: 'tenant-1',
        aggregateType: 'receipt',
        aggregateId: 'receipt-1',
        eventType: 'sms.send',
        payload: { receiptId: 'receipt-1' },
        publishedAt: null,
        smsMessage: {
          id: 'sms-1',
          tenantId: 'tenant-1',
          receiptId: 'receipt-1',
          outboxEventId: 'outbox-1',
          phoneE164: '+2348000000000',
          template: 'earn-confirmed',
          payload: {
            version: 1,
            receiptId: 'receipt-1',
            transactionId: 'ledger-1',
            customerId: 'customer-1',
            phoneE164: '+2348000000000',
            template: 'earn-confirmed',
            creditKobo: '125050',
          },
          status: 'FAILED',
          attempts: 4,
        },
      },
    });
    const smsProvider = {
      send: jest.fn().mockRejectedValue(new Error('provider down')),
    };
    const job: TestJob = {
      data: { id: 'outbox-1', tenantId: 'tenant-1' },
      discard: jest.fn(),
    };
    const runtime = new OutboxWorkerRuntime(
      prisma,
      runtimeConfig(),
      smsProvider,
    );

    await expect(
      runtimeWithHandleJob(runtime).handleJob(job),
    ).resolves.toBeUndefined();

    expect(
      prisma.smsMessageUpdateCalls.at(-1)?.data.deadLetteredAt,
    ).toBeInstanceOf(Date);
    expect(prisma.smsMessageUpdateCalls.at(-1)?.data.failureCategory).toBe(
      'retry-budget-exhausted',
    );
    expect(prisma.smsMessageUpdateCalls.at(-1)?.data.nextAttemptAt).toBeNull();
    expect(job.discard).toHaveBeenCalledTimes(1);
  });

  it('suppresses legacy SMS work linked to a current WhatsApp route', async () => {
    const message = {
      ...submissionReservationEvent().smsMessage!,
      routingDecisionCustomerId: 'customer-1',
      routingDecisionId: 'route-1',
    };
    const messageUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const eventUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const transaction = jest.fn((callback: (tx: never) => Promise<unknown>) =>
      callback({
        smsMessage: { updateMany: messageUpdateMany },
        outboxEvent: { updateMany: eventUpdateMany },
      } as never),
    );
    const prisma = {
      outboxEvent: {
        findUnique: jest.fn().mockResolvedValue({
          ...submissionReservationEvent(),
          smsMessage: message,
        }),
        update: jest.fn().mockResolvedValue(undefined),
      },
      notificationRoutingDecision: {
        findFirst: jest.fn().mockResolvedValue({
          notificationType: 'EARN_CONFIRMED',
          occurrenceId: 'occurrence-1',
        }),
      },
      $transaction: transaction,
    };
    const inspectLinkedSmsRoute = jest.fn().mockResolvedValue('SUPPRESS');
    const submission = { inspectLinkedSmsRoute };
    const send = jest.fn();
    const runtime = new OutboxWorkerRuntime(
      prisma as never,
      runtimeConfig(),
      { send },
      undefined,
      undefined,
      undefined,
      submission as never,
    );
    const job: TestJob = {
      data: { id: 'outbox-1', tenantId: 'tenant-1' },
      discard: jest.fn(),
    };

    await runtimeWithHandleJob(runtime).handleJob(job);

    expect(inspectLinkedSmsRoute).toHaveBeenCalledWith(
      {
        tenantId: 'tenant-1',
        customerId: 'customer-1',
        notificationType: 'earn-confirmed',
        occurrenceId: 'occurrence-1',
      },
      '+2348000000000',
    );
    expect(send).not.toHaveBeenCalled();
    expect(messageUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        // Jest's matcher helpers are dynamically typed.
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        data: expect.objectContaining({
          status: 'SUPPRESSED',
          failureCategory: 'notification.route_not_authorized',
        }),
      }),
    );
    expect(eventUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        // Jest's matcher helpers are dynamically typed.
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        data: expect.objectContaining({ status: 'COMPLETED' }),
      }),
    );
    expect(job.discard).toHaveBeenCalledTimes(1);
  });

  it('defers legacy SMS work while its linked route has an active reservation', async () => {
    const message = {
      ...submissionReservationEvent().smsMessage!,
      routingDecisionCustomerId: 'customer-1',
      routingDecisionId: 'route-1',
    };
    const prisma = {
      outboxEvent: {
        findUnique: jest.fn().mockResolvedValue({
          ...submissionReservationEvent(),
          smsMessage: message,
        }),
        update: jest.fn().mockResolvedValue(undefined),
      },
      notificationRoutingDecision: {
        findFirst: jest.fn().mockResolvedValue({
          notificationType: 'EARN_CONFIRMED',
          occurrenceId: 'occurrence-1',
        }),
      },
    };
    const inspectLinkedSmsRoute = jest.fn().mockResolvedValue('DEFERRED');
    const send = jest.fn();
    const runtime = new OutboxWorkerRuntime(
      prisma as never,
      runtimeConfig(),
      { send },
      undefined,
      undefined,
      undefined,
      { inspectLinkedSmsRoute } as never,
    );
    const job: TestJob = {
      data: { id: 'outbox-1', tenantId: 'tenant-1' },
      discard: jest.fn(),
    };

    await runtimeWithHandleJob(runtime).handleJob(job);

    expect(send).not.toHaveBeenCalled();
    expect(job.discard).toHaveBeenCalledTimes(1);
  });

  it('dead-letters unsupported outbox event types', async () => {
    const prisma = prismaStub({
      outboxEvent: {
        id: 'outbox-unsupported',
        tenantId: 'tenant-1',
        aggregateType: 'receipt',
        aggregateId: 'receipt-1',
        eventType: 'receipt.capture',
        payload: { receiptId: 'receipt-1' },
        publishedAt: null,
        smsMessage: {
          id: 'sms-1',
          tenantId: 'tenant-1',
          receiptId: 'receipt-1',
          outboxEventId: 'outbox-unsupported',
          phoneE164: '+2348000000000',
          template: 'earn-confirmed',
          payload: {},
          status: 'FAILED',
          attempts: 0,
        },
      },
    });
    const runtime = new OutboxWorkerRuntime(prisma, runtimeConfig(), {
      send: jest.fn(),
    });
    const job: TestJob = {
      data: { id: 'outbox-unsupported', tenantId: 'tenant-1' },
      discard: jest.fn(),
    };

    await runtimeWithHandleJob(runtime).handleJob(job);

    expect(job.discard).toHaveBeenCalledTimes(1);
    expect(prisma.outboxEventUpdate).toHaveBeenCalledTimes(2);
  });

  it('dead-letters malformed SMS payloads', async () => {
    const prisma = prismaStub({
      outboxEvent: {
        id: 'outbox-invalid',
        tenantId: 'tenant-1',
        aggregateType: 'receipt',
        aggregateId: 'receipt-1',
        eventType: 'sms.send',
        payload: { receiptId: 'receipt-1' },
        publishedAt: null,
        smsMessage: null,
      },
    });
    const smsProvider = { send: jest.fn() };
    const runtime = new OutboxWorkerRuntime(
      prisma,
      runtimeConfig(),
      smsProvider,
    );
    const job: TestJob = {
      data: { id: 'outbox-invalid', tenantId: 'tenant-1' },
      discard: jest.fn(),
    };

    await runtimeWithHandleJob(runtime).handleJob(job);

    expect(job.discard).toHaveBeenCalledTimes(1);
    expect(smsProvider.send).not.toHaveBeenCalled();
    expect(prisma.outboxEventUpdate).toHaveBeenCalledTimes(2);
  });

  it('dead-letters existing malformed SMS rows without retrying delivery', async () => {
    const prisma = prismaStub({
      outboxEvent: {
        id: 'outbox-existing-invalid',
        tenantId: 'tenant-1',
        aggregateType: 'receipt',
        aggregateId: 'receipt-1',
        eventType: 'sms.send',
        payload: { receiptId: 'receipt-1' },
        publishedAt: null,
        smsMessage: {
          id: 'sms-existing-invalid',
          tenantId: 'tenant-1',
          receiptId: 'receipt-1',
          outboxEventId: 'outbox-existing-invalid',
          phoneE164: '+2348000000000',
          template: 'earn-confirmed',
          payload: {
            version: 1,
            receiptId: 'receipt-1',
            transactionId: 'ledger-1',
            customerId: 'customer-1',
            phoneE164: '+2348000000000',
            template: 'earn-confirmed',
          },
          status: 'FAILED',
          attempts: 0,
        },
      },
    });
    const smsProvider = { send: jest.fn() };
    const runtime = new OutboxWorkerRuntime(
      prisma,
      runtimeConfig(),
      smsProvider,
    );
    const job: TestJob = {
      data: { id: 'outbox-existing-invalid', tenantId: 'tenant-1' },
      discard: jest.fn(),
    };

    await runtimeWithHandleJob(runtime).handleJob(job);

    expect(job.discard).toHaveBeenCalledTimes(1);
    expect(smsProvider.send).not.toHaveBeenCalled();
    const invalidPayloadUpdate = prisma.smsMessageUpdateCalls[0];

    expect(invalidPayloadUpdate?.data.status).toBe('FAILED');
    expect(invalidPayloadUpdate?.data.nextAttemptAt).toBeNull();
    expect(invalidPayloadUpdate?.data.deadLetteredAt).toBeInstanceOf(Date);
    expect(invalidPayloadUpdate?.data.failureCategory).toBe('invalid-payload');
    expect(prisma.outboxEventUpdate).toHaveBeenCalledTimes(1);
  });

  it('dead-letters reconstructed SMS payloads without receipt IDs', async () => {
    const prisma = prismaStub({
      outboxEvent: {
        id: 'outbox-missing-receipt',
        tenantId: 'tenant-1',
        aggregateType: 'receipt',
        aggregateId: 'receipt-1',
        eventType: 'sms.send',
        payload: {
          version: 1,
          phoneE164: '+2348000000000',
          transactionId: 'ledger-1',
          template: 'earn-confirmed',
        },
        publishedAt: null,
        smsMessage: null,
      },
    });
    const smsProvider = { send: jest.fn() };
    const runtime = new OutboxWorkerRuntime(
      prisma,
      runtimeConfig(),
      smsProvider,
    );
    const job: TestJob = {
      data: { id: 'outbox-missing-receipt', tenantId: 'tenant-1' },
      discard: jest.fn(),
    };

    await runtimeWithHandleJob(runtime).handleJob(job);

    expect(job.discard).toHaveBeenCalledTimes(1);
    expect(prisma.smsMessageUpsert).not.toHaveBeenCalled();
    expect(smsProvider.send).not.toHaveBeenCalled();
    expect(prisma.outboxEventUpdateCalls[1]).toMatchObject({
      data: {
        status: 'FAILED',
        nextAttemptAt: null,
        failureCategory: 'invalid-payload',
      },
    });
  });

  it('reconstructs receipt-less SMS messages from transaction references', async () => {
    const prisma = prismaStub({
      outboxEvent: {
        id: 'outbox-adjustment',
        tenantId: 'tenant-1',
        aggregateType: 'adjustment',
        aggregateId: 'adjustment-1',
        eventType: 'sms.send',
        payload: {
          version: 1,
          transactionId: 'ledger-1',
          adjustmentId: 'adjustment-1',
          kind: 'CREDIT',
          phoneE164: '+2348000000000',
          template: 'balance-adjusted',
          amountKobo: '1200',
        },
        publishedAt: null,
        smsMessage: null,
      },
    });
    prisma.smsMessageUpsert.mockResolvedValueOnce({
      id: 'sms-adjustment',
      tenantId: 'tenant-1',
      receiptId: null,
      ledgerEntryId: 'ledger-1',
      adjustmentId: 'adjustment-1',
      outboxEventId: 'outbox-adjustment',
      phoneE164: '+2348000000000',
      template: 'balance-adjusted',
      payload: {
        version: 1,
        receiptId: null,
        transactionId: 'ledger-1',
        adjustmentId: 'adjustment-1',
        kind: 'CREDIT',
        phoneE164: '+2348000000000',
        template: 'balance-adjusted',
        amountKobo: '1200',
      },
      status: 'QUEUED',
      attempts: 0,
    });
    const smsProvider = {
      send: jest.fn().mockResolvedValue({ status: 'SENT' }),
    };
    const runtime = new OutboxWorkerRuntime(
      prisma,
      runtimeConfig(),
      smsProvider,
    );

    await runtimeWithHandleJob(runtime).handleJob({
      data: { id: 'outbox-adjustment', tenantId: 'tenant-1' },
    });

    expect(prisma.smsMessageUpsert).toHaveBeenCalledWith({
      where: {
        tenantId_outboxEventId: {
          tenantId: 'tenant-1',
          outboxEventId: 'outbox-adjustment',
        },
      },
      create: expect.objectContaining({
        receiptId: null,
        ledgerEntryId: 'ledger-1',
        adjustmentId: 'adjustment-1',
        template: 'balance-adjusted',
      }) as Record<string, unknown>,
      update: {},
    });
    expect(smsProvider.send).toHaveBeenCalledWith(
      expect.objectContaining({
        receiptId: null,
        outboxEventId: 'outbox-adjustment',
      }),
    );
    expect(prisma.smsMessageUpdateCalls.at(-1)).toMatchObject({
      where: {
        tenantId: 'tenant-1',
        outboxEventId: 'outbox-adjustment',
      },
      data: { status: 'SENT' },
    });
  });

  it('reserves a provider outbox event before calling the provider', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const prisma = prismaStub({
      outboxEvent: submissionReservationEvent(),
      smsMessage: { updateMany },
    });
    const send = jest.fn().mockResolvedValue({
      status: 'SENT',
      providerMessageId: 'SM1234567890abcdef1234567890abcdef',
    });
    const job: TestJob = {
      data: { id: 'outbox-1', tenantId: 'tenant-1' },
      discard: jest.fn(),
    };
    const runtime = new OutboxWorkerRuntime(prisma, runtimeConfig(), {
      send,
      requiresLocalSubmissionReservation: true,
    });

    await runtimeWithHandleJob(runtime).handleJob(job);

    expect(updateMany).toHaveBeenCalledWith({
      where: {
        tenantId: 'tenant-1',
        outboxEventId: 'outbox-1',
        status: 'QUEUED',
        attempts: 0,
        deadLetteredAt: null,
        failureCategory: null,
      },
      data: {
        failureCategory: 'provider-submission-in-progress',
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        lastAttemptAt: expect.any(Date),
      },
    });
    expect(updateMany.mock.invocationCallOrder[0]).toBeLessThan(
      send.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY,
    );
  });

  it.each([
    {
      name: 'eBulkSMS',
      create: () =>
        new EbulkSmsProvider({
          url: 'https://ebulksms.example.test/send',
          username: 'synthetic-user',
          apiKey: 'synthetic-key',
          senderId: 'ShopCity',
          timeoutMs: 1000,
        }),
    },
    {
      name: 'Arkesel',
      create: () =>
        new ArkeselSmsProvider({
          baseUrl: 'https://arkesel.example.test/api/v2',
          apiKey: 'synthetic-key',
          senderId: 'ShopCity',
          timeoutMs: 1000,
          sandbox: true,
        }),
    },
    {
      name: "Africa's Talking",
      create: () =>
        new AfricaTalkingSmsProvider({
          endpoint: 'https://africastalking.example.test/messaging',
          username: 'synthetic-user',
          apiKey: 'synthetic-key',
          timeoutMs: 1000,
        }),
    },
  ])(
    '$name fences simultaneous outbox claims with the durable CAS',
    async ({ create }) => {
      let claimed = false;
      const updateMany = jest.fn().mockImplementation((args) => {
        const data = (args as { data?: Record<string, unknown> }).data;
        if (data?.failureCategory !== 'provider-submission-in-progress') {
          return { count: 1 };
        }
        if (claimed) return { count: 0 };
        claimed = true;
        return { count: 1 };
      });
      const prisma = prismaStub({
        outboxEvent: submissionReservationEvent(),
        smsMessage: { updateMany },
      });
      const provider = create();
      const send = jest.fn().mockResolvedValue({
        status: 'SENT',
        providerMessageId: 'synthetic-provider-message',
      });
      provider.send = send;
      const firstJob: TestJob = {
        data: { id: 'outbox-1', tenantId: 'tenant-1' },
        discard: jest.fn(),
      };
      const redeliveredJob: TestJob = {
        data: { id: 'outbox-1', tenantId: 'tenant-1' },
        discard: jest.fn(),
      };
      const firstRuntime = new OutboxWorkerRuntime(
        prisma,
        runtimeConfig(),
        provider,
      );
      const secondRuntime = new OutboxWorkerRuntime(
        prisma,
        runtimeConfig(),
        provider,
      );

      await Promise.all([
        runtimeWithHandleJob(firstRuntime).handleJob(firstJob),
        runtimeWithHandleJob(secondRuntime).handleJob(redeliveredJob),
      ]);

      expect(updateMany).toHaveBeenCalledTimes(3);
      expect(send).toHaveBeenCalledTimes(1);
      expect(
        (firstJob.discard?.mock.calls.length ?? 0) +
          (redeliveredJob.discard?.mock.calls.length ?? 0),
      ).toBe(1);
    },
  );

  it('does not send when a provider reservation compare-and-set loses a race', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 0 });
    const prisma = prismaStub({
      outboxEvent: submissionReservationEvent(),
      smsMessage: { updateMany },
    });
    const send = jest.fn();
    const job: TestJob = {
      data: { id: 'outbox-1', tenantId: 'tenant-1' },
      discard: jest.fn(),
    };
    const runtime = new OutboxWorkerRuntime(prisma, runtimeConfig(), {
      send,
      requiresLocalSubmissionReservation: true,
    });

    await runtimeWithHandleJob(runtime).handleJob(job);

    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
    expect(job.discard).toHaveBeenCalledTimes(1);
  });

  it('does not resend while another provider submission reservation is fresh', async () => {
    const lastAttemptAt = new Date();
    const prisma = prismaStub({
      outboxEvent: submissionReservationEvent({
        failureCategory: 'provider-submission-in-progress',
        lastAttemptAt,
      }),
    });
    const send = jest.fn();
    const job: TestJob = {
      data: { id: 'outbox-1', tenantId: 'tenant-1' },
      discard: jest.fn(),
    };
    const runtime = new OutboxWorkerRuntime(prisma, runtimeConfig(), {
      send,
      requiresLocalSubmissionReservation: true,
    });

    await runtimeWithHandleJob(runtime).handleJob(job);

    expect(send).not.toHaveBeenCalled();
    expect(prisma.smsMessageUpdate).not.toHaveBeenCalled();
    expect(job.discard).toHaveBeenCalledTimes(1);
  });

  it('honors the provider timeout window even when it exceeds recovery threshold', async () => {
    const lastAttemptAt = new Date(Date.now() - 2_000);
    const prisma = prismaStub({
      outboxEvent: submissionReservationEvent({
        failureCategory: 'provider-submission-in-progress',
        lastAttemptAt,
      }),
    });
    const send = jest.fn();
    const job: TestJob = {
      data: { id: 'outbox-1', tenantId: 'tenant-1' },
      discard: jest.fn(),
    };
    const runtime = new OutboxWorkerRuntime(
      prisma,
      { ...runtimeConfig(), recoveryThresholdMs: 1_000 },
      {
        send,
        requiresLocalSubmissionReservation: true,
        submissionReservationWindowMs: 10_000,
      },
    );

    await runtimeWithHandleJob(runtime).handleJob(job);

    expect(send).not.toHaveBeenCalled();
    expect(prisma.smsMessageUpdate).not.toHaveBeenCalled();
    expect(job.discard).toHaveBeenCalledTimes(1);
  });

  it('dead-letters stale provider reservations without replaying the send', async () => {
    const lastAttemptAt = new Date(
      Date.now() - runtimeConfig().recoveryThresholdMs - 1,
    );
    const prisma = prismaStub({
      outboxEvent: submissionReservationEvent({
        status: 'FAILED',
        attempts: 1,
        failureCategory: 'provider-submission-in-progress',
        lastAttemptAt,
      }),
    });
    const send = jest.fn();
    const job: TestJob = {
      data: { id: 'outbox-1', tenantId: 'tenant-1' },
      discard: jest.fn(),
    };
    const runtime = new OutboxWorkerRuntime(prisma, runtimeConfig(), {
      send,
      requiresLocalSubmissionReservation: true,
    });

    await runtimeWithHandleJob(runtime).handleJob(job);

    expect(send).not.toHaveBeenCalled();
    expect(prisma.smsMessageUpdateCalls.at(-1)).toMatchObject(
      expect.objectContaining({
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        data: expect.objectContaining({
          status: 'FAILED',
          // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
          deadLetteredAt: expect.any(Date),
          failureCategory: 'provider-outcome-unknown',
          // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
          lastError: expect.stringContaining('outcome is unknown'),
        }),
      }),
    );
    expect(lastOutboxUpdate(prisma.outboxEventUpdateCalls)?.data).toMatchObject(
      {
        status: 'FAILED',
        failureCategory: 'provider-outcome-unknown',
      },
    );
    expect(job.discard).toHaveBeenCalledTimes(1);
  });

  it('marks an ambiguous reserved provider result as outcome unknown', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const prisma = prismaStub({
      outboxEvent: submissionReservationEvent(),
      smsMessage: { updateMany },
    });
    const send = jest.fn().mockResolvedValue({
      status: 'FAILED',
      errorMessage: 'SMS provider outcome is unknown; verify provider history',
      failureCategory: 'terminal',
      outcomeUnknown: true,
    });
    const job: TestJob = {
      data: { id: 'outbox-1', tenantId: 'tenant-1' },
      discard: jest.fn(),
    };
    const runtime = new OutboxWorkerRuntime(prisma, runtimeConfig(), {
      send,
      requiresLocalSubmissionReservation: true,
    });

    await runtimeWithHandleJob(runtime).handleJob(job);

    expect(send).toHaveBeenCalledTimes(1);
    expect(prisma.smsMessageUpdateCalls.at(-1)?.data.failureCategory).toBe(
      'provider-outcome-unknown',
    );
    expect(prisma.smsMessageUpdateCalls.at(-1)?.data.status).toBe('FAILED');
    expect(
      lastOutboxUpdate(prisma.outboxEventUpdateCalls)?.data.failureCategory,
    ).toBe('provider-outcome-unknown');
    expect(job.discard).toHaveBeenCalledTimes(1);
  });

  it('clears a provider reservation into a retryable state after HTTP 429', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const prisma = prismaStub({
      outboxEvent: submissionReservationEvent(),
      smsMessage: { updateMany },
    });
    const send = jest.fn().mockResolvedValue({
      status: 'FAILED',
      errorMessage: 'Twilio rate limited the request (HTTP 429)',
      failureCategory: 'retryable',
    });
    const runtime = new OutboxWorkerRuntime(prisma, runtimeConfig(), {
      send,
      requiresLocalSubmissionReservation: true,
    });

    await runtimeWithHandleJob(runtime).handleJob({
      data: { id: 'outbox-1', tenantId: 'tenant-1' },
    });

    expect(send).toHaveBeenCalledTimes(1);
    expect(prisma.smsMessageUpdateCalls.at(-1)).toMatchObject({
      data: {
        status: 'FAILED',
        failureCategory: 'retryable-failure',
        deadLetteredAt: null,
      },
    });
    expect(
      prisma.smsMessageUpdateCalls.at(-1)?.data.nextAttemptAt,
    ).toBeInstanceOf(Date);
    expect(lastOutboxUpdate(prisma.outboxEventUpdateCalls)?.data).toMatchObject(
      { failureCategory: 'retryable-failure' },
    );
  });

  it('does not redeliver a retry before its persisted retry time across runtimes', async () => {
    const nextAttemptAt = new Date(Date.now() + 60_000);
    const updateMany = jest.fn();
    const prisma = prismaStub({
      outboxEvent: submissionReservationEvent({
        status: 'FAILED',
        attempts: 1,
        failureCategory: 'retryable-failure',
        nextAttemptAt,
      }),
      smsMessage: { updateMany },
    });
    const send = jest.fn();
    const firstRuntime = new OutboxWorkerRuntime(prisma, runtimeConfig(), {
      send,
      requiresLocalSubmissionReservation: true,
    });
    const restartedRuntime = new OutboxWorkerRuntime(prisma, runtimeConfig(), {
      send,
      requiresLocalSubmissionReservation: true,
    });
    const firstJob: TestJob = {
      data: { id: 'outbox-1', tenantId: 'tenant-1' },
      discard: jest.fn(),
    };
    const redeliveredJob: TestJob = {
      data: { id: 'outbox-1', tenantId: 'tenant-1' },
      discard: jest.fn(),
    };

    await runtimeWithHandleJob(firstRuntime).handleJob(firstJob);
    await runtimeWithHandleJob(restartedRuntime).handleJob(redeliveredJob);

    expect(send).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
    expect(prisma.smsMessageUpdate).not.toHaveBeenCalled();
    expect(firstJob.discard).toHaveBeenCalledTimes(1);
    expect(redeliveredJob.discard).toHaveBeenCalledTimes(1);
  });

  it('preserves SMS failedAt evidence when a retry succeeds', async () => {
    const failedAt = new Date('2026-08-10T09:05:00.000Z');
    const prisma = prismaStub({
      outboxEvent: {
        id: 'outbox-1',
        tenantId: 'tenant-1',
        aggregateType: 'receipt',
        aggregateId: 'receipt-1',
        eventType: 'sms.send',
        payload: { receiptId: 'receipt-1' },
        publishedAt: null,
        smsMessage: {
          id: 'sms-1',
          tenantId: 'tenant-1',
          receiptId: 'receipt-1',
          outboxEventId: 'outbox-1',
          phoneE164: '+2348000000000',
          template: 'earn-confirmed',
          payload: {
            version: 1,
            receiptId: 'receipt-1',
            transactionId: 'ledger-1',
            customerId: 'customer-1',
            phoneE164: '+2348000000000',
            template: 'earn-confirmed',
            creditKobo: '125050',
          },
          status: 'FAILED',
          attempts: 1,
          failedAt,
        },
      },
    });
    const smsProvider = {
      send: jest.fn().mockResolvedValue({ status: 'DELIVERED' }),
    };
    const runtime = new OutboxWorkerRuntime(
      prisma,
      runtimeConfig(),
      smsProvider,
    );

    await runtimeWithHandleJob(runtime).handleJob({
      data: { id: 'outbox-1', tenantId: 'tenant-1' },
    });

    expect(prisma.smsMessageUpdateCalls[0]?.data).toMatchObject({
      status: 'DELIVERED',
    });
    expect(prisma.smsMessageUpdateCalls[0]?.data).not.toHaveProperty(
      'failedAt',
    );
  });

  it('delegates fraud.evaluate events to the configured domain processor', async () => {
    const prisma = prismaStub({
      outboxEvent: {
        id: 'outbox-fraud-evaluate',
        tenantId: 'tenant-1',
        aggregateType: 'receipt',
        aggregateId: 'receipt-fraud-1',
        eventType: 'fraud.evaluate',
        payload: {
          ruleCode: 'FR-DUP-001',
          originalReceiptId: 'receipt-fraud-1',
          duplicateReceiptId: 'duplicate-receipt-1',
          branchId: 'branch-1',
          cashierId: 'cashier-1',
          customerId: 'customer-1',
          normalizedPosReceiptNumber: 'POS-001',
          receiptWeekStart: '2026-08-10T00:00:00.000Z',
          occurredAt: '2026-08-10T10:00:00.000Z',
        },
        publishedAt: null,
        smsMessage: null,
      },
      receipt: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'receipt-fraud-1',
          tenantId: 'tenant-1',
          branchId: 'branch-1',
          customerId: 'customer-1',
          cardId: 'card-1',
          deviceId: 'device-1',
          posReceiptNumber: 'POS-001',
          normalizedPosReceiptNumber: 'POS-001',
          receiptWeekStart: new Date('2026-08-10T00:00:00.000Z'),
          purchaseAmountKobo: BigInt(125050),
          occurredAt: new Date('2026-08-10T10:00:00.000Z'),
          capturedBy: 'cashier-1',
        }),
        count: jest.fn().mockResolvedValue(2),
      },
    });
    const fraudProcessor = {
      processOutboxEvent: jest.fn().mockResolvedValue(1),
    };
    const runtime = new OutboxWorkerRuntime(
      prisma,
      runtimeConfig(),
      { send: jest.fn() },
      undefined,
      undefined,
      fraudProcessor,
    );

    await runtimeWithHandleJob(runtime).handleJob({
      data: { id: 'outbox-fraud-evaluate', tenantId: 'tenant-1' },
    });

    expect(fraudProcessor.processOutboxEvent).toHaveBeenCalledWith(
      'tenant-1',
      'outbox-fraud-evaluate',
    );
    expect(prisma.receiptFindUnique).not.toHaveBeenCalled();
    expect(prisma.receiptCount).not.toHaveBeenCalled();
  });

  it('fails closed when fraud work has no configured processor', async () => {
    const prisma = prismaStub({
      outboxEvent: {
        id: 'outbox-fraud-unconfigured',
        tenantId: 'tenant-1',
        aggregateType: 'auth-user',
        aggregateId: 'user-1',
        eventType: 'fraud.evaluate',
        payload: {},
        publishedAt: null,
        smsMessage: null,
      },
    });
    const runtime = new OutboxWorkerRuntime(prisma, runtimeConfig(), {
      send: jest.fn(),
    });
    const job = {
      data: { id: 'outbox-fraud-unconfigured', tenantId: 'tenant-1' },
      discard: jest.fn(),
    };

    await expect(runtimeWithHandleJob(runtime).handleJob(job)).rejects.toThrow(
      'Fraud outbox processor is not configured',
    );

    expect(prisma.fraudFlagUpsert).not.toHaveBeenCalled();
    expect(lastOutboxUpdate(prisma.outboxEventUpdateCalls)?.data.status).toBe(
      'PUBLISHED',
    );
    expect(job.discard).not.toHaveBeenCalled();
  });

  it('delegates redemption fraud work to the configured processor', async () => {
    const prisma = prismaStub({
      outboxEvent: {
        id: 'outbox-redemption-fraud-evaluate',
        tenantId: 'tenant-1',
        aggregateType: 'redemption',
        aggregateId: 'redemption-1',
        eventType: 'fraud.evaluate',
        payload: { redemptionId: 'redemption-1' },
        publishedAt: null,
        smsMessage: null,
      },
      redemption: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'redemption-1',
          tenantId: 'tenant-1',
          branchId: 'branch-1',
          customerId: 'customer-1',
          requestedBy: 'cashier-1',
          requestedAmountKobo: BigInt(600_000),
          requestedAt: new Date('2026-08-10T11:00:00.000Z'),
          receiptId: 'receipt-1',
        }),
      },
    });
    const fraudProcessor = {
      processOutboxEvent: jest.fn().mockResolvedValue(0),
    };
    const runtime = new OutboxWorkerRuntime(
      prisma,
      runtimeConfig(),
      { send: jest.fn() },
      undefined,
      undefined,
      fraudProcessor,
    );

    await runtimeWithHandleJob(runtime).handleJob({
      data: { id: 'outbox-redemption-fraud-evaluate', tenantId: 'tenant-1' },
    });

    expect(fraudProcessor.processOutboxEvent).toHaveBeenCalledWith(
      'tenant-1',
      'outbox-redemption-fraud-evaluate',
    );
  });

  it('processes report refresh events through the report materializer', async () => {
    const reportMaterializerService = {
      rebuildTenant: jest
        .fn<Promise<void>, [string, { materializedAt: Date }]>()
        .mockResolvedValue(undefined),
      materializeBranch: jest
        .fn<Promise<void>, [string, string, { materializedAt: Date }]>()
        .mockResolvedValue(undefined),
    };
    const prisma = prismaStub({
      outboxEvent: {
        id: 'outbox-report-refresh',
        tenantId: 'tenant-1',
        aggregateType: 'report',
        aggregateId: 'executive-summary',
        eventType: 'report.refresh',
        payload: {
          version: 1,
          report: 'executive-summary',
          branchId: null,
          timezone: 'Africa/Lagos',
        },
        publishedAt: null,
        smsMessage: null,
      },
    });
    const runtime = new OutboxWorkerRuntime(
      prisma,
      runtimeConfig(),
      { send: jest.fn() },
      undefined,
      reportMaterializerService as never,
    );

    await runtimeWithHandleJob(runtime).handleJob({
      data: { id: 'outbox-report-refresh', tenantId: 'tenant-1' },
    });

    const rebuildArgs = reportMaterializerService.rebuildTenant.mock.calls[0];
    if (!rebuildArgs) {
      throw new Error('expected report refresh to call rebuildTenant');
    }
    expect(rebuildArgs[0]).toBe('tenant-1');
    expect(rebuildArgs[1].materializedAt).toBeInstanceOf(Date);
    const reportOutboxUpdate = lastOutboxUpdate(prisma.outboxEventUpdateCalls);
    expect(reportOutboxUpdate?.data.status).toBe('COMPLETED');
    expect(reportOutboxUpdate?.data.processedAt).toBeInstanceOf(Date);
  });

  it('includes report.refresh in recovery eligibility', async () => {
    const prisma = prismaStub({
      outboxEvent: {
        id: 'outbox-report-refresh',
        tenantId: 'tenant-1',
        aggregateType: 'report',
        aggregateId: 'executive-summary',
        eventType: 'report.refresh',
        payload: {
          version: 1,
          report: 'executive-summary',
          branchId: null,
          timezone: 'Africa/Lagos',
        },
        publishedAt: null,
        smsMessage: null,
      },
    });
    const queryRaw = jest.fn((strings: TemplateStringsArray) => {
      void strings;
      return Promise.resolve([]);
    });
    const executeRaw = jest.fn().mockResolvedValue(0);
    const tx: RecoveryTx = {
      $queryRaw: queryRaw,
      outboxEvent: {
        updateMany: jest.fn().mockResolvedValue(undefined),
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn().mockResolvedValue(undefined),
      },
    };
    const prismaWithTransaction = {
      ...prisma,
      $executeRaw: executeRaw,
      $transaction: jest.fn(
        async (callback: (tx: RecoveryTx) => Promise<unknown>) => callback(tx),
      ),
    } as unknown as PrismaService;
    const runtime = new OutboxWorkerRuntime(
      prismaWithTransaction,
      runtimeConfig(),
      {
        send: jest.fn(),
      },
    );
    runtimeWithQueue(runtime).queue = {};

    await runtimeWithRecovery(runtime).recoverAndPublishOnce();

    expect(queryRaw).toHaveBeenCalled();
    const firstCall = queryRaw.mock.calls[0];
    if (!firstCall) {
      throw new Error('expected recovery query to be executed');
    }
    const querySql = firstCall[0];
    const sql = querySql.join('');
    expect(sql).toContain("'report.refresh'");
    expect(sql).toContain('"processedAt" IS NULL');
    const allSql = (
      executeRaw.mock.calls as [TemplateStringsArray, ...unknown[]][]
    )
      .map(([strings]) => strings.join(''))
      .join('\n');
    expect(allSql).toContain("'SENT', 'DELIVERED', 'SUPPRESSED'");
  });

  it('waits for an active DLR poll before closing the worker', async () => {
    const runtime = runtimeWithInternals(
      new OutboxWorkerRuntime({} as never, runtimeConfig(), {
        send: jest.fn(),
      }),
    );
    const poll = deferred<void>();
    const workerClose = jest.fn().mockResolvedValue(undefined);
    runtime.activeDeliveryReportPoll = poll.promise;
    runtime.worker = { close: workerClose };

    const stopPromise = runtime.stop();
    await Promise.resolve();
    expect(workerClose).not.toHaveBeenCalled();

    poll.resolve();
    await stopPromise;
    expect(workerClose).toHaveBeenCalledTimes(1);
  });

  it('waits for active recovery before disconnecting during shutdown', async () => {
    const prisma = prismaStub({
      outboxEvent: {
        id: 'outbox-1',
        tenantId: 'tenant-1',
        aggregateType: 'receipt',
        aggregateId: 'receipt-1',
        eventType: 'sms.send',
        payload: { receiptId: 'receipt-1' },
        publishedAt: null,
        smsMessage: null,
      },
    });
    const runtime = runtimeWithInternals(
      new OutboxWorkerRuntime(prisma, runtimeConfig(), { send: jest.fn() }),
    );
    const recovery = deferred<void>();

    runtime.activeRecovery = recovery.promise;
    const stopPromise = runtime.stop();

    await Promise.resolve();
    expect(prisma.prismaDisconnect).not.toHaveBeenCalled();

    recovery.resolve();
    await stopPromise;

    expect(prisma.prismaDisconnect).not.toHaveBeenCalled();
  });
});

type TestJob = {
  data: Pick<OutboxJobPayload, 'id' | 'tenantId'>;
  discard?: jest.Mock;
};

type RuntimeWithHandleJob = {
  handleJob(job: TestJob): Promise<void>;
};

type RuntimeWithRecovery = {
  recoverAndPublishOnce(): Promise<void>;
  runRecoveryCycle(): Promise<void>;
  pollDeliveryReports(): Promise<void>;
};

type RecoveryTx = {
  $queryRaw: jest.Mock<Promise<unknown[]>, [TemplateStringsArray]>;
  outboxEvent: {
    updateMany: jest.Mock;
    findMany: jest.Mock;
    update: jest.Mock;
  };
};

type RuntimeWithInternals = {
  activeRecovery?: Promise<void>;
  activeDeliveryReportPoll?: Promise<void>;
  worker?: unknown;
  stop(): Promise<void>;
};

type RuntimeWithQueue = {
  queue?: unknown;
};

function runtimeWithHandleJob(
  runtime: OutboxWorkerRuntime,
): RuntimeWithHandleJob {
  return runtime as unknown as RuntimeWithHandleJob;
}

function runtimeWithRecovery(
  runtime: OutboxWorkerRuntime,
): RuntimeWithRecovery {
  return runtime as unknown as RuntimeWithRecovery;
}

function runtimeWithInternals(
  runtime: OutboxWorkerRuntime,
): RuntimeWithInternals {
  return runtime as unknown as RuntimeWithInternals;
}

function runtimeWithQueue(runtime: OutboxWorkerRuntime): RuntimeWithQueue {
  return runtime as unknown as RuntimeWithQueue;
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });

  return { promise, resolve, reject };
}

function runtimeConfig() {
  return {
    redisUrl: 'redis://localhost:6379',
    publishBatchSize: 10,
    publishIntervalMs: 5_000,
    deliveryReportPollIntervalMs: 300_000,
    deliveryReportPollBatchSize: 10,
    retryDelayMs: 30_000,
    recoveryThresholdMs: 60_000,
  };
}

function lastOutboxUpdate(
  calls: OutboxEventUpdateArgs[],
): OutboxEventUpdateArgs | undefined {
  return calls[calls.length - 1];
}

function submissionReservationEvent(
  smsOverrides: Partial<
    NonNullable<PrismaStubOverrides['outboxEvent']['smsMessage']>
  > = {},
): PrismaStubOverrides['outboxEvent'] {
  return {
    id: 'outbox-1',
    tenantId: 'tenant-1',
    aggregateType: 'receipt',
    aggregateId: 'receipt-1',
    eventType: 'sms.send',
    payload: { receiptId: 'receipt-1' },
    publishedAt: null,
    smsMessage: {
      id: 'sms-1',
      tenantId: 'tenant-1',
      receiptId: 'receipt-1',
      outboxEventId: 'outbox-1',
      phoneE164: '+2348000000000',
      template: 'earn-confirmed',
      payload: {
        version: 1,
        receiptId: 'receipt-1',
        transactionId: 'ledger-1',
        customerId: 'customer-1',
        phoneE164: '+2348000000000',
        template: 'earn-confirmed',
        creditKobo: '125050',
      },
      status: 'QUEUED',
      attempts: 0,
      failedAt: null,
      deadLetteredAt: null,
      ...smsOverrides,
    },
  };
}

function defaultReceipt(outboxEvent: PrismaStubOverrides['outboxEvent']) {
  return {
    id: outboxEvent.aggregateId,
    tenantId: outboxEvent.tenantId,
    branchId: 'branch-1',
    customerId: 'customer-1',
    cardId: 'card-1',
    deviceId: 'device-1',
    posReceiptNumber: 'POS-001',
    normalizedPosReceiptNumber: 'POS-001',
    receiptWeekStart: new Date('2026-08-10T00:00:00.000Z'),
    purchaseAmountKobo: BigInt(125050),
    occurredAt: new Date('2026-08-10T10:00:00.000Z'),
    capturedBy: 'cashier-1',
  };
}

type PrismaStubOverrides = {
  outboxEvent: {
    id: string;
    tenantId: string;
    aggregateType: string;
    aggregateId: string;
    eventType: string;
    payload: Record<string, unknown>;
    publishedAt: Date | null;
    smsMessage: {
      id: string;
      tenantId: string;
      receiptId: string | null;
      ledgerEntryId?: string | null;
      redemptionId?: string | null;
      adjustmentId?: string | null;
      outboxEventId: string;
      phoneE164: string;
      template: string;
      payload: Record<string, unknown>;
      status: string;
      attempts: number;
      failedAt?: Date | null;
      deadLetteredAt?: Date | null;
      failureCategory?: string | null;
      lastAttemptAt?: Date | null;
      nextAttemptAt?: Date | null;
    } | null;
  };
  receipt?: {
    findUnique?: jest.Mock;
    count?: jest.Mock;
  };
  redemption?: {
    findUnique?: jest.Mock;
  };
  fraudFlag?: {
    upsert?: jest.Mock;
  };
  smsMessage?: {
    update?: jest.Mock;
    updateMany?: jest.Mock;
  };
};

type SmsMessageUpdateArgs = {
  where?: unknown;
  data: {
    status?: string;
    attempts?: number;
    failedAt?: Date | null;
    lastAttemptAt?: Date | null;
    deadLetteredAt?: Date | null;
    failureCategory?: string;
    nextAttemptAt?: Date | null;
    lastError?: string | null;
  };
};

type OutboxEventUpdateArgs = {
  data: {
    status?: string;
    processedAt?: Date;
    nextAttemptAt?: Date | null;
    failureCategory?: string;
    deadLetteredAt?: Date | null;
    attempts?: number;
  };
};

type PrismaStub = PrismaService & {
  outboxEventUpdate: jest.Mock;
  outboxEventUpdateMany: jest.Mock;
  outboxEventUpdateCalls: OutboxEventUpdateArgs[];
  receiptFindUnique: jest.Mock;
  receiptCount: jest.Mock;
  redemptionFindUnique: jest.Mock;
  fraudFlagUpsert: jest.Mock;
  smsMessageUpdate: jest.Mock;
  smsMessageUpdateMany: jest.Mock;
  smsMessageUpdateCalls: SmsMessageUpdateArgs[];
  smsMessageUpsert: jest.Mock;
  prismaDisconnect: jest.Mock;
};

function prismaStub(overrides: PrismaStubOverrides): PrismaStub {
  const { outboxEvent } = overrides;
  const outboxEventUpdateCalls: OutboxEventUpdateArgs[] = [];
  const outboxEventUpdate = jest.fn((args: OutboxEventUpdateArgs) => {
    outboxEventUpdateCalls.push(args);
    return Promise.resolve(undefined);
  });
  const outboxEventUpdateMany = jest.fn((args: OutboxEventUpdateArgs) => {
    outboxEventUpdateCalls.push(args);
    return Promise.resolve({ count: 1 });
  });
  const receiptFindUnique =
    overrides.receipt?.findUnique ??
    jest.fn().mockResolvedValue(defaultReceipt(outboxEvent));
  const receiptCount =
    overrides.receipt?.count ?? jest.fn().mockResolvedValue(1);
  const redemptionFindUnique =
    overrides.redemption?.findUnique ?? jest.fn().mockResolvedValue(null);
  const fraudFlagUpsert =
    overrides.fraudFlag?.upsert ?? jest.fn().mockResolvedValue(undefined);
  const smsMessageUpdateCalls: SmsMessageUpdateArgs[] = [];
  const smsMessageUpdate =
    overrides.smsMessage?.update ??
    jest.fn((args: SmsMessageUpdateArgs) => {
      smsMessageUpdateCalls.push(args);
      return Promise.resolve(undefined);
    });
  const smsMessageUpdateMany = jest.fn((args: SmsMessageUpdateArgs) => {
    smsMessageUpdateCalls.push(args);
    const override = overrides.smsMessage?.updateMany;
    if (override) {
      return Promise.resolve(override(args) as { count: number });
    }
    return Promise.resolve({ count: 1 });
  });
  const smsMessageUpsert = jest.fn().mockResolvedValue(outboxEvent.smsMessage);
  const prismaDisconnect = jest.fn().mockResolvedValue(undefined);

  return {
    outboxEvent: {
      findUnique: jest.fn().mockResolvedValue(outboxEvent),
      update: outboxEventUpdate,
      updateMany: outboxEventUpdateMany,
      findMany: jest.fn().mockResolvedValue([outboxEvent]),
    },
    receipt: {
      findUnique: receiptFindUnique,
      count: receiptCount,
    },
    redemption: {
      findUnique: redemptionFindUnique,
    },
    fraudFlag: {
      upsert: fraudFlagUpsert,
    },
    smsMessage: {
      update: smsMessageUpdate,
      updateMany: smsMessageUpdateMany,
      upsert: smsMessageUpsert,
    },
    $connect: jest.fn().mockResolvedValue(undefined),
    $disconnect: prismaDisconnect,
    $transaction: jest.fn(async (callback: (tx: never) => Promise<unknown>) =>
      callback({
        fraudFlag: { upsert: fraudFlagUpsert },
        outboxEvent: {
          findUnique: jest.fn().mockResolvedValue(outboxEvent),
          update: outboxEventUpdate,
          updateMany: outboxEventUpdateMany,
        },
        smsMessage: {
          update: smsMessageUpdate,
          updateMany: smsMessageUpdateMany,
          upsert: smsMessageUpsert,
        },
        receipt: { findUnique: receiptFindUnique },
        redemption: { findUnique: redemptionFindUnique },
        $queryRaw: jest.fn().mockResolvedValue([{ one: 1 }]),
      } as never),
    ),
    outboxEventUpdate,
    outboxEventUpdateMany,
    outboxEventUpdateCalls,
    receiptFindUnique,
    receiptCount,
    redemptionFindUnique,
    fraudFlagUpsert,
    smsMessageUpdate,
    smsMessageUpdateMany,
    smsMessageUpdateCalls,
    smsMessageUpsert,
    prismaDisconnect,
  } as unknown as PrismaStub;
}
