import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, SmsMessageStatus } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import {
  decideNotificationRoute,
  type ConsentEvidence,
  type NotificationType,
} from '../../common/notifications/notification-routing.policy';
import { NotificationSubmissionService } from '../../common/notifications/notification-submission.service';
import { buildCreditExpiryReminderSmsPayload } from '../../jobs/sms.templates';

export interface EnqueueDueRemindersInput {
  now: Date;
  reminderDays: number;
  batchSize: number;
}

export interface ReminderSweepResult {
  customers: number;
  amountKobo: bigint;
}

type ReminderCandidate = {
  tenantId: string;
  customerId: string;
  phoneE164: string;
};

type RevalidatedReminderCandidate = {
  totalExpiringKobo: bigint;
  earliestExpiresAt: Date;
  latestExpiresAt: Date;
};

@Injectable()
export class ExpiryReminderService {
  constructor(
    private readonly prismaService: PrismaService,
    @Optional()
    private readonly submissionService?: NotificationSubmissionService,
    @Optional() private readonly configService?: ConfigService,
  ) {}

  async enqueueDueReminders(
    input: EnqueueDueRemindersInput,
  ): Promise<ReminderSweepResult> {
    if (!(input.now instanceof Date) || Number.isNaN(input.now.getTime())) {
      throw new BadRequestException('now must be a valid Date');
    }

    if (!Number.isInteger(input.reminderDays) || input.reminderDays <= 0) {
      throw new BadRequestException('reminderDays must be a positive integer');
    }

    if (!Number.isInteger(input.batchSize) || input.batchSize <= 0) {
      throw new BadRequestException('batchSize must be a positive integer');
    }

    const reminderDate = startOfUtcDay(
      addDaysUtc(input.now, input.reminderDays),
    );
    const reminderDateEnd = addDaysUtc(reminderDate, 1);

    const candidates = await this.prismaService.$queryRaw<
      ReminderCandidate[]
    >(Prisma.sql`
      SELECT
        cl."tenantId",
        cl."customerId",
        c."phoneE164",
        SUM(cl."remainingAmountKobo")::bigint AS "totalExpiringKobo",
        MIN(cl."expiresAt") AS "earliestExpiresAt",
        MAX(cl."expiresAt") AS "latestExpiresAt"
      FROM "CreditLot" cl
      JOIN "Customer" c
        ON c."tenantId" = cl."tenantId"
       AND c."id" = cl."customerId"
      WHERE cl."remainingAmountKobo" > 0
        AND cl."expiresAt" >= (${reminderDate}::timestamptz AT TIME ZONE 'UTC')
        AND cl."expiresAt" < (${reminderDateEnd}::timestamptz AT TIME ZONE 'UTC')
        AND NOT EXISTS (
          SELECT 1
          FROM "CreditExpiryReminder" cer
          WHERE cer."tenantId" = cl."tenantId"
            AND cer."customerId" = cl."customerId"
            AND cer."reminderDate" = (${reminderDate}::timestamptz AT TIME ZONE 'UTC')
        )
      GROUP BY cl."tenantId", cl."customerId", c."phoneE164"
      ORDER BY cl."tenantId" ASC, cl."customerId" ASC
      LIMIT ${input.batchSize}
    `);

    let customers = 0;
    let amountKobo = 0n;

    const routingEnabled =
      this.configService?.get<boolean>('P3C_CREDIT_EXPIRY_ROUTING_ENABLED') ===
      true;

    for (const candidate of candidates) {
      try {
        const reminder = await this.prismaService.$transaction(
          async (tx) => {
            const revalidated = await buildRevalidatedReminderCandidate(tx, {
              tenantId: candidate.tenantId,
              customerId: candidate.customerId,
              reminderDate,
              reminderDateEnd,
            });

            if (revalidated === null) {
              return null;
            }

            if (routingEnabled) {
              return this.persistRoutedReminder(tx, {
                candidate,
                reminderDate,
                revalidated,
                now: input.now,
              });
            }

            const payload = buildCreditExpiryReminderSmsPayload({
              customerId: candidate.customerId,
              phoneE164: candidate.phoneE164,
              totalExpiringKobo: revalidated.totalExpiringKobo,
              earliestExpiresAt: revalidated.earliestExpiresAt,
              latestExpiresAt: revalidated.latestExpiresAt,
            });

            const outboxEvent = await tx.outboxEvent.create({
              data: {
                tenantId: candidate.tenantId,
                aggregateType: 'customer',
                aggregateId: candidate.customerId,
                eventType: 'sms.send',
                payload,
                status: 'PENDING',
                nextAttemptAt: input.now,
              },
            });

            await tx.smsMessage.create({
              data: {
                tenantId: candidate.tenantId,
                receiptId: null,
                outboxEventId: outboxEvent.id,
                ledgerEntryId: null,
                redemptionId: null,
                adjustmentId: null,
                phoneE164: candidate.phoneE164,
                template: 'credit-expiry-reminder-v1',
                payload,
                status: SmsMessageStatus.QUEUED,
                queuedAt: input.now,
              },
            });

            await tx.creditExpiryReminder.create({
              data: {
                tenantId: candidate.tenantId,
                customerId: candidate.customerId,
                reminderDate,
                totalExpiringKobo: revalidated.totalExpiringKobo,
                earliestExpiresAt: revalidated.earliestExpiresAt,
                latestExpiresAt: revalidated.latestExpiresAt,
                outboxEventId: outboxEvent.id,
              },
            });

            return revalidated;
          },
          routingEnabled
            ? { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
            : undefined,
        );

        if (reminder === null) {
          continue;
        }

        customers += 1;
        amountKobo += reminder.totalExpiringKobo;
      } catch (error) {
        if (!isReminderUniquenessConflict(error)) {
          throw error;
        }
      }
    }

    return { customers, amountKobo };
  }

  private async persistRoutedReminder(
    tx: Prisma.TransactionClient,
    input: {
      candidate: ReminderCandidate;
      reminderDate: Date;
      revalidated: RevalidatedReminderCandidate;
      now: Date;
    },
  ): Promise<RevalidatedReminderCandidate> {
    if (!this.submissionService) {
      throw new Error('P3-C routing is enabled without reservation service');
    }

    const { candidate, reminderDate, revalidated, now } = input;
    const occurrenceId = `credit-expiry-reminder.v1:${reminderDate
      .toISOString()
      .slice(0, 10)}`;
    const identity = {
      tenantId: candidate.tenantId,
      customerId: candidate.customerId,
      notificationType: 'credit-expiry-reminder-v1' as NotificationType,
      occurrenceId,
    };

    const preferences = await tx.$queryRaw<
      Array<{
        preferenceId: string;
        channel: string | null;
        currentEventId: string | null;
        eventChannel: string | null;
        eventPreferenceId: string | null;
      }>
    >(Prisma.sql`
      SELECT preference."id" AS "preferenceId",
             preference."channel"::text AS "channel",
             preference."currentEventId",
             event."channel"::text AS "eventChannel",
             event."preferenceId" AS "eventPreferenceId"
      FROM "CustomerNotificationPreference" preference
      LEFT JOIN "CustomerNotificationPreferenceEvent" event
        ON event."tenantId" = preference."tenantId"
       AND event."customerId" = preference."customerId"
       AND event."id" = preference."currentEventId"
      WHERE preference."tenantId" = ${candidate.tenantId}
        AND preference."customerId" = ${candidate.customerId}
      FOR UPDATE OF preference
    `);
    const preference = preferences[0];
    const preferenceCurrent =
      preference?.currentEventId !== null &&
      preference?.currentEventId !== undefined &&
      preference.eventPreferenceId === preference.preferenceId &&
      preference.eventChannel === preference.channel;

    const consentRows = await tx.$queryRaw<
      Array<{
        stateStatus: string;
        stateAuthorized: boolean;
        stateTypes: string[];
        stateNoticeVersion: number;
        stateValidFrom: Date;
        stateValidUntil: Date | null;
        stateCaptureMethod: string;
        stateDirectCustomerEvidence: boolean;
        eventAction: string;
        authorized: boolean;
        notificationTypes: string[];
        noticeVersion: number;
        validFrom: Date;
        validUntil: Date | null;
        captureMethod: string;
        directCustomerEvidence: boolean;
        currentEventId: string;
      }>
    >(Prisma.sql`
      SELECT state."status"::text AS "stateStatus",
             state."authorized" AS "stateAuthorized",
             state."notificationTypes"::text[] AS "stateTypes",
             state."noticeVersion" AS "stateNoticeVersion",
             state."validFrom" AS "stateValidFrom",
             state."validUntil" AS "stateValidUntil",
             state."captureMethod"::text AS "stateCaptureMethod",
             state."directCustomerEvidence" AS "stateDirectCustomerEvidence",
             event."action"::text AS "eventAction",
             event."authorized",
             event."notificationTypes"::text[] AS "notificationTypes",
             event."noticeVersion",
             event."validFrom",
             event."validUntil",
             event."captureMethod"::text AS "captureMethod",
             event."directCustomerEvidence",
             state."currentEventId"
      FROM "WhatsAppConsentState" state
      JOIN "WhatsAppConsentEvent" event
        ON event."tenantId" = state."tenantId"
       AND event."customerId" = state."customerId"
       AND event."purpose" = state."purpose"
       AND event."id" = state."currentEventId"
      WHERE state."tenantId" = ${candidate.tenantId}
        AND state."customerId" = ${candidate.customerId}
        AND state."purpose" = 'TRANSACTIONAL_NOTIFICATIONS'::"NotificationPurpose"
      FOR UPDATE OF state
    `);
    const consent = consentRows[0];
    const consentCurrent =
      !!consent &&
      consent.stateAuthorized === consent.authorized &&
      consent.stateNoticeVersion === consent.noticeVersion &&
      consent.stateValidFrom.getTime() === consent.validFrom.getTime() &&
      consent.stateValidUntil?.getTime() === consent.validUntil?.getTime() &&
      consent.stateCaptureMethod === consent.captureMethod &&
      consent.stateDirectCustomerEvidence === consent.directCustomerEvidence &&
      [...consent.stateTypes].sort().join('|') ===
        [...consent.notificationTypes].sort().join('|') &&
      ((consent.stateStatus === 'ACTIVE' && consent.eventAction === 'GRANT') ||
        (consent.stateStatus === 'WITHDRAWN' &&
          consent.eventAction === 'WITHDRAW') ||
        (consent.stateStatus === 'SUPERSEDED' &&
          consent.eventAction === 'SUPERSEDE'));

    const whatsappRows = await tx.$queryRaw<
      Array<{
        integrationEnabled: boolean;
        controlEnabled: boolean;
        templateAvailable: boolean;
      }>
    >(Prisma.sql`
      SELECT integration."enabled" AS "integrationEnabled",
             control."enabled" AS "controlEnabled",
             EXISTS (
               SELECT 1
               FROM "WhatsAppTemplateBinding" template
               WHERE template."tenantId" = integration."tenantId"
                 AND template."integrationId" = integration."id"
                 AND template."notificationType" = 'credit-expiry-reminder-v1'::"NotificationType"
                 AND template."status" = 'APPROVED'::"WhatsAppTemplateStatus"
                 AND template."approvedAt" IS NOT NULL
             ) AS "templateAvailable"
      FROM "WhatsAppTenantIntegration" integration
      JOIN "WhatsAppDispatchControl" control
        ON control."tenantId" = integration."tenantId"
       AND control."integrationId" = integration."id"
      WHERE integration."tenantId" = ${candidate.tenantId}
        AND integration."enabled" = TRUE
        AND control."enabled" = TRUE
      ORDER BY integration."id"
      LIMIT 1
      FOR SHARE OF integration, control
    `);
    const whatsapp = whatsappRows[0];
    const whatsappTenantEnabled =
      whatsapp?.integrationEnabled === true && whatsapp.controlEnabled === true;
    const whatsappTemplateAvailable = whatsapp?.templateAvailable === true;

    const consentEvidence: ConsentEvidence =
      consent && consentCurrent
        ? {
            status:
              consent.stateStatus.toLowerCase() as ConsentEvidence['status'],
            tenantId: candidate.tenantId,
            customerId: candidate.customerId,
            channel: 'whatsapp',
            purpose: 'transactional-notifications',
            applicableTypes: consent.notificationTypes.map(
              (type) => type as NotificationType,
            ),
            noticeVersion: consent.noticeVersion,
            validFrom: consent.validFrom.getTime(),
            ...(consent.validUntil
              ? { validUntil: consent.validUntil.getTime() }
              : {}),
            attribution:
              consent.captureMethod === 'CUSTOMER_DIRECT'
                ? 'customer-direct'
                : 'staff-assisted',
            directCustomerEvidence: consent.directCustomerEvidence,
          }
        : {
            status: 'withdrawn',
            tenantId: candidate.tenantId,
            customerId: candidate.customerId,
            channel: 'whatsapp',
            purpose: 'transactional-notifications',
            applicableTypes: [],
            noticeVersion: 1,
            validFrom: now.getTime(),
            attribution: 'staff-assisted',
            directCustomerEvidence: false,
          };

    const routeDecision = decideNotificationRoute({
      ...identity,
      preference: !preference
        ? { status: 'known', value: null }
        : preferenceCurrent
          ? {
              status: 'known',
              value:
                preference.channel === 'SMS'
                  ? 'sms'
                  : preference.channel === 'WHATSAPP'
                    ? 'whatsapp'
                    : preference.channel === 'EMAIL'
                      ? 'email'
                      : preference.channel === 'NONE'
                        ? 'none'
                        : null,
            }
          : { status: 'unknown' },
      whatsappConsent: { status: 'known', value: consentEvidence },
      smsEligibility: { status: 'known', value: true },
      whatsappEnvironmentEnabled: {
        status: 'known',
        value: this.configService?.get<boolean>('WHATSAPP_ENABLED') === true,
      },
      whatsappTenantEnabled: { status: 'known', value: whatsappTenantEnabled },
      emergencyDisabled: { status: 'known', value: false },
      emergencyFallbackEnabled: { status: 'known', value: false },
      smsTemplateAvailable: { status: 'known', value: true },
      whatsappTemplateAvailable: {
        status: 'known',
        value: whatsappTemplateAvailable,
      },
      smsChannelAvailable: {
        status: 'known',
        value:
          this.configService?.get<string>('SMS_PROVIDER_MODE') !== 'disabled',
      },
      whatsappChannelAvailable: {
        status: 'known',
        value: whatsappTenantEnabled && whatsappTemplateAvailable,
      },
      sourceEligible: { status: 'known', value: true },
      sourceTimingEligible: {
        status: 'known',
        value: now.getTime() < revalidated.earliestExpiresAt.getTime(),
      },
      fallbackAuthorization: { status: 'unknown' },
      operationalFallbackPermitted: { status: 'unknown' },
      previousRoute: { status: 'known', value: null },
      submission: { status: 'known', value: 'never-submitted' },
      nonSubmissionConfirmed: { status: 'known', value: false },
      reservation: { status: 'known', value: 'none' },
      priorIntent: { status: 'known', value: 'none' },
      priorIntentIdentity: { status: 'known', value: null },
      previousRouteIdentity: { status: 'known', value: null },
      now: now.getTime(),
      currentNoticeVersion: 1,
    });

    const created = await this.submissionService.createRouteInTransaction(
      tx,
      identity,
      routeDecision,
      preferenceCurrent ? (preference?.currentEventId ?? null) : null,
      consent?.currentEventId ?? null,
      randomUUID(),
      60_000,
    );
    if (created.reservation) {
      const released =
        await this.submissionService.releaseBeforeSubmissionInTransaction(
          tx,
          identity,
          created.reservation.ownerId,
          created.reservation.token,
          created.reservation.fence,
          'dispatch.disabled.p3d_required',
        );
      if (released.status !== 'RELEASED') {
        throw new Error(`P3-C reservation release failed: ${released.reason}`);
      }
    }

    await tx.$executeRaw(Prisma.sql`
      INSERT INTO "CreditExpiryReminder" (
        "id", "tenantId", "customerId", "reminderDate",
        "totalExpiringKobo", "earliestExpiresAt", "latestExpiresAt",
        "outboxEventId", "routingDecisionId"
      ) VALUES (
        ${randomUUID()}, ${candidate.tenantId}, ${candidate.customerId},
        ${reminderDate}, ${revalidated.totalExpiringKobo},
        ${revalidated.earliestExpiresAt}, ${revalidated.latestExpiresAt},
        NULL, ${created.routeId}
      )
    `);
    return revalidated;
  }
}

function isReminderUniquenessConflict(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === 'P2002' || error.code === 'P2034') return true;
  return error.code === 'P2010' && error.meta?.code === '23505';
}

