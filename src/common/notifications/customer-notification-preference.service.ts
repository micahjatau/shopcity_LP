import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuthContext } from '../auth/session.types';
import { PrismaService } from '../../database/prisma.service';

export const CUSTOMER_AUTHORIZATION_EVIDENCE_VERIFIER =
  'CUSTOMER_AUTHORIZATION_EVIDENCE_VERIFIER';
export const CURRENT_NOTIFICATION_NOTICE_VERSION = 1;

export type CustomerEvidenceAction =
  | 'SELECT_SMS'
  | 'SELECT_EMAIL'
  | 'SELECT_WHATSAPP'
  | 'GRANT_WHATSAPP'
  | 'DECLINE_NOTIFICATIONS'
  | 'WITHDRAW_WHATSAPP'
  | 'GRANT_SMS_FALLBACK'
  | 'WITHDRAW_SMS_FALLBACK'
  | 'REENROLL_WHATSAPP';
export type CustomerEvidenceDecision = 'AFFIRM' | 'REFUSE';
export type CustomerNotificationChoice =
  'SMS' | 'WHATSAPP' | 'EMAIL' | 'NONE' | 'NOT_SELECTED';
export type SystemSupersessionReason =
  'RECIPIENT_BINDING_INVALIDATED' | 'POLICY_VERSION_RETIRED';

export interface CustomerAuthorizationEvidenceRequest {
  action: CustomerEvidenceAction;
  decision: CustomerEvidenceDecision;
  reference: string;
  tenantId: string;
  customerId: string;
  purpose: 'TRANSACTIONAL_NOTIFICATIONS';
  recipientPhoneE164: string;
  notificationType?: string;
}

/** Verified evidence is an opaque reference to an immutable evidence bundle. */
export interface VerifiedCustomerAuthorizationEvidence {
  reference: string;
  action: CustomerEvidenceAction;
  decision: CustomerEvidenceDecision;
  tenantId: string;
  customerId: string;
  purpose: 'TRANSACTIONAL_NOTIFICATIONS';
  notificationType?: string;
  captureMethod: 'CUSTOMER_DIRECT' | 'STAFF_ASSISTED' | 'SYSTEM';
  directCustomerEvidence: boolean;
  evidenceMode?: 'SYNTHETIC_PREVIEW';
  noticeVersion: number;
  recipientPhoneE164?: string;
  recipientBindingReference?: string;
  eligibilityStatus?: 'ELIGIBLE' | 'INELIGIBLE' | 'UNKNOWN';
  eligibilityEvidenceReference?: string;
  eligibilityCheckedAt?: Date;
  eligibilityValidUntil?: Date;
}

export interface CustomerAuthorizationEvidenceVerifier {
  verify(
    request: CustomerAuthorizationEvidenceRequest,
  ): Promise<VerifiedCustomerAuthorizationEvidence | null>;
  isSyntheticPreviewEnabledForTenant?(tenantId: string): boolean;
}

@Injectable()
export class RejectUnconfiguredCustomerAuthorizationEvidenceVerifier implements CustomerAuthorizationEvidenceVerifier {
  verify(): Promise<null> {
    // Live capture is intentionally unavailable until the evidence process is approved.
    return Promise.resolve(null);
  }
}

export function assertStaffNotificationActor(
  context: AuthContext,
  now = new Date(),
): { tenantId: string; actorId: string } {
  const user = context?.user;
  const session = context?.session;
  if (
    !user ||
    !session ||
    !user.id ||
    !user.tenantId ||
    session.userId !== user.id ||
    user.status !== 'ACTIVE' ||
    !['CASHIER', 'SUPERVISOR', 'ADMIN'].includes(user.role) ||
    session.status !== 'ACTIVE' ||
    session.expiresAt.getTime() <= now.getTime() ||
    (session.purpose !== undefined && session.purpose !== 'USER') ||
    user.tenant?.id !== user.tenantId ||
    user.tenant.status !== 'ACTIVE' ||
    (user.branchId &&
      (!user.branch ||
        user.branch.id !== user.branchId ||
        user.branch.status !== 'ACTIVE'))
  ) {
    throw new ForbiddenException('Active same-tenant staff session required');
  }
  return { tenantId: user.tenantId, actorId: user.id };
}

export interface InitialNotificationRegistration {
  choice: CustomerNotificationChoice;
  /** Evidence for the explicit primary-channel choice (or refusal). */
  preferenceEvidenceReference: string;
  /** Separate affirmative evidence for WhatsApp consent when choice is WHATSAPP. */
  whatsappConsentEvidenceReference?: string;
  /** Optional, per-notification-type authorization; never inferred from WhatsApp consent. */
  smsFallbackEvidence?: Record<string, string>;
}

export interface WhatsAppAuthorizationEvidenceReferences {
  preferenceEvidenceReference: string;
  consentEvidenceReference: string;
}

export interface PreferenceOperationResult {
  status: 'APPLIED' | 'ALREADY_APPLIED';
  preferenceChannel: 'SMS' | 'WHATSAPP' | 'EMAIL' | 'NONE' | null;
  consentStatus: 'ABSENT' | 'ACTIVE' | 'WITHDRAWN' | 'SUPERSEDED';
  consentEventId?: string;
  reconciliationRequiredCount: number;
}

