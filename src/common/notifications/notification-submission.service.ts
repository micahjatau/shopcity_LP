import { Injectable } from '@nestjs/common';
import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import {
  getWhatsAppTemplateContentHash,
  getWhatsAppTemplateContract,
} from '../../jobs/whatsapp.templates';
import {
  CURRENT_NOTIFICATION_TYPES,
  notificationIdentity,
  type NotificationType,
  type RoutingDecision,
} from './notification-routing.policy';

export type PersistedNotificationChannel = 'SMS' | 'WHATSAPP';
export type NotificationIntentIdentity = {
  tenantId: string;
  customerId: string;
  notificationType: NotificationType;
  occurrenceId: string;
};

export type NotificationReservation = {
  status: 'RESERVED';
  routeId: string;
  channel: PersistedNotificationChannel;
  ownerId: string;
  token: string;
  fence: number;
  expiresAt: Date;
};

export type NotificationReservationDenied = {
  status: 'DENIED';
  reason:
    | 'INTENT_NOT_FOUND'
    | 'CHANNEL_NOT_SELECTED'
    | 'CHANNEL_MISMATCH'
    | 'TERMINAL'
    | 'ALREADY_RESERVED'
    | 'RECONCILIATION_REQUIRED'
    | 'INVALID_INPUT'
    | 'POLICY_NOT_ROUTE'
    | 'FALLBACK_NOT_AUTHORIZED'
    | 'NON_SUBMISSION_NOT_PROVEN'
    | 'WHATSAPP_INTEGRATION_NOT_READY'
    | 'WHATSAPP_DISPATCH_DISABLED';
};

export type NotificationReservationResult =
  NotificationReservation | NotificationReservationDenied;

export type WhatsAppSubmissionTemplateContract = Readonly<{
  version: number;
  parameterFormat: 'POSITIONAL';
  expectedParameters: readonly string[];
  approvedContentHash: string;
  statusMaxAgeMs: number;
}>;

export type SubmissionAuthorizationResult =
  | {
      status: 'SUBMISSION_STARTED';
      routeId: string;
      channel: PersistedNotificationChannel;
      fence: number;
      transitionVersion: number;
      recipientPhoneE164?: string;
      integrationId?: string;
      phoneNumberId?: string;
      templateBindingId?: string;
      templateName?: string;
      templateLanguage?: string;
    }
  | {
      status: 'DENIED';
      reason:
        | 'INTENT_NOT_FOUND'
        | 'TERMINAL'
        | 'INVALID_RESERVATION'
        | 'LEASE_EXPIRED'
        | 'RECONCILIATION_REQUIRED'
        | 'PREFERENCE_REQUIRED'
        | 'PREFERENCE_MISMATCH'
        | 'STALE_PREFERENCE_EVIDENCE'
        | 'CONSENT_NOT_CURRENT'
        | 'FALLBACK_NOT_CURRENT'
        | 'RECIPIENT_BINDING_INVALID'
        | 'WHATSAPP_MESSAGE_NOT_FOUND'
        | 'WHATSAPP_INTEGRATION_NOT_READY'
        | 'WHATSAPP_DISPATCH_DISABLED'
        | 'WHATSAPP_TEMPLATE_NOT_READY'
        | 'ROUTE_REVISION_STALE';
    };

export type NotificationSubmissionOutcome =
  | {
      kind: 'provider-accepted';
      providerMessageId: string;
    }
  | {
      kind: 'confirmed-non-submission';
      proof: 'LOCAL_PRE_SEND' | 'DOCUMENTED_PROVIDER_REJECTION';
      proofReference: string;
      safeFailureCategory: string;
    }
  | {
      kind: 'outcome-unknown';
      safeFailureCategory: string;
    };

export type LinkedSmsRouteDispatchResult =
  'ALLOW' | 'DEFERRED' | 'SUPPRESS' | 'QUARANTINE';

export type NotificationOutcomeResult =
  | {
      status: 'RECORDED';
      routeId: string;
      submissionState:
        'PROVIDER_ACCEPTED' | 'CONFIRMED_NON_SUBMISSION' | 'OUTCOME_UNKNOWN';
      disposition: 'OPEN' | 'COMPLETED';
      reconciliationRequired: boolean;
      transitionVersion: number;
    }
  | {
      status: 'DENIED';
      reason:
        | 'INTENT_NOT_FOUND'
        | 'INVALID_RESERVATION'
        | 'RECONCILIATION_REQUIRED'
        | 'INVALID_OUTCOME';
    };

export type ReleaseReservationResult =
  | { status: 'RELEASED'; routeId: string; transitionVersion: number }
  | {
      status: 'DENIED';
      reason:
        'INTENT_NOT_FOUND' | 'INVALID_RESERVATION' | 'RECONCILIATION_REQUIRED';
    };

export type SuppressIntentResult =
  | { status: 'SUPPRESSED'; routeId: string; transitionVersion: number }
  | {
      status: 'DENIED';
      reason:
        | 'INTENT_NOT_FOUND'
        | 'TERMINAL'
        | 'RECONCILIATION_REQUIRED'
        | 'INVALID_INPUT'
        | 'CHANNEL_MISMATCH';
    };

type RouteRow = {
  id: string;
  tenantId: string;
  customerId: string;
  notificationType: NotificationType;
  occurrenceId: string;
  purpose: string;
  channel: PersistedNotificationChannel | null;
  decision: string;
  action: string;
  reason: string;
  preferenceEvidenceId: string | null;
  consentEvidenceId: string | null;
  fallbackEvidenceId: string | null;
  submissionState:
    | 'NEVER_SUBMITTED'
    | 'RESERVED_INCONCLUSIVE'
    | 'IN_FLIGHT'
    | 'PROVIDER_ACCEPTED'
    | 'OUTCOME_UNKNOWN'
    | 'CONFIRMED_NON_SUBMISSION';
  reservationState: 'NONE' | 'ACTIVE' | 'CONFLICT' | 'UNKNOWN';
  intentDisposition: 'OPEN' | 'SUPPRESSED' | 'COMPLETED';
  reservationOwnerId: string | null;
  reservationTokenHash: string | null;
  reservationFence: number;
  reservationExpiresAt: Date | null;
  transitionVersion: number;
  reconciliationRequired: boolean;
};

type RoutePatch = Partial<
  Pick<
    RouteRow,
    | 'channel'
    | 'decision'
    | 'action'
    | 'reason'
    | 'preferenceEvidenceId'
    | 'consentEvidenceId'
    | 'fallbackEvidenceId'
    | 'submissionState'
    | 'reservationState'
    | 'intentDisposition'
    | 'reservationOwnerId'
    | 'reservationTokenHash'
    | 'reservationFence'
    | 'reservationExpiresAt'
    | 'reconciliationRequired'
  >
>;

type CustomerRecipientBinding = {
  phoneE164: string;
  status: 'ACTIVE' | 'BLOCKED';
};

type WhatsAppMessageAuthorizationRow = {
  id: string;
  integrationId: string;
  templateBindingId: string | null;
  templateNameSnapshot: string | null;
  templateLanguageSnapshot: string | null;
  submissionState: RouteRow['submissionState'];
  reservationState: RouteRow['reservationState'];
};

type CurrentPreference = {
  id: string;
  channel: PersistedNotificationChannel | null;
  currentEventId: string | null;
  eventChannel: PersistedNotificationChannel | null;
  eventPreferenceId: string | null;
};

type CurrentConsent = {
  status: string;
  authorized: boolean;
  notificationTypes: NotificationType[];
  noticeVersion: number;
  validFrom: Date;
  validUntil: Date | null;
  captureMethod: string;
  directCustomerEvidence: boolean;
  currentEventId: string;
  eventAction: string;
  eventAuthorized: boolean;
  eventTypes: NotificationType[];
  eventNoticeVersion: number;
  eventValidFrom: Date;
  eventValidUntil: Date | null;
  eventCaptureMethod: string;
  eventDirectCustomerEvidence: boolean;
};

type CurrentFallback = {
  currentEventId: string;
  authorized: boolean;
  validFrom: Date;
  validUntil: Date | null;
  captureMethod: string;
  directCustomerEvidence: boolean;
  eventAuthorized: boolean;
  eventValidFrom: Date;
  eventValidUntil: Date | null;
  eventCaptureMethod: string;
  eventDirectCustomerEvidence: boolean;
  eventChannel: PersistedNotificationChannel;
};

type TransactionClient = Prisma.TransactionClient;

const MAX_LEASE_MS = 5 * 60 * 1000;
const MIN_LEASE_MS = 100;
const SAFE_CATEGORY = /^[a-z0-9][a-z0-9._-]{0,79}$/;
const SAFE_REFERENCE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SAFE_OWNER_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SAFE_PROVIDER_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/;

