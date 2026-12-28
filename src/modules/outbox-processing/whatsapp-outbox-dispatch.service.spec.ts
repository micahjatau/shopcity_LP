import { ConfigService } from '@nestjs/config';
import type { PrismaService } from '../../database/prisma.service';
import type { WhatsAppProvider } from '../../jobs/whatsapp.provider';
import type { NotificationType } from '../../common/notifications/notification-routing.policy';
import {
  NotificationSubmissionService,
  type NotificationIntentIdentity,
} from '../../common/notifications/notification-submission.service';
import { WhatsAppOutboxDispatchService } from './whatsapp-outbox-dispatch.service';
import {
  FailClosedWhatsAppSpendGuard,
  type WhatsAppSpendGuard,
} from '../notifications/whatsapp-spending.guard';

const identity = {
  tenantId: 'tenant-1',
  customerId: 'customer-1',
  notificationType: 'earn-confirmed' as const,
  occurrenceId: 'occurrence-1',
};
const reservation = {
  status: 'RESERVED' as const,
  routeId: 'route-1',
  channel: 'WHATSAPP' as const,
  ownerId: 'owner-1',
  token: 'token-1',
  fence: 1,
  expiresAt: new Date(Date.now() + 120_000),
};
const authorization = {
  status: 'SUBMISSION_STARTED' as const,
  routeId: 'route-1',
  channel: 'WHATSAPP' as const,
  fence: 1,
  transitionVersion: 4,
  recipientPhoneE164: '+2348012345678',
  integrationId: 'integration-1',
  phoneNumberId: '123456789',
  templateBindingId: 'binding-1',
  templateName: 'shopcity_earn_confirmed_v1',
  templateLanguage: 'en',
};

function event(
  payload: unknown = { variables: { receiptId: 'r-1', creditKobo: '10000' } },
  notificationType: NotificationType = 'earn-confirmed',
) {
  return {
    id: 'outbox-1',
    tenantId: 'tenant-1',
    eventType: 'whatsapp.send',
    payload,
    whatsAppMessages: [
      {
        id: 'message-1',
        routingDecision: {
          tenantId: 'tenant-1',
          customerId: 'customer-1',
          notificationType:
            notificationType === 'credit-expiry-reminder-v1'
              ? 'CREDIT_EXPIRY_REMINDER_V1'
              : 'EARN_CONFIRMED',
          occurrenceId: 'occurrence-1',
        },
      },
    ],
  };
}

function setup(
  options: {
    enabled?: boolean;
    providerOutcome?: Awaited<ReturnType<WhatsAppProvider['sendTemplate']>>;
    payload?: unknown;
    reservationResult?: unknown;
    authorizationResult?: unknown;
    notificationType?: NotificationType;
    databaseTimes?: readonly Date[];
    databaseClockFailureAt?: number;
    spendGuard?: WhatsAppSpendGuard;
  } = {},
) {
  const dispatchIdentity: NotificationIntentIdentity =
    options.notificationType === 'credit-expiry-reminder-v1'
      ? { ...identity, notificationType: 'credit-expiry-reminder-v1' }
      : identity;
  const outboxUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
  const databaseTimes = [...(options.databaseTimes ?? [new Date()])];
  let databaseClockCallCount = 0;
  const prisma = {
    outboxEvent: {
      findUnique: jest
        .fn()
        .mockResolvedValue(event(options.payload, options.notificationType)),
      updateMany: outboxUpdateMany,
    },
    $queryRaw: jest.fn().mockImplementation(() => {
      databaseClockCallCount += 1;
      if (databaseClockCallCount === options.databaseClockFailureAt) {
        throw new Error('Database clock unavailable');
      }
      return [{ databaseNow: databaseTimes.shift() ?? new Date() }];
    }),
  } as unknown as PrismaService;
  const reserve = jest
    .fn()
    .mockResolvedValue(options.reservationResult ?? reservation);
  const beginSubmission = jest
    .fn()
    .mockResolvedValue(options.authorizationResult ?? authorization);
  const recordOutcome = jest.fn().mockResolvedValue({ status: 'RECORDED' });
  const suppressBeforeSubmission = jest
    .fn()
    .mockResolvedValue({ status: 'SUPPRESSED' });
  const quarantineInFlightSubmission = jest.fn().mockResolvedValue(true);
  const submission = {
    reserve,
    beginSubmission,
    recordOutcome,
    suppressBeforeSubmission,
    quarantineInFlightSubmission,
  } as unknown as NotificationSubmissionService;
  const sendTemplate = jest.fn().mockResolvedValue(
    options.providerOutcome ?? {
      kind: 'provider-accepted',
      providerMessageId: 'wamid.synthetic-1',
    },
  );
  const provider = { sendTemplate } as unknown as WhatsAppProvider;
  const service = new WhatsAppOutboxDispatchService(
    prisma,
    {
      get: jest.fn().mockReturnValue(options.enabled ?? true),
    } as unknown as ConfigService,
    submission,
    provider,
    undefined,
    options.spendGuard ?? {
      authorize: jest.fn().mockResolvedValue({
        allowed: true,
        policyVersion: 'synthetic-v1',
      }),
    },
  );
  return {
    service,
    reserve,
    beginSubmission,
    recordOutcome,
    suppressBeforeSubmission,
    quarantineInFlightSubmission,
    sendTemplate,
    outboxUpdateMany,
    identity: dispatchIdentity,
  };
}

