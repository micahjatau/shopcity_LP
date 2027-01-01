import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OutboxEventStatus, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import {
  NotificationSubmissionService,
  type NotificationIntentIdentity,
  type NotificationSubmissionOutcome,
} from '../../common/notifications/notification-submission.service';
import type { NotificationType } from '../../common/notifications/notification-routing.policy';
import { PrismaService } from '../../database/prisma.service';
import { WhatsAppOperationsSignals } from '../notifications/whatsapp-operations.signals';
import {
  WHATSAPP_SPEND_GUARD,
  type WhatsAppSpendGuard,
} from '../notifications/whatsapp-spending.guard';
import { WHATSAPP_PROVIDER } from '../../jobs/whatsapp.provider.factory';
import type { WhatsAppProvider } from '../../jobs/whatsapp.provider';
import {
  buildWhatsAppBodyParameters,
  type WhatsAppTemplateInput,
} from '../../jobs/whatsapp.templates';

const SUBMISSION_LEASE_MS = 120_000;
const SAFE_FAILURE_CATEGORY = /^[a-z0-9][a-z0-9._-]{0,79}$/;

type OutboxReference = Readonly<{
  id: string;
  tenantId: string;
  attempts?: number;
  updatedAt?: Date;
}>;

@Injectable()
export class WhatsAppOutboxDispatchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly submission: NotificationSubmissionService,
    @Inject(WHATSAPP_PROVIDER) private readonly provider: WhatsAppProvider,
    @Optional() private readonly signals?: WhatsAppOperationsSignals,
    @Optional()
    @Inject(WHATSAPP_SPEND_GUARD)
    private readonly spendGuard?: WhatsAppSpendGuard,
  ) {}

  async processOutboxEvent(eventRef: OutboxReference): Promise<void> {
    const event = await this.prisma.outboxEvent.findUnique({
      where: {
        tenantId_id: { tenantId: eventRef.tenantId, id: eventRef.id },
      },
      include: {
        whatsAppMessages: { include: { routingDecision: true } },
      },
    });
    if (!event || event.eventType !== 'whatsapp.send') {
      await this.quarantineOutbox(eventRef, 'whatsapp.invalid_outbox_event');
      return;
    }

    const [message] = event.whatsAppMessages;
    if (!message || event.whatsAppMessages.length !== 1) {
      await this.quarantineOutbox(eventRef, 'whatsapp.message_link_invalid');
      return;
    }

    const route = message.routingDecision;
    const identity: NotificationIntentIdentity = {
      tenantId: route.tenantId,
      customerId: route.customerId,
      notificationType: toPolicyNotificationType(route.notificationType),
      occurrenceId: route.occurrenceId,
    };
    const ownerId = randomUUID();
    const reservation = await this.submission.reserve(
      identity,
      'WHATSAPP',
      ownerId,
      SUBMISSION_LEASE_MS,
    );
    if (reservation.status === 'DENIED') {
      if (
        reservation.reason === 'WHATSAPP_DISPATCH_DISABLED' ||
        reservation.reason === 'WHATSAPP_INTEGRATION_NOT_READY'
      ) {
        await this.pauseOutboxEvent(
          eventRef,
          reservation.reason === 'WHATSAPP_DISPATCH_DISABLED'
            ? 'whatsapp.dispatch_disabled'
            : 'whatsapp.integration_not_ready',
        );
        return;
      }
      if (reservation.reason === 'ALREADY_RESERVED') return;
      if (reservation.reason === 'RECONCILIATION_REQUIRED') {
        await this.quarantineOutbox(
          eventRef,
          'whatsapp.reconciliation_required',
        );
        return;
      }
      if (reservation.reason === 'CHANNEL_MISMATCH') {
        await this.quarantineOutbox(eventRef, 'whatsapp.channel_mismatch');
        return;
      }
      await this.suppressAndComplete(
        identity,
        eventRef,
        `whatsapp.${reservation.reason.toLowerCase()}`,
      );
      return;
    }

    const preSubmissionExpiryFailure = await this.creditExpiryFailure(
      identity.notificationType,
      event.payload,
    );
    if (preSubmissionExpiryFailure) {
      await this.suppressAndComplete(
        identity,
        eventRef,
        preSubmissionExpiryFailure,
      );
      return;
    }

    const authorization = await this.submission.beginSubmission(
      identity,
      ownerId,
      reservation.token,
      reservation.fence,
    );
    if (authorization.status !== 'SUBMISSION_STARTED') {
      if (
        authorization.reason === 'WHATSAPP_DISPATCH_DISABLED' ||
        authorization.reason === 'WHATSAPP_INTEGRATION_NOT_READY'
      ) {
        await this.pauseOutboxEvent(
          eventRef,
          authorization.reason === 'WHATSAPP_DISPATCH_DISABLED'
            ? 'whatsapp.dispatch_disabled'
            : 'whatsapp.integration_not_ready',
        );
        return;
      }
      if (authorization.reason === 'RECONCILIATION_REQUIRED') {
        await this.quarantineOutbox(
          eventRef,
          'whatsapp.reconciliation_required',
        );
        return;
      }
      await this.suppressAndComplete(
        identity,
        eventRef,
        `whatsapp.${authorization.reason.toLowerCase()}`,
      );
      return;
    }

    let outcome: NotificationSubmissionOutcome;
    const postAuthorizationExpiryFailure = await this.creditExpiryFailure(
      identity.notificationType,
      event.payload,
    );
    if (postAuthorizationExpiryFailure) {
      outcome = localNonSubmission(postAuthorizationExpiryFailure);
    } else if (
      !authorization.recipientPhoneE164 ||
      !authorization.integrationId ||
      !authorization.phoneNumberId ||
      !authorization.templateBindingId ||
      !authorization.templateName ||
      !authorization.templateLanguage
    ) {
      outcome = localNonSubmission('whatsapp.authorization_snapshot_invalid');
    } else {
      const template = toTemplateInput(
        identity.notificationType,
        event.payload,
      );
      if (!template || !isValidTemplateInput(template)) {
        outcome = localNonSubmission('whatsapp.local_payload_invalid');
      } else if (this.config.get<boolean>('WHATSAPP_ENABLED') !== true) {
        outcome = localNonSubmission('whatsapp.disabled');
      } else if (!this.spendGuard) {
        outcome = localNonSubmission('whatsapp.spend_policy_unavailable');
      } else {
        try {
          const spendAuthorization = await this.spendGuard.authorize({
            tenantId: event.tenantId,
            messageId: message.id,
          });
          if (!spendAuthorization.allowed) {
            outcome = localNonSubmission(spendAuthorization.reasonCode);
          } else {
            try {
              outcome = await this.provider.sendTemplate({
                tenantId: event.tenantId,
                integrationId: authorization.integrationId,
                to: authorization.recipientPhoneE164,
                template,
                expectedBinding: {
                  id: authorization.templateBindingId,
                  name: authorization.templateName,
                  language: authorization.templateLanguage,
                  phoneNumberId: authorization.phoneNumberId,
                },
              });
            } catch {
              outcome = {
                kind: 'outcome-unknown',
                safeFailureCategory: 'whatsapp.provider_exception',
              };
            }
          }
        } catch {
          outcome = localNonSubmission('whatsapp.spend_policy_unavailable');
        }
      }
    }

    try {
      const recorded = await this.recordSubmissionOutcome(
        identity,
        ownerId,
        reservation.token,
        reservation.fence,
        event.tenantId,
        message.id,
        outcome,
      );
      if (recorded.status === 'DENIED') {
        await this.quarantineOutbox(eventRef, 'whatsapp.outcome_not_recorded');
      } else {
        this.recordOutcomeSignal(outcome);
      }
    } catch {
      // A provider result followed by a persistence error is not safe to replay.
      // Retry the local transition as unknown; if storage is still unavailable,
      // the F11 caller dead-letters the event without invoking the provider again.
      try {
        const quarantined = await this.recordSubmissionOutcome(
          identity,
          ownerId,
          reservation.token,
          reservation.fence,
          event.tenantId,
          message.id,
          {
            kind: 'outcome-unknown',
            safeFailureCategory: 'whatsapp.outcome_persistence_failed',
          },
        );
        if (quarantined.status === 'DENIED') {
          await this.quarantineOutbox(
            eventRef,
            'whatsapp.outcome_not_recorded',
          );
        } else {
          this.signals?.increment('submission.outcome_unknown');
        }
      } catch {
        throw new Error('WhatsApp outcome could not be durably recorded');
      }
    }
  }

  private async pauseOutboxEvent(
    eventRef: OutboxReference,
    failureCategory:
      'whatsapp.dispatch_disabled' | 'whatsapp.integration_not_ready',
  ): Promise<void> {
    const claimedAttempts = eventRef.attempts;
    if (
      typeof claimedAttempts !== 'number' ||
      !Number.isInteger(claimedAttempts) ||
      claimedAttempts < 1
    ) {
      return;
    }

    await this.prisma.outboxEvent.updateMany({
      where: {
        tenantId: eventRef.tenantId,
        id: eventRef.id,
        eventType: 'whatsapp.send',
        status: { in: [OutboxEventStatus.QUEUED, OutboxEventStatus.PUBLISHED] },
        processedAt: null,
        deadLetteredAt: null,
        attempts: claimedAttempts,
      },
      data: {
        status: OutboxEventStatus.QUEUED,
        attempts: { decrement: 1 },
        nextAttemptAt: null,
        failureCategory,
        updatedAt: eventRef.updatedAt ?? new Date(),
      },
    });
  }

  private recordSubmissionOutcome(
    identity: NotificationIntentIdentity,
    ownerId: string,
    token: string,
    fence: number,
    tenantId: string,
    messageId: string,
    outcome: NotificationSubmissionOutcome,
  ) {
    const spendGuard = this.spendGuard;
    if (!spendGuard?.recordOutcomeInTransaction) {
      return this.submission.recordOutcome(
        identity,
        ownerId,
        token,
        fence,
        outcome,
      );
    }
    return this.submission.recordOutcome(
      identity,
      ownerId,
      token,
      fence,
      outcome,
      async (tx) => {
        await spendGuard.recordOutcomeInTransaction?.(tx, {
          tenantId,
          messageId,
          outcome,
        });
      },
    );
  }

  private recordOutcomeSignal(outcome: NotificationSubmissionOutcome): void {
    if (outcome.kind === 'provider-accepted') {
      this.signals?.increment('submission.accepted');
    } else if (outcome.kind === 'confirmed-non-submission') {
      this.signals?.increment('submission.confirmed_non_submission');
    } else {
      this.signals?.increment('submission.outcome_unknown');
    }
  }

  private async creditExpiryFailure(
    notificationType: NotificationType,
    payload: Prisma.JsonValue,
  ): Promise<string | null> {
    if (notificationType !== 'credit-expiry-reminder-v1') return null;
    if (!isJsonObject(payload)) {
      return 'whatsapp.credit_expiry_deadline_invalid';
    }
    const variables = payload.variables;
    if (variables === undefined || !isJsonObject(variables)) {
      return 'whatsapp.credit_expiry_deadline_invalid';
    }
    const earliestExpiresAt = variables.earliestExpiresAt;
    if (typeof earliestExpiresAt !== 'string') {
      return 'whatsapp.credit_expiry_deadline_invalid';
    }
    const expiresAt = Date.parse(earliestExpiresAt);
    if (!Number.isFinite(expiresAt)) {
      return 'whatsapp.credit_expiry_deadline_invalid';
    }

    try {
      const rows = await this.prisma.$queryRaw<Array<{ databaseNow: Date }>>`
        SELECT clock_timestamp() AS "databaseNow"
      `;
      const databaseNow = rows[0]?.databaseNow;
      if (
        !(databaseNow instanceof Date) ||
        !Number.isFinite(databaseNow.getTime())
      ) {
        return 'whatsapp.credit_expiry_clock_unavailable';
      }
      return expiresAt <= databaseNow.getTime()
        ? 'whatsapp.credit_expiry_elapsed'
        : null;
    } catch {
      return 'whatsapp.credit_expiry_clock_unavailable';
    }
  }

  async quarantineOutboxEvent(
    eventRef: OutboxReference,
    failureCategory = 'whatsapp.dispatch_quarantined',
  ): Promise<void> {
    const safeCategory = SAFE_FAILURE_CATEGORY.test(failureCategory)
      ? failureCategory
      : 'whatsapp.dispatch_quarantined';
    try {
      const event = await this.prisma.outboxEvent.findUnique({
        where: {
          tenantId_id: { tenantId: eventRef.tenantId, id: eventRef.id },
        },
        include: {
          whatsAppMessages: { include: { routingDecision: true } },
        },
      });
      const message = event?.whatsAppMessages[0];
      if (message && event?.whatsAppMessages.length === 1) {
        const route = message.routingDecision;
        await this.submission.quarantineInFlightSubmission(
          {
            tenantId: route.tenantId,
            customerId: route.customerId,
            notificationType: toPolicyNotificationType(route.notificationType),
            occurrenceId: route.occurrenceId,
          },
          safeCategory,
        );
      }
    } catch {
      // The outbox failure path below still terminalizes the event when storage
      // is available; an in-flight route is never submitted a second time.
    }
    await this.quarantineOutbox(eventRef, safeCategory);
  }

  private async suppressAndComplete(
    identity: NotificationIntentIdentity,
    eventRef: OutboxReference,
    category: string,
  ): Promise<void> {
    const safeCategory = SAFE_FAILURE_CATEGORY.test(category)
      ? category
      : 'whatsapp.authorization_denied';
    const suppressed = await this.submission.suppressBeforeSubmission(
      identity,
      safeCategory,
      'WHATSAPP',
    );
    if (
      suppressed.status === 'DENIED' &&
      suppressed.reason === 'RECONCILIATION_REQUIRED'
    ) {
      await this.quarantineOutbox(eventRef, 'whatsapp.reconciliation_required');
      return;
    }
    if (
      suppressed.status === 'DENIED' &&
      suppressed.reason === 'CHANNEL_MISMATCH'
    ) {
      await this.quarantineOutbox(eventRef, 'whatsapp.channel_mismatch');
      return;
    }
    const updated = await this.prisma.outboxEvent.updateMany({
      where: {
        tenantId: eventRef.tenantId,
        id: eventRef.id,
        eventType: 'whatsapp.send',
        processedAt: null,
        deadLetteredAt: null,
        status: { in: [OutboxEventStatus.QUEUED, OutboxEventStatus.PUBLISHED] },
      },
      data: {
        status: OutboxEventStatus.COMPLETED,
        processedAt: new Date(),
        nextAttemptAt: null,
        failureCategory: safeCategory,
      },
    });
    if (updated.count !== 1) {
      await this.quarantineOutbox(
        eventRef,
        'whatsapp.outbox_completion_failed',
      );
    }
  }

  private async quarantineOutbox(
    eventRef: OutboxReference,
    safeFailureCategory: string,
  ): Promise<void> {
    const now = new Date();
    await this.prisma.outboxEvent.updateMany({
      where: {
        tenantId: eventRef.tenantId,
        id: eventRef.id,
        eventType: 'whatsapp.send',
        processedAt: null,
        deadLetteredAt: null,
      },
      data: {
        status: OutboxEventStatus.FAILED,
        deadLetteredAt: now,
        nextAttemptAt: null,
        failureCategory: safeFailureCategory,
      },
    });
  }
}