@Injectable()
export class NotificationSubmissionService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Creates the first route revision and, for a selected channel, acquires its
   * fenced reservation using the caller's existing transaction. The caller must
   * commit or roll back the route, reservation and associated business record as
   * one unit; this method never opens a nested transaction or calls a provider.
   */
  async createRouteInTransaction(
    tx: TransactionClient,
    identity: NotificationIntentIdentity,
    policyDecision: RoutingDecision,
    preferenceEvidenceId: string | null,
    consentEvidenceId: string | null,
    ownerId: string,
    leaseMs: number,
  ): Promise<{
    routeId: string;
    reservation: NotificationReservation | null;
  }> {
    if (
      !validIdentity(identity) ||
      !policyDecision ||
      policyDecision.identity !== notificationIdentity(identity) ||
      !validOwner(ownerId) ||
      !validLease(leaseMs)
    ) {
      throw new TypeError('Invalid notification route creation input');
    }

    const channel =
      policyDecision.channel === 'sms'
        ? 'SMS'
        : policyDecision.channel === 'whatsapp'
          ? 'WHATSAPP'
          : null;
    await tx.$executeRaw(Prisma.sql`
      INSERT INTO "NotificationRoutingDecision" (
        "id", "tenantId", "customerId", "notificationType", "occurrenceId",
        "purpose", "channel", "decision", "action", "reason",
        "preferenceEvidenceId", "consentEvidenceId"
      ) VALUES (
        ${randomUUID()}, ${identity.tenantId}, ${identity.customerId},
        ${identity.notificationType}::"NotificationType", ${identity.occurrenceId},
        'TRANSACTIONAL_NOTIFICATIONS'::"NotificationPurpose",
        ${channel}::"NotificationChannel", ${policyDecision.reason},
        ${policyDecision.action}, ${policyDecision.reason},
        ${preferenceEvidenceId}, ${consentEvidenceId}
      )
    `);

    const route = await this.lockRoute(tx, identity);
    if (!route)
      throw new Error('Created notification route could not be locked');
    await this.createRouteRevision(tx, route);
    if (policyDecision.action !== 'route' || !channel) {
      return { routeId: route.id, reservation: null };
    }

    const reservation = await this.writeReservation(
      tx,
      route,
      ownerId,
      leaseMs,
      'RESERVATION_ACQUIRED',
    );
    if (reservation.status !== 'RESERVED') {
      throw new Error('New notification route reservation failed');
    }
    return { routeId: route.id, reservation };
  }

  /**
   * Atomically reserves the persisted channel-neutral route identity. This method
   * never creates a route, calls a provider, or changes producer/dispatch paths.
   */
  async reserve(
    identity: NotificationIntentIdentity,
    channel: PersistedNotificationChannel,
    ownerId: string,
    leaseMs: number,
  ): Promise<NotificationReservationResult> {
    if (
      !validIdentity(identity) ||
      !validOwner(ownerId) ||
      !validLease(leaseMs)
    ) {
      return { status: 'DENIED', reason: 'INVALID_INPUT' };
    }

    return this.serializable(async (tx) => {
      const route = await this.lockRoute(tx, identity);
      if (!route) return { status: 'DENIED', reason: 'INTENT_NOT_FOUND' };
      return this.acquireLocked(tx, route, channel, ownerId, leaseMs);
    });
  }

  /**
   * Selects an authorized SMS fallback and reserves it in one transaction.
   * The caller must pass the P1 policy result; persisted preference/fallback
   * evidence and proven non-submission are independently rechecked here.
   */
  async reserveSmsFallback(
    identity: NotificationIntentIdentity,
    policyDecision: RoutingDecision,
    ownerId: string,
    leaseMs: number,
  ): Promise<NotificationReservationResult> {
    if (
      !validIdentity(identity) ||
      !validOwner(ownerId) ||
      !validLease(leaseMs) ||
      !policyDecision
    ) {
      return { status: 'DENIED', reason: 'INVALID_INPUT' };
    }
    if (
      policyDecision.action !== 'route' ||
      policyDecision.channel !== 'sms' ||
      policyDecision.identity !== notificationIdentity(identity)
    ) {
      return { status: 'DENIED', reason: 'POLICY_NOT_ROUTE' };
    }

    return this.serializable(async (tx) => {
      // Customer-facing preference/consent mutations acquire the customer row
      // first. Match that order before locking the route and projections.
      const customer = await this.lockCustomerRecipient(tx, identity);
      if (!customer) return { status: 'DENIED', reason: 'INTENT_NOT_FOUND' };
      const route = await this.lockRoute(tx, identity);
      if (!route) return { status: 'DENIED', reason: 'INTENT_NOT_FOUND' };
      if (route.intentDisposition !== 'OPEN') {
        return { status: 'DENIED', reason: 'TERMINAL' };
      }
      if (route.channel !== 'WHATSAPP') {
        return { status: 'DENIED', reason: 'CHANNEL_MISMATCH' };
      }
      if (route.submissionState === 'PROVIDER_ACCEPTED') {
        return { status: 'DENIED', reason: 'TERMINAL' };
      }
      if (
        route.reconciliationRequired ||
        route.submissionState === 'RESERVED_INCONCLUSIVE' ||
        route.submissionState === 'IN_FLIGHT' ||
        route.submissionState === 'OUTCOME_UNKNOWN' ||
        route.reservationState === 'UNKNOWN' ||
        route.reservationState === 'CONFLICT'
      ) {
        if (!route.reconciliationRequired) {
          await this.persistReconciliation(tx, route);
        }
        return { status: 'DENIED', reason: 'RECONCILIATION_REQUIRED' };
      }
      if (route.reservationState !== 'NONE') {
        return { status: 'DENIED', reason: 'RECONCILIATION_REQUIRED' };
      }
      if (
        route.submissionState !== 'NEVER_SUBMITTED' &&
        route.submissionState !== 'CONFIRMED_NON_SUBMISSION'
      ) {
        return { status: 'DENIED', reason: 'NON_SUBMISSION_NOT_PROVEN' };
      }

      const now = await this.databaseNow(tx);
      const preference = await this.lockCurrentPreference(tx, identity);
      if (
        !preference ||
        preference.channel !== 'SMS' ||
        preference.eventChannel !== 'SMS' ||
        !preference.currentEventId ||
        preference.eventPreferenceId !== preference.id
      ) {
        return { status: 'DENIED', reason: 'FALLBACK_NOT_AUTHORIZED' };
      }
      const fallback = await this.lockCurrentFallback(tx, identity);
      if (!fallback || !validFallbackSnapshot(fallback, now)) {
        return { status: 'DENIED', reason: 'FALLBACK_NOT_AUTHORIZED' };
      }
      if (!preference.currentEventId || !fallback.currentEventId) {
        return { status: 'DENIED', reason: 'FALLBACK_NOT_AUTHORIZED' };
      }

      await this.ensureCurrentRouteRevision(tx, route);
      const updatedRoute = await this.updateRoute(tx, route, {
        channel: 'SMS',
        decision: policyDecision.reason,
        action: policyDecision.action,
        reason: policyDecision.reason,
        preferenceEvidenceId: preference.currentEventId,
        consentEvidenceId: null,
        fallbackEvidenceId: fallback.currentEventId,
      });
      await this.createRouteRevision(tx, updatedRoute);
      await this.appendStateEvent(
        tx,
        route,
        updatedRoute,
        'FALLBACK_ROUTE_SELECTED',
      );
      return this.acquireLocked(tx, updatedRoute, 'SMS', ownerId, leaseMs);
    });
  }

  /**
   * The committed transition to IN_FLIGHT is the authorization linearization
   * point. Current projection rows are locked and exact route evidence pointers
   * are checked before the transition; no network call occurs in this method.
   */
  async beginSubmission(
    identity: NotificationIntentIdentity,
    ownerId: string,
    token: string,
    fence: number,
  ): Promise<SubmissionAuthorizationResult> {
    if (
      !validIdentity(identity) ||
      !validOwner(ownerId) ||
      !validToken(token) ||
      !validFence(fence)
    ) {
      return { status: 'DENIED', reason: 'INVALID_RESERVATION' };
    }

    return this.serializable(async (tx) => {
      // All customer-facing mutation paths lock Customer before consent or
      // preference projections. Keep that first lock here, then route, consent,
      // preference, integration, control, template, and finally message rows.
      const customer = await this.lockCustomerRecipient(tx, identity);
      if (!customer)
        return { status: 'DENIED', reason: 'RECIPIENT_BINDING_INVALID' };

      const route = await this.lockRoute(tx, identity);
      if (!route) return { status: 'DENIED', reason: 'INTENT_NOT_FOUND' };
      if (
        route.intentDisposition !== 'OPEN' ||
        route.submissionState === 'PROVIDER_ACCEPTED'
      ) {
        return { status: 'DENIED', reason: 'TERMINAL' };
      }
      if (
        route.reconciliationRequired ||
        route.submissionState === 'RESERVED_INCONCLUSIVE' ||
        route.submissionState === 'OUTCOME_UNKNOWN' ||
        route.reservationState === 'UNKNOWN' ||
        route.reservationState === 'CONFLICT'
      ) {
        if (!route.reconciliationRequired) {
          await this.persistReconciliation(tx, route);
        }
        return { status: 'DENIED', reason: 'RECONCILIATION_REQUIRED' };
      }
      if (!this.ownsReservation(route, ownerId, token, fence)) {
        return { status: 'DENIED', reason: 'INVALID_RESERVATION' };
      }
      if (
        route.submissionState !== 'NEVER_SUBMITTED' &&
        route.submissionState !== 'CONFIRMED_NON_SUBMISSION'
      ) {
        return { status: 'DENIED', reason: 'RECONCILIATION_REQUIRED' };
      }
      const now = await this.databaseNow(tx);
      if (!route.reservationExpiresAt || route.reservationExpiresAt <= now) {
        return { status: 'DENIED', reason: 'LEASE_EXPIRED' };
      }

      let preference: CurrentPreference | undefined;
      let message: WhatsAppMessageAuthorizationRow | undefined;
      let recipientPhoneE164: string | undefined;
      let integrationId: string | undefined;
      let phoneNumberId: string | undefined;
      let templateBindingId: string | undefined;
      let templateName: string | undefined;
      let templateLanguage: string | undefined;
      let whatsappConsent: CurrentConsent | undefined;
      let templateContract: WhatsAppSubmissionTemplateContract | undefined;
      let templateStatusVerifiedAt: Date | null = null;
      let templateApprovedAt: Date | null = null;

      if (route.channel === 'WHATSAPP') {
        if (
          customer.status !== 'ACTIVE' ||
          !isE164PhoneNumber(customer.phoneE164)
        ) {
          return { status: 'DENIED', reason: 'RECIPIENT_BINDING_INVALID' };
        }
        // Consent mutations lock consent before preference after locking the
        // Customer row; preserve that order to avoid projection-lock inversion.
        whatsappConsent = await this.lockCurrentConsent(tx, identity, route);
        preference = await this.lockCurrentPreference(tx, identity);
        if (!preference)
          return { status: 'DENIED', reason: 'PREFERENCE_REQUIRED' };
        if (!preference.currentEventId || !route.preferenceEvidenceId) {
          return { status: 'DENIED', reason: 'STALE_PREFERENCE_EVIDENCE' };
        }
        if (preference.currentEventId !== route.preferenceEvidenceId) {
          return { status: 'DENIED', reason: 'STALE_PREFERENCE_EVIDENCE' };
        }
        if (preference.eventPreferenceId !== preference.id) {
          return { status: 'DENIED', reason: 'STALE_PREFERENCE_EVIDENCE' };
        }
        if (
          preference.channel !== 'WHATSAPP' ||
          preference.eventChannel !== 'WHATSAPP'
        ) {
          return {
            status: 'DENIED',
            reason:
              preference.channel === 'WHATSAPP'
                ? 'STALE_PREFERENCE_EVIDENCE'
                : 'PREFERENCE_MISMATCH',
          };
        }
        if (
          !whatsappConsent ||
          !validConsentSnapshot(whatsappConsent, route, now)
        ) {
          return { status: 'DENIED', reason: 'CONSENT_NOT_CURRENT' };
        }
        templateContract = getTrustedWhatsAppSubmissionTemplateContract(
          route.notificationType,
        );
        if (!templateContract) {
          return { status: 'DENIED', reason: 'WHATSAPP_TEMPLATE_NOT_READY' };
        }

        const revisions = await tx.$queryRaw<
          Array<{
            channel: PersistedNotificationChannel | null;
            decision: string;
            action: string;
            reason: string;
            preferenceEvidenceId: string | null;
            consentEvidenceId: string | null;
            fallbackEvidenceId: string | null;
          }>
        >(Prisma.sql`
          SELECT
            "channel"::text AS "channel", "decision", "action", "reason",
            "preferenceEvidenceId", "consentEvidenceId", "fallbackEvidenceId"
          FROM "NotificationRouteRevision"
          WHERE "tenantId" = ${route.tenantId}
            AND "customerId" = ${route.customerId}
            AND "notificationType" = ${route.notificationType}::"NotificationType"
            AND "decisionId" = ${route.id}
          ORDER BY "revision" DESC
          LIMIT 1
        `);
        const currentRevision = revisions[0];
        if (
          !currentRevision ||
          currentRevision.channel !== 'WHATSAPP' ||
          currentRevision.decision !== route.decision ||
          currentRevision.action !== route.action ||
          currentRevision.reason !== route.reason ||
          currentRevision.preferenceEvidenceId !== route.preferenceEvidenceId ||
          currentRevision.consentEvidenceId !== route.consentEvidenceId ||
          currentRevision.fallbackEvidenceId !== route.fallbackEvidenceId
        ) {
          return { status: 'DENIED', reason: 'ROUTE_REVISION_STALE' };
        }

        // Read message linkage without taking its row lock so the shared lock
        // order remains integration → control → template → message. The locked
        // row is re-read and compared after the configuration rows are held.
        const messageHints = await tx.$queryRaw<
          WhatsAppMessageAuthorizationRow[]
        >(
          Prisma.sql`
            SELECT
              "id", "integrationId", "templateBindingId",
              "templateNameSnapshot", "templateLanguageSnapshot",
              "submissionState"::text AS "submissionState",
              "reservationState"::text AS "reservationState"
            FROM "WhatsAppMessage"
            WHERE "tenantId" = ${route.tenantId}
              AND "customerId" = ${route.customerId}
              AND "routingDecisionId" = ${route.id}
          `,
        );
        const messageHint = messageHints[0];
        if (
          !messageHint ||
          !messageHint.templateBindingId ||
          messageHint.submissionState !== route.submissionState
        ) {
          return {
            status: 'DENIED',
            reason: 'WHATSAPP_MESSAGE_NOT_FOUND',
          };
        }

        const integrations = await tx.$queryRaw<
          Array<{
            id: string;
            tenantId: string;
            phoneNumberId: string;
            enabled: boolean;
            accessTokenSecretReference: string | null;
          }>
        >(Prisma.sql`
          SELECT
            "id", "tenantId", "phoneNumberId", "enabled",
            "accessTokenSecretReference"
          FROM "WhatsAppTenantIntegration"
          WHERE "tenantId" = ${route.tenantId}
            AND "id" = ${messageHint.integrationId}
          FOR UPDATE
        `);
        const integration = integrations[0];
        if (
          !integration ||
          !integration.enabled ||
          !integration.accessTokenSecretReference?.trim()
        ) {
          const released = await this.releaseBeforeSubmissionInTransaction(
            tx,
            identity,
            ownerId,
            token,
            fence,
            'whatsapp.integration_not_ready',
          );
          if (released.status === 'DENIED') {
            return { status: 'DENIED', reason: released.reason };
          }
          return {
            status: 'DENIED',
            reason: 'WHATSAPP_INTEGRATION_NOT_READY',
          };
        }

        const controls = await tx.$queryRaw<Array<{ enabled: boolean }>>(
          Prisma.sql`
            SELECT "enabled"
            FROM "WhatsAppDispatchControl"
            WHERE "tenantId" = ${route.tenantId}
              AND "integrationId" = ${integration.id}
            FOR UPDATE
          `,
        );
        if (controls.length !== 1 || controls[0]?.enabled !== true) {
          const released = await this.releaseBeforeSubmissionInTransaction(
            tx,
            identity,
            ownerId,
            token,
            fence,
            'whatsapp.dispatch_disabled',
          );
          if (released.status === 'DENIED') {
            return { status: 'DENIED', reason: released.reason };
          }
          return {
            status: 'DENIED',
            reason: 'WHATSAPP_DISPATCH_DISABLED',
          };
        }

        const enabledBindings = await tx.$queryRaw<
          Array<{
            id: string;
            templateId: string | null;
            templateName: string;
            language: string;
            category: string | null;
            version: number;
            status: string;
            approvedAt: Date | null;
            statusVerifiedAt: Date | null;
            parameterFormat: string | null;
            expectedParameters: unknown;
            approvedContentHash: string | null;
          }>
        >(Prisma.sql`
          SELECT
            "id", "templateId", "templateName", "language", "category",
            "version", "status"::text AS "status", "approvedAt",
            "statusVerifiedAt", "parameterFormat", "expectedParameters",
            "approvedContentHash"
          FROM "WhatsAppTemplateBinding"
          WHERE "tenantId" = ${route.tenantId}
            AND "integrationId" = ${integration.id}
            AND "notificationType" = ${route.notificationType}::"NotificationType"
            AND "enabled" = TRUE
          ORDER BY "id" ASC
          FOR UPDATE
        `);
        if (enabledBindings.length !== 1) {
          return { status: 'DENIED', reason: 'WHATSAPP_TEMPLATE_NOT_READY' };
        }
        const binding = enabledBindings[0];
        const authorizedTemplateContract = templateContract;
        if (
          !authorizedTemplateContract ||
          !binding ||
          binding.id !== messageHint.templateBindingId ||
          binding.templateName !== messageHint.templateNameSnapshot ||
          binding.language !== messageHint.templateLanguageSnapshot ||
          !binding.templateId ||
          !/^[A-Za-z0-9._-]{1,128}$/.test(binding.templateId) ||
          !binding.category ||
          !['UTILITY', 'MARKETING', 'AUTHENTICATION'].includes(
            binding.category,
          ) ||
          binding.status !== 'APPROVED' ||
          !binding.approvedAt ||
          binding.approvedAt > now ||
          !binding.statusVerifiedAt ||
          binding.statusVerifiedAt > now ||
          now.getTime() - binding.statusVerifiedAt.getTime() >
            authorizedTemplateContract.statusMaxAgeMs ||
          binding.version !== authorizedTemplateContract.version ||
          binding.parameterFormat !==
            authorizedTemplateContract.parameterFormat ||
          !sameOrderedStringArray(
            binding.expectedParameters,
            authorizedTemplateContract.expectedParameters,
          ) ||
          binding.approvedContentHash !==
            authorizedTemplateContract.approvedContentHash
        ) {
          return { status: 'DENIED', reason: 'WHATSAPP_TEMPLATE_NOT_READY' };
        }

        const lockedMessages = await tx.$queryRaw<
          WhatsAppMessageAuthorizationRow[]
        >(
          Prisma.sql`
            SELECT
              "id", "integrationId", "templateBindingId",
              "templateNameSnapshot", "templateLanguageSnapshot",
              "submissionState"::text AS "submissionState",
              "reservationState"::text AS "reservationState"
            FROM "WhatsAppMessage"
            WHERE "tenantId" = ${route.tenantId}
              AND "customerId" = ${route.customerId}
              AND "routingDecisionId" = ${route.id}
            FOR UPDATE
          `,
        );
        message = lockedMessages[0];
        if (
          !message ||
          message.id !== messageHint.id ||
          message.integrationId !== messageHint.integrationId ||
          message.templateBindingId !== messageHint.templateBindingId ||
          message.templateNameSnapshot !== messageHint.templateNameSnapshot ||
          message.templateLanguageSnapshot !==
            messageHint.templateLanguageSnapshot ||
          message.submissionState !== route.submissionState ||
          message.reservationState !== route.reservationState ||
          message.templateBindingId !== binding.id
        ) {
          return {
            status: 'DENIED',
            reason: 'WHATSAPP_MESSAGE_NOT_FOUND',
          };
        }

        templateStatusVerifiedAt = binding.statusVerifiedAt;
        templateApprovedAt = binding.approvedAt;
        recipientPhoneE164 = customer.phoneE164;
        integrationId = integration.id;
        phoneNumberId = integration.phoneNumberId;
        templateBindingId = binding.id;
        templateName = binding.templateName;
        templateLanguage = binding.language;
      } else {
        preference = await this.lockCurrentPreference(tx, identity);
        if (!preference)
          return { status: 'DENIED', reason: 'PREFERENCE_REQUIRED' };
        if (!preference.currentEventId || !route.preferenceEvidenceId) {
          return { status: 'DENIED', reason: 'STALE_PREFERENCE_EVIDENCE' };
        }
        if (preference.currentEventId !== route.preferenceEvidenceId) {
          return { status: 'DENIED', reason: 'STALE_PREFERENCE_EVIDENCE' };
        }
        if (preference.eventPreferenceId !== preference.id) {
          return { status: 'DENIED', reason: 'STALE_PREFERENCE_EVIDENCE' };
        }
        if (preference.channel !== 'SMS' || preference.eventChannel !== 'SMS') {
          return { status: 'DENIED', reason: 'PREFERENCE_MISMATCH' };
        }
        if (route.fallbackEvidenceId) {
          const fallback = await this.lockCurrentFallback(tx, identity);
          if (
            !fallback ||
            fallback.currentEventId !== route.fallbackEvidenceId ||
            !validFallbackSnapshot(fallback, now)
          ) {
            return { status: 'DENIED', reason: 'FALLBACK_NOT_CURRENT' };
          }
        } else if (await this.hasPriorWhatsAppRoute(tx, route)) {
          return { status: 'DENIED', reason: 'FALLBACK_NOT_CURRENT' };
        }
      }

      // Re-read database time only after all mutable gate rows are locked. A
      // reservation, consent window, or template-status observation that aged
      // out while waiting for locks must not cross the authorization boundary.
      const authorizationTime = await this.databaseNow(tx);
      if (
        !route.reservationExpiresAt ||
        route.reservationExpiresAt <= authorizationTime
      ) {
        return { status: 'DENIED', reason: 'LEASE_EXPIRED' };
      }
      if (
        route.channel === 'WHATSAPP' &&
        (!whatsappConsent ||
          !validConsentSnapshot(whatsappConsent, route, authorizationTime))
      ) {
        return { status: 'DENIED', reason: 'CONSENT_NOT_CURRENT' };
      }
      if (
        route.channel === 'WHATSAPP' &&
        (!templateStatusVerifiedAt ||
          !templateApprovedAt ||
          templateStatusVerifiedAt > authorizationTime ||
          templateApprovedAt > authorizationTime ||
          authorizationTime.getTime() - templateStatusVerifiedAt.getTime() >
            (templateContract?.statusMaxAgeMs ?? 0))
      ) {
        return {
          status: 'DENIED',
          reason: 'WHATSAPP_TEMPLATE_NOT_READY',
        };
      }

      const updated = await this.updateRoute(tx, route, {
        submissionState: 'IN_FLIGHT',
      });
      if (route.channel === 'WHATSAPP' && message) {
        const messageTransition = await tx.whatsAppMessage.updateMany({
          where: {
            tenantId: route.tenantId,
            id: message.id,
            customerId: route.customerId,
            routingDecisionId: route.id,
            submissionState: route.submissionState,
            reservationState: message.reservationState,
          },
          data: {
            submissionState: 'IN_FLIGHT',
            reservationState: 'ACTIVE',
          },
        });
        if (messageTransition.count !== 1) {
          throw new Error('WhatsApp message state compare-and-set failed');
        }
      }
      await this.appendStateEvent(tx, route, updated, 'SUBMISSION_STARTED');
      return {
        status: 'SUBMISSION_STARTED',
        routeId: updated.id,
        channel: updated.channel as PersistedNotificationChannel,
        fence: updated.reservationFence,
        transitionVersion: updated.transitionVersion,
        ...(route.channel === 'WHATSAPP'
          ? {
              recipientPhoneE164,
              integrationId,
              phoneNumberId,
              templateBindingId,
              templateName,
              templateLanguage,
            }
          : {}),
      };
    });
  }

  /**
   * Final read-only guard for legacy SMS rows linked to a P3 route. Unlinked
   * legacy SMS is unchanged. The transaction is committed before SMS provider
   * I/O; it does not claim cross-system atomicity or reserve the route.
   */
  async inspectLinkedSmsRoute(
    identity: NotificationIntentIdentity,
    phoneE164: string,
  ): Promise<LinkedSmsRouteDispatchResult> {
    if (!validIdentity(identity) || !isE164PhoneNumber(phoneE164)) {
      return 'SUPPRESS';
    }

    return this.serializable(async (tx) => {
      const customer = await this.lockCustomerRecipient(tx, identity);
      if (
        !customer ||
        customer.status !== 'ACTIVE' ||
        customer.phoneE164 !== phoneE164
      ) {
        return 'SUPPRESS';
      }
      const route = await this.lockRoute(tx, identity);
      if (!route) return 'SUPPRESS';
      if (
        route.channel !== 'SMS' ||
        route.action !== 'route' ||
        route.intentDisposition !== 'OPEN'
      ) {
        return 'SUPPRESS';
      }
      const now = await this.databaseNow(tx);
      if (route.reservationState === 'ACTIVE') {
        return route.reservationExpiresAt && route.reservationExpiresAt > now
          ? 'DEFERRED'
          : 'QUARANTINE';
      }
      if (
        route.reconciliationRequired ||
        route.reservationState !== 'NONE' ||
        (route.submissionState !== 'NEVER_SUBMITTED' &&
          route.submissionState !== 'CONFIRMED_NON_SUBMISSION')
      ) {
        return 'QUARANTINE';
      }

      const preference = await this.lockCurrentPreference(tx, identity);
      if (
        !preference ||
        !preference.currentEventId ||
        preference.currentEventId !== route.preferenceEvidenceId ||
        preference.eventPreferenceId !== preference.id ||
        preference.channel !== 'SMS' ||
        preference.eventChannel !== 'SMS'
      ) {
        return 'SUPPRESS';
      }
      if (route.fallbackEvidenceId) {
        const fallback = await this.lockCurrentFallback(tx, identity);
        if (
          !fallback ||
          fallback.currentEventId !== route.fallbackEvidenceId ||
          !validFallbackSnapshot(fallback, now)
        ) {
          return 'SUPPRESS';
        }
      } else if (await this.hasPriorWhatsAppRoute(tx, route)) {
        return 'SUPPRESS';
      }

      const revisions = await tx.$queryRaw<
        Array<{
          channel: PersistedNotificationChannel | null;
          decision: string;
          action: string;
          reason: string;
          preferenceEvidenceId: string | null;
          consentEvidenceId: string | null;
          fallbackEvidenceId: string | null;
        }>
      >(Prisma.sql`
        SELECT
          "channel"::text AS "channel", "decision", "action", "reason",
          "preferenceEvidenceId", "consentEvidenceId", "fallbackEvidenceId"
        FROM "NotificationRouteRevision"
        WHERE "tenantId" = ${route.tenantId}
          AND "customerId" = ${route.customerId}
          AND "notificationType" = ${route.notificationType}::"NotificationType"
          AND "decisionId" = ${route.id}
        ORDER BY "revision" DESC
        LIMIT 1
      `);
      const currentRevision = revisions[0];
      if (
        !currentRevision ||
        currentRevision.channel !== 'SMS' ||
        currentRevision.decision !== route.decision ||
        currentRevision.action !== route.action ||
        currentRevision.reason !== route.reason ||
        currentRevision.preferenceEvidenceId !== route.preferenceEvidenceId ||
        currentRevision.consentEvidenceId !== route.consentEvidenceId ||
        currentRevision.fallbackEvidenceId !== route.fallbackEvidenceId
      ) {
        return 'SUPPRESS';
      }
      return 'ALLOW';
    });
  }

  /**
   * Quarantines a route whose worker failed after crossing the submission
   * boundary. The caller must never use this to authorize a provider request.
   */
  async quarantineInFlightSubmission(
    identity: NotificationIntentIdentity,
    safeFailureCategory: string,
  ): Promise<boolean> {
    if (!validIdentity(identity) || !SAFE_CATEGORY.test(safeFailureCategory)) {
      return false;
    }
    return this.serializable(async (tx) => {
      const route = await this.lockRoute(tx, identity);
      if (
        !route ||
        route.channel !== 'WHATSAPP' ||
        route.submissionState !== 'IN_FLIGHT'
      ) {
        return false;
      }
      const now = await this.databaseNow(tx);
      const uncertain = await this.updateRoute(tx, route, {
        submissionState: 'OUTCOME_UNKNOWN',
        reservationState: 'UNKNOWN',
        reservationOwnerId: null,
        reservationTokenHash: null,
        reservationExpiresAt: null,
        reconciliationRequired: true,
      });
      await this.appendStateEvent(tx, route, uncertain, 'OUTCOME_UNKNOWN', {
        safeFailureCategory,
      });
      await this.persistWhatsAppUnknownInTransaction(
        tx,
        route,
        now,
        safeFailureCategory,
      );
      return true;
    });
  }

  /** Records a truthful provider result under the same owner/fence. */
  async recordOutcome(
    identity: NotificationIntentIdentity,
    ownerId: string,
    token: string,
    fence: number,
    outcome: NotificationSubmissionOutcome,
    transactionalSideEffect?: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<NotificationOutcomeResult> {
    if (
      !validIdentity(identity) ||
      !validOwner(ownerId) ||
      !validToken(token) ||
      !validFence(fence)
    ) {
      return { status: 'DENIED', reason: 'INVALID_RESERVATION' };
    }
    if (!validOutcome(outcome)) {
      return { status: 'DENIED', reason: 'INVALID_OUTCOME' };
    }

    return this.serializable(async (tx) => {
      const route = await this.lockRoute(tx, identity);
      if (!route) return { status: 'DENIED', reason: 'INTENT_NOT_FOUND' };
      if (!this.ownsReservation(route, ownerId, token, fence)) {
        return { status: 'DENIED', reason: 'INVALID_RESERVATION' };
      }
      if (
        route.reconciliationRequired ||
        route.submissionState !== 'IN_FLIGHT'
      ) {
        return { status: 'DENIED', reason: 'RECONCILIATION_REQUIRED' };
      }
      const now = await this.databaseNow(tx);
      if (!route.reservationExpiresAt || route.reservationExpiresAt <= now) {
        const uncertain = await this.updateRoute(tx, route, {
          submissionState: 'OUTCOME_UNKNOWN',
          reservationState: 'UNKNOWN',
          reservationOwnerId: null,
          reservationTokenHash: null,
          reservationExpiresAt: null,
          reconciliationRequired: true,
        });
        await this.appendStateEvent(tx, route, uncertain, 'OUTCOME_UNKNOWN', {
          safeFailureCategory: 'reservation.expired_after_in_flight',
        });
        await this.persistWhatsAppUnknownInTransaction(
          tx,
          route,
          now,
          'whatsapp.reservation_expired_after_in_flight',
        );
        return { status: 'DENIED', reason: 'RECONCILIATION_REQUIRED' };
      }

      let patch: RoutePatch;
      let transition:
        'PROVIDER_ACCEPTED' | 'CONFIRMED_NON_SUBMISSION' | 'OUTCOME_UNKNOWN';
      let providerMessageId: string | null = null;
      let nonSubmissionProof:
        'LOCAL_PRE_SEND' | 'DOCUMENTED_PROVIDER_REJECTION' | null = null;
      let proofReference: string | null = null;
      let safeFailureCategory: string | null = null;

      if (outcome.kind === 'provider-accepted') {
        patch = {
          submissionState: 'PROVIDER_ACCEPTED',
          reservationState: 'NONE',
          intentDisposition: 'COMPLETED',
          reservationOwnerId: null,
          reservationTokenHash: null,
          reservationExpiresAt: null,
          reconciliationRequired: false,
        };
        transition = 'PROVIDER_ACCEPTED';
        providerMessageId = outcome.providerMessageId;
      } else if (outcome.kind === 'confirmed-non-submission') {
        const creditExpirySuppressed =
          outcome.safeFailureCategory === 'whatsapp.credit_expiry_elapsed' ||
          outcome.safeFailureCategory ===
            'whatsapp.credit_expiry_deadline_invalid';
        patch = {
          submissionState: 'CONFIRMED_NON_SUBMISSION',
          reservationState: 'NONE',
          ...(creditExpirySuppressed
            ? { intentDisposition: 'SUPPRESSED' }
            : {}),
          reservationOwnerId: null,
          reservationTokenHash: null,
          reservationExpiresAt: null,
          reconciliationRequired: false,
        };
        transition = 'CONFIRMED_NON_SUBMISSION';
        nonSubmissionProof = outcome.proof;
        proofReference = outcome.proofReference;
        safeFailureCategory = outcome.safeFailureCategory;
      } else {
        patch = {
          submissionState: 'OUTCOME_UNKNOWN',
          reservationState: 'UNKNOWN',
          reservationOwnerId: null,
          reservationTokenHash: null,
          reservationExpiresAt: null,
          reconciliationRequired: true,
        };
        transition = 'OUTCOME_UNKNOWN';
        safeFailureCategory = outcome.safeFailureCategory;
      }

      let whatsappMessage:
        { id: string; outboxEventId: string | null } | undefined;
      if (route.channel === 'WHATSAPP') {
        const messages = await tx.$queryRaw<
          Array<{ id: string; outboxEventId: string | null }>
        >(Prisma.sql`
          SELECT "id", "outboxEventId"
          FROM "WhatsAppMessage"
          WHERE "tenantId" = ${route.tenantId}
            AND "customerId" = ${route.customerId}
            AND "routingDecisionId" = ${route.id}
            AND "submissionState" = 'IN_FLIGHT'
            AND "reservationState" = 'ACTIVE'
          FOR UPDATE
        `);
        whatsappMessage = messages[0];
        if (!whatsappMessage) {
          return { status: 'DENIED', reason: 'RECONCILIATION_REQUIRED' };
        }
      }

      const updated = await this.updateRoute(tx, route, patch);
      await this.appendStateEvent(tx, route, updated, transition, {
        providerMessageId,
        nonSubmissionProof,
        proofReference,
        safeFailureCategory,
      });
      if (route.channel === 'WHATSAPP' && whatsappMessage) {
        const messageData =
          outcome.kind === 'provider-accepted'
            ? {
                submissionState: 'PROVIDER_ACCEPTED' as const,
                reservationState: 'NONE' as const,
                deliveryStatus: 'ACCEPTED' as const,
                providerMessageId,
                acceptedAt: now,
                failedAt: null,
                failureCategory: null,
                reconciliationRequired: false,
                reconciliationState: 'NONE' as const,
              }
            : outcome.kind === 'confirmed-non-submission'
              ? {
                  submissionState: 'CONFIRMED_NON_SUBMISSION' as const,
                  reservationState: 'NONE' as const,
                  deliveryStatus:
                    safeFailureCategory === 'whatsapp.credit_expiry_elapsed' ||
                    safeFailureCategory ===
                      'whatsapp.credit_expiry_deadline_invalid'
                      ? ('SUPPRESSED' as const)
                      : ('FAILED' as const),
                  providerMessageId: null,
                  acceptedAt: null,
                  failedAt:
                    safeFailureCategory === 'whatsapp.credit_expiry_elapsed' ||
                    safeFailureCategory ===
                      'whatsapp.credit_expiry_deadline_invalid'
                      ? null
                      : now,
                  failureCategory: safeFailureCategory,
                  reconciliationRequired: false,
                  reconciliationState: 'NONE' as const,
                }
              : {
                  submissionState: 'OUTCOME_UNKNOWN' as const,
                  reservationState: 'UNKNOWN' as const,
                  deliveryStatus: 'QUEUED' as const,
                  providerMessageId: null,
                  acceptedAt: null,
                  failedAt: null,
                  failureCategory: safeFailureCategory,
                  reconciliationRequired: true,
                  reconciliationState: 'REQUIRED' as const,
                };
        const messageUpdate = await tx.whatsAppMessage.updateMany({
          where: {
            tenantId: route.tenantId,
            id: whatsappMessage.id,
            submissionState: 'IN_FLIGHT',
            reservationState: 'ACTIVE',
          },
          data: messageData,
        });
        if (messageUpdate.count !== 1) {
          throw new Error('WhatsApp message outcome compare-and-set failed');
        }
        const submissionStarts = await tx.$queryRaw<
          Array<{ occurredAt: Date }>
        >(
          Prisma.sql`
            SELECT "occurredAt"
            FROM "NotificationSubmissionStateEvent"
            WHERE "tenantId" = ${route.tenantId}
              AND "routingDecisionId" = ${route.id}
              AND "transition" = 'SUBMISSION_STARTED'
              AND "reservationFence" = ${fence}
            ORDER BY "transitionVersion" DESC
            LIMIT 1
          `,
        );
        const submissionStart = submissionStarts[0];
        if (!submissionStart) {
          throw new Error('WhatsApp submission start event was not found');
        }
        const previousAttempt = await tx.whatsAppSubmissionAttempt.aggregate({
          where: {
            tenantId: route.tenantId,
            messageId: whatsappMessage.id,
          },
          _max: { attemptNumber: true },
        });
        await tx.whatsAppSubmissionAttempt.create({
          data: {
            tenantId: route.tenantId,
            messageId: whatsappMessage.id,
            state: updated.submissionState,
            attemptNumber: (previousAttempt._max.attemptNumber ?? 0) + 1,
            attemptedAt: submissionStart.occurredAt,
            completedAt: now,
            providerMessageId,
            safeFailureCategory,
          },
        });
        if (whatsappMessage.outboxEventId) {
          const outboxUpdate = await tx.outboxEvent.updateMany({
            where: {
              tenantId: route.tenantId,
              id: whatsappMessage.outboxEventId,
              processedAt: null,
              deadLetteredAt: null,
              status: { in: ['QUEUED', 'PUBLISHED'] },
            },
            data: {
              status: 'COMPLETED',
              processedAt: now,
              nextAttemptAt: null,
              failureCategory:
                outcome.kind === 'outcome-unknown'
                  ? 'whatsapp-reconciliation-required'
                  : safeFailureCategory,
            },
          });
          if (outboxUpdate.count !== 1) {
            throw new Error(
              'WhatsApp outbox completion compare-and-set failed',
            );
          }
        }
      }
      if (route.channel === 'WHATSAPP' && transactionalSideEffect) {
        await transactionalSideEffect(tx);
      }
      return {
        status: 'RECORDED',
        routeId: updated.id,
        submissionState: updated.submissionState as
          'PROVIDER_ACCEPTED' | 'CONFIRMED_NON_SUBMISSION' | 'OUTCOME_UNKNOWN',
        disposition:
          updated.intentDisposition === 'SUPPRESSED'
            ? 'COMPLETED'
            : updated.intentDisposition,
        reconciliationRequired: updated.reconciliationRequired,
        transitionVersion: updated.transitionVersion,
      };
    });
  }

  /** Releases a reservation only when the submission boundary was not crossed. */
  async releaseBeforeSubmission(
    identity: NotificationIntentIdentity,
    ownerId: string,
    token: string,
    fence: number,
    safeFailureCategory?: string,
  ): Promise<ReleaseReservationResult> {
    if (
      !validIdentity(identity) ||
      !validOwner(ownerId) ||
      !validToken(token) ||
      !validFence(fence) ||
      (safeFailureCategory !== undefined &&
        !SAFE_CATEGORY.test(safeFailureCategory))
    ) {
      return { status: 'DENIED', reason: 'INVALID_RESERVATION' };
    }

    return this.serializable((tx) =>
      this.releaseBeforeSubmissionInTransaction(
        tx,
        identity,
        ownerId,
        token,
        fence,
        safeFailureCategory,
      ),
    );
  }

  /** Releases a reservation inside the caller-owned business transaction. */
  async releaseBeforeSubmissionInTransaction(
    tx: TransactionClient,
    identity: NotificationIntentIdentity,
    ownerId: string,
    token: string,
    fence: number,
    safeFailureCategory?: string,
  ): Promise<ReleaseReservationResult> {
    if (
      !validIdentity(identity) ||
      !validOwner(ownerId) ||
      !validToken(token) ||
      !validFence(fence) ||
      (safeFailureCategory !== undefined &&
        !SAFE_CATEGORY.test(safeFailureCategory))
    ) {
      return { status: 'DENIED', reason: 'INVALID_RESERVATION' };
    }
    const route = await this.lockRoute(tx, identity);
    if (!route) return { status: 'DENIED', reason: 'INTENT_NOT_FOUND' };
    if (!this.ownsReservation(route, ownerId, token, fence)) {
      return { status: 'DENIED', reason: 'INVALID_RESERVATION' };
    }
    if (
      route.submissionState !== 'NEVER_SUBMITTED' &&
      route.submissionState !== 'CONFIRMED_NON_SUBMISSION'
    ) {
      return { status: 'DENIED', reason: 'RECONCILIATION_REQUIRED' };
    }
    const updated = await this.updateRoute(tx, route, {
      reservationState: 'NONE',
      reservationOwnerId: null,
      reservationTokenHash: null,
      reservationExpiresAt: null,
    });
    if (route.channel === 'WHATSAPP') {
      const message = await tx.whatsAppMessage.findFirst({
        where: {
          tenantId: route.tenantId,
          customerId: route.customerId,
          routingDecisionId: route.id,
        },
        select: {
          id: true,
          submissionState: true,
          reservationState: true,
          reconciliationRequired: true,
        },
      });
      if (message) {
        const messageUpdate = await tx.whatsAppMessage.updateMany({
          where: {
            tenantId: route.tenantId,
            id: message.id,
            customerId: route.customerId,
            routingDecisionId: route.id,
            submissionState: route.submissionState,
            reservationState: route.reservationState,
            reconciliationRequired: route.reconciliationRequired,
          },
          data: { reservationState: 'NONE' },
        });
        if (messageUpdate.count !== 1) {
          throw new Error(
            'WhatsApp reservation release compare-and-set failed',
          );
        }
      }
    }
    await this.appendStateEvent(tx, route, updated, 'RESERVATION_RELEASED', {
      safeFailureCategory: safeFailureCategory ?? null,
    });
    return {
      status: 'RELEASED',
      routeId: updated.id,
      transitionVersion: updated.transitionVersion,
    };
  }

  /** Suppresses an intent only while no provider submission is in progress. */
  async suppressBeforeSubmission(
    identity: NotificationIntentIdentity,
    safeFailureCategory: string,
    expectedChannel?: PersistedNotificationChannel,
  ): Promise<SuppressIntentResult> {
    if (!validIdentity(identity) || !SAFE_CATEGORY.test(safeFailureCategory)) {
      return { status: 'DENIED', reason: 'INVALID_INPUT' };
    }

    return this.serializable(async (tx) => {
      const route = await this.lockRoute(tx, identity);
      if (!route) return { status: 'DENIED', reason: 'INTENT_NOT_FOUND' };
      if (
        route.intentDisposition !== 'OPEN' ||
        route.submissionState === 'PROVIDER_ACCEPTED'
      ) {
        return { status: 'DENIED', reason: 'TERMINAL' };
      }
      if (
        expectedChannel &&
        (route.channel !== expectedChannel || route.action !== 'route')
      ) {
        return { status: 'DENIED', reason: 'CHANNEL_MISMATCH' };
      }
      if (
        route.reconciliationRequired ||
        route.submissionState === 'IN_FLIGHT' ||
        route.submissionState === 'OUTCOME_UNKNOWN' ||
        route.submissionState === 'RESERVED_INCONCLUSIVE' ||
        route.reservationState === 'UNKNOWN' ||
        route.reservationState === 'CONFLICT'
      ) {
        return { status: 'DENIED', reason: 'RECONCILIATION_REQUIRED' };
      }
      if (
        route.submissionState !== 'NEVER_SUBMITTED' &&
        route.submissionState !== 'CONFIRMED_NON_SUBMISSION'
      ) {
        return { status: 'DENIED', reason: 'RECONCILIATION_REQUIRED' };
      }
      let message:
        | {
            id: string;
            submissionState: RouteRow['submissionState'];
            reservationState: RouteRow['reservationState'];
          }
        | undefined;
      if (route.channel === 'WHATSAPP') {
        const messages = await tx.$queryRaw<
          Array<{
            id: string;
            submissionState: RouteRow['submissionState'];
            reservationState: RouteRow['reservationState'];
          }>
        >(Prisma.sql`
          SELECT
            "id",
            "submissionState"::text AS "submissionState",
            "reservationState"::text AS "reservationState"
          FROM "WhatsAppMessage"
          WHERE "tenantId" = ${route.tenantId}
            AND "customerId" = ${route.customerId}
            AND "routingDecisionId" = ${route.id}
          FOR UPDATE
        `);
        message = messages[0];
      }
      const updated = await this.updateRoute(tx, route, {
        reservationState: 'NONE',
        intentDisposition: 'SUPPRESSED',
        reservationOwnerId: null,
        reservationTokenHash: null,
        reservationExpiresAt: null,
      });
      if (message) {
        const messageUpdate = await tx.whatsAppMessage.updateMany({
          where: {
            tenantId: route.tenantId,
            id: message.id,
            submissionState: message.submissionState,
            reservationState: message.reservationState,
          },
          data: {
            submissionState: updated.submissionState,
            reservationState: 'NONE',
            deliveryStatus: 'SUPPRESSED',
            failureCategory: safeFailureCategory,
            reconciliationRequired: false,
            reconciliationState: 'NONE',
          },
        });
        if (messageUpdate.count !== 1) {
          throw new Error('WhatsApp suppression compare-and-set failed');
        }
      }
      await this.appendStateEvent(tx, route, updated, 'SUPPRESSED', {
        safeFailureCategory,
      });
      return {
        status: 'SUPPRESSED',
        routeId: updated.id,
        transitionVersion: updated.transitionVersion,
      };
    });
  }

  private async acquireLocked(
    tx: TransactionClient,
    route: RouteRow,
    channel: PersistedNotificationChannel,
    ownerId: string,
    leaseMs: number,
  ): Promise<NotificationReservationResult> {
    if (!route.channel)
      return { status: 'DENIED', reason: 'CHANNEL_NOT_SELECTED' };
    if (route.channel !== channel) {
      return { status: 'DENIED', reason: 'CHANNEL_MISMATCH' };
    }
    if (route.intentDisposition !== 'OPEN') {
      return { status: 'DENIED', reason: 'TERMINAL' };
    }
    if (route.submissionState === 'PROVIDER_ACCEPTED') {
      return { status: 'DENIED', reason: 'TERMINAL' };
    }
    if (route.reconciliationRequired) {
      return { status: 'DENIED', reason: 'RECONCILIATION_REQUIRED' };
    }
    if (
      route.submissionState === 'RESERVED_INCONCLUSIVE' ||
      route.submissionState === 'OUTCOME_UNKNOWN' ||
      route.reservationState === 'UNKNOWN' ||
      route.reservationState === 'CONFLICT'
    ) {
      return this.persistReconciliation(tx, route);
    }

    if (channel === 'WHATSAPP') {
      const gates = await tx.$queryRaw<
        Array<{ integrationEnabled: boolean; controlEnabled: boolean }>
      >(Prisma.sql`
        SELECT
          integration."enabled" AS "integrationEnabled",
          control."enabled" AS "controlEnabled"
        FROM "WhatsAppMessage" AS message
        JOIN "WhatsAppTenantIntegration" AS integration
          ON integration."tenantId" = message."tenantId"
          AND integration."id" = message."integrationId"
        JOIN "WhatsAppDispatchControl" AS control
          ON control."tenantId" = integration."tenantId"
          AND control."integrationId" = integration."id"
        WHERE message."tenantId" = ${route.tenantId}
          AND message."customerId" = ${route.customerId}
          AND message."routingDecisionId" = ${route.id}
        FOR UPDATE OF integration, control
      `);
      if (gates.length !== 1 || gates[0]?.integrationEnabled !== true) {
        return { status: 'DENIED', reason: 'WHATSAPP_INTEGRATION_NOT_READY' };
      }
      if (gates[0].controlEnabled !== true) {
        return { status: 'DENIED', reason: 'WHATSAPP_DISPATCH_DISABLED' };
      }
    }

    const now = await this.databaseNow(tx);
    if (route.reservationState === 'ACTIVE') {
      if (
        !route.reservationOwnerId ||
        !route.reservationTokenHash ||
        !route.reservationExpiresAt
      ) {
        const uncertain = await this.updateRoute(tx, route, {
          submissionState:
            route.submissionState === 'IN_FLIGHT'
              ? 'OUTCOME_UNKNOWN'
              : 'RESERVED_INCONCLUSIVE',
          reservationState: 'UNKNOWN',
          reservationOwnerId: null,
          reservationTokenHash: null,
          reservationExpiresAt: null,
          reconciliationRequired: true,
        });
        await this.appendStateEvent(
          tx,
          route,
          uncertain,
          'RECONCILIATION_REQUIRED',
        );
        await this.persistWhatsAppUnknownInTransaction(
          tx,
          route,
          now,
          'whatsapp.reservation_state_invalid',
        );
        return { status: 'DENIED', reason: 'RECONCILIATION_REQUIRED' };
      }
      if (route.reservationExpiresAt > now) {
        return { status: 'DENIED', reason: 'ALREADY_RESERVED' };
      }
      if (
        route.submissionState !== 'NEVER_SUBMITTED' &&
        route.submissionState !== 'CONFIRMED_NON_SUBMISSION'
      ) {
        const uncertain = await this.updateRoute(tx, route, {
          submissionState:
            route.submissionState === 'IN_FLIGHT'
              ? 'OUTCOME_UNKNOWN'
              : 'RESERVED_INCONCLUSIVE',
          reservationState: 'UNKNOWN',
          reservationOwnerId: null,
          reservationTokenHash: null,
          reservationExpiresAt: null,
          reconciliationRequired: true,
        });
        await this.appendStateEvent(
          tx,
          route,
          uncertain,
          route.submissionState === 'IN_FLIGHT'
            ? 'OUTCOME_UNKNOWN'
            : 'RECONCILIATION_REQUIRED',
        );
        await this.persistWhatsAppUnknownInTransaction(
          tx,
          route,
          now,
          'whatsapp.worker_reservation_expired',
        );
        return { status: 'DENIED', reason: 'RECONCILIATION_REQUIRED' };
      }
      return this.writeReservation(
        tx,
        route,
        ownerId,
        leaseMs,
        'RESERVATION_REASSIGNED',
      );
    }

    if (route.reservationState !== 'NONE') {
      return { status: 'DENIED', reason: 'RECONCILIATION_REQUIRED' };
    }
    if (
      route.submissionState !== 'NEVER_SUBMITTED' &&
      route.submissionState !== 'CONFIRMED_NON_SUBMISSION'
    ) {
      return { status: 'DENIED', reason: 'RECONCILIATION_REQUIRED' };
    }
    return this.writeReservation(
      tx,
      route,
      ownerId,
      leaseMs,
      'RESERVATION_ACQUIRED',
    );
  }

  private async persistWhatsAppUnknownInTransaction(
    tx: TransactionClient,
    route: RouteRow,
    now: Date,
    safeFailureCategory: string,
  ): Promise<void> {
    if (route.channel !== 'WHATSAPP') return;
    const messages = await tx.$queryRaw<
      Array<{ id: string; outboxEventId: string | null }>
    >(Prisma.sql`
      SELECT "id", "outboxEventId"
      FROM "WhatsAppMessage"
      WHERE "tenantId" = ${route.tenantId}
        AND "customerId" = ${route.customerId}
        AND "routingDecisionId" = ${route.id}
        AND "submissionState" = 'IN_FLIGHT'
        AND "reservationState" = 'ACTIVE'
      FOR UPDATE
    `);
    const message = messages[0];
    if (!message) return;

    const starts = await tx.$queryRaw<Array<{ occurredAt: Date }>>(
      Prisma.sql`
        SELECT "occurredAt"
        FROM "NotificationSubmissionStateEvent"
        WHERE "tenantId" = ${route.tenantId}
          AND "routingDecisionId" = ${route.id}
          AND "transition" = 'SUBMISSION_STARTED'
          AND "reservationFence" = ${route.reservationFence}
        ORDER BY "transitionVersion" DESC
        LIMIT 1
      `,
    );
    const previousAttempt = await tx.whatsAppSubmissionAttempt.aggregate({
      where: { tenantId: route.tenantId, messageId: message.id },
      _max: { attemptNumber: true },
    });
    const messageUpdate = await tx.whatsAppMessage.updateMany({
      where: {
        tenantId: route.tenantId,
        id: message.id,
        submissionState: 'IN_FLIGHT',
        reservationState: 'ACTIVE',
      },
      data: {
        submissionState: 'OUTCOME_UNKNOWN',
        reservationState: 'UNKNOWN',
        deliveryStatus: 'QUEUED',
        failedAt: null,
        failureCategory: safeFailureCategory,
        reconciliationRequired: true,
        reconciliationState: 'REQUIRED',
      },
    });
    if (messageUpdate.count !== 1) return;

    await tx.whatsAppSubmissionAttempt.create({
      data: {
        tenantId: route.tenantId,
        messageId: message.id,
        state: 'OUTCOME_UNKNOWN',
        attemptNumber: (previousAttempt._max.attemptNumber ?? 0) + 1,
        attemptedAt: starts[0]?.occurredAt ?? now,
        completedAt: now,
        safeFailureCategory,
      },
    });
    if (message.outboxEventId) {
      const outboxUpdate = await tx.outboxEvent.updateMany({
        where: {
          tenantId: route.tenantId,
          id: message.outboxEventId,
          eventType: 'whatsapp.send',
          processedAt: null,
          deadLetteredAt: null,
          status: { in: ['PENDING', 'QUEUED', 'PUBLISHED'] },
        },
        data: {
          status: 'COMPLETED',
          processedAt: now,
          nextAttemptAt: null,
          failureCategory: 'whatsapp-reconciliation-required',
        },
      });
      if (outboxUpdate.count !== 1) {
        throw new Error('WhatsApp recovery outbox compare-and-set failed');
      }
    }
  }

  private async persistReconciliation(
    tx: TransactionClient,
    route: RouteRow,
  ): Promise<NotificationReservationDenied> {
    if (route.reconciliationRequired) {
      if (
        route.channel === 'WHATSAPP' &&
        route.submissionState === 'IN_FLIGHT'
      ) {
        await this.persistWhatsAppUnknownInTransaction(
          tx,
          route,
          await this.databaseNow(tx),
          'whatsapp.reconciliation_required',
        );
      }
      return { status: 'DENIED', reason: 'RECONCILIATION_REQUIRED' };
    }
    const submissionState =
      route.submissionState === 'IN_FLIGHT'
        ? 'OUTCOME_UNKNOWN'
        : route.submissionState === 'NEVER_SUBMITTED' ||
            route.submissionState === 'CONFIRMED_NON_SUBMISSION'
          ? 'RESERVED_INCONCLUSIVE'
          : route.submissionState;
    const updated = await this.updateRoute(tx, route, {
      submissionState,
      reservationState: 'UNKNOWN',
      reservationOwnerId: null,
      reservationTokenHash: null,
      reservationExpiresAt: null,
      reconciliationRequired: true,
    });
    await this.appendStateEvent(tx, route, updated, 'RECONCILIATION_REQUIRED');
    if (route.channel === 'WHATSAPP') {
      await this.persistWhatsAppUnknownInTransaction(
        tx,
        route,
        await this.databaseNow(tx),
        'whatsapp.reconciliation_required',
      );
    }
    return { status: 'DENIED', reason: 'RECONCILIATION_REQUIRED' };
  }

  private async writeReservation(
    tx: TransactionClient,
    route: RouteRow,
    ownerId: string,
    leaseMs: number,
    transition: 'RESERVATION_ACQUIRED' | 'RESERVATION_REASSIGNED',
  ): Promise<NotificationReservationResult> {
    const token = randomBytes(32).toString('base64url');
    const tokenHash = hashToken(token);
    const updated = await this.updateRoute(
      tx,
      route,
      {
        reservationState: 'ACTIVE',
        reservationOwnerId: ownerId,
        reservationTokenHash: tokenHash,
        reservationFence: route.reservationFence + 1,
        reservationExpiresAt: null,
      },
      true,
      leaseMs,
    );
    if (updated.channel === 'WHATSAPP') {
      await tx.whatsAppMessage.updateMany({
        where: {
          tenantId: updated.tenantId,
          customerId: updated.customerId,
          routingDecisionId: updated.id,
          reservationState: { not: 'UNKNOWN' },
        },
        data: { reservationState: 'ACTIVE' },
      });
    }
    await this.appendStateEvent(tx, route, updated, transition);
    if (!updated.reservationExpiresAt) {
      throw new Error('Reservation update did not return a lease expiry');
    }
    return {
      status: 'RESERVED',
      routeId: updated.id,
      channel: updated.channel as PersistedNotificationChannel,
      ownerId,
      token,
      fence: updated.reservationFence,
      expiresAt: updated.reservationExpiresAt,
    };
  }

  private async lockCustomerRecipient(
    tx: TransactionClient,
    identity: NotificationIntentIdentity,
  ): Promise<CustomerRecipientBinding | undefined> {
    const rows = await tx.$queryRaw<CustomerRecipientBinding[]>(Prisma.sql`
      SELECT "phoneE164", "status"::text AS "status"
      FROM "Customer"
      WHERE "tenantId" = ${identity.tenantId}
        AND "id" = ${identity.customerId}
      FOR UPDATE
    `);
    return rows[0];
  }

  private async lockRoute(
    tx: TransactionClient,
    identity: NotificationIntentIdentity,
  ): Promise<RouteRow | undefined> {
    const rows = await tx.$queryRaw<RouteRow[]>(Prisma.sql`
      SELECT
        "id", "tenantId", "customerId", "notificationType", "occurrenceId",
        "purpose", "channel", "decision", "action", "reason",
        "preferenceEvidenceId", "consentEvidenceId", "fallbackEvidenceId",
        "submissionState", "reservationState", "intentDisposition",
        "reservationOwnerId", "reservationTokenHash", "reservationFence",
        "reservationExpiresAt", "transitionVersion", "reconciliationRequired"
      FROM "NotificationRoutingDecision"
      WHERE "tenantId" = ${identity.tenantId}
        AND "customerId" = ${identity.customerId}
        AND "notificationType" = ${identity.notificationType}::"NotificationType"
        AND "occurrenceId" = ${identity.occurrenceId}
        AND "purpose" = 'TRANSACTIONAL_NOTIFICATIONS'::"NotificationPurpose"
      FOR UPDATE
    `);
    return rows[0];
  }

  private async updateRoute(
    tx: TransactionClient,
    previous: RouteRow,
    patch: RoutePatch,
    useDatabaseLease = false,
    leaseMs?: number,
  ): Promise<RouteRow> {
    const next = { ...previous, ...patch };
    const expirySql = useDatabaseLease
      ? Prisma.sql`((clock_timestamp() + (${leaseMs ?? 0} * interval '1 millisecond')) AT TIME ZONE 'UTC')::timestamp(3)`
      : next.reservationExpiresAt
        ? Prisma.sql`(${next.reservationExpiresAt}::timestamptz AT TIME ZONE 'UTC')::timestamp(3)`
        : Prisma.sql`NULL::timestamp(3)`;
    const rows = await tx.$queryRaw<RouteRow[]>(Prisma.sql`
      UPDATE "NotificationRoutingDecision"
      SET
        "channel" = ${next.channel}::"NotificationChannel",
        "decision" = ${next.decision},
        "action" = ${next.action},
        "reason" = ${next.reason},
        "preferenceEvidenceId" = ${next.preferenceEvidenceId},
        "consentEvidenceId" = ${next.consentEvidenceId},
        "fallbackEvidenceId" = ${next.fallbackEvidenceId},
        "submissionState" = ${next.submissionState}::"NotificationSubmissionState",
        "reservationState" = ${next.reservationState}::"ReservationState",
        "intentDisposition" = ${next.intentDisposition}::"NotificationIntentDisposition",
        "reservationOwnerId" = ${next.reservationOwnerId},
        "reservationTokenHash" = ${next.reservationTokenHash},
        "reservationFence" = ${next.reservationFence},
        "reservationExpiresAt" = ${expirySql},
        "reconciliationRequired" = ${next.reconciliationRequired},
        "transitionVersion" = "transitionVersion" + 1
      WHERE "id" = ${previous.id}
        AND "tenantId" = ${previous.tenantId}
        AND "customerId" = ${previous.customerId}
        AND "notificationType" = ${previous.notificationType}::"NotificationType"
        AND "occurrenceId" = ${previous.occurrenceId}
        AND "transitionVersion" = ${previous.transitionVersion}
      RETURNING
        "id", "tenantId", "customerId", "notificationType", "occurrenceId",
        "purpose", "channel", "decision", "action", "reason",
        "preferenceEvidenceId", "consentEvidenceId", "fallbackEvidenceId",
        "submissionState", "reservationState", "intentDisposition",
        "reservationOwnerId", "reservationTokenHash", "reservationFence",
        "reservationExpiresAt", "transitionVersion", "reconciliationRequired"
    `);
    if (rows.length !== 1) {
      throw new Error('Notification reservation state compare-and-set failed');
    }
    return rows[0];
  }

  private async appendStateEvent(
    tx: TransactionClient,
    previous: RouteRow,
    next: RouteRow,
    transition:
      | 'RESERVATION_ACQUIRED'
      | 'RESERVATION_REASSIGNED'
      | 'RESERVATION_RELEASED'
      | 'SUBMISSION_STARTED'
      | 'CONFIRMED_NON_SUBMISSION'
      | 'PROVIDER_ACCEPTED'
      | 'OUTCOME_UNKNOWN'
      | 'RECONCILIATION_REQUIRED'
      | 'SUPPRESSED'
      | 'FALLBACK_ROUTE_SELECTED',
    details: {
      providerMessageId?: string | null;
      nonSubmissionProof?:
        'LOCAL_PRE_SEND' | 'DOCUMENTED_PROVIDER_REJECTION' | null;
      proofReference?: string | null;
      safeFailureCategory?: string | null;
    } = {},
  ): Promise<void> {
    if (!next.channel) {
      throw new Error('Cannot persist a submission event without a channel');
    }
    await tx.$executeRaw(Prisma.sql`
      INSERT INTO "NotificationSubmissionStateEvent" (
        "id", "tenantId", "customerId", "notificationType", "purpose",
        "routingDecisionId", "transitionVersion", "channel", "transition",
        "fromSubmissionState", "toSubmissionState", "fromReservationState",
        "toReservationState", "intentDisposition", "reservationFence",
        "reservationOwnerId", "preferenceEvidenceId", "consentEvidenceId",
        "fallbackEvidenceId", "providerMessageId", "nonSubmissionProof",
        "proofReference", "safeFailureCategory"
      ) VALUES (
        ${randomUUID()}, ${next.tenantId}, ${next.customerId},
        ${next.notificationType}::"NotificationType", ${next.purpose}::"NotificationPurpose",
        ${next.id}, ${next.transitionVersion}, ${next.channel}::"NotificationChannel",
        ${transition}::"NotificationSubmissionTransition",
        ${previous.submissionState}::"NotificationSubmissionState",
        ${next.submissionState}::"NotificationSubmissionState",
        ${previous.reservationState}::"ReservationState",
        ${next.reservationState}::"ReservationState",
        ${next.intentDisposition}::"NotificationIntentDisposition",
        ${next.reservationFence}, ${next.reservationOwnerId},
        ${next.preferenceEvidenceId}, ${next.consentEvidenceId}, ${next.fallbackEvidenceId},
        ${details.providerMessageId ?? null},
        ${details.nonSubmissionProof ?? null}::"NotificationNonSubmissionProof",
        ${details.proofReference ?? null}, ${details.safeFailureCategory ?? null}
      )
    `);
  }

  private async lockCurrentPreference(
    tx: TransactionClient,
    identity: NotificationIntentIdentity,
  ): Promise<CurrentPreference | undefined> {
    const rows = await tx.$queryRaw<CurrentPreference[]>(Prisma.sql`
      SELECT
        preference."id",
        preference."channel"::text AS "channel",
        preference."currentEventId",
        event."channel"::text AS "eventChannel",
        event."preferenceId" AS "eventPreferenceId"
      FROM "CustomerNotificationPreference" AS preference
      LEFT JOIN "CustomerNotificationPreferenceEvent" AS event
        ON event."tenantId" = preference."tenantId"
       AND event."customerId" = preference."customerId"
       AND event."id" = preference."currentEventId"
      WHERE preference."tenantId" = ${identity.tenantId}
        AND preference."customerId" = ${identity.customerId}
      FOR UPDATE OF preference
    `);
    return rows[0];
  }

  private async lockCurrentConsent(
    tx: TransactionClient,
    identity: NotificationIntentIdentity,
    route: RouteRow,
  ): Promise<CurrentConsent | undefined> {
    if (!route.consentEvidenceId) return undefined;
    const rows = await tx.$queryRaw<CurrentConsent[]>(Prisma.sql`
      SELECT
        state."status"::text AS "status",
        state."authorized",
        state."notificationTypes",
        state."noticeVersion",
        state."validFrom",
        state."validUntil",
        state."captureMethod"::text AS "captureMethod",
        state."directCustomerEvidence",
        state."currentEventId",
        event."action"::text AS "eventAction",
        event."authorized" AS "eventAuthorized",
        event."notificationTypes" AS "eventTypes",
        event."noticeVersion" AS "eventNoticeVersion",
        event."validFrom" AS "eventValidFrom",
        event."validUntil" AS "eventValidUntil",
        event."captureMethod"::text AS "eventCaptureMethod",
        event."directCustomerEvidence" AS "eventDirectCustomerEvidence"
      FROM "WhatsAppConsentState" AS state
      JOIN "WhatsAppConsentEvent" AS event
        ON event."tenantId" = state."tenantId"
       AND event."customerId" = state."customerId"
       AND event."purpose" = state."purpose"
       AND event."id" = state."currentEventId"
      WHERE state."tenantId" = ${identity.tenantId}
        AND state."customerId" = ${identity.customerId}
        AND state."purpose" = ${route.purpose}::"NotificationPurpose"
        AND state."currentEventId" = ${route.consentEvidenceId}
      FOR UPDATE OF state
    `);
    return rows[0];
  }

  private async lockCurrentFallback(
    tx: TransactionClient,
    identity: NotificationIntentIdentity,
  ): Promise<CurrentFallback | undefined> {
    const rows = await tx.$queryRaw<CurrentFallback[]>(Prisma.sql`
      SELECT
        fallback_auth."currentEventId",
        fallback_auth."authorized",
        fallback_auth."validFrom",
        fallback_auth."validUntil",
        fallback_auth."captureMethod"::text AS "captureMethod",
        fallback_auth."directCustomerEvidence",
        event."authorized" AS "eventAuthorized",
        event."validFrom" AS "eventValidFrom",
        event."validUntil" AS "eventValidUntil",
        event."captureMethod"::text AS "eventCaptureMethod",
        event."directCustomerEvidence" AS "eventDirectCustomerEvidence",
        event."channel"::text AS "eventChannel"
      FROM "SmsFallbackAuthorization" AS fallback_auth
      JOIN "SmsFallbackAuthorizationEvent" AS event
        ON event."tenantId" = fallback_auth."tenantId"
       AND event."customerId" = fallback_auth."customerId"
       AND event."notificationType" = fallback_auth."notificationType"
       AND event."purpose" = fallback_auth."purpose"
       AND event."id" = fallback_auth."currentEventId"
      WHERE fallback_auth."tenantId" = ${identity.tenantId}
        AND fallback_auth."customerId" = ${identity.customerId}
        AND fallback_auth."notificationType" = ${identity.notificationType}::"NotificationType"
        AND fallback_auth."purpose" = 'TRANSACTIONAL_NOTIFICATIONS'::"NotificationPurpose"
      FOR UPDATE OF fallback_auth
    `);
    return rows[0];
  }

  private async hasPriorWhatsAppRoute(
    tx: TransactionClient,
    route: RouteRow,
  ): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ exists: boolean }>>(Prisma.sql`
      SELECT EXISTS (
        SELECT 1
        FROM "NotificationRouteRevision"
        WHERE "tenantId" = ${route.tenantId}
          AND "customerId" = ${route.customerId}
          AND "notificationType" = ${route.notificationType}::"NotificationType"
          AND "decisionId" = ${route.id}
          AND "channel" = 'WHATSAPP'::"NotificationChannel"
      ) AS "exists"
    `);
    return rows[0]?.exists === true;
  }

  private async ensureCurrentRouteRevision(
    tx: TransactionClient,
    route: RouteRow,
  ): Promise<void> {
    const rows = await tx.$queryRaw<
      Array<{
        channel: PersistedNotificationChannel | null;
        decision: string;
        action: string;
        reason: string;
        preferenceEvidenceId: string | null;
        consentEvidenceId: string | null;
        fallbackEvidenceId: string | null;
      }>
    >(Prisma.sql`
      SELECT
        "channel"::text AS "channel", "decision", "action", "reason",
        "preferenceEvidenceId", "consentEvidenceId", "fallbackEvidenceId"
      FROM "NotificationRouteRevision"
      WHERE "tenantId" = ${route.tenantId}
        AND "decisionId" = ${route.id}
      ORDER BY "revision" DESC
      LIMIT 1
    `);
    const current = rows[0];
    if (
      !current ||
      current.channel !== route.channel ||
      current.decision !== route.decision ||
      current.action !== route.action ||
      current.reason !== route.reason ||
      current.preferenceEvidenceId !== route.preferenceEvidenceId ||
      current.consentEvidenceId !== route.consentEvidenceId ||
      current.fallbackEvidenceId !== route.fallbackEvidenceId
    ) {
      await this.createRouteRevision(tx, route);
    }
  }

  private async createRouteRevision(
    tx: TransactionClient,
    route: RouteRow,
  ): Promise<void> {
    const rows = await tx.$queryRaw<Array<{ revision: number }>>(Prisma.sql`
      SELECT COALESCE(MAX("revision"), 0)::integer AS "revision"
      FROM "NotificationRouteRevision"
      WHERE "tenantId" = ${route.tenantId}
        AND "decisionId" = ${route.id}
    `);
    const revision = (rows[0]?.revision ?? 0) + 1;
    await tx.$executeRaw(Prisma.sql`
      INSERT INTO "NotificationRouteRevision" (
        "id", "tenantId", "customerId", "notificationType", "purpose",
        "decisionId", "revision", "channel", "decision", "action", "reason",
        "preferenceEvidenceId", "consentEvidenceId", "fallbackEvidenceId"
      ) VALUES (
        ${randomUUID()}, ${route.tenantId}, ${route.customerId},
        ${route.notificationType}::"NotificationType", ${route.purpose}::"NotificationPurpose",
        ${route.id}, ${revision}, ${route.channel}::"NotificationChannel",
        ${route.decision}, ${route.action}, ${route.reason},
        ${route.preferenceEvidenceId}, ${route.consentEvidenceId}, ${route.fallbackEvidenceId}
      )
    `);
  }

  private async databaseNow(tx: TransactionClient): Promise<Date> {
    const rows = await tx.$queryRaw<Array<{ now: Date }>>`
      SELECT clock_timestamp() AS "now"
    `;
    if (!rows[0]?.now) throw new Error('Database clock unavailable');
    return rows[0].now;
  }

  private ownsReservation(
    route: RouteRow,
    ownerId: string,
    token: string,
    fence: number,
  ): boolean {
    if (
      route.reservationState !== 'ACTIVE' ||
      route.reservationOwnerId !== ownerId ||
      route.reservationFence !== fence ||
      !route.reservationTokenHash
    ) {
      return false;
    }
    return equalHash(route.reservationTokenHash, hashToken(token));
  }

  private async serializable<T>(
    work: (tx: TransactionClient) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await this.prisma.$transaction(work, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: 5_000,
          timeout: 5_000,
        });
      } catch (error) {
        if (!isSerializationConflict(error) || attempt === 2) throw error;
        await new Promise((resolve) => setTimeout(resolve, 5 * (attempt + 1)));
      }
    }
    throw new Error('Serializable notification transaction exhausted retries');
  }
}

