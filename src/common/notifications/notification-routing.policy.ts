import type { SmsTemplate } from '../../jobs/sms.templates';

export const CURRENT_NOTIFICATION_TYPES: readonly SmsTemplate[] = [
  'earn-confirmed',
  'redemption-confirmed',
  'transaction-reversed',
  'balance-adjusted',
  'card-replaced',
  'credit-expiry-reminder-v1',
];
export type NotificationType = SmsTemplate;
export type NotificationChannel = 'sms' | 'whatsapp' | 'email' | 'none';
export type NotificationPreference = NotificationChannel;
export type Evidence<T> = { status: 'known'; value: T } | { status: 'unknown' };
export type ConsentEvidence = {
  status: 'active' | 'withdrawn' | 'superseded';
  tenantId: string;
  customerId: string;
  channel: 'whatsapp';
  purpose: 'transactional-notifications' | 'marketing' | 'sms';
  applicableTypes: readonly NotificationType[];
  noticeVersion: number;
  validFrom: number;
  validUntil?: number;
  attribution: 'customer-direct' | 'staff-assisted';
  directCustomerEvidence: boolean;
};
export type NotificationPreferenceValidation = {
  preference: unknown;
  tenantId: unknown;
  customerId: unknown;
  purpose: unknown;
  now: unknown;
  version: unknown;
  currentNoticeVersion: unknown;
  whatsappConsent: Evidence<ConsentEvidence>;
};
export type PreferenceValidationReason =
  | 'VALID'
  | 'PREFERENCE_REQUIRED'
  | 'PREFERENCE_UNSUPPORTED'
  | 'INVALID_SCOPE'
  | 'INVALID_PURPOSE'
  | 'INVALID_TIME'
  | 'INVALID_VERSION'
  | 'WHATSAPP_CONSENT_REQUIRED'
  | 'WHATSAPP_CONSENT_INVALID';
export type PreferenceValidation = {
  valid: boolean;
  reason: PreferenceValidationReason;
};
const isString = (v: unknown): v is string =>
  typeof v === 'string' && v.trim().length > 0;
const isType = (v: unknown): v is NotificationType =>
  typeof v === 'string' &&
  (CURRENT_NOTIFICATION_TYPES as readonly string[]).includes(v);
const isChannel = (v: unknown): v is NotificationChannel =>
  v === 'sms' || v === 'whatsapp' || v === 'email' || v === 'none';
const isEvidence = <T>(e: unknown): e is Evidence<T> =>
  !!e &&
  typeof e === 'object' &&
  ((e as Evidence<T>).status === 'unknown' ||
    ((e as Evidence<T>).status === 'known' && 'value' in e));
const known = <T>(e: Evidence<T>): e is { status: 'known'; value: T } =>
  isEvidence<T>(e) && e.status === 'known';