interface LockedCustomer {
  id: string;
  phoneE164: string;
  status: string;
}
interface ConsentProjection {
  id: string;
  status: 'ACTIVE' | 'WITHDRAWN' | 'SUPERSEDED';
  authorized: boolean;
  notificationTypes: string[];
  noticeVersion: number;
  currentEventId: string;
  evidenceReference: string | null;
}
interface PreferenceProjection {
  id: string;
  channel: 'SMS' | 'WHATSAPP' | 'EMAIL' | 'NONE' | null;
  currentEventId: string | null;
  source: string | null;
}
interface FallbackProjection {
  id: string;
  notificationType: string;
  currentEventId: string | null;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PREFERENCE_PURPOSE = 'TRANSACTIONAL_NOTIFICATIONS';
const SYNTHETIC_PREFERENCE_SOURCE_PREFIX = 'SYNTHETIC_PREVIEW:';
const SMS_CHANNEL = 'SMS';
const DEFAULT_WA_TYPES = [
  'earn-confirmed',
  'redemption-confirmed',
  'transaction-reversed',
  'balance-adjusted',
  'card-replaced',
  'credit-expiry-reminder-v1',
];

@Injectable()
export class CustomerNotificationPreferenceService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CUSTOMER_AUTHORIZATION_EVIDENCE_VERIFIER)
    private readonly evidenceVerifier: CustomerAuthorizationEvidenceVerifier,
  ) {}

  async registerInitialNotificationPreferences(
    context: AuthContext,
    customerId: string,
    input: InitialNotificationRegistration,
  ): Promise<PreferenceOperationResult> {
    return this.serializable((tx) =>
      this.registerInitialNotificationPreferencesInTransaction(
        tx,
        context,
        customerId,
        input,
      ),
    );
  }

  /** Caller-owned transaction hook for a future existing-customer registration flow. */
  async registerInitialNotificationPreferencesInTransaction(
    tx: Prisma.TransactionClient,
    context: AuthContext,
    customerId: string,
    input: InitialNotificationRegistration,
  ): Promise<PreferenceOperationResult> {
    const actor = assertStaffNotificationActor(context);
    const customer = await this.lockCustomer(tx, actor.tenantId, customerId);
    const source = 'P4_INITIAL_NOTIFICATION_REGISTRATION';
    const marker = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "CustomerNotificationPreferenceEvent"
      WHERE "tenantId" = ${actor.tenantId} AND "customerId" = ${customerId}
        AND "source" IN (
          ${source}, ${this.syntheticPreferenceSource(source)}
        )
      LIMIT 1
    `;
    if (marker.length)
      return this.currentResult(
        tx,
        actor.tenantId,
        customerId,
        'ALREADY_APPLIED',
      );
    return this.applyInitialChoice(tx, actor, customer, input, source);
  }

  async enrollExistingCustomerOnce(
    context: AuthContext,
    customerId: string,
    input: InitialNotificationRegistration,
  ): Promise<PreferenceOperationResult> {
    return this.serializable(async (tx) => {
      const actor = assertStaffNotificationActor(context);
      const customer = await this.lockCustomer(tx, actor.tenantId, customerId);
      const prior = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "CustomerNotificationPreferenceEvent"
        WHERE "tenantId" = ${actor.tenantId} AND "customerId" = ${customerId}
          AND "source" IN (
            'P4_EXISTING_CUSTOMER_ENROLMENT',
            ${this.syntheticPreferenceSource('P4_EXISTING_CUSTOMER_ENROLMENT')}
          )
        LIMIT 1
      `;
      const preference = await this.lockPreference(
        tx,
        actor.tenantId,
        customerId,
      );
      if (prior.length || preference?.currentEventId)
        return this.currentResult(
          tx,
          actor.tenantId,
          customerId,
          'ALREADY_APPLIED',
        );
      return this.applyInitialChoice(
        tx,
        actor,
        customer,
        input,
        'P4_EXISTING_CUSTOMER_ENROLMENT',
      );
    });
  }

  async selectSms(
    context: AuthContext,
    customerId: string,
    evidenceReference: string,
  ): Promise<PreferenceOperationResult> {
    return this.serializable(async (tx) => {
      const actor = assertStaffNotificationActor(context);
      const customer = await this.lockCustomer(tx, actor.tenantId, customerId);
      const existing = await this.lockPreference(
        tx,
        actor.tenantId,
        customerId,
      );
      if (
        existing?.channel === SMS_CHANNEL &&
        this.matchesPreferenceSource(existing.source, 'P4_SMS_SELECTION')
      ) {
        return this.currentResult(
          tx,
          actor.tenantId,
          customerId,
          'ALREADY_APPLIED',
        );
      }
      const evidence = await this.requireEvidence(
        tx,
        actor,
        customer,
        evidenceReference,
        'SELECT_SMS',
        'AFFIRM',
      );
      await this.writePreference(
        tx,
        actor,
        customerId,
        SMS_CHANNEL,
        this.preferenceSourceForEvidence('P4_SMS_SELECTION', evidence),
        evidence.reference,
      );
      return this.currentResult(tx, actor.tenantId, customerId, 'APPLIED');
    });
  }

  async updateNotificationPreference(
    context: AuthContext,
    customerId: string,
    expectedCurrentEventId: string | null,
    input: InitialNotificationRegistration,
  ): Promise<PreferenceOperationResult> {
    return this.serializable(async (tx) => {
      const actor = assertStaffNotificationActor(context);
      const customer = await this.lockCustomer(tx, actor.tenantId, customerId);
      if (Object.keys(input.smsFallbackEvidence ?? {}).length) {
        throw new BadRequestException(
          'Preference changes cannot grant SMS fallback authorization',
        );
      }
      const currentPreference = await this.lockPreference(
        tx,
        actor.tenantId,
        customerId,
      );
      if (
        (currentPreference?.currentEventId ?? null) !== expectedCurrentEventId
      ) {
        throw new ConflictException(
          'Notification preference changed; refresh before saving',
        );
      }
      const choice = input.choice === 'NOT_SELECTED' ? 'NONE' : input.choice;
      if (
        choice !== 'WHATSAPP' &&
        !input.whatsappConsentEvidenceReference &&
        currentPreference?.channel === choice
      ) {
        return this.currentResult(
          tx,
          actor.tenantId,
          customerId,
          'ALREADY_APPLIED',
        );
      }
      if (choice === 'WHATSAPP') {
        if (
          !input.whatsappConsentEvidenceReference ||
          input.whatsappConsentEvidenceReference ===
            input.preferenceEvidenceReference
        ) {
          throw new BadRequestException(
            'WhatsApp preference and consent require distinct evidence references',
          );
        }
        const currentConsent = await this.lockConsent(
          tx,
          actor.tenantId,
          customerId,
        );
        if (currentConsent && currentConsent.status !== 'ACTIVE') {
          throw new ConflictException(
            'Withdrawn or superseded consent requires formal re-enrolment',
          );
        }
        const preferenceEvidence = await this.requireEvidence(
          tx,
          actor,
          customer,
          input.preferenceEvidenceReference,
          'SELECT_WHATSAPP',
          'AFFIRM',
        );
        const consentEvidence = await this.requireEvidence(
          tx,
          actor,
          customer,
          input.whatsappConsentEvidenceReference,
          'GRANT_WHATSAPP',
          'AFFIRM',
          true,
        );
        const consentEventId = await this.writeConsent(
          tx,
          actor,
          customerId,
          consentEvidence,
          'GRANT',
          'ACTIVE',
          currentConsent?.currentEventId ?? null,
        );
        await this.writePreference(
          tx,
          actor,
          customerId,
          'WHATSAPP',
          'P4_PROFILE_WHATSAPP_SELECTION',
          preferenceEvidence.reference,
        );
        return {
          status: 'APPLIED',
          preferenceChannel: 'WHATSAPP',
          consentStatus: 'ACTIVE',
          consentEventId,
          reconciliationRequiredCount: 0,
        };
      }
      if (input.whatsappConsentEvidenceReference) {
        throw new BadRequestException(
          'WhatsApp consent evidence is only valid for a WhatsApp choice',
        );
      }
      const action: CustomerEvidenceAction =
        choice === 'SMS'
          ? 'SELECT_SMS'
          : choice === 'EMAIL'
            ? 'SELECT_EMAIL'
            : 'DECLINE_NOTIFICATIONS';
      const decision: CustomerEvidenceDecision =
        choice === 'NONE' ? 'REFUSE' : 'AFFIRM';
      const preferenceEvidence = await this.requireEvidence(
        tx,
        actor,
        customer,
        input.preferenceEvidenceReference,
        action,
        decision,
      );
      await this.writePreference(
        tx,
        actor,
        customerId,
        choice,
        this.preferenceSourceForEvidence(
          'P4_PROFILE_NOTIFICATION_PREFERENCE',
          preferenceEvidence,
        ),
        preferenceEvidence.reference,
      );
      return this.currentResult(tx, actor.tenantId, customerId, 'APPLIED');
    });
  }

  async grantSmsFallback(
    context: AuthContext,
    customerId: string,
    notificationType: string,
    evidenceReference: string,
  ): Promise<PreferenceOperationResult> {
    return this.serializable(async (tx) => {
      const actor = assertStaffNotificationActor(context);
      const customer = await this.lockCustomer(tx, actor.tenantId, customerId);
      this.assertNotificationType(notificationType);
      const prior = await this.lockFallback(
        tx,
        actor.tenantId,
        customerId,
        notificationType,
      );
      if (prior?.currentEventId) {
        const state = await tx.$queryRaw<
          Array<{ authorized: boolean; evidenceReference: string | null }>
        >`
          SELECT "authorized", "evidenceReference" FROM "SmsFallbackAuthorization"
          WHERE "id" = ${prior.id} FOR UPDATE
        `;
        if (
          state[0]?.authorized &&
          state[0]?.evidenceReference === evidenceReference
        ) {
          return this.currentResult(
            tx,
            actor.tenantId,
            customerId,
            'ALREADY_APPLIED',
          );
        }
      }
      const evidence = await this.requireEvidence(
        tx,
        actor,
        customer,
        evidenceReference,
        'GRANT_SMS_FALLBACK',
        'AFFIRM',
        false,
        true,
        notificationType,
      );
      await this.writeFallback(
        tx,
        actor,
        customerId,
        notificationType,
        true,
        evidence.reference,
        'STAFF_ASSISTED',
        true,
      );
      return this.currentResult(tx, actor.tenantId, customerId, 'APPLIED');
    });
  }

  async withdrawSmsFallback(
    context: AuthContext,
    customerId: string,
    notificationType: string,
    evidenceReference: string,
  ): Promise<PreferenceOperationResult> {
    return this.serializable(async (tx) => {
      const actor = assertStaffNotificationActor(context);
      const customer = await this.lockCustomer(tx, actor.tenantId, customerId);
      this.assertNotificationType(notificationType);
      const existing = await this.lockFallback(
        tx,
        actor.tenantId,
        customerId,
        notificationType,
      );
      if (!existing?.currentEventId)
        return this.currentResult(
          tx,
          actor.tenantId,
          customerId,
          'ALREADY_APPLIED',
        );
      const rows = await tx.$queryRaw<Array<{ authorized: boolean }>>`
        SELECT "authorized" FROM "SmsFallbackAuthorization" WHERE "id" = ${existing.id} FOR UPDATE
      `;
      if (!rows[0]?.authorized)
        return this.currentResult(
          tx,
          actor.tenantId,
          customerId,
          'ALREADY_APPLIED',
        );
      const evidence = await this.requireEvidence(
        tx,
        actor,
        customer,
        evidenceReference,
        'WITHDRAW_SMS_FALLBACK',
        'AFFIRM',
        false,
        false,
        notificationType,
      );
      await this.writeFallback(
        tx,
        actor,
        customerId,
        notificationType,
        false,
        evidence.reference,
        evidence.captureMethod,
        true,
      );
      return this.currentResult(tx, actor.tenantId, customerId, 'APPLIED');
    });
  }

  async getNotificationPreferences(context: AuthContext, customerId: string) {
    const actor = assertStaffNotificationActor(context);
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, tenantId: actor.tenantId },
      select: { id: true },
    });
    if (!customer)
      throw new NotFoundException('Customer not found in staff tenant');
    const preference = await this.prisma.$queryRaw<
      Array<{
        channel: 'SMS' | 'WHATSAPP' | 'EMAIL' | 'NONE' | null;
        version: number;
        source: string | null;
        currentEventId: string | null;
      }>
    >`
      SELECT "channel", "version", "source", "currentEventId" FROM "CustomerNotificationPreference"
      WHERE "tenantId" = ${actor.tenantId} AND "customerId" = ${customerId}
    `;
    const consent = await this.prisma.$queryRaw<
      Array<{
        status: 'ACTIVE' | 'WITHDRAWN' | 'SUPERSEDED';
        authorized: boolean;
        currentEventId: string;
      }>
    >`
      SELECT "status", "authorized", "currentEventId" FROM "WhatsAppConsentState"
      WHERE "tenantId" = ${actor.tenantId} AND "customerId" = ${customerId}
        AND "purpose" = ${PREFERENCE_PURPOSE}::"NotificationPurpose"
    `;
    const fallback = await this.prisma.$queryRaw<
      Array<{
        notificationType: string;
        authorized: boolean;
      }>
    >`
      SELECT "notificationType", "authorized" FROM "SmsFallbackAuthorization"
      WHERE "tenantId" = ${actor.tenantId} AND "customerId" = ${customerId}
      ORDER BY "notificationType"
    `;
    return {
      preference: preference[0] ?? null,
      whatsappConsent: consent[0] ?? {
        status: 'ABSENT',
        authorized: false,
        currentEventId: null,
      },
      smsFallbacks: fallback.map((item) => ({
        notificationType: item.notificationType,
        authorized: item.authorized,
      })),
    };
  }

  async grantWhatsAppConsent(
    context: AuthContext,
    customerId: string,
    evidenceReferences: WhatsAppAuthorizationEvidenceReferences,
  ): Promise<PreferenceOperationResult> {
    return this.serializable(async (tx) => {
      const actor = assertStaffNotificationActor(context);
      const customer = await this.lockCustomer(tx, actor.tenantId, customerId);
      const current = await this.lockConsent(tx, actor.tenantId, customerId);
      if (
        current?.status === 'ACTIVE' &&
        current.evidenceReference ===
          evidenceReferences.consentEvidenceReference
      ) {
        return this.currentResult(
          tx,
          actor.tenantId,
          customerId,
          'ALREADY_APPLIED',
        );
      }
      if (current && current.status !== 'ACTIVE') {
        throw new ConflictException(
          'Withdrawn or superseded consent requires fresh re-enrolment',
        );
      }
      this.assertDistinctWhatsAppEvidence(evidenceReferences);
      const preferenceEvidence = await this.requireEvidence(
        tx,
        actor,
        customer,
        evidenceReferences.preferenceEvidenceReference,
        'SELECT_WHATSAPP',
        'AFFIRM',
      );
      const consentEvidence = await this.requireEvidence(
        tx,
        actor,
        customer,
        evidenceReferences.consentEvidenceReference,
        'GRANT_WHATSAPP',
        'AFFIRM',
        true,
      );
      const eventId = await this.writeConsent(
        tx,
        actor,
        customerId,
        consentEvidence,
        'GRANT',
        'ACTIVE',
        current?.currentEventId ?? null,
      );
      await this.writePreference(
        tx,
        actor,
        customerId,
        'WHATSAPP',
        'P4_WHATSAPP_SELECTION',
        preferenceEvidence.reference,
      );
      return {
        status: 'APPLIED',
        preferenceChannel: 'WHATSAPP',
        consentStatus: 'ACTIVE',
        consentEventId: eventId,
        reconciliationRequiredCount: 0,
      };
    });
  }

  async withdrawWhatsAppConsent(
    context: AuthContext,
    customerId: string,
    expectedCurrentEventId: string,
    evidenceReference: string,
  ): Promise<PreferenceOperationResult> {
    return this.serializable(async (tx) => {
      const actor = assertStaffNotificationActor(context);
      const customer = await this.lockCustomer(tx, actor.tenantId, customerId);
      const current = await this.lockConsent(tx, actor.tenantId, customerId);
      if (current?.status === 'WITHDRAWN')
        return this.currentResult(
          tx,
          actor.tenantId,
          customerId,
          'ALREADY_APPLIED',
        );
      if (
        !current ||
        current.status !== 'ACTIVE' ||
        current.currentEventId !== expectedCurrentEventId
      ) {
        throw new ConflictException(
          'WhatsApp consent changed; refresh before withdrawal',
        );
      }
      const evidence = await this.requireEvidence(
        tx,
        actor,
        customer,
        evidenceReference,
        'WITHDRAW_WHATSAPP',
        'AFFIRM',
      );
      const reconciliationRequiredCount = await this.countUncertainRoutes(
        tx,
        actor.tenantId,
        customerId,
        current.currentEventId,
      );
      const eventId = await this.writeConsent(
        tx,
        actor,
        customerId,
        evidence,
        'WITHDRAW',
        'WITHDRAWN',
        current.currentEventId,
      );
      // Preserve the customer’s channel choice; the inactive consent blocks new WhatsApp authorization.
      return {
        status: 'APPLIED',
        preferenceChannel:
          (await this.lockPreference(tx, actor.tenantId, customerId))
            ?.channel ?? null,
        consentStatus: 'WITHDRAWN',
        consentEventId: eventId,
        reconciliationRequiredCount,
      };
    });
  }

  async reenrollWhatsAppConsent(
    context: AuthContext,
    customerId: string,
    expectedCurrentEventId: string,
    evidenceReferences: WhatsAppAuthorizationEvidenceReferences,
  ): Promise<PreferenceOperationResult> {
    return this.serializable(async (tx) => {
      const actor = assertStaffNotificationActor(context);
      const customer = await this.lockCustomer(tx, actor.tenantId, customerId);
      this.assertDistinctWhatsAppEvidence(evidenceReferences);
      const preferenceEvidence = await this.requireEvidence(
        tx,
        actor,
        customer,
        evidenceReferences.preferenceEvidenceReference,
        'SELECT_WHATSAPP',
        'AFFIRM',
      );
      const consentEvidence = await this.requireEvidence(
        tx,
        actor,
        customer,
        evidenceReferences.consentEvidenceReference,
        'REENROLL_WHATSAPP',
        'AFFIRM',
        true,
      );
      const current = await this.lockConsent(tx, actor.tenantId, customerId);
      if (
        !current ||
        current.currentEventId !== expectedCurrentEventId ||
        current.status === 'ACTIVE'
      ) {
        throw new ConflictException(
          'Fresh evidence and the current consent revision are required',
        );
      }
      const eventId = await this.writeConsent(
        tx,
        actor,
        customerId,
        consentEvidence,
        'GRANT',
        'ACTIVE',
        current.currentEventId,
      );
      await this.writePreference(
        tx,
        actor,
        customerId,
        'WHATSAPP',
        'P4_WHATSAPP_REENROLMENT',
        preferenceEvidence.reference,
      );
      return {
        status: 'APPLIED',
        preferenceChannel: 'WHATSAPP',
        consentStatus: 'ACTIVE',
        consentEventId: eventId,
        reconciliationRequiredCount: 0,
      };
    });
  }

  async supersedeWhatsAppConsent(
    context: AuthContext,
    customerId: string,
    reason: SystemSupersessionReason,
  ): Promise<PreferenceOperationResult> {
    return this.serializable(async (tx) => {
      const actor = assertStaffNotificationActor(context);
      await this.lockCustomer(tx, actor.tenantId, customerId);
      const current = await this.lockConsent(tx, actor.tenantId, customerId);
      if (!current || current.status !== 'ACTIVE')
        return this.currentResult(
          tx,
          actor.tenantId,
          customerId,
          'ALREADY_APPLIED',
        );
      const reconciliationRequiredCount = await this.countUncertainRoutes(
        tx,
        actor.tenantId,
        customerId,
        current.currentEventId,
      );
      const evidence = this.systemEvidence(
        actor.tenantId,
        customerId,
        current.noticeVersion,
      );
      const eventId = await this.writeConsent(
        tx,
        actor,
        customerId,
        evidence,
        'SUPERSEDE',
        'SUPERSEDED',
        current.currentEventId,
        reason,
      );
      return {
        status: 'APPLIED',
        preferenceChannel:
          (await this.lockPreference(tx, actor.tenantId, customerId))
            ?.channel ?? null,
        consentStatus: 'SUPERSEDED',
        consentEventId: eventId,
        reconciliationRequiredCount,
      };
    });
  }

  /** Called by customer phone mutation in its existing transaction; it never sends or queues a message. */
  async invalidateRecipientBindingInTransaction(
    tx: Prisma.TransactionClient,
    context: AuthContext,
    customerId: string,
  ): Promise<{
    invalidatedConsent: boolean;
    revokedFallbackCount: number;
    reconciliationRequiredCount: number;
  }> {
    const actor = assertStaffNotificationActor(context);
    await this.lockCustomer(tx, actor.tenantId, customerId);
    const current = await this.lockConsent(tx, actor.tenantId, customerId);
    let invalidatedConsent = false;
    let reconciliationRequiredCount = 0;
    let supersessionEventId: string | null = null;
    if (current?.status === 'ACTIVE') {
      reconciliationRequiredCount = await this.countUncertainRoutes(
        tx,
        actor.tenantId,
        customerId,
        current.currentEventId,
      );
      supersessionEventId = await this.writeConsent(
        tx,
        actor,
        customerId,
        this.systemEvidence(actor.tenantId, customerId, current.noticeVersion),
        'SUPERSEDE',
        'SUPERSEDED',
        current.currentEventId,
        'RECIPIENT_BINDING_INVALIDATED',
      );
      invalidatedConsent = true;
    }
    const preference = await this.lockPreference(
      tx,
      actor.tenantId,
      customerId,
    );
    if (preference?.channel === 'WHATSAPP') {
      await this.writePreference(
        tx,
        actor,
        customerId,
        null,
        'P4_RECIPIENT_BINDING_INVALIDATED',
        supersessionEventId ??
          preference.currentEventId ??
          'RECIPIENT_BINDING_INVALIDATED',
      );
    }
    const fallbacks = await tx.$queryRaw<FallbackProjection[]>`
      SELECT "id", "notificationType", "currentEventId" FROM "SmsFallbackAuthorization"
      WHERE "tenantId" = ${actor.tenantId} AND "customerId" = ${customerId}
        AND "authorized" = TRUE AND "channel" = 'SMS'::"NotificationChannel"
        AND "purpose" = ${PREFERENCE_PURPOSE}::"NotificationPurpose"
      FOR UPDATE
    `;
    for (const fallback of fallbacks) {
      await this.writeFallback(
        tx,
        actor,
        customerId,
        fallback.notificationType,
        false,
        `RECIPIENT_BINDING_INVALIDATED:${fallback.currentEventId ?? fallback.id}`,
        'SYSTEM',
        false,
      );
    }
    return {
      invalidatedConsent,
      revokedFallbackCount: fallbacks.length,
      reconciliationRequiredCount,
    };
  }

  private async countUncertainRoutes(
    tx: Prisma.TransactionClient,
    tenantId: string,
    customerId: string,
    consentEventId: string,
  ): Promise<number> {
    const rows = await tx.$queryRaw<Array<{ count: bigint | number }>>`
      SELECT COUNT(*) AS "count"
      FROM "NotificationRoutingDecision" route
      WHERE route."tenantId" = ${tenantId} AND route."customerId" = ${customerId}
        AND route."consentEvidenceId" = ${consentEventId}
        AND (route."reconciliationRequired" = TRUE OR route."submissionState" IN
          ('RESERVED_INCONCLUSIVE', 'IN_FLIGHT', 'OUTCOME_UNKNOWN'))
    `;
    return Number(rows[0]?.count ?? 0);
  }

  private systemEvidence(
    tenantId: string,
    customerId: string,
    noticeVersion: number,
  ): VerifiedCustomerAuthorizationEvidence {
    return {
      reference: randomUUID(),
      action: 'GRANT_WHATSAPP',
      decision: 'REFUSE',
      tenantId,
      customerId,
      purpose: PREFERENCE_PURPOSE,
      captureMethod: 'STAFF_ASSISTED',
      directCustomerEvidence: false,
      noticeVersion,
    };
  }

  private async applyInitialChoice(
    tx: Prisma.TransactionClient,
    actor: { tenantId: string; actorId: string },
    customer: LockedCustomer,
    input: InitialNotificationRegistration,
    source: string,
  ): Promise<PreferenceOperationResult> {
    if (
      input.choice !== 'WHATSAPP' &&
      Object.keys(input.smsFallbackEvidence ?? {}).length
    ) {
      throw new BadRequestException(
        'SMS fallback authorization requires an explicit WhatsApp choice',
      );
    }
    let preferenceEvidence: VerifiedCustomerAuthorizationEvidence;
    let consentEvidence: VerifiedCustomerAuthorizationEvidence | undefined;
    if (input.choice === 'WHATSAPP') {
      const consentReference = input.whatsappConsentEvidenceReference;
      if (
        !consentReference ||
        consentReference === input.preferenceEvidenceReference
      ) {
        throw new BadRequestException(
          'WhatsApp preference and consent require distinct evidence references',
        );
      }
      preferenceEvidence = await this.requireEvidence(
        tx,
        actor,
        customer,
        input.preferenceEvidenceReference,
        'SELECT_WHATSAPP',
        'AFFIRM',
      );
      consentEvidence = await this.requireEvidence(
        tx,
        actor,
        customer,
        consentReference,
        'GRANT_WHATSAPP',
        'AFFIRM',
        true,
      );
    } else {
      if (input.whatsappConsentEvidenceReference) {
        throw new BadRequestException(
          'WhatsApp consent evidence is only valid for a WhatsApp choice',
        );
      }
      const action: CustomerEvidenceAction =
        input.choice === 'SMS'
          ? 'SELECT_SMS'
          : input.choice === 'EMAIL'
            ? 'SELECT_EMAIL'
            : 'DECLINE_NOTIFICATIONS';
      const expectedDecision: CustomerEvidenceDecision =
        input.choice === 'NONE' || input.choice === 'NOT_SELECTED'
          ? 'REFUSE'
          : 'AFFIRM';
      preferenceEvidence = await this.requireEvidence(
        tx,
        actor,
        customer,
        input.preferenceEvidenceReference,
        action,
        expectedDecision,
      );
    }
    const preference = await this.lockPreference(
      tx,
      actor.tenantId,
      customer.id,
    );
    if (this.matchesPreferenceSource(preference?.source, source))
      return this.currentResult(
        tx,
        actor.tenantId,
        customer.id,
        'ALREADY_APPLIED',
      );
    let consentEventId: string | undefined;
    if (input.choice === 'WHATSAPP') {
      const existing = await this.lockConsent(tx, actor.tenantId, customer.id);
      if (existing?.status === 'ACTIVE') {
        if (existing.evidenceReference === consentEvidence?.reference) {
          return this.currentResult(
            tx,
            actor.tenantId,
            customer.id,
            'ALREADY_APPLIED',
          );
        }
        throw new ConflictException('Active WhatsApp consent already exists');
      }
      if (existing)
        throw new ConflictException(
          'Use fresh re-enrolment for withdrawn or superseded consent',
        );
      consentEventId = await this.writeConsent(
        tx,
        actor,
        customer.id,
        consentEvidence!,
        'GRANT',
        'ACTIVE',
        null,
      );
    }
    const channel =
      input.choice === 'NONE' || input.choice === 'NOT_SELECTED'
        ? 'NONE'
        : input.choice;
    await this.writePreference(
      tx,
      actor,
      customer.id,
      channel,
      this.preferenceSourceForEvidence(source, preferenceEvidence),
      preferenceEvidence.reference,
    );
    for (const [notificationType, reference] of Object.entries(
      input.smsFallbackEvidence ?? {},
    )) {
      this.assertNotificationType(notificationType);
      const fallbackEvidence = await this.requireEvidence(
        tx,
        actor,
        customer,
        reference,
        'GRANT_SMS_FALLBACK',
        'AFFIRM',
        false,
        true,
        notificationType,
      );
      await this.writeFallback(
        tx,
        actor,
        customer.id,
        notificationType,
        true,
        fallbackEvidence.reference,
        fallbackEvidence.captureMethod,
        true,
      );
    }
    return {
      status: 'APPLIED',
      preferenceChannel: channel,
      consentStatus: consentEventId ? 'ACTIVE' : 'ABSENT',
      consentEventId,
      reconciliationRequiredCount: 0,
    };
  }

  private syntheticPreferenceSource(source: string): string {
    return `${SYNTHETIC_PREFERENCE_SOURCE_PREFIX}${source}`;
  }

  private preferenceSourceForEvidence(
    source: string,
    evidence: VerifiedCustomerAuthorizationEvidence,
  ): string {
    return evidence.evidenceMode === 'SYNTHETIC_PREVIEW'
      ? this.syntheticPreferenceSource(source)
      : source;
  }

  private matchesPreferenceSource(
    persistedSource: string | null | undefined,
    expectedSource: string,
  ): boolean {
    return (
      persistedSource === expectedSource ||
      persistedSource === this.syntheticPreferenceSource(expectedSource)
    );
  }

  private assertDistinctWhatsAppEvidence(
    references: WhatsAppAuthorizationEvidenceReferences,
  ): void {
    if (
      !references.preferenceEvidenceReference ||
      !references.consentEvidenceReference ||
      references.preferenceEvidenceReference ===
        references.consentEvidenceReference
    ) {
      throw new BadRequestException(
        'WhatsApp preference and consent require distinct evidence references',
      );
    }
  }

  private async requireEvidence(
    tx: Prisma.TransactionClient,
    actor: { tenantId: string; actorId: string },
    customer: LockedCustomer,
    reference: string,
    action: CustomerEvidenceAction,
    decision: CustomerEvidenceDecision,
    requiresWhatsAppEligibility = false,
    requiresRecipientBinding = requiresWhatsAppEligibility,
    notificationType?: string,
  ): Promise<VerifiedCustomerAuthorizationEvidence> {
    if (!UUID_PATTERN.test(reference))
      throw new BadRequestException(
        'Evidence reference must be an opaque UUID',
      );
    const evidence = await this.evidenceVerifier.verify({
      action,
      decision,
      reference,
      tenantId: actor.tenantId,
      customerId: customer.id,
      purpose: PREFERENCE_PURPOSE,
      recipientPhoneE164: customer.phoneE164,
      ...(notificationType ? { notificationType } : {}),
    });
    const syntheticChannelActionAllowed =
      action === 'SELECT_SMS' ||
      action === 'SELECT_EMAIL' ||
      action === 'DECLINE_NOTIFICATIONS';
    if (
      evidence?.evidenceMode === 'SYNTHETIC_PREVIEW' &&
      !syntheticChannelActionAllowed
    ) {
      throw new ForbiddenException(
        'Synthetic evidence cannot authorize consent or fallback changes',
      );
    }
    const directEvidenceAllowed =
      evidence !== null &&
      evidence !== undefined &&
      evidence.evidenceMode === undefined &&
      evidence.directCustomerEvidence &&
      (evidence.captureMethod === 'CUSTOMER_DIRECT' ||
        evidence.captureMethod === 'STAFF_ASSISTED');
    const syntheticEvidenceAllowed =
      evidence?.evidenceMode === 'SYNTHETIC_PREVIEW' &&
      evidence.captureMethod === 'SYSTEM' &&
      evidence.directCustomerEvidence === false &&
      syntheticChannelActionAllowed &&
      this.evidenceVerifier.isSyntheticPreviewEnabledForTenant?.(
        actor.tenantId,
      ) === true;
    if (
      !evidence ||
      evidence.reference !== reference ||
      evidence.action !== action ||
      evidence.decision !== decision ||
      evidence.tenantId !== actor.tenantId ||
      evidence.customerId !== customer.id ||
      evidence.purpose !== PREFERENCE_PURPOSE ||
      (notificationType !== undefined &&
        evidence.notificationType !== notificationType) ||
      !(directEvidenceAllowed || syntheticEvidenceAllowed) ||
      evidence.noticeVersion !== CURRENT_NOTIFICATION_NOTICE_VERSION
    ) {
      throw new ForbiddenException(
        'Verified customer authorization evidence is required',
      );
    }
    if (
      requiresWhatsAppEligibility &&
      (evidence.eligibilityStatus !== 'ELIGIBLE' ||
        !evidence.eligibilityEvidenceReference ||
        !UUID_PATTERN.test(evidence.eligibilityEvidenceReference) ||
        !(evidence.eligibilityCheckedAt instanceof Date) ||
        !(evidence.eligibilityValidUntil instanceof Date) ||
        !Number.isFinite(evidence.eligibilityCheckedAt.getTime()) ||
        !Number.isFinite(evidence.eligibilityValidUntil.getTime()) ||
        evidence.eligibilityCheckedAt.getTime() > Date.now() ||
        evidence.eligibilityValidUntil.getTime() <= Date.now() ||
        evidence.eligibilityValidUntil.getTime() <=
          evidence.eligibilityCheckedAt.getTime())
    ) {
      throw new ForbiddenException(
        'Fail-closed WhatsApp eligibility evidence is required',
      );
    }
    if (
      requiresRecipientBinding &&
      (!evidence.recipientBindingReference ||
        !UUID_PATTERN.test(evidence.recipientBindingReference) ||
        evidence.recipientPhoneE164 !== customer.phoneE164)
    ) {
      throw new ForbiddenException(
        'Current recipient-number binding evidence is required',
      );
    }
    const reused = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM (
        SELECT "id" FROM "CustomerNotificationPreferenceEvent"
        WHERE "tenantId" = ${actor.tenantId} AND "customerId" = ${customer.id}
          AND "evidenceReference" = ${reference}
        UNION ALL
        SELECT "id" FROM "WhatsAppConsentEvent"
        WHERE "tenantId" = ${actor.tenantId} AND "customerId" = ${customer.id}
          AND "purpose" = ${PREFERENCE_PURPOSE}::"NotificationPurpose"
          AND "evidenceReference" = ${reference}
        UNION ALL
        SELECT "id" FROM "SmsFallbackAuthorizationEvent"
        WHERE "tenantId" = ${actor.tenantId} AND "customerId" = ${customer.id}
          AND "evidenceReference" = ${reference}
      ) AS prior_evidence
      LIMIT 1
    `;
    if (reused.length) {
      throw new ConflictException(
        'Customer authorization evidence must be fresh and single-use',
      );
    }
    return evidence;
  }

  private async lockCustomer(
    tx: Prisma.TransactionClient,
    tenantId: string,
    customerId: string,
  ): Promise<LockedCustomer> {
    const rows = await tx.$queryRaw<LockedCustomer[]>`
      SELECT "id", "phoneE164", "status" FROM "Customer"
      WHERE "tenantId" = ${tenantId} AND "id" = ${customerId}
      FOR UPDATE
    `;
    const customer = rows[0];
    if (!customer)
      throw new NotFoundException('Customer not found in staff tenant');
    if (customer.status !== 'ACTIVE')
      throw new ConflictException('Inactive customer cannot be enrolled');
    return customer;
  }

  private async lockPreference(
    tx: Prisma.TransactionClient,
    tenantId: string,
    customerId: string,
  ): Promise<PreferenceProjection | null> {
    const rows = await tx.$queryRaw<PreferenceProjection[]>`
      SELECT "id", "channel", "currentEventId", "source"
      FROM "CustomerNotificationPreference"
      WHERE "tenantId" = ${tenantId} AND "customerId" = ${customerId}
      FOR UPDATE
    `;
    return rows[0] ?? null;
  }

  private async lockConsent(
    tx: Prisma.TransactionClient,
    tenantId: string,
    customerId: string,
  ): Promise<ConsentProjection | null> {
    const rows = await tx.$queryRaw<ConsentProjection[]>`
      SELECT "id", "status", "authorized", "notificationTypes", "noticeVersion",
        "currentEventId", "evidenceReference"
      FROM "WhatsAppConsentState"
      WHERE "tenantId" = ${tenantId} AND "customerId" = ${customerId}
        AND "purpose" = ${PREFERENCE_PURPOSE}::"NotificationPurpose"
      FOR UPDATE
    `;
    return rows[0] ?? null;
  }

  private async lockFallback(
    tx: Prisma.TransactionClient,
    tenantId: string,
    customerId: string,
    notificationType: string,
  ): Promise<FallbackProjection | null> {
    const rows = await tx.$queryRaw<FallbackProjection[]>`
      SELECT "id", "notificationType", "currentEventId" FROM "SmsFallbackAuthorization"
      WHERE "tenantId" = ${tenantId} AND "customerId" = ${customerId}
        AND "channel" = 'SMS'::"NotificationChannel"
        AND "purpose" = ${PREFERENCE_PURPOSE}::"NotificationPurpose"
        AND "notificationType" = ${notificationType}::"NotificationType"
      FOR UPDATE
    `;
    return rows[0] ?? null;
  }

  private async writeConsent(
    tx: Prisma.TransactionClient,
    actor: { tenantId: string; actorId: string },
    customerId: string,
    evidence: VerifiedCustomerAuthorizationEvidence,
    action: 'GRANT' | 'WITHDRAW' | 'SUPERSEDE',
    status: 'ACTIVE' | 'WITHDRAWN' | 'SUPERSEDED',
    supersedesEventId: string | null,
    systemReason?: SystemSupersessionReason,
  ): Promise<string> {
    const previous = await this.lockConsent(tx, actor.tenantId, customerId);
    const eventId = randomUUID();
    const now = new Date();
    const authorized = status === 'ACTIVE';
    const captureMethod = systemReason ? 'SYSTEM' : evidence.captureMethod;
    const directEvidence = systemReason
      ? false
      : evidence.directCustomerEvidence;
    const reference = systemReason
      ? `${systemReason}:${supersedesEventId ?? 'no-prior-event'}`
      : evidence.reference;
    const notificationTypes = previous?.notificationTypes ?? DEFAULT_WA_TYPES;
    await tx.$executeRaw`
      INSERT INTO "WhatsAppConsentEvent" (
        "id", "tenantId", "customerId", "channel", "purpose", "action", "authorized",
        "notificationTypes", "noticeVersion", "validFrom", "validUntil", "captureMethod",
        "directCustomerEvidence", "capturedAt", "actorReference", "evidenceReference",
        "supersedesEventId"
      ) VALUES (
        ${eventId}, ${actor.tenantId}, ${customerId}, 'WHATSAPP'::"NotificationChannel",
        ${PREFERENCE_PURPOSE}::"NotificationPurpose", ${action}::"ConsentEventAction", ${authorized},
        ${notificationTypes}::"NotificationType"[], ${evidence.noticeVersion}, ${now}, NULL,
        ${captureMethod}::"EvidenceCaptureMethod", ${directEvidence}, ${now}, ${actor.actorId},
        ${reference}, ${supersedesEventId}
      )
    `;
    const stateId = previous?.id ?? randomUUID();
    await tx.$executeRaw`
      INSERT INTO "WhatsAppConsentState" (
        "id", "tenantId", "customerId", "channel", "purpose", "status", "authorized",
        "notificationTypes", "noticeVersion", "validFrom", "validUntil", "captureMethod",
        "directCustomerEvidence", "capturedAt", "actorReference", "evidenceReference", "currentEventId"
      ) VALUES (
        ${stateId}, ${actor.tenantId}, ${customerId}, 'WHATSAPP'::"NotificationChannel",
        ${PREFERENCE_PURPOSE}::"NotificationPurpose", ${status}::"ConsentStateStatus", ${authorized},
        ${notificationTypes}::"NotificationType"[], ${evidence.noticeVersion}, ${now}, NULL,
        ${captureMethod}::"EvidenceCaptureMethod", ${directEvidence}, ${now}, ${actor.actorId},
        ${reference}, ${eventId}
      ) ON CONFLICT ("tenantId", "customerId", "purpose") DO UPDATE SET
        "status" = EXCLUDED."status", "authorized" = EXCLUDED."authorized",
        "notificationTypes" = EXCLUDED."notificationTypes", "noticeVersion" = EXCLUDED."noticeVersion",
        "validFrom" = EXCLUDED."validFrom", "validUntil" = EXCLUDED."validUntil",
        "captureMethod" = EXCLUDED."captureMethod", "directCustomerEvidence" = EXCLUDED."directCustomerEvidence",
        "capturedAt" = EXCLUDED."capturedAt", "actorReference" = EXCLUDED."actorReference",
        "evidenceReference" = EXCLUDED."evidenceReference", "currentEventId" = EXCLUDED."currentEventId"
    `;
    return eventId;
  }

  private async writePreference(
    tx: Prisma.TransactionClient,
    actor: { tenantId: string; actorId: string },
    customerId: string,
    channel: 'SMS' | 'WHATSAPP' | 'EMAIL' | 'NONE' | null,
    source: string,
    evidenceReference: string,
  ): Promise<string> {
    const projection = await this.lockPreference(
      tx,
      actor.tenantId,
      customerId,
    );
    const preferenceId = projection?.id ?? randomUUID();
    const eventId = randomUUID();
    const now = new Date();
    if (!projection) {
      await tx.$executeRaw`
        INSERT INTO "CustomerNotificationPreference" (
          "id", "tenantId", "customerId", "channel", "source", "changedAt",
          "actorReference", "version", "evidenceReference", "currentEventId"
        ) VALUES (
          ${preferenceId}, ${actor.tenantId}, ${customerId}, NULL, ${source}, ${now},
          ${actor.actorId}, 0, NULL, NULL
        )
      `;
    }
    const versionRows = await tx.$queryRaw<Array<{ version: number | null }>>`
      SELECT MAX("version") AS "version" FROM "CustomerNotificationPreferenceEvent"
      WHERE "tenantId" = ${actor.tenantId} AND "customerId" = ${customerId}
    `;
    const version = (versionRows[0]?.version ?? 0) + 1;
    await tx.$executeRaw`
      INSERT INTO "CustomerNotificationPreferenceEvent" (
        "id", "tenantId", "customerId", "preferenceId", "source", "channel", "changedAt",
        "actorReference", "version", "evidenceReference"
      ) VALUES (
        ${eventId}, ${actor.tenantId}, ${customerId}, ${preferenceId}, ${source},
        ${channel}::"NotificationChannel", ${now}, ${actor.actorId}, ${version}, ${evidenceReference}
      )
    `;
    await tx.$executeRaw`
      INSERT INTO "CustomerNotificationPreference" (
        "id", "tenantId", "customerId", "channel", "source", "changedAt", "actorReference",
        "version", "evidenceReference", "currentEventId"
      ) VALUES (
        ${preferenceId}, ${actor.tenantId}, ${customerId}, ${channel}::"NotificationChannel",
        ${source}, ${now}, ${actor.actorId}, ${version}, ${evidenceReference}, ${eventId}
      ) ON CONFLICT ("tenantId", "customerId") DO UPDATE SET
        "channel" = EXCLUDED."channel", "source" = EXCLUDED."source",
        "changedAt" = EXCLUDED."changedAt", "actorReference" = EXCLUDED."actorReference",
        "version" = EXCLUDED."version", "evidenceReference" = EXCLUDED."evidenceReference",
        "currentEventId" = EXCLUDED."currentEventId"
    `;
    return eventId;
  }

  private async writeFallback(
    tx: Prisma.TransactionClient,
    actor: { tenantId: string; actorId: string },
    customerId: string,
    notificationType: string,
    authorized: boolean,
    evidenceReference: string,
    captureMethod: 'CUSTOMER_DIRECT' | 'STAFF_ASSISTED' | 'SYSTEM',
    directCustomerEvidence: boolean,
  ): Promise<string> {
    const existing = await this.lockFallback(
      tx,
      actor.tenantId,
      customerId,
      notificationType,
    );
    const authorizationId = existing?.id ?? randomUUID();
    const eventId = randomUUID();
    const now = new Date();
    await tx.$executeRaw`
      INSERT INTO "SmsFallbackAuthorization" (
        "id", "tenantId", "customerId", "notificationType", "channel", "purpose", "authorized",
        "validFrom", "validUntil", "captureMethod", "directCustomerEvidence", "capturedAt",
        "actorReference", "evidenceReference", "currentEventId"
      ) VALUES (
        ${authorizationId}, ${actor.tenantId}, ${customerId}, ${notificationType}::"NotificationType",
        'SMS'::"NotificationChannel", ${PREFERENCE_PURPOSE}::"NotificationPurpose", ${authorized},
        ${now}, NULL, ${captureMethod}::"EvidenceCaptureMethod", ${directCustomerEvidence}, ${now},
        ${actor.actorId}, ${evidenceReference}, NULL
      ) ON CONFLICT ("tenantId", "customerId", "notificationType", "purpose") DO NOTHING
    `;
    const idRows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "SmsFallbackAuthorization"
      WHERE "tenantId" = ${actor.tenantId} AND "customerId" = ${customerId}
        AND "notificationType" = ${notificationType}::"NotificationType"
        AND "channel" = 'SMS'::"NotificationChannel"
        AND "purpose" = ${PREFERENCE_PURPOSE}::"NotificationPurpose"
      FOR UPDATE
    `;
    const stableAuthorizationId = idRows[0]?.id ?? authorizationId;
    await tx.$executeRaw`
      INSERT INTO "SmsFallbackAuthorizationEvent" (
        "id", "tenantId", "customerId", "authorizationId", "notificationType", "channel", "purpose",
        "authorized", "validFrom", "validUntil", "captureMethod", "directCustomerEvidence",
        "capturedAt", "actorReference", "evidenceReference"
      ) VALUES (
        ${eventId}, ${actor.tenantId}, ${customerId}, ${stableAuthorizationId},
        ${notificationType}::"NotificationType", 'SMS'::"NotificationChannel",
        ${PREFERENCE_PURPOSE}::"NotificationPurpose", ${authorized}, ${now}, NULL,
        ${captureMethod}::"EvidenceCaptureMethod", ${directCustomerEvidence}, ${now},
        ${actor.actorId}, ${evidenceReference}
      )
    `;
    await tx.$executeRaw`
      UPDATE "SmsFallbackAuthorization" SET
        "authorized" = ${authorized}, "validFrom" = ${now}, "validUntil" = NULL,
        "captureMethod" = ${captureMethod}::"EvidenceCaptureMethod",
        "directCustomerEvidence" = ${directCustomerEvidence}, "capturedAt" = ${now},
        "actorReference" = ${actor.actorId}, "evidenceReference" = ${evidenceReference},
        "currentEventId" = ${eventId}
      WHERE "id" = ${stableAuthorizationId}
    `;
    return eventId;
  }

  private assertNotificationType(notificationType: string) {
    if (!DEFAULT_WA_TYPES.includes(notificationType)) {
      throw new BadRequestException(
        'Unsupported transactional notification type',
      );
    }
  }

  private async currentResult(
    tx: Prisma.TransactionClient,
    tenantId: string,
    customerId: string,
    status: PreferenceOperationResult['status'],
  ): Promise<PreferenceOperationResult> {
    const preference = await tx.$queryRaw<
      Array<{ channel: 'SMS' | 'WHATSAPP' | 'EMAIL' | 'NONE' | null }>
    >`
      SELECT "channel" FROM "CustomerNotificationPreference"
      WHERE "tenantId" = ${tenantId} AND "customerId" = ${customerId}
    `;
    const consent = await this.lockConsent(tx, tenantId, customerId);
    return {
      status,
      preferenceChannel: preference[0]?.channel ?? null,
      consentStatus: consent?.status ?? 'ABSENT',
      consentEventId: consent?.currentEventId,
      reconciliationRequiredCount: 0,
    };
  }

  private async serializable<T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.prisma.$transaction(work, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        });
      } catch (error) {
        const knownError =
          error instanceof Prisma.PrismaClientKnownRequestError
            ? error
            : undefined;
        const code = knownError?.code;
        const meta = knownError?.meta;
        const uniqueRace =
          code === 'P2002' || (code === 'P2010' && meta?.code === '23505');
        const serializationRace =
          code === 'P2034' || (code === 'P2010' && meta?.code === '40001');
        if (!(serializationRace || uniqueRace) || attempt >= 2) throw error;
      }
    }
  }
}