describe('WhatsAppOutboxDispatchService', () => {
  it('uses the fenced authorization snapshot and records acceptance without claiming delivery', async () => {
    const { service, reserve, recordOutcome, sendTemplate } = setup();

    await service.processOutboxEvent({ id: 'outbox-1', tenantId: 'tenant-1' });

    expect(reserve).toHaveBeenCalledWith(
      identity,
      'WHATSAPP',
      expect.any(String),
      120_000,
    );
    expect(sendTemplate).toHaveBeenCalledWith({
      tenantId: 'tenant-1',
      integrationId: 'integration-1',
      to: '+2348012345678',
      template: {
        notificationType: 'earn-confirmed',
        variables: { receiptId: 'r-1', creditKobo: '10000' },
      },
      expectedBinding: {
        id: 'binding-1',
        name: 'shopcity_earn_confirmed_v1',
        language: 'en',
        phoneNumberId: '123456789',
      },
    });
    expect(recordOutcome).toHaveBeenCalledWith(
      identity,
      expect.any(String),
      'token-1',
      1,
      { kind: 'provider-accepted', providerMessageId: 'wamid.synthetic-1' },
    );
  });

  it('never starts provider I/O after final submission authorization rejects synthetic evidence', async () => {
    const { service, beginSubmission, suppressBeforeSubmission, sendTemplate } =
      setup({
        authorizationResult: {
          status: 'DENIED',
          reason: 'CONSENT_NOT_CURRENT',
        },
      });

    await service.processOutboxEvent({ id: 'outbox-1', tenantId: 'tenant-1' });

    expect(beginSubmission).toHaveBeenCalledWith(
      identity,
      expect.any(String),
      'token-1',
      1,
    );
    expect(sendTemplate).not.toHaveBeenCalled();
    expect(suppressBeforeSubmission).toHaveBeenCalledWith(
      identity,
      'whatsapp.consent_not_current',
      'WHATSAPP',
    );
  });

  it('blocks provider invocation when the spend ledger is unavailable', async () => {
    const { service, recordOutcome, sendTemplate } = setup({
      spendGuard: new FailClosedWhatsAppSpendGuard(),
    });

    await service.processOutboxEvent({ id: 'outbox-1', tenantId: 'tenant-1' });

    expect(sendTemplate).not.toHaveBeenCalled();
    expect(recordOutcome).toHaveBeenCalledWith(
      identity,
      expect.any(String),
      'token-1',
      1,
      expect.objectContaining({
        kind: 'confirmed-non-submission',
        safeFailureCategory: 'whatsapp.spend_policy_unavailable',
      }),
    );
  });

  it('treats a spend-guard dependency error as a local non-submission', async () => {
    const { service, recordOutcome, sendTemplate } = setup({
      spendGuard: {
        authorize: jest.fn().mockRejectedValue(new Error('synthetic failure')),
      },
    });

    await service.processOutboxEvent({ id: 'outbox-1', tenantId: 'tenant-1' });

    expect(sendTemplate).not.toHaveBeenCalled();
    expect(recordOutcome).toHaveBeenCalledWith(
      identity,
      expect.any(String),
      'token-1',
      1,
      expect.objectContaining({
        kind: 'confirmed-non-submission',
        safeFailureCategory: 'whatsapp.spend_policy_unavailable',
      }),
    );
  });

  it('suppresses an already-expired credit reminder before the submission boundary', async () => {
    const expiredAt = new Date(Date.now() - 1_000).toISOString();
    const {
      service,
      identity: creditExpiryIdentity,
      beginSubmission,
      suppressBeforeSubmission,
      recordOutcome,
      sendTemplate,
    } = setup({
      notificationType: 'credit-expiry-reminder-v1',
      payload: {
        variables: {
          totalExpiringKobo: '125050',
          earliestExpiresAt: expiredAt,
          latestExpiresAt: expiredAt,
        },
      },
    });

    await service.processOutboxEvent({ id: 'outbox-1', tenantId: 'tenant-1' });

    expect(suppressBeforeSubmission).toHaveBeenCalledWith(
      creditExpiryIdentity,
      'whatsapp.credit_expiry_elapsed',
      'WHATSAPP',
    );
    expect(beginSubmission).not.toHaveBeenCalled();
    expect(recordOutcome).not.toHaveBeenCalled();
    expect(sendTemplate).not.toHaveBeenCalled();
  });

  it('suppresses an expiry that passes after authorization without invoking the provider', async () => {
    const beforeDeadline = new Date('2026-12-21T19:00:00.000Z');
    const afterDeadline = new Date('2026-12-21T19:00:01.000Z');
    const deadline = new Date(beforeDeadline.getTime() + 500).toISOString();
    const {
      service,
      identity: creditExpiryIdentity,
      suppressBeforeSubmission,
      recordOutcome,
      sendTemplate,
    } = setup({
      notificationType: 'credit-expiry-reminder-v1',
      payload: {
        variables: {
          totalExpiringKobo: '125050',
          earliestExpiresAt: deadline,
          latestExpiresAt: deadline,
        },
      },
      databaseTimes: [beforeDeadline, afterDeadline],
    });

    await service.processOutboxEvent({
      id: 'outbox-1',
      tenantId: 'tenant-1',
    });

    expect(suppressBeforeSubmission).not.toHaveBeenCalled();
    expect(sendTemplate).not.toHaveBeenCalled();
    expect(recordOutcome).toHaveBeenCalledWith(
      creditExpiryIdentity,
      expect.any(String),
      'token-1',
      1,
      expect.objectContaining({
        kind: 'confirmed-non-submission',
        proof: 'LOCAL_PRE_SEND',
        safeFailureCategory: 'whatsapp.credit_expiry_elapsed',
      }),
    );
  });

  it('fails closed as a local non-submission when the post-authorization DB clock is unavailable', async () => {
    const databaseNow = new Date('2026-12-21T19:00:00.000Z');
    const deadline = new Date(databaseNow.getTime() + 10_000).toISOString();
    const { service, recordOutcome, sendTemplate } = setup({
      notificationType: 'credit-expiry-reminder-v1',
      payload: {
        variables: {
          totalExpiringKobo: '125050',
          earliestExpiresAt: deadline,
          latestExpiresAt: deadline,
        },
      },
      databaseTimes: [databaseNow],
      databaseClockFailureAt: 2,
    });

    await service.processOutboxEvent({ id: 'outbox-1', tenantId: 'tenant-1' });

    expect(sendTemplate).not.toHaveBeenCalled();
    expect(recordOutcome).toHaveBeenCalledWith(
      expect.objectContaining({
        notificationType: 'credit-expiry-reminder-v1',
      }),
      expect.any(String),
      'token-1',
      1,
      expect.objectContaining({
        kind: 'confirmed-non-submission',
        safeFailureCategory: 'whatsapp.credit_expiry_clock_unavailable',
      }),
    );
  });

  it('records a local pre-send denial when the global gate closes before provider invocation', async () => {
    const { service, recordOutcome, sendTemplate } = setup({ enabled: false });

    await service.processOutboxEvent({ id: 'outbox-1', tenantId: 'tenant-1' });

    expect(sendTemplate).not.toHaveBeenCalled();
    expect(recordOutcome).toHaveBeenCalledWith(
      identity,
      expect.any(String),
      'token-1',
      1,
      expect.objectContaining({
        kind: 'confirmed-non-submission',
        proof: 'LOCAL_PRE_SEND',
        safeFailureCategory: 'whatsapp.disabled',
      }),
    );
  });

  it('persists an ambiguous provider result once and never retries it', async () => {
    const { service, recordOutcome, sendTemplate } = setup({
      providerOutcome: {
        kind: 'outcome-unknown',
        safeFailureCategory: 'whatsapp.server_error_ambiguous',
      },
    });

    await service.processOutboxEvent({ id: 'outbox-1', tenantId: 'tenant-1' });

    expect(sendTemplate).toHaveBeenCalledTimes(1);
    expect(recordOutcome).toHaveBeenCalledTimes(1);
    expect(recordOutcome).toHaveBeenCalledWith(
      identity,
      expect.any(String),
      'token-1',
      1,
      {
        kind: 'outcome-unknown',
        safeFailureCategory: 'whatsapp.server_error_ambiguous',
      },
    );
  });

  it('quarantines a mismatched WhatsApp event without suppressing an SMS route', async () => {
    const { service, suppressBeforeSubmission, outboxUpdateMany } = setup({
      reservationResult: { status: 'DENIED', reason: 'CHANNEL_MISMATCH' },
    });

    await service.processOutboxEvent({ id: 'outbox-1', tenantId: 'tenant-1' });

    expect(suppressBeforeSubmission).not.toHaveBeenCalled();
    expect(outboxUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        // Jest's matcher helpers are dynamically typed.
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        data: expect.objectContaining({
          status: 'FAILED',
          failureCategory: 'whatsapp.channel_mismatch',
        }),
      }),
    );
  });

  it('does not disturb a live reservation held by another worker', async () => {
    const {
      service,
      beginSubmission,
      suppressBeforeSubmission,
      sendTemplate,
      outboxUpdateMany,
    } = setup({
      reservationResult: { status: 'DENIED', reason: 'ALREADY_RESERVED' },
    });

    await service.processOutboxEvent({ id: 'outbox-1', tenantId: 'tenant-1' });

    expect(beginSubmission).not.toHaveBeenCalled();
    expect(suppressBeforeSubmission).not.toHaveBeenCalled();
    expect(sendTemplate).not.toHaveBeenCalled();
    expect(outboxUpdateMany).not.toHaveBeenCalled();
  });

  it('marks an in-flight route unknown when worker outcome persistence fails', async () => {
    const { service, quarantineInFlightSubmission, outboxUpdateMany } = setup();

    await service.quarantineOutboxEvent({
      id: 'outbox-1',
      tenantId: 'tenant-1',
    });

    expect(quarantineInFlightSubmission).toHaveBeenCalledWith(
      identity,
      'whatsapp.dispatch_quarantined',
    );
    expect(outboxUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        // Jest's matcher helpers are dynamically typed.
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        data: expect.objectContaining({
          status: 'FAILED',
          failureCategory: 'whatsapp.dispatch_quarantined',
        }),
      }),
    );
  });

  it('suppresses an invalid local payload before invoking the provider', async () => {
    const { service, recordOutcome, sendTemplate } = setup({
      payload: { variables: {} },
    });

    await service.processOutboxEvent({ id: 'outbox-1', tenantId: 'tenant-1' });

    expect(sendTemplate).not.toHaveBeenCalled();
    expect(recordOutcome).toHaveBeenCalledWith(
      identity,
      expect.any(String),
      'token-1',
      1,
      expect.objectContaining({
        kind: 'confirmed-non-submission',
        proof: 'LOCAL_PRE_SEND',
        safeFailureCategory: 'whatsapp.local_payload_invalid',
      }),
    );
  });
});