function validConsentShape(value: unknown): value is ConsentEvidence {
  if (!value || typeof value !== 'object') return false;
  const c = value as ConsentEvidence;
  return (
    ['active', 'withdrawn', 'superseded'].includes(c.status) &&
    isString(c.tenantId) &&
    isString(c.customerId) &&
    c.channel === 'whatsapp' &&
    ['transactional-notifications', 'marketing', 'sms'].includes(c.purpose) &&
    Array.isArray(c.applicableTypes) &&
    c.applicableTypes.every(isType) &&
    Number.isInteger(c.noticeVersion) &&
    typeof c.validFrom === 'number' &&
    (c.validUntil === undefined || typeof c.validUntil === 'number') &&
    ['customer-direct', 'staff-assisted'].includes(c.attribution) &&
    typeof c.directCustomerEvidence === 'boolean'
  );
}
function consentApplies(
  c: ConsentEvidence,
  tenantId: string,
  customerId: string,
  now: number,
  noticeVersion: number,
): boolean {
  return (
    c.status === 'active' &&
    c.tenantId === tenantId &&
    c.customerId === customerId &&
    c.channel === 'whatsapp' &&
    c.purpose === 'transactional-notifications' &&
    CURRENT_NOTIFICATION_TYPES.every((t) => c.applicableTypes.includes(t)) &&
    c.noticeVersion === noticeVersion &&
    Number.isFinite(c.validFrom) &&
    c.validFrom <= now &&
    (c.validUntil === undefined ||
      (Number.isFinite(c.validUntil) && now < c.validUntil)) &&
    (c.attribution === 'customer-direct' ||
      (c.attribution === 'staff-assisted' && c.directCustomerEvidence))
  );
}
export function validateNotificationPreferenceUpdate(
  input: NotificationPreferenceValidation,
): PreferenceValidation {
  if (
    !input ||
    input.preference === null ||
    input.preference === undefined ||
    input.preference === ''
  )
    return { valid: false, reason: 'PREFERENCE_REQUIRED' };
  if (!isChannel(input.preference))
    return { valid: false, reason: 'PREFERENCE_UNSUPPORTED' };
  if (!isString(input.tenantId) || !isString(input.customerId))
    return { valid: false, reason: 'INVALID_SCOPE' };
  if (input.purpose !== 'transactional-notifications')
    return { valid: false, reason: 'INVALID_PURPOSE' };
  if (
    typeof input.now !== 'number' ||
    !Number.isFinite(input.now) ||
    input.now < 0
  )
    return { valid: false, reason: 'INVALID_TIME' };
  if (
    input.version !== 1 ||
    typeof input.currentNoticeVersion !== 'number' ||
    !Number.isInteger(input.currentNoticeVersion) ||
    input.currentNoticeVersion < 1
  )
    return { valid: false, reason: 'INVALID_VERSION' };
  if (input.preference === 'whatsapp') {
    if (!known(input.whatsappConsent))
      return { valid: false, reason: 'WHATSAPP_CONSENT_REQUIRED' };
    if (
      !validConsentShape(input.whatsappConsent.value) ||
      !consentApplies(
        input.whatsappConsent.value,
        input.tenantId,
        input.customerId,
        input.now,
        input.currentNoticeVersion,
      )
    )
      return { valid: false, reason: 'WHATSAPP_CONSENT_INVALID' };
  }
  return { valid: true, reason: 'VALID' };
}

export type SubmissionState =
  | 'never-submitted'
  | 'reserved-inconclusive'
  | 'in-flight'
  | 'provider-accepted'
  | 'outcome-unknown'
  | 'confirmed-non-submission';
export type ReservationEvidence = 'none' | 'active' | 'conflict' | 'unknown';
export type PriorIntent =
  'none' | 'duplicate' | 'already-submitted' | 'conflict';
export type FallbackAuthorization = {
  authorized: boolean;
  tenantId: string;
  customerId: string;
  channel: 'sms';
  purpose: 'transactional-notifications';
  notificationType: NotificationType;
  validFrom: number;
  validUntil?: number;
  attribution: 'customer-direct' | 'staff-assisted';
  directCustomerEvidence: boolean;
};
export type NotificationRoutingInput = {
  tenantId: string;
  customerId: string;
  notificationType: NotificationType;
  occurrenceId: string;
  preference: Evidence<NotificationPreference | null>;
  whatsappConsent: Evidence<ConsentEvidence>;
  smsEligibility: Evidence<boolean>;
  whatsappEnvironmentEnabled: Evidence<boolean>;
  whatsappTenantEnabled: Evidence<boolean>;
  emergencyDisabled: Evidence<boolean>;
  emergencyFallbackEnabled: Evidence<boolean>;
  smsTemplateAvailable: Evidence<boolean>;
  whatsappTemplateAvailable: Evidence<boolean>;
  smsChannelAvailable: Evidence<boolean>;
  whatsappChannelAvailable: Evidence<boolean>;
  sourceEligible: Evidence<boolean>;
  sourceTimingEligible: Evidence<boolean>;
  fallbackAuthorization: Evidence<FallbackAuthorization>;
  operationalFallbackPermitted: Evidence<boolean>;
  previousRoute: Evidence<NotificationChannel | null>;
  submission: Evidence<SubmissionState>;
  nonSubmissionConfirmed: Evidence<boolean>;
  reservation: Evidence<ReservationEvidence>;
  priorIntent: Evidence<PriorIntent>;
  priorIntentIdentity: Evidence<string | null>;
  previousRouteIdentity: Evidence<string | null>;
  now: number;
  currentNoticeVersion: number;
};
export type RouteReason =
  | 'ROUTE_SELECTED'
  | 'PREFERENCE_REQUIRED'
  | 'PREFERENCE_INVALID'
  | 'UNKNOWN_EVIDENCE'
  | 'INVALID_IDENTITY'
  | 'INVALID_NOTIFICATION_TYPE'
  | 'INVALID_TIME'
  | 'PRIOR_INTENT_IDENTITY_MISMATCH'
  | 'SOURCE_INELIGIBLE'
  | 'SOURCE_TIMING_INELIGIBLE'
  | 'WHATSAPP_CONSENT_REQUIRED'
  | 'WHATSAPP_CONSENT_INVALID'
  | 'WHATSAPP_DISABLED'
  | 'WHATSAPP_TEMPLATE_UNAVAILABLE'
  | 'WHATSAPP_CHANNEL_UNAVAILABLE'
  | 'SMS_INELIGIBLE'
  | 'SMS_TEMPLATE_UNAVAILABLE'
  | 'SMS_CHANNEL_UNAVAILABLE'
  | 'EMAIL_CHANNEL_UNAVAILABLE'
  | 'PREFERENCE_DECLINED'
  | 'FALLBACK_NOT_AUTHORIZED'
  | 'FALLBACK_REQUIRES_NON_SUBMISSION'
  | 'EMERGENCY_DISABLED'
  | 'RECONCILIATION_REQUIRED'
  | 'ALREADY_SUBMITTED'
  | 'DUPLICATE_INTENT'
  | 'CONFLICTING_INTENT';