async function buildRevalidatedReminderCandidate(
  tx: Prisma.TransactionClient,
  input: {
    tenantId: string;
    customerId: string;
    reminderDate: Date;
    reminderDateEnd: Date;
  },
): Promise<RevalidatedReminderCandidate | null> {
  const lots = await tx.$queryRaw<
    Array<{ remainingAmountKobo: bigint; expiresAt: Date }>
  >(Prisma.sql`
      SELECT cl."remainingAmountKobo", cl."expiresAt"
      FROM "CreditLot" cl
      WHERE cl."tenantId" = ${input.tenantId}
        AND cl."customerId" = ${input.customerId}
        AND cl."remainingAmountKobo" > 0
        AND cl."expiresAt" >= (${input.reminderDate}::timestamptz AT TIME ZONE 'UTC')
        AND cl."expiresAt" < (${input.reminderDateEnd}::timestamptz AT TIME ZONE 'UTC')
      ORDER BY cl."expiresAt" ASC, cl."earnedAt" ASC, cl."id" ASC
      FOR UPDATE
    `);

  if (lots.length === 0) {
    return null;
  }

  let totalExpiringKobo = 0n;
  let earliestExpiresAt = lots[0].expiresAt;
  let latestExpiresAt = lots[0].expiresAt;

  for (const lot of lots) {
    totalExpiringKobo += lot.remainingAmountKobo;
    if (lot.expiresAt < earliestExpiresAt) {
      earliestExpiresAt = lot.expiresAt;
    }
    if (lot.expiresAt > latestExpiresAt) {
      latestExpiresAt = lot.expiresAt;
    }
  }

  return {
    totalExpiringKobo,
    earliestExpiresAt,
    latestExpiresAt,
  };
}

function startOfUtcDay(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

function addDaysUtc(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}
