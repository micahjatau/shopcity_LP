import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { NotificationSubmissionService } from '../src/common/notifications/notification-submission.service';
import type { NotificationIntentIdentity } from '../src/common/notifications/notification-submission.service';
import type { NotificationType } from '../src/common/notifications/notification-routing.policy';
import { PrismaService } from '../src/database/prisma.service';
import { OutboxWorkerRuntime } from '../src/jobs/outbox-worker.runtime';
import type { WhatsAppProvider } from '../src/jobs/whatsapp.provider';
import {
  getWhatsAppTemplateContentHash,
  getWhatsAppTemplateContract,
} from '../src/jobs/whatsapp.templates';
import { OutboxProcessingService } from '../src/modules/outbox-processing/outbox-processing.service';
import { WhatsAppOutboxDispatchService } from '../src/modules/outbox-processing/whatsapp-outbox-dispatch.service';

const p9DatabaseUrl = process.env.SHOPCITY_P9_P6B_DATABASE_URL;
const databaseUrl = p9DatabaseUrl ?? process.env.SHOPCITY_P6B_DATABASE_URL;
const describeP6b = databaseUrl ? describe : describe.skip;
const expectedHost = '172.31.252.2';
const expectedDatabase = 'shopcity_p3b';
const expectedP9Host = '172.28.254.2';
const expectedP9Database = 'shopcity_p9_p6b';
const expectedP9User = 'p9p6b';
const notificationTypesSql = Prisma.sql`ARRAY[
  'earn-confirmed'::"NotificationType",
  'redemption-confirmed'::"NotificationType",
  'transaction-reversed'::"NotificationType",
  'balance-adjusted'::"NotificationType",
  'card-replaced'::"NotificationType",
  'credit-expiry-reminder-v1'::"NotificationType"
]`;

type WhatsAppFixture = Readonly<{
  tenantId: string;
  customerId: string;
  integrationId: string;
  templateBindingId: string;
  phoneNumberId: string;
  routeId: string;
  messageId: string;
  outboxEventId: string;
  phoneE164: string;
  identity: NotificationIntentIdentity;
}>;

type SmsRouteFixture = Readonly<{
  tenantId: string;
  branchId: string;
  customerId: string;
  routeId: string;
  identity: NotificationIntentIdentity;
  phoneE164: string;
}>;

let prisma: PrismaService;
let previousDatabaseUrl: string | undefined;
let previousTemplateStatusMaxAge: string | undefined;

function config(enabled = true): ConfigService {
  const values: Record<string, unknown> = {
    WHATSAPP_ENABLED: enabled,
    CRON_OUTBOX_BATCH_SIZE: 10,
    OUTBOX_RECOVERY_THRESHOLD_MS: 60_000,
    OUTBOX_RETRY_DELAY_MS: 30_000,
  };
  return {
    get: (key: string, fallback?: unknown) => values[key] ?? fallback,
  } as unknown as ConfigService;
}

function createDispatcher(
  submission: NotificationSubmissionService,
  provider: WhatsAppProvider,
  enabled = true,
): WhatsAppOutboxDispatchService {
  return new WhatsAppOutboxDispatchService(
    prisma,
    config(enabled),
    submission,
    provider,
    undefined,
    {
      authorize: () =>
        Promise.resolve({ allowed: true, policyVersion: 'synthetic-p6b' }),
    },
  );
}

function createF11(
  submission: NotificationSubmissionService,
  provider: WhatsAppProvider,
  enabled = true,
): OutboxProcessingService {
  const dispatcher = createDispatcher(submission, provider, enabled);
  return new OutboxProcessingService(
    prisma,
    config(enabled),
    {} as never,
    undefined,
    dispatcher,
  );
}

