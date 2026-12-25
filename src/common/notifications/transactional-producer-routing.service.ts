import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import {
  decideNotificationRoute,
  type ConsentEvidence,
  type NotificationType,
} from './notification-routing.policy';
import {
  NotificationSubmissionService,
  type NotificationIntentIdentity,
} from './notification-submission.service';

const RESERVATION_LEASE_MS = 60_000;
const DISPATCH_DISABLED_CATEGORY = 'dispatch.disabled.p3d_required';
const CURRENT_NOTICE_VERSION = 1;

export type TransactionalProducerRouteInput = {
  tenantId: string;
  customerId: string;
  notificationType: NotificationType;
  occurrenceId: string;
  now: Date;
};

/**
 * Builds and persists P3-D route decisions inside the producer's transaction.
 * It never opens a transaction, writes dispatch rows, or calls a provider.
 */
@Injectable()
export class TransactionalProducerRoutingService {
  constructor(
    private readonly configService: ConfigService,
    private readonly submissionService: NotificationSubmissionService,
  ) {}

  get enabled(): boolean {
    return (
      this.configService.get<boolean>(
        'P3D_TRANSACTIONAL_NOTIFICATION_ROUTING_ENABLED',
      ) === true
    );
  }

  async routeInTransaction(
    tx: Prisma.TransactionClient,
    input: TransactionalProducerRouteInput,
  ): Promise<string> {
    if (!this.enabled) {
      throw new Error('P3-D transactional notification routing is disabled');
    }
    if (!(input.now instanceof Date) || Number.isNaN(input.now.getTime())) {
      throw new TypeError('Invalid P3-D notification occurrence time');
    }

    const identity: NotificationIntentIdentity = {
      tenantId: input.tenantId,
      customerId: input.customerId,
      notificationType: input.notificationType,
      occurrenceId: input.occurrenceId,
    };

    const preferenceRows = await tx.$queryRaw<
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
      WHERE preference."tenantId" = ${input.tenantId}
        AND preference."customerId" = ${input.customerId}
      FOR UPDATE OF preference
    `);
    const preference = preferenceRows[0];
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
      WHERE state."tenantId" = ${input.tenantId}
        AND state."customerId" = ${input.customerId}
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
                 AND template."notificationType" = ${input.notificationType}::"NotificationType"
                 AND template."status" = 'APPROVED'::"WhatsAppTemplateStatus"
                 AND template."approvedAt" IS NOT NULL
             ) AS "templateAvailable"
      FROM "WhatsAppTenantIntegration" integration
      JOIN "WhatsAppDispatchControl" control
        ON control."tenantId" = integration."tenantId"
       AND control."integrationId" = integration."id"
      WHERE integration."tenantId" = ${input.tenantId}
        AND integration."enabled" = TRUE
        AND control."enabled" = TRUE
      FOR SHARE OF integration, control
    `);
    const whatsappTenantEnabled = whatsappRows.some(
      (row) => row.integrationEnabled && row.controlEnabled,
    );
    const whatsappTemplateAvailable = whatsappRows.some(
      (row) =>
        row.integrationEnabled && row.controlEnabled && row.templateAvailable,
    );

    const consentEvidence: ConsentEvidence =
      consent && consentCurrent
        ? {
            status:
              consent.stateStatus.toLowerCase() as ConsentEvidence['status'],
            tenantId: input.tenantId,
            customerId: input.customerId,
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
            tenantId: input.tenantId,
            customerId: input.customerId,
            channel: 'whatsapp',
            purpose: 'transactional-notifications',
            applicableTypes: [],
            noticeVersion: CURRENT_NOTICE_VERSION,
            validFrom: input.now.getTime(),
            attribution: 'staff-assisted',
            directCustomerEvidence: false,
          };

    const decision = decideNotificationRoute({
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
        value: this.configService.get<boolean>('WHATSAPP_ENABLED') === true,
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
          this.configService.get<string>('SMS_PROVIDER_MODE') !== 'disabled',
      },
      whatsappChannelAvailable: {
        status: 'known',
        value: whatsappTenantEnabled && whatsappTemplateAvailable,
      },
      sourceEligible: { status: 'known', value: true },
      sourceTimingEligible: { status: 'known', value: true },
      fallbackAuthorization: { status: 'unknown' },
      operationalFallbackPermitted: { status: 'unknown' },
      previousRoute: { status: 'known', value: null },
      submission: { status: 'known', value: 'never-submitted' },
      nonSubmissionConfirmed: { status: 'known', value: false },
      reservation: { status: 'known', value: 'none' },
      priorIntent: { status: 'known', value: 'none' },
      priorIntentIdentity: { status: 'known', value: null },
      previousRouteIdentity: { status: 'known', value: null },
      now: input.now.getTime(),
      currentNoticeVersion: CURRENT_NOTICE_VERSION,
    });

    const created = await this.submissionService.createRouteInTransaction(
      tx,
      identity,
      decision,
      preferenceCurrent ? (preference?.currentEventId ?? null) : null,
      consent?.currentEventId ?? null,
      randomUUID(),
      RESERVATION_LEASE_MS,
    );
    if (created.reservation) {
      const released =
        await this.submissionService.releaseBeforeSubmissionInTransaction(
          tx,
          identity,
          created.reservation.ownerId,
          created.reservation.token,
          created.reservation.fence,
          DISPATCH_DISABLED_CATEGORY,
        );
      if (released.status !== 'RELEASED') {
        throw new Error(`P3-D reservation release failed: ${released.reason}`);
      }
    }

    return created.routeId;
  }
}