function validIdentity(identity: NotificationIntentIdentity): boolean {
  return (
    validText(identity.tenantId, 128) &&
    validText(identity.customerId, 128) &&
    validText(identity.occurrenceId, 256) &&
    CURRENT_NOTIFICATION_TYPES.includes(identity.notificationType)
  );
}

function validOwner(ownerId: string): boolean {
  return typeof ownerId === 'string' && SAFE_OWNER_ID.test(ownerId);
}

function validText(value: string, maxLength: number): boolean {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maxLength &&
    value.trim() === value
  );
}

function validLease(leaseMs: number): boolean {
  return (
    Number.isInteger(leaseMs) &&
    leaseMs >= MIN_LEASE_MS &&
    leaseMs <= MAX_LEASE_MS
  );
}

function validToken(token: string): boolean {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{40,64}$/.test(token);
}

function validFence(fence: number): boolean {
  return Number.isSafeInteger(fence) && fence >= 1;
}

function isE164PhoneNumber(value: string): boolean {
  return /^\+[1-9][0-9]{1,14}$/.test(value);
}

function getTrustedWhatsAppSubmissionTemplateContract(
  notificationType: NotificationType,
): WhatsAppSubmissionTemplateContract | undefined {
  const statusMaxAgeMs = Number(
    process.env.WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS,
  );
  if (
    !Number.isSafeInteger(statusMaxAgeMs) ||
    statusMaxAgeMs < 1_000 ||
    statusMaxAgeMs > 86_400_000
  ) {
    return undefined;
  }
  const template = getWhatsAppTemplateContract(notificationType);
  return {
    version: template.version,
    parameterFormat: template.parameterFormat,
    expectedParameters: template.expectedParameters,
    approvedContentHash: getWhatsAppTemplateContentHash(notificationType),
    statusMaxAgeMs,
  };
}