describeP6b('P6-B WhatsApp F11 dispatch (task-owned PostgreSQL)', () => {
  beforeAll(async () => {
    if (!databaseUrl)
      throw new Error('P6-B disposable database URL is required');
    const parsed = new URL(databaseUrl);
    const isLegacyP6bTarget =
      p9DatabaseUrl === undefined &&
      parsed.hostname === expectedHost &&
      parsed.port === '5432' &&
      parsed.pathname === `/${expectedDatabase}`;
    const queryParameters = [...parsed.searchParams.keys()];
    const isAuthorizedP9Target =
      p9DatabaseUrl === databaseUrl &&
      parsed.protocol === 'postgresql:' &&
      parsed.hostname === expectedP9Host &&
      parsed.port === '5432' &&
      parsed.pathname === `/${expectedP9Database}` &&
      parsed.username === expectedP9User &&
      parsed.password.length > 0 &&
      queryParameters.length === 1 &&
      queryParameters[0] === 'schema' &&
      parsed.searchParams.get('schema') === 'public';
    if (!isLegacyP6bTarget && !isAuthorizedP9Target) {
      throw new Error(
        'P6-B tests require an exact isolated task-owned database',
      );
    }
    previousDatabaseUrl = process.env.DATABASE_URL;
    previousTemplateStatusMaxAge =
      process.env.WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS;
    process.env.DATABASE_URL = databaseUrl;
    process.env.WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS = '3600000';
    prisma = new PrismaService();
    await prisma.$connect();
    if (isAuthorizedP9Target) {
      const identity = await prisma.$queryRaw<
        Array<{
          databaseName: string;
          userName: string;
          serverAddress: string | null;
          isStandby: boolean;
        }>
      >`
        SELECT current_database() AS "databaseName",
          current_user AS "userName",
          host(inet_server_addr()) AS "serverAddress",
          pg_is_in_recovery() AS "isStandby"
      `;
      const target = identity[0];
      if (
        target?.databaseName !== expectedP9Database ||
        target.userName !== expectedP9User ||
        target.serverAddress !== expectedP9Host ||
        target.isStandby !== false
      ) {
        await prisma.$disconnect();
        throw new Error('P6-B tests connected outside the exact P9 database');
      }
    }
    await prisma.$executeRaw(Prisma.sql`
      UPDATE "OutboxEvent"
      SET "status" = 'FAILED', "deadLetteredAt" = now(),
          "nextAttemptAt" = NULL, "failureCategory" = 'p6b.test_cleanup'
      WHERE "eventType" = 'whatsapp.send'
        AND "processedAt" IS NULL
        AND "deadLetteredAt" IS NULL
        AND "tenantId" IN (
          SELECT "id" FROM "Tenant" WHERE "name" LIKE 'p6b-%'
        )
    `);
  });

  afterEach(async () => {
    if (!prisma) return;
    await prisma.$executeRaw(Prisma.sql`
      UPDATE "OutboxEvent"
      SET "status" = 'FAILED', "deadLetteredAt" = now(),
          "nextAttemptAt" = NULL, "failureCategory" = 'p6b.test_cleanup'
      WHERE "eventType" = 'whatsapp.send'
        AND "processedAt" IS NULL
        AND "deadLetteredAt" IS NULL
        AND "tenantId" IN (
          SELECT "id" FROM "Tenant" WHERE "name" LIKE 'p6b-%'
        )
    `);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabaseUrl;
    if (previousTemplateStatusMaxAge === undefined) {
      delete process.env.WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS;
    } else {
      process.env.WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS =
        previousTemplateStatusMaxAge;
    }
  });

  it('runs only whatsapp.send, records provider acceptance, and releases DB locks before mocked I/O', async () => {
    const fixture = await createWhatsAppFixture();
    const submission = new NotificationSubmissionService(prisma);
    const sendTemplate = jest.fn(async () => {
      // This config write would wait forever if beginSubmission retained its
      // database locks across the provider boundary.
      const changed = await prisma.whatsAppDispatchControl.updateMany({
        where: {
          tenantId: fixture.tenantId,
          integrationId: fixture.integrationId,
          enabled: true,
        },
        data: { enabled: false },
      });
      expect(changed.count).toBe(1);
      return {
        kind: 'provider-accepted' as const,
        providerMessageId: `wamid.${randomUUID()}`,
      };
    });
    const provider = { sendTemplate } as unknown as WhatsAppProvider;
    const f11 = createF11(submission, provider);

    await expect(f11.processBatch('whatsapp.send')).resolves.toEqual({
      claimed: 1,
      completed: 1,
      retried: 0,
      deadLettered: 0,
    });
    await expect(f11.processBatch('whatsapp.send')).resolves.toEqual({
      claimed: 0,
      completed: 0,
      retried: 0,
      deadLettered: 0,
    });

    expect(sendTemplate).toHaveBeenCalledTimes(1);
    expect(sendTemplate).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: fixture.tenantId,
        integrationId: fixture.integrationId,
        to: fixture.phoneE164,
        expectedBinding: {
          id: fixture.templateBindingId,
          name: 'shopcity_earn_confirmed_v1',
          language: 'en_US',
          phoneNumberId: fixture.phoneNumberId,
        },
      }),
    );
    const persisted = await prisma.whatsAppMessage.findUniqueOrThrow({
      where: {
        tenantId_id: { tenantId: fixture.tenantId, id: fixture.messageId },
      },
      include: { attempts: true },
    });
    expect(persisted).toMatchObject({
      submissionState: 'PROVIDER_ACCEPTED',
      deliveryStatus: 'ACCEPTED',
      reconciliationRequired: false,
      deliveredAt: null,
    });
    expect(persisted.providerMessageId).toMatch(/^wamid\./);
    expect(persisted.attempts).toHaveLength(1);
    expect(persisted.attempts[0]).toMatchObject({
      state: 'PROVIDER_ACCEPTED',
      attemptNumber: 1,
    });
    expect(persisted.attempts[0]?.completedAt).toBeInstanceOf(Date);
    const completedEvent = await prisma.outboxEvent.findUniqueOrThrow({
      where: {
        tenantId_id: {
          tenantId: fixture.tenantId,
          id: fixture.outboxEventId,
        },
      },
    });
    expect(completedEvent.status).toBe('COMPLETED');
    expect(completedEvent.processedAt).toBeInstanceOf(Date);
  });

  it('keeps global default-off F11 from claiming events', async () => {
    const fixture = await createWhatsAppFixture();
    const sendTemplate = jest.fn();
    const provider = { sendTemplate } as unknown as WhatsAppProvider;
    const f11 = createF11(
      new NotificationSubmissionService(prisma),
      provider,
      false,
    );

    await expect(f11.processBatch('whatsapp.send')).resolves.toEqual({
      claimed: 0,
      completed: 0,
      retried: 0,
      deadLettered: 0,
    });
    expect(sendTemplate).not.toHaveBeenCalled();
    await expect(
      prisma.outboxEvent.findUniqueOrThrow({
        where: {
          tenantId_id: {
            tenantId: fixture.tenantId,
            id: fixture.outboxEventId,
          },
        },
      }),
    ).resolves.toMatchObject({
      status: 'PENDING',
      attempts: 0,
      processedAt: null,
    });
  });

  it('records confirmed provider non-submission without retry or SMS fallback', async () => {
    const fixture = await createWhatsAppFixture();
    const sendTemplate = jest.fn().mockResolvedValue({
      kind: 'confirmed-non-submission',
      proof: 'DOCUMENTED_PROVIDER_REJECTION',
      proofReference: randomUUID(),
      safeFailureCategory: 'whatsapp.documented_rejection',
    });
    const provider = { sendTemplate } as unknown as WhatsAppProvider;
    const f11 = createF11(new NotificationSubmissionService(prisma), provider);

    await expect(f11.processBatch('whatsapp.send')).resolves.toMatchObject({
      claimed: 1,
      completed: 1,
      retried: 0,
      deadLettered: 0,
    });
    expect(sendTemplate).toHaveBeenCalledTimes(1);
    const message = await prisma.whatsAppMessage.findUniqueOrThrow({
      where: {
        tenantId_id: { tenantId: fixture.tenantId, id: fixture.messageId },
      },
      include: { attempts: true },
    });
    expect(message).toMatchObject({
      submissionState: 'CONFIRMED_NON_SUBMISSION',
      deliveryStatus: 'FAILED',
      reconciliationRequired: false,
      failureCategory: 'whatsapp.documented_rejection',
    });
    expect(message.attempts).toHaveLength(1);
    expect(message.attempts[0]?.state).toBe('CONFIRMED_NON_SUBMISSION');
    expect(
      await prisma.smsMessage.count({
        where: { tenantId: fixture.tenantId },
      }),
    ).toBe(0);
  });

  it('pauses queued work while disabled and resumes it after re-enable', async () => {
    const fixture = await createWhatsAppFixture(false);
    const sendTemplate = jest.fn().mockResolvedValue({
      kind: 'provider-accepted',
      providerMessageId: 'wamid.synthetic-resumed',
    });
    const provider = { sendTemplate } as unknown as WhatsAppProvider;
    const f11 = createF11(new NotificationSubmissionService(prisma), provider);
    const pausedAt = new Date();

    await expect(f11.processBatch('whatsapp.send', pausedAt)).resolves.toEqual({
      claimed: 1,
      completed: 0,
      retried: 0,
      deadLettered: 0,
    });
    expect(sendTemplate).not.toHaveBeenCalled();
    await expect(
      prisma.whatsAppMessage.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: fixture.messageId },
        },
      }),
    ).resolves.toMatchObject({
      submissionState: 'NEVER_SUBMITTED',
      reservationState: 'NONE',
      deliveryStatus: 'QUEUED',
      reconciliationRequired: false,
    });
    await expect(
      prisma.notificationRoutingDecision.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: fixture.routeId },
        },
      }),
    ).resolves.toMatchObject({ intentDisposition: 'OPEN' });
    await expect(
      prisma.outboxEvent.findUniqueOrThrow({
        where: {
          tenantId_id: {
            tenantId: fixture.tenantId,
            id: fixture.outboxEventId,
          },
        },
      }),
    ).resolves.toMatchObject({
      status: 'QUEUED',
      attempts: 0,
      processedAt: null,
      deadLetteredAt: null,
      nextAttemptAt: null,
    });

    for (let retry = 1; retry <= 6; retry += 1) {
      await expect(
        f11.processBatch(
          'whatsapp.send',
          new Date(pausedAt.getTime() + retry * 61_000),
        ),
      ).resolves.toEqual({
        claimed: 1,
        completed: 0,
        retried: 0,
        deadLettered: 0,
      });
    }
    await expect(
      prisma.outboxEvent.findUniqueOrThrow({
        where: {
          tenantId_id: {
            tenantId: fixture.tenantId,
            id: fixture.outboxEventId,
          },
        },
      }),
    ).resolves.toMatchObject({
      status: 'QUEUED',
      attempts: 0,
      deadLetteredAt: null,
    });

    await prisma.whatsAppDispatchControl.updateMany({
      where: {
        tenantId: fixture.tenantId,
        integrationId: fixture.integrationId,
      },
      data: { enabled: true },
    });
    await expect(
      f11.processBatch(
        'whatsapp.send',
        new Date(pausedAt.getTime() + 7 * 61_000),
      ),
    ).resolves.toMatchObject({ claimed: 1, completed: 1, deadLettered: 0 });
    expect(sendTemplate).toHaveBeenCalledTimes(1);
  });

  it('preserves a pre-submit reservation when control disables before authorization', async () => {
    const fixture = await createWhatsAppFixture();
    const submission = new NotificationSubmissionService(prisma);
    const reservation = await submission.reserve(
      fixture.identity,
      'WHATSAPP',
      randomUUID(),
      120_000,
    );
    expect(reservation.status).toBe('RESERVED');
    await prisma.whatsAppDispatchControl.updateMany({
      where: {
        tenantId: fixture.tenantId,
        integrationId: fixture.integrationId,
        enabled: true,
      },
      data: { enabled: false },
    });

    const sendTemplate = jest.fn();
    const f11 = createF11(submission, {
      sendTemplate,
    });
    await expect(f11.processBatch('whatsapp.send')).resolves.toMatchObject({
      claimed: 1,
      completed: 0,
      deadLettered: 0,
    });
    expect(sendTemplate).not.toHaveBeenCalled();
    await expect(
      prisma.notificationRoutingDecision.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: fixture.routeId },
        },
      }),
    ).resolves.toMatchObject({
      intentDisposition: 'OPEN',
      submissionState: 'NEVER_SUBMITTED',
      reservationState: 'ACTIVE',
    });
    await expect(
      prisma.outboxEvent.findUniqueOrThrow({
        where: {
          tenantId_id: {
            tenantId: fixture.tenantId,
            id: fixture.outboxEventId,
          },
        },
      }),
    ).resolves.toMatchObject({
      status: 'QUEUED',
      attempts: 0,
      processedAt: null,
      deadLetteredAt: null,
    });
  });

  it('pauses queued work when the tenant integration is disabled', async () => {
    const fixture = await createWhatsAppFixture();
    await prisma.whatsAppTenantIntegration.updateMany({
      where: {
        tenantId: fixture.tenantId,
        id: fixture.integrationId,
        enabled: true,
      },
      data: { enabled: false },
    });
    const sendTemplate = jest.fn();
    const f11 = createF11(new NotificationSubmissionService(prisma), {
      sendTemplate,
    });

    await expect(f11.processBatch('whatsapp.send')).resolves.toMatchObject({
      claimed: 1,
      completed: 0,
      deadLettered: 0,
    });
    expect(sendTemplate).not.toHaveBeenCalled();
    await expect(
      prisma.notificationRoutingDecision.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: fixture.routeId },
        },
      }),
    ).resolves.toMatchObject({
      intentDisposition: 'OPEN',
      submissionState: 'NEVER_SUBMITTED',
    });
    await expect(
      prisma.outboxEvent.findUniqueOrThrow({
        where: {
          tenantId_id: {
            tenantId: fixture.tenantId,
            id: fixture.outboxEventId,
          },
        },
      }),
    ).resolves.toMatchObject({
      status: 'QUEUED',
      attempts: 0,
      processedAt: null,
      deadLetteredAt: null,
    });
  });

  it('releases the pre-submit reservation on disable and resumes after re-enable recovery threshold', async () => {
    const fixture = await createWhatsAppFixture();
    const submission = new NotificationSubmissionService(prisma);
    const beginSubmission = submission.beginSubmission.bind(submission);
    jest
      .spyOn(submission, 'beginSubmission')
      .mockImplementationOnce(async (...args) => {
        const changed = await prisma.whatsAppDispatchControl.updateMany({
          where: {
            tenantId: fixture.tenantId,
            integrationId: fixture.integrationId,
            enabled: true,
          },
          data: { enabled: false },
        });
        expect(changed.count).toBe(1);
        return beginSubmission(...args);
      });

    const sendTemplate = jest.fn();
    const f11 = createF11(submission, {
      sendTemplate,
    });
    await expect(f11.processBatch('whatsapp.send')).resolves.toMatchObject({
      claimed: 1,
      completed: 0,
      deadLettered: 0,
    });

    expect(sendTemplate).not.toHaveBeenCalled();
    await expect(
      prisma.notificationRoutingDecision.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: fixture.routeId },
        },
      }),
    ).resolves.toMatchObject({
      intentDisposition: 'OPEN',
      submissionState: 'NEVER_SUBMITTED',
      reservationState: 'NONE',
      reservationOwnerId: null,
      reservationTokenHash: null,
      reservationExpiresAt: null,
    });
    await expect(
      prisma.whatsAppMessage.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: fixture.messageId },
        },
      }),
    ).resolves.toMatchObject({
      submissionState: 'NEVER_SUBMITTED',
      reservationState: 'NONE',
      reconciliationRequired: false,
    });
    await expect(
      prisma.outboxEvent.findUniqueOrThrow({
        where: {
          tenantId_id: {
            tenantId: fixture.tenantId,
            id: fixture.outboxEventId,
          },
        },
      }),
    ).resolves.toMatchObject({
      status: 'QUEUED',
      attempts: 0,
      processedAt: null,
      deadLetteredAt: null,
    });

    sendTemplate.mockResolvedValue({
      kind: 'provider-accepted',
      providerMessageId: 'wamid.synthetic-reenabled',
    });
    await prisma.whatsAppDispatchControl.updateMany({
      where: {
        tenantId: fixture.tenantId,
        integrationId: fixture.integrationId,
        enabled: false,
      },
      data: { enabled: true },
    });
    const recoveryAt = new Date(Date.now() + 60_001);
    await expect(
      f11.processBatch('whatsapp.send', recoveryAt),
    ).resolves.toMatchObject({
      claimed: 1,
      completed: 1,
      deadLettered: 0,
    });
    expect(sendTemplate).toHaveBeenCalledTimes(1);
  });

  it('suppresses an expired credit-expiry reminder before submission', async () => {
    const expiredAt = new Date(Date.now() - 1_000).toISOString();
    const fixture = await createWhatsAppFixture(
      true,
      'credit-expiry-reminder-v1',
      {
        variables: {
          totalExpiringKobo: '125050',
          earliestExpiresAt: expiredAt,
          latestExpiresAt: expiredAt,
        },
      },
    );
    const sendTemplate = jest.fn();
    const f11 = createF11(new NotificationSubmissionService(prisma), {
      sendTemplate,
    });

    await expect(f11.processBatch('whatsapp.send')).resolves.toMatchObject({
      claimed: 1,
      completed: 1,
      deadLettered: 0,
    });
    expect(sendTemplate).not.toHaveBeenCalled();
    await expect(
      prisma.whatsAppMessage.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: fixture.messageId },
        },
      }),
    ).resolves.toMatchObject({
      submissionState: 'NEVER_SUBMITTED',
      deliveryStatus: 'SUPPRESSED',
      failureCategory: 'whatsapp.credit_expiry_elapsed',
      reconciliationRequired: false,
    });
    await expect(
      prisma.notificationRoutingDecision.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: fixture.routeId },
        },
      }),
    ).resolves.toMatchObject({ intentDisposition: 'SUPPRESSED' });
  });

  it('fails closed and persists suppression when the database clock is unavailable', async () => {
    const futureAt = new Date(Date.now() + 60_000).toISOString();
    const fixture = await createWhatsAppFixture(
      true,
      'credit-expiry-reminder-v1',
      {
        variables: {
          totalExpiringKobo: '125050',
          earliestExpiresAt: futureAt,
          latestExpiresAt: futureAt,
        },
      },
    );
    const dispatchPrisma = {
      outboxEvent: prisma.outboxEvent,
      $queryRaw: jest
        .fn()
        .mockRejectedValue(new Error('synthetic database clock unavailable')),
    } as unknown as PrismaService;
    const sendTemplate = jest.fn();
    const dispatcher = new WhatsAppOutboxDispatchService(
      dispatchPrisma,
      config(),
      new NotificationSubmissionService(prisma),
      { sendTemplate },
    );
    const f11 = new OutboxProcessingService(
      prisma,
      config(),
      {} as never,
      undefined,
      dispatcher,
    );

    await expect(f11.processBatch('whatsapp.send')).resolves.toMatchObject({
      claimed: 1,
      completed: 1,
      deadLettered: 0,
    });

    expect(sendTemplate).not.toHaveBeenCalled();
    await expect(
      prisma.whatsAppMessage.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: fixture.messageId },
        },
      }),
    ).resolves.toMatchObject({
      submissionState: 'NEVER_SUBMITTED',
      deliveryStatus: 'SUPPRESSED',
      failureCategory: 'whatsapp.credit_expiry_clock_unavailable',
      reconciliationRequired: false,
    });
    await expect(
      prisma.notificationRoutingDecision.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: fixture.routeId },
        },
      }),
    ).resolves.toMatchObject({ intentDisposition: 'SUPPRESSED' });
    await expect(
      prisma.whatsAppSubmissionAttempt.findMany({
        where: { tenantId: fixture.tenantId, messageId: fixture.messageId },
      }),
    ).resolves.toHaveLength(0);
  });

  it('suppresses an expiry that passes after authorization through F11', async () => {
    const futureAt = new Date(Date.now() + 3_000).toISOString();
    const fixture = await createWhatsAppFixture(
      true,
      'credit-expiry-reminder-v1',
      {
        variables: {
          totalExpiringKobo: '125050',
          earliestExpiresAt: futureAt,
          latestExpiresAt: futureAt,
        },
      },
    );
    const submission = new NotificationSubmissionService(prisma);
    const beginSubmission = submission.beginSubmission.bind(submission);
    jest
      .spyOn(submission, 'beginSubmission')
      .mockImplementation(async (...args) => {
        const result = await beginSubmission(...args);
        await new Promise((resolve) => setTimeout(resolve, 4_000));
        return result;
      });
    const sendTemplate = jest.fn();
    const f11 = createF11(submission, { sendTemplate });

    await expect(f11.processBatch('whatsapp.send')).resolves.toMatchObject({
      claimed: 1,
      completed: 1,
      deadLettered: 0,
    });

    expect(sendTemplate).not.toHaveBeenCalled();
    await expect(
      prisma.whatsAppMessage.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: fixture.messageId },
        },
      }),
    ).resolves.toMatchObject({
      submissionState: 'CONFIRMED_NON_SUBMISSION',
      deliveryStatus: 'SUPPRESSED',
      failureCategory: 'whatsapp.credit_expiry_elapsed',
      reconciliationRequired: false,
    });
    await expect(
      prisma.notificationRoutingDecision.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: fixture.routeId },
        },
      }),
    ).resolves.toMatchObject({ intentDisposition: 'SUPPRESSED' });
    await expect(
      prisma.whatsAppSubmissionAttempt.findMany({
        where: { tenantId: fixture.tenantId, messageId: fixture.messageId },
      }),
    ).resolves.toMatchObject([
      {
        state: 'CONFIRMED_NON_SUBMISSION',
        safeFailureCategory: 'whatsapp.credit_expiry_elapsed',
      },
    ]);
  }, 15_000);

  it('records an ambiguous result and makes a restart unable to replay the provider call', async () => {
    const fixture = await createWhatsAppFixture();
    const submission = new NotificationSubmissionService(prisma);
    const sendTemplate = jest.fn().mockResolvedValue({
      kind: 'outcome-unknown',
      safeFailureCategory: 'whatsapp.server_error_ambiguous',
    });
    const provider = { sendTemplate } as unknown as WhatsAppProvider;
    const f11 = createF11(submission, provider);

    await expect(f11.processBatch('whatsapp.send')).resolves.toMatchObject({
      claimed: 1,
      completed: 1,
      deadLettered: 0,
    });
    await expect(f11.processBatch('whatsapp.send')).resolves.toMatchObject({
      claimed: 0,
    });

    expect(sendTemplate).toHaveBeenCalledTimes(1);
    const persisted = await prisma.whatsAppMessage.findUniqueOrThrow({
      where: {
        tenantId_id: { tenantId: fixture.tenantId, id: fixture.messageId },
      },
      include: { attempts: true },
    });
    expect(persisted).toMatchObject({
      submissionState: 'OUTCOME_UNKNOWN',
      reconciliationRequired: true,
      reconciliationState: 'REQUIRED',
      deliveryStatus: 'QUEUED',
    });
    expect(persisted.attempts).toHaveLength(1);
    expect(persisted.attempts[0]?.state).toBe('OUTCOME_UNKNOWN');
  });

  it('quarantines a stale in-flight claim after simulated worker crash without provider replay', async () => {
    const fixture = await createWhatsAppFixture();
    const submission = new NotificationSubmissionService(prisma);
    const ownerId = randomUUID();
    const reservation = await submission.reserve(
      fixture.identity,
      'WHATSAPP',
      ownerId,
      120_000,
    );
    expect(reservation.status).toBe('RESERVED');
    if (reservation.status !== 'RESERVED') return;
    await expect(
      submission.beginSubmission(
        fixture.identity,
        ownerId,
        reservation.token,
        reservation.fence,
      ),
    ).resolves.toMatchObject({ status: 'SUBMISSION_STARTED' });
    await prisma.$executeRaw(Prisma.sql`
      UPDATE "NotificationRoutingDecision"
      SET "reservationExpiresAt" = now() - interval '1 second'
      WHERE "tenantId" = ${fixture.tenantId} AND "id" = ${fixture.routeId}
    `);
    await prisma.$executeRaw(Prisma.sql`
      UPDATE "OutboxEvent"
      SET "status" = 'QUEUED', "attempts" = 1,
          "updatedAt" = now() - interval '2 minutes'
      WHERE "tenantId" = ${fixture.tenantId} AND "id" = ${fixture.outboxEventId}
    `);
    const sendTemplate = jest.fn();
    const provider = { sendTemplate } as unknown as WhatsAppProvider;
    const f11 = createF11(submission, provider);

    await expect(
      f11.processBatch('whatsapp.send', new Date(Date.now() + 180_000)),
    ).resolves.toMatchObject({ claimed: 1, completed: 1, deadLettered: 0 });

    expect(sendTemplate).not.toHaveBeenCalled();
    const persisted = await prisma.whatsAppMessage.findUniqueOrThrow({
      where: {
        tenantId_id: { tenantId: fixture.tenantId, id: fixture.messageId },
      },
      include: { attempts: true, routingDecision: true },
    });
    expect(persisted).toMatchObject({
      submissionState: 'OUTCOME_UNKNOWN',
      reconciliationRequired: true,
      reconciliationState: 'REQUIRED',
      routingDecision: { reconciliationRequired: true },
    });
    expect(persisted.attempts).toHaveLength(1);
    expect(persisted.attempts[0]?.state).toBe('OUTCOME_UNKNOWN');
  });

  it('submits a valid linked SMS route through the unchanged SMS worker path', async () => {
    const fixture = await createSmsRouteFixture();
    const outboxEventId = randomUUID();
    const messageId = randomUUID();
    const receiptId = randomUUID();
    const userId = randomUUID();
    const cardId = randomUUID();
    const posReceiptNumber = `P6B-${randomUUID()}`;
    const occurredAt = new Date();
    const payload = {
      version: 1,
      receiptId,
      transactionId: `ledger-${randomUUID()}`,
      customerId: fixture.customerId,
      phoneE164: fixture.phoneE164,
      template: 'earn-confirmed',
      creditKobo: '125050',
    };
    await prisma.user.create({
      data: {
        id: userId,
        tenantId: fixture.tenantId,
        username: `p6b-${randomUUID()}`,
        role: 'ADMIN',
      },
    });
    await prisma.card.create({
      data: {
        id: cardId,
        tenantId: fixture.tenantId,
        customerId: fixture.customerId,
        barcodeValue: `P6B-${randomUUID()}`,
      },
    });
    await prisma.receipt.create({
      data: {
        id: receiptId,
        tenantId: fixture.tenantId,
        branchId: fixture.branchId,
        customerId: fixture.customerId,
        cardId,
        posReceiptNumber,
        normalizedPosReceiptNumber: posReceiptNumber,
        receiptWeekStart: new Date('2026-12-21T00:00:00.000Z'),
        purchaseAmountKobo: 125_050n,
        occurredAt,
        capturedByTenantId: fixture.tenantId,
        capturedBy: userId,
      },
    });
    await prisma.outboxEvent.create({
      data: {
        id: outboxEventId,
        tenantId: fixture.tenantId,
        aggregateType: 'receipt',
        aggregateId: receiptId,
        eventType: 'sms.send',
        payload,
      },
    });
    await prisma.smsMessage.create({
      data: {
        id: messageId,
        tenantId: fixture.tenantId,
        receiptId,
        outboxEventId,
        routingDecisionCustomerId: fixture.customerId,
        routingDecisionId: fixture.routeId,
        phoneE164: fixture.phoneE164,
        template: 'earn-confirmed',
        payload,
      },
    });
    const send = jest.fn().mockResolvedValue({
      status: 'SENT',
      providerMessageId: 'SM1234567890abcdef1234567890abcdef',
    });
    const runtime = new OutboxWorkerRuntime(
      prisma,
      {
        redisUrl: 'redis://127.0.0.1:6379',
        publishBatchSize: 10,
        publishIntervalMs: 5_000,
        deliveryReportPollIntervalMs: 300_000,
        deliveryReportPollBatchSize: 10,
        retryDelayMs: 30_000,
        recoveryThresholdMs: 60_000,
      },
      { send },
      undefined,
      undefined,
      undefined,
      new NotificationSubmissionService(prisma),
    );
    const worker = runtime as unknown as {
      handleJob(job: {
        data: { id: string; tenantId: string };
        discard: jest.Mock;
      }): Promise<void>;
    };
    const job = {
      data: { id: outboxEventId, tenantId: fixture.tenantId },
      discard: jest.fn(),
    };

    await worker.handleJob(job);

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: fixture.tenantId,
        phoneE164: fixture.phoneE164,
        template: 'earn-confirmed',
      }),
    );
    await expect(
      prisma.smsMessage.findUniqueOrThrow({
        where: {
          tenantId_outboxEventId: {
            tenantId: fixture.tenantId,
            outboxEventId,
          },
        },
      }),
    ).resolves.toMatchObject({
      status: 'SENT',
      providerMessageId: 'SM1234567890abcdef1234567890abcdef',
    });
    await expect(
      prisma.outboxEvent.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: outboxEventId },
        },
      }),
    ).resolves.toMatchObject({ status: 'COMPLETED' });
  });

  it('allows only a current, unreserved SMS route and blocks a WhatsApp route or active reservation', async () => {
    const fixture = await createSmsRouteFixture();
    const submission = new NotificationSubmissionService(prisma);

    await expect(
      submission.suppressBeforeSubmission(
        fixture.identity,
        'whatsapp.test_suppression',
        'WHATSAPP',
      ),
    ).resolves.toMatchObject({
      status: 'DENIED',
      reason: 'CHANNEL_MISMATCH',
    });
    await expect(
      prisma.notificationRoutingDecision.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId: fixture.tenantId, id: fixture.routeId },
        },
      }),
    ).resolves.toMatchObject({ intentDisposition: 'OPEN' });

    await expect(
      submission.inspectLinkedSmsRoute(fixture.identity, fixture.phoneE164),
    ).resolves.toBe('ALLOW');
    const reservation = await submission.reserve(
      fixture.identity,
      'SMS',
      randomUUID(),
      30_000,
    );
    expect(reservation.status).toBe('RESERVED');
    await expect(
      submission.inspectLinkedSmsRoute(fixture.identity, fixture.phoneE164),
    ).resolves.toBe('DEFERRED');
    if (reservation.status === 'RESERVED') {
      await submission.releaseBeforeSubmission(
        fixture.identity,
        reservation.ownerId,
        reservation.token,
        reservation.fence,
      );
    }
    await prisma.$executeRaw(Prisma.sql`
      UPDATE "NotificationRoutingDecision"
      SET "channel" = 'WHATSAPP'::"NotificationChannel"
      WHERE "tenantId" = ${fixture.tenantId} AND "id" = ${fixture.routeId}
    `);
    await expect(
      submission.inspectLinkedSmsRoute(fixture.identity, fixture.phoneE164),
    ).resolves.toBe('SUPPRESS');
  });
});

