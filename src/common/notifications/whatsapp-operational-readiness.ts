export const WHATSAPP_OPERATIONAL_DECISIONS = [
  'CONTROL_OPERATORS_AND_SCOPE',
  'PRIVACY_PURPOSE_ACCESS_AND_RETENTION',
  'SECRET_CUSTODY_AND_ROTATION',
  'CAPACITY_SLO_ALERTING_AND_RECOVERY',
  'PRICING_CURRENCY_AND_SPEND_LIMITS',
  'INCIDENT_AUTHORITY_AND_RESPONSE',
] as const;

export const WHATSAPP_OPERATIONAL_WEBHOOK_LIMIT_KEYS = [
  'rateLimit',
  'rateWindowMs',
  'maxConcurrentRequests',
  'concurrencyLeaseMs',
  'maxPendingPerIntegration',
  'maxRetainedInboxRowsPerIntegration',
  'workerBatchSize',
] as const;

export type WhatsAppOperationalDecision =
  (typeof WHATSAPP_OPERATIONAL_DECISIONS)[number];

export type WhatsAppDecisionEvidence = Readonly<{
  approverId: string;
  approvedAt: Date;
  decisionValue: string;
  sourceReference: string;
}>;

export type WhatsAppOperationalWebhookLimits = Readonly<
  Record<
    (typeof WHATSAPP_OPERATIONAL_WEBHOOK_LIMIT_KEYS)[number],
    number | null
  >
>;

export type WhatsAppOperationalReadinessInput = Readonly<{
  decisions: Partial<
    Record<WhatsAppOperationalDecision, WhatsAppDecisionEvidence | null>
  >;
  outboundDispatchEnabled: boolean;
  secretResolutionAvailable: boolean;
  webhookLimits: Partial<WhatsAppOperationalWebhookLimits> | null;
  retentionPolicyApproved: boolean;
}>;

export type WhatsAppOperationalReadiness = Readonly<{
  status: 'READY_FOR_SEPARATE_RELEASE_REVIEW' | 'NOT_READY';
  dispatchState: 'DISABLED' | 'ENABLED' | 'UNKNOWN';
  releaseAuthorization: 'NOT_GRANTED_BY_THIS_CHECK';
  outboundDisableDoesNotDisableStatusIntake: true;
  blockers: readonly string[];
}>;

/**
 * Reports explicit owner evidence and operational prerequisites only. It never
 * enables dispatch, resolves secrets, changes limits, or grants release approval.
 */
export function assessWhatsAppOperationalReadiness(
  input: unknown,
): WhatsAppOperationalReadiness {
  const blockers: string[] = [];
  if (!isRecord(input)) {
    return notReady('READINESS_INPUT_INVALID', 'UNKNOWN');
  }

  const decisions = isRecord(input.decisions) ? input.decisions : {};
  if (!isRecord(input.decisions)) blockers.push('DECISION_RECORD_INVALID');
  for (const decision of WHATSAPP_OPERATIONAL_DECISIONS) {
    if (!hasApprovedDecisionEvidence(decisions[decision])) {
      blockers.push(`OWNER_DECISION_REQUIRED:${decision}`);
    }
  }

  if (input.secretResolutionAvailable !== true) {
    blockers.push('SECRET_RESOLUTION_UNAVAILABLE');
  }
  if (!hasFinitePositiveWebhookLimits(input.webhookLimits)) {
    blockers.push('WEBHOOK_LIMITS_MISSING_OR_INVALID');
  }
  if (input.retentionPolicyApproved !== true) {
    blockers.push('RETENTION_POLICY_UNAPPROVED');
  }

  const dispatchState =
    input.outboundDispatchEnabled === true
      ? 'ENABLED'
      : input.outboundDispatchEnabled === false
        ? 'DISABLED'
        : 'UNKNOWN';
  if (dispatchState === 'UNKNOWN') blockers.push('DISPATCH_STATE_INVALID');

  return {
    status:
      blockers.length === 0 ? 'READY_FOR_SEPARATE_RELEASE_REVIEW' : 'NOT_READY',
    dispatchState,
    releaseAuthorization: 'NOT_GRANTED_BY_THIS_CHECK',
    outboundDisableDoesNotDisableStatusIntake: true,
    blockers,
  };
}

function notReady(
  blocker: string,
  dispatchState: WhatsAppOperationalReadiness['dispatchState'],
): WhatsAppOperationalReadiness {
  return {
    status: 'NOT_READY',
    dispatchState,
    releaseAuthorization: 'NOT_GRANTED_BY_THIS_CHECK',
    outboundDisableDoesNotDisableStatusIntake: true,
    blockers: [blocker],
  };
}

function hasApprovedDecisionEvidence(
  evidence: unknown,
): evidence is WhatsAppDecisionEvidence {
  return (
    isRecord(evidence) &&
    typeof evidence.approverId === 'string' &&
    evidence.approverId.trim().length > 0 &&
    evidence.approvedAt instanceof Date &&
    Number.isFinite(evidence.approvedAt.getTime()) &&
    typeof evidence.decisionValue === 'string' &&
    evidence.decisionValue.trim().length > 0 &&
    typeof evidence.sourceReference === 'string' &&
    evidence.sourceReference.trim().length > 0
  );
}

function hasFinitePositiveWebhookLimits(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return WHATSAPP_OPERATIONAL_WEBHOOK_LIMIT_KEYS.every((key) => {
    const limit = value[key];
    return (
      Number.isSafeInteger(limit) && typeof limit === 'number' && limit > 0
    );
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