function localNonSubmission(
  safeFailureCategory: string,
): NotificationSubmissionOutcome {
  return {
    kind: 'confirmed-non-submission',
    proof: 'LOCAL_PRE_SEND',
    proofReference: randomUUID(),
    safeFailureCategory,
  };
}

function toPolicyNotificationType(value: string): NotificationType {
  switch (value) {
    case 'EARN_CONFIRMED':
      return 'earn-confirmed';
    case 'REDEMPTION_CONFIRMED':
      return 'redemption-confirmed';
    case 'TRANSACTION_REVERSED':
      return 'transaction-reversed';
    case 'BALANCE_ADJUSTED':
      return 'balance-adjusted';
    case 'CARD_REPLACED':
      return 'card-replaced';
    case 'CREDIT_EXPIRY_REMINDER_V1':
      return 'credit-expiry-reminder-v1';
    default:
      throw new Error('Unsupported WhatsApp notification type');
  }
}

function toTemplateInput(
  notificationType: NotificationType,
  payload: Prisma.JsonValue,
): WhatsAppTemplateInput | null {
  if (!isJsonObject(payload)) return null;
  const variables = payload.variables;
  if (variables === undefined || !isJsonObject(variables)) return null;
  return { notificationType, variables } as WhatsAppTemplateInput;
}

function isValidTemplateInput(input: WhatsAppTemplateInput): boolean {
  try {
    buildWhatsAppBodyParameters(input);
    return true;
  } catch {
    return false;
  }
}

function isJsonObject(value: Prisma.JsonValue): value is Prisma.JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