async function createWhatsAppFixture(
  dispatchEnabled = true,
  notificationType: NotificationType = 'earn-confirmed',
  outboxPayload?: Prisma.InputJsonObject,
): Promise<WhatsAppFixture> {
  const tenantId = randomUUID();
  const branchId = randomUUID();
  const customerId = randomUUID();
  const integrationId = randomUUID();
  const templateBindingId = randomUUID();
  const phoneNumberId = `${Date.now()}${String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0')}`;
  const routeId = randomUUID();
  const messageId = randomUUID();
  const outboxEventId = randomUUID();
  const preferenceId = randomUUID();
  const preferenceEventId = randomUUID();
  const consentStateId = randomUUID();
  const consentEventId = randomUUID();
  const occurrenceId = randomUUID();
  const phoneE164 = `+234${String(Date.now()).slice(-10)}${String(Math.floor(Math.random() * 10))}`;
  const identity: NotificationIntentIdentity = {
    tenantId,
    customerId,
    notificationType,
    occurrenceId,
  };
  const templateContract = getWhatsAppTemplateContract(notificationType);
  const defaultPayload: Prisma.InputJsonObject =
    notificationType === 'credit-expiry-reminder-v1'
      ? {
          variables: {
            totalExpiringKobo: '125050',
            earliestExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            latestExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          },
        }
      : {
          variables: {
            receiptId: `R-${routeId.slice(0, 8)}`,
            creditKobo: '125050',
          },
        };

  await insertTenantAndCustomer(tenantId, branchId, customerId, phoneE164);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "WhatsAppTenantIntegration" (
      "id", "tenantId", "wabaId", "phoneNumberId", "enabled",
      "accessTokenSecretReference", "createdAt"
    ) VALUES (
      ${integrationId}, ${tenantId}, ${phoneNumberId}, ${phoneNumberId}, TRUE,
      'test://synthetic-token', now()
    )
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "WhatsAppDispatchControl" (
      "id", "tenantId", "integrationId", "enabled", "changedAt"
    ) VALUES (${randomUUID()}, ${tenantId}, ${integrationId}, ${dispatchEnabled}, now())
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "WhatsAppTemplateBinding" (
      "id", "tenantId", "integrationId", "notificationType", "templateId",
      "templateName", "language", "category", "version", "status", "enabled",
      "approvedAt", "statusVerifiedAt", "parameterFormat", "expectedParameters",
      "approvedContentHash"
    ) VALUES (
      ${templateBindingId}, ${tenantId}, ${integrationId},
      ${notificationType}::"NotificationType", 'synthetic-template-id',
      ${templateContract.proposedName}, 'en_US', 'UTILITY', 1,
      'APPROVED'::"WhatsAppTemplateStatus", TRUE, now(), now(), 'POSITIONAL',
      ${JSON.stringify(templateContract.expectedParameters)}::jsonb,
      ${getWhatsAppTemplateContentHash(notificationType)}
    )
  `);
  await insertPreference(
    tenantId,
    customerId,
    preferenceId,
    preferenceEventId,
    'WHATSAPP',
  );
  await insertConsent(tenantId, customerId, consentStateId, consentEventId);
  await insertRoute(
    tenantId,
    customerId,
    routeId,
    identity,
    'WHATSAPP',
    preferenceEventId,
    consentEventId,
  );
  await prisma.outboxEvent.create({
    data: {
      id: outboxEventId,
      tenantId,
      aggregateType: 'notification',
      aggregateId: routeId,
      eventType: 'whatsapp.send',
      payload: outboxPayload ?? defaultPayload,
    },
  });
  await prisma.whatsAppMessage.create({
    data: {
      id: messageId,
      tenantId,
      customerId,
      routingDecisionId: routeId,
      integrationId,
      outboxEventId,
      templateBindingId,
      templateNameSnapshot: templateContract.proposedName,
      templateLanguageSnapshot: 'en_US',
    },
  });
  return {
    tenantId,
    customerId,
    integrationId,
    templateBindingId,
    phoneNumberId,
    routeId,
    messageId,
    outboxEventId,
    phoneE164,
    identity,
  };
}

async function createSmsRouteFixture(): Promise<SmsRouteFixture> {
  const tenantId = randomUUID();
  const branchId = randomUUID();
  const customerId = randomUUID();
  const preferenceId = randomUUID();
  const preferenceEventId = randomUUID();
  const routeId = randomUUID();
  const occurrenceId = randomUUID();
  const phoneE164 = `+234${String(Date.now()).slice(-10)}${String(Math.floor(Math.random() * 10))}`;
  const identity: NotificationIntentIdentity = {
    tenantId,
    customerId,
    notificationType: 'earn-confirmed',
    occurrenceId,
  };
  await insertTenantAndCustomer(tenantId, branchId, customerId, phoneE164);
  await insertPreference(
    tenantId,
    customerId,
    preferenceId,
    preferenceEventId,
    'SMS',
  );
  await insertRoute(
    tenantId,
    customerId,
    routeId,
    identity,
    'SMS',
    preferenceEventId,
    null,
  );
  return { tenantId, branchId, customerId, routeId, identity, phoneE164 };
}

async function insertTenantAndCustomer(
  tenantId: string,
  branchId: string,
  customerId: string,
  phoneE164: string,
): Promise<void> {
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "Tenant" ("id", "name", "createdAt", "updatedAt")
    VALUES (${tenantId}, ${`p6b-${tenantId.slice(0, 8)}`}, now(), now())
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "Branch" ("id", "tenantId", "name", "createdAt", "updatedAt")
    VALUES (${branchId}, ${tenantId}, 'P6-B synthetic branch', now(), now())
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "Customer" (
      "id", "tenantId", "branchId", "fullName", "phoneE164", "createdAt", "updatedAt"
    ) VALUES (
      ${customerId}, ${tenantId}, ${branchId}, 'P6-B synthetic customer', ${phoneE164}, now(), now()
    )
  `);
}