export type RoutingDecision = {
  action: 'route' | 'reconcile' | 'reject' | 'select-preference';
  channel?: NotificationChannel;
  identity: string | null;
  reason: RouteReason;
};
const validIdentity = (
  p: Pick<
    NotificationRoutingInput,
    'tenantId' | 'customerId' | 'notificationType' | 'occurrenceId'
  >,
): boolean =>
  !!p &&
  isString(p.tenantId) &&
  isString(p.customerId) &&
  isType(p.notificationType) &&
  isString(p.occurrenceId);
export function notificationIdentity(
  input: Pick<
    NotificationRoutingInput,
    'tenantId' | 'customerId' | 'notificationType' | 'occurrenceId'
  >,
): string {
  if (!validIdentity(input))
    throw new TypeError('Invalid notification identity fields');
  return [
    input.tenantId,
    input.customerId,
    input.notificationType,
    input.occurrenceId,
  ]
    .map((s) => `${s.length}:${s}`)
    .join('');
}
const result = (
  input: NotificationRoutingInput,
  action: RoutingDecision['action'],
  reason: RouteReason,
  channel?: NotificationChannel,
): RoutingDecision => ({
  action,
  reason,
  identity: validIdentity(input) ? notificationIdentity(input) : null,
  ...(channel ? { channel } : {}),
});
function validFallbackShape(value: unknown): value is FallbackAuthorization {
  if (!value || typeof value !== 'object') return false;
  const a = value as FallbackAuthorization;
  return (
    typeof a.authorized === 'boolean' &&
    isString(a.tenantId) &&
    isString(a.customerId) &&
    a.channel === 'sms' &&
    a.purpose === 'transactional-notifications' &&
    isType(a.notificationType) &&
    typeof a.validFrom === 'number' &&
    (a.validUntil === undefined || typeof a.validUntil === 'number') &&
    ['customer-direct', 'staff-assisted'].includes(a.attribution) &&
    typeof a.directCustomerEvidence === 'boolean'
  );
}
function validFallback(
  a: FallbackAuthorization,
  input: NotificationRoutingInput,
): boolean {
  return (
    validFallbackShape(a) &&
    a.authorized &&
    a.tenantId === input.tenantId &&
    a.customerId === input.customerId &&
    a.channel === 'sms' &&
    a.purpose === 'transactional-notifications' &&
    a.notificationType === input.notificationType &&
    Number.isFinite(a.validFrom) &&
    a.validFrom <= input.now &&
    (a.validUntil === undefined ||
      (Number.isFinite(a.validUntil) && input.now < a.validUntil)) &&
    (a.attribution === 'customer-direct' ||
      (a.attribution === 'staff-assisted' && a.directCustomerEvidence))
  );
}
const validEnum = (v: unknown, values: readonly string[]): boolean =>
  typeof v === 'string' && values.includes(v);