function sameOrderedStringArray(
  value: unknown,
  expected: readonly string[],
): boolean {
  return (
    Array.isArray(value) &&
    value.length === expected.length &&
    value.every((item, index) => item === expected[index])
  );
}

function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function equalHash(left: string, right: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(left) || !/^[a-f0-9]{64}$/i.test(right)) {
    return false;
  }
  return timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
}

export function isValidCustomerAuthorizationAttribution(
  method: string,
  directCustomerEvidence: boolean,
): boolean {
  return (
    directCustomerEvidence &&
    (method === 'CUSTOMER_DIRECT' || method === 'STAFF_ASSISTED')
  );
}

function validConsentSnapshot(
  consent: CurrentConsent,
  route: RouteRow,
  now: Date,
): boolean {
  const validInterval = (from: Date, until: Date | null) =>
    from <= now && (until === null || until > now);
  return (
    consent.currentEventId === route.consentEvidenceId &&
    consent.status === 'ACTIVE' &&
    consent.authorized &&
    consent.eventAction === 'GRANT' &&
    consent.eventAuthorized &&
    CURRENT_NOTIFICATION_TYPES.every((type) =>
      consent.notificationTypes.includes(type),
    ) &&
    CURRENT_NOTIFICATION_TYPES.every((type) =>
      consent.eventTypes.includes(type),
    ) &&
    Number.isInteger(consent.noticeVersion) &&
    consent.noticeVersion > 0 &&
    consent.eventNoticeVersion === consent.noticeVersion &&
    validInterval(consent.validFrom, consent.validUntil) &&
    validInterval(consent.eventValidFrom, consent.eventValidUntil) &&
    isValidCustomerAuthorizationAttribution(
      consent.captureMethod,
      consent.directCustomerEvidence,
    ) &&
    isValidCustomerAuthorizationAttribution(
      consent.eventCaptureMethod,
      consent.eventDirectCustomerEvidence,
    ) &&
    route.purpose === 'TRANSACTIONAL_NOTIFICATIONS'
  );
}