async function insertPreference(
  tenantId: string,
  customerId: string,
  preferenceId: string,
  eventId: string,
  channel: 'SMS' | 'WHATSAPP',
): Promise<void> {
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "CustomerNotificationPreference" (
      "id", "tenantId", "customerId", "channel", "source", "changedAt", "version"
    ) VALUES (
      ${preferenceId}, ${tenantId}, ${customerId}, ${channel}::"NotificationChannel",
      'p6b-synthetic-test', now(), 1
    )
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "CustomerNotificationPreferenceEvent" (
      "id", "tenantId", "customerId", "preferenceId", "channel", "source", "changedAt", "version"
    ) VALUES (
      ${eventId}, ${tenantId}, ${customerId}, ${preferenceId},
      ${channel}::"NotificationChannel", 'p6b-synthetic-test', now(), 1
    )
  `);
  await prisma.$executeRaw(Prisma.sql`
    UPDATE "CustomerNotificationPreference"
    SET "currentEventId" = ${eventId}
    WHERE "tenantId" = ${tenantId} AND "customerId" = ${customerId}
  `);
}

async function insertConsent(
  tenantId: string,
  customerId: string,
  consentStateId: string,
  eventId: string,
): Promise<void> {
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "WhatsAppConsentEvent" (
      "id", "tenantId", "customerId", "action", "authorized", "notificationTypes",
      "noticeVersion", "validFrom", "validUntil", "captureMethod",
      "directCustomerEvidence", "capturedAt"
    ) VALUES (
      ${eventId}, ${tenantId}, ${customerId}, 'GRANT'::"ConsentEventAction", TRUE,
      ${notificationTypesSql}, 1, now() - interval '1 minute', NULL,
      'CUSTOMER_DIRECT'::"EvidenceCaptureMethod", TRUE, now()
    )
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "WhatsAppConsentState" (
      "id", "tenantId", "customerId", "status", "authorized", "notificationTypes",
      "noticeVersion", "validFrom", "validUntil", "captureMethod",
      "directCustomerEvidence", "capturedAt", "currentEventId"
    ) VALUES (
      ${consentStateId}, ${tenantId}, ${customerId}, 'ACTIVE'::"ConsentStateStatus",
      TRUE, ${notificationTypesSql}, 1, now() - interval '1 minute', NULL,
      'CUSTOMER_DIRECT'::"EvidenceCaptureMethod", TRUE, now(), ${eventId}
    )
  `);
}