export function decideNotificationRoute(
  input: NotificationRoutingInput,
): RoutingDecision {
  if (!input || !validIdentity(input))
    return result(
      input,
      'reject',
      input && !isType(input.notificationType)
        ? 'INVALID_NOTIFICATION_TYPE'
        : 'INVALID_IDENTITY',
    );
  if (
    typeof input.now === 'number' &&
    Number.isFinite(input.now) &&
    input.now < 0
  )
    return result(input, 'reject', 'INVALID_TIME');
  const commonEvidence: unknown[] = [
    input.preference,
    input.sourceEligible,
    input.sourceTimingEligible,
    input.previousRoute,
    input.submission,
    input.reservation,
    input.priorIntent,
    input.priorIntentIdentity,
    input.previousRouteIdentity,
  ];
  if (
    commonEvidence.some((e) => !isEvidence(e)) ||
    !known(input.preference) ||
    !known(input.sourceEligible) ||
    !known(input.sourceTimingEligible) ||
    !known(input.previousRoute) ||
    !known(input.submission) ||
    !known(input.reservation) ||
    !known(input.priorIntent) ||
    !known(input.priorIntentIdentity) ||
    !known(input.previousRouteIdentity) ||
    typeof input.sourceEligible.value !== 'boolean' ||
    typeof input.sourceTimingEligible.value !== 'boolean' ||
    !Number.isFinite(input.now) ||
    !Number.isInteger(input.currentNoticeVersion) ||
    input.currentNoticeVersion < 1
  )
    return result(input, 'reject', 'UNKNOWN_EVIDENCE');
  if (
    (input.preference.value !== null && !isChannel(input.preference.value)) ||
    !validEnum(input.submission.value, [
      'never-submitted',
      'reserved-inconclusive',
      'in-flight',
      'provider-accepted',
      'outcome-unknown',
      'confirmed-non-submission',
    ]) ||
    !validEnum(input.reservation.value, [
      'none',
      'active',
      'conflict',
      'unknown',
    ]) ||
    !validEnum(input.priorIntent.value, [
      'none',
      'duplicate',
      'already-submitted',
      'conflict',
    ]) ||
    (input.previousRoute.value !== null &&
      !isChannel(input.previousRoute.value)) ||
    (input.priorIntentIdentity.value !== null &&
      typeof input.priorIntentIdentity.value !== 'string') ||
    (input.previousRouteIdentity.value !== null &&
      typeof input.previousRouteIdentity.value !== 'string')
  )
    return result(input, 'reject', 'UNKNOWN_EVIDENCE');
  const identity = notificationIdentity(input);
  if (
    (input.priorIntent.value === 'none' &&
      input.priorIntentIdentity.value !== null) ||
    (input.priorIntent.value !== 'none' &&
      input.priorIntentIdentity.value !== identity) ||
    (input.previousRoute.value === null
      ? input.previousRouteIdentity.value !== null
      : input.previousRouteIdentity.value !== identity)
  )
    return result(input, 'reject', 'PRIOR_INTENT_IDENTITY_MISMATCH');
  const pref = input.preference.value;
  if (
    input.priorIntent.value === 'conflict' ||
    input.reservation.value === 'conflict'
  )
    return result(input, 'reconcile', 'CONFLICTING_INTENT');
  if (input.priorIntent.value === 'duplicate')
    return result(input, 'reject', 'DUPLICATE_INTENT');
  if (
    input.priorIntent.value === 'already-submitted' ||
    input.submission.value === 'provider-accepted'
  )
    return result(input, 'reconcile', 'ALREADY_SUBMITTED');
  const state = input.submission.value;
  if (
    state === 'reserved-inconclusive' ||
    state === 'in-flight' ||
    state === 'outcome-unknown' ||
    input.reservation.value === 'active' ||
    input.reservation.value === 'unknown'
  )
    return result(input, 'reconcile', 'RECONCILIATION_REQUIRED');
  if (pref === null)
    return result(input, 'select-preference', 'PREFERENCE_REQUIRED');
  if (!input.sourceEligible.value)
    return result(input, 'reject', 'SOURCE_INELIGIBLE');
  if (!input.sourceTimingEligible.value)
    return result(input, 'reject', 'SOURCE_TIMING_INELIGIBLE');
  if (pref === 'email')
    return result(input, 'reject', 'EMAIL_CHANNEL_UNAVAILABLE');
  if (pref === 'none') return result(input, 'reject', 'PREFERENCE_DECLINED');
  const fromWa = input.previousRoute.value === 'whatsapp';
  const fromSms = input.previousRoute.value === 'sms';
  const confirmedNoSubmit =
    state === 'confirmed-non-submission' &&
    known(input.nonSubmissionConfirmed) &&
    input.nonSubmissionConfirmed.value === true &&
    input.reservation.value === 'none';
  const neverAttempted =
    state === 'never-submitted' && input.reservation.value === 'none';
  const noCallProven = confirmedNoSubmit || neverAttempted;
  if (fromSms && pref === 'whatsapp')
    return result(input, 'reject', 'PREFERENCE_INVALID');
  const smsValues = (
    needsFallback: boolean,
  ): { available: boolean; unknown: boolean; reason: RouteReason } => {
    if (
      !known(input.smsEligibility) ||
      !known(input.smsTemplateAvailable) ||
      !known(input.smsChannelAvailable)
    )
      return { available: false, unknown: true, reason: 'UNKNOWN_EVIDENCE' };
    if (
      typeof input.smsEligibility.value !== 'boolean' ||
      typeof input.smsTemplateAvailable.value !== 'boolean' ||
      typeof input.smsChannelAvailable.value !== 'boolean'
    )
      return { available: false, unknown: true, reason: 'UNKNOWN_EVIDENCE' };
    if (!input.smsEligibility.value)
      return { available: false, unknown: false, reason: 'SMS_INELIGIBLE' };
    if (!input.smsTemplateAvailable.value)
      return {
        available: false,
        unknown: false,
        reason: 'SMS_TEMPLATE_UNAVAILABLE',
      };
    if (!input.smsChannelAvailable.value)
      return {
        available: false,
        unknown: false,
        reason: 'SMS_CHANNEL_UNAVAILABLE',
      };
    return {
      available: true,
      unknown: false,
      reason: needsFallback ? 'FALLBACK_NOT_AUTHORIZED' : 'ROUTE_SELECTED',
    };
  };
  if (pref === 'sms' && !fromWa) {
    const sms = smsValues(false);
    if (sms.unknown) return result(input, 'reject', sms.reason);
    if (!sms.available) return result(input, 'reject', sms.reason);
    return result(input, 'route', 'ROUTE_SELECTED', 'sms');
  }
  const routeFallback = (): RoutingDecision => {
    const required: unknown[] = [
      input.fallbackAuthorization,
      input.operationalFallbackPermitted,
      input.smsEligibility,
      input.smsTemplateAvailable,
      input.smsChannelAvailable,
      input.emergencyDisabled,
    ];
    if (
      required.some((e) => !isEvidence(e)) ||
      !known(input.fallbackAuthorization) ||
      !known(input.operationalFallbackPermitted) ||
      !known(input.smsEligibility) ||
      !known(input.smsTemplateAvailable) ||
      !known(input.smsChannelAvailable) ||
      !known(input.emergencyDisabled)
    )
      return result(input, 'reject', 'UNKNOWN_EVIDENCE');
    if (
      typeof input.operationalFallbackPermitted.value !== 'boolean' ||
      typeof input.emergencyDisabled.value !== 'boolean' ||
      typeof input.smsEligibility.value !== 'boolean' ||
      typeof input.smsTemplateAvailable.value !== 'boolean' ||
      typeof input.smsChannelAvailable.value !== 'boolean'
    )
      return result(input, 'reject', 'UNKNOWN_EVIDENCE');
    if (
      state === 'confirmed-non-submission' &&
      (!known(input.nonSubmissionConfirmed) ||
        input.nonSubmissionConfirmed.value !== true)
    )
      return result(
        input,
        'reject',
        !known(input.nonSubmissionConfirmed)
          ? 'UNKNOWN_EVIDENCE'
          : 'FALLBACK_REQUIRES_NON_SUBMISSION',
      );
    if (!noCallProven)
      return result(input, 'reject', 'FALLBACK_REQUIRES_NON_SUBMISSION');
    if (!validFallbackShape(input.fallbackAuthorization.value))
      return result(input, 'reject', 'UNKNOWN_EVIDENCE');
    if (!validFallback(input.fallbackAuthorization.value, input))
      return result(input, 'reject', 'FALLBACK_NOT_AUTHORIZED');
    const sms = smsValues(true);
    if (sms.unknown) return result(input, 'reject', sms.reason);
    if (!sms.available) return result(input, 'reject', sms.reason);
    if (!input.operationalFallbackPermitted.value)
      return result(input, 'reject', 'FALLBACK_NOT_AUTHORIZED');
    if (input.emergencyDisabled.value) {
      if (
        !known(input.emergencyFallbackEnabled) ||
        typeof input.emergencyFallbackEnabled.value !== 'boolean'
      )
        return result(input, 'reject', 'UNKNOWN_EVIDENCE');
      if (!input.emergencyFallbackEnabled.value)
        return result(input, 'reject', 'EMERGENCY_DISABLED');
    }
    return result(input, 'route', 'ROUTE_SELECTED', 'sms');
  };
  if (fromWa && pref === 'sms') return routeFallback();
  // WhatsApp preference or a prior WhatsApp route requires current WA evidence before deciding whether fallback is needed.
  const waEvidence = [
    input.whatsappConsent,
    input.whatsappEnvironmentEnabled,
    input.whatsappTenantEnabled,
    input.emergencyDisabled,
    input.whatsappTemplateAvailable,
    input.whatsappChannelAvailable,
  ];
  if (
    waEvidence.some((e) => !isEvidence(e)) ||
    !known(input.whatsappConsent) ||
    !known(input.whatsappEnvironmentEnabled) ||
    !known(input.whatsappTenantEnabled) ||
    !known(input.emergencyDisabled) ||
    !known(input.whatsappTemplateAvailable) ||
    !known(input.whatsappChannelAvailable)
  )
    return result(input, 'reject', 'UNKNOWN_EVIDENCE');
  const waBooleans = [
    input.whatsappEnvironmentEnabled.value,
    input.whatsappTenantEnabled.value,
    input.emergencyDisabled.value,
    input.whatsappTemplateAvailable.value,
    input.whatsappChannelAvailable.value,
  ];
  if (
    waBooleans.some((v) => typeof v !== 'boolean') ||
    !validConsentShape(input.whatsappConsent.value)
  )
    return result(input, 'reject', 'UNKNOWN_EVIDENCE');
  const consent = consentApplies(
    input.whatsappConsent.value,
    input.tenantId,
    input.customerId,
    input.now,
    input.currentNoticeVersion,
  );
  const waAvailable =
    consent &&
    input.whatsappEnvironmentEnabled.value &&
    input.whatsappTenantEnabled.value &&
    !input.emergencyDisabled.value &&
    input.whatsappTemplateAvailable.value &&
    input.whatsappChannelAvailable.value;
  if (
    fromWa &&
    state === 'confirmed-non-submission' &&
    !known(input.nonSubmissionConfirmed)
  )
    return result(input, 'reject', 'UNKNOWN_EVIDENCE');
  if (fromWa && !noCallProven)
    return result(input, 'reject', 'FALLBACK_REQUIRES_NON_SUBMISSION');
  if (pref === 'whatsapp' && !fromWa && waAvailable)
    return result(input, 'route', 'ROUTE_SELECTED', 'whatsapp');
  if (fromWa && pref === 'whatsapp' && waAvailable)
    return result(input, 'route', 'ROUTE_SELECTED', 'whatsapp');
  return routeFallback();
}
// Pure decision only: durable uniqueness and atomic reservations belong to persistence.