function validFallbackSnapshot(fallback: CurrentFallback, now: Date): boolean {
  const validInterval = (from: Date, until: Date | null) =>
    from <= now && (until === null || until > now);
  return (
    fallback.authorized &&
    fallback.eventAuthorized &&
    fallback.eventChannel === 'SMS' &&
    validInterval(fallback.validFrom, fallback.validUntil) &&
    validInterval(fallback.eventValidFrom, fallback.eventValidUntil) &&
    isValidCustomerAuthorizationAttribution(
      fallback.captureMethod,
      fallback.directCustomerEvidence,
    ) &&
    isValidCustomerAuthorizationAttribution(
      fallback.eventCaptureMethod,
      fallback.eventDirectCustomerEvidence,
    )
  );
}

function isSerializationConflict(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as {
    code?: unknown;
    meta?: { code?: unknown };
    message?: unknown;
  };
  return (
    candidate.code === 'P2034' ||
    candidate.code === '40001' ||
    candidate.code === '40P01' ||
    candidate.meta?.code === '40001' ||
    candidate.meta?.code === '40P01' ||
    (typeof candidate.message === 'string' &&
      /serialization failure|deadlock detected/i.test(candidate.message))
  );
}

function validOutcome(outcome: NotificationSubmissionOutcome): boolean {
  if (!outcome || typeof outcome !== 'object') return false;
  if (outcome.kind === 'provider-accepted') {
    return SAFE_PROVIDER_ID.test(outcome.providerMessageId);
  }
  if (outcome.kind === 'confirmed-non-submission') {
    return (
      (outcome.proof === 'LOCAL_PRE_SEND' ||
        outcome.proof === 'DOCUMENTED_PROVIDER_REJECTION') &&
      SAFE_REFERENCE.test(outcome.proofReference) &&
      SAFE_CATEGORY.test(outcome.safeFailureCategory)
    );
  }
  return (
    outcome.kind === 'outcome-unknown' &&
    SAFE_CATEGORY.test(outcome.safeFailureCategory)
  );
}