async function insertRoute(
  tenantId: string,
  customerId: string,
  routeId: string,
  identity: NotificationIntentIdentity,
  channel: 'SMS' | 'WHATSAPP',
  preferenceEvidenceId: string,
  consentEvidenceId: string | null,
): Promise<void> {
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "NotificationRoutingDecision" (
      "id", "tenantId", "customerId", "notificationType", "occurrenceId",
      "channel", "decision", "action", "reason", "preferenceEvidenceId", "consentEvidenceId"
    ) VALUES (
      ${routeId}, ${tenantId}, ${customerId}, ${identity.notificationType}::"NotificationType", ${identity.occurrenceId},
      ${channel}::"NotificationChannel", 'ROUTE_SELECTED', 'route', 'ROUTE_SELECTED',
      ${preferenceEvidenceId}, ${consentEvidenceId}
    )
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "NotificationRouteRevision" (
      "id", "tenantId", "customerId", "notificationType", "decisionId", "revision",
      "channel", "decision", "action", "reason", "preferenceEvidenceId",
      "consentEvidenceId", "fallbackEvidenceId"
    ) VALUES (
      ${randomUUID()}, ${tenantId}, ${customerId}, ${identity.notificationType}::"NotificationType", ${routeId}, 1,
      ${channel}::"NotificationChannel", 'ROUTE_SELECTED', 'route', 'ROUTE_SELECTED',
      ${preferenceEvidenceId}, ${consentEvidenceId}, NULL
    )
  `);
}
