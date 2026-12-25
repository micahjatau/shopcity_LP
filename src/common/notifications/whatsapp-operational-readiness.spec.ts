import {
  assessWhatsAppOperationalReadiness,
  WHATSAPP_OPERATIONAL_DECISIONS,
  WHATSAPP_OPERATIONAL_WEBHOOK_LIMIT_KEYS,
  type WhatsAppDecisionEvidence,
  type WhatsAppOperationalDecision,
  type WhatsAppOperationalReadinessInput,
  type WhatsAppOperationalWebhookLimits,
} from './whatsapp-operational-readiness';

const approved = Object.fromEntries(
  WHATSAPP_OPERATIONAL_DECISIONS.map((decision) => [
    decision,
    {
      approverId: `owner:${decision.toLowerCase()}`,
      approvedAt: new Date('2026-12-22T00:00:00.000Z'),
      decisionValue: `synthetic-approved-value:${decision}`,
      sourceReference: `synthetic-evidence:${decision}`,
    } satisfies WhatsAppDecisionEvidence,
  ]),
) as Record<WhatsAppOperationalDecision, WhatsAppDecisionEvidence>;

const finiteLimits = Object.fromEntries(
  WHATSAPP_OPERATIONAL_WEBHOOK_LIMIT_KEYS.map((key) => [key, 1]),
) as WhatsAppOperationalWebhookLimits;

function input(overrides: Partial<WhatsAppOperationalReadinessInput> = {}) {
  return {
    decisions: approved,
    outboundDispatchEnabled: false,
    secretResolutionAvailable: true,
    webhookLimits: finiteLimits,
    retentionPolicyApproved: true,
    ...overrides,
  };
}

describe('assessWhatsAppOperationalReadiness', () => {
  it('reports all owner approvals missing and remains not ready by default', () => {
    const result = assessWhatsAppOperationalReadiness(input({ decisions: {} }));

    expect(result.status).toBe('NOT_READY');
    expect(result.dispatchState).toBe('DISABLED');
    expect(result.releaseAuthorization).toBe('NOT_GRANTED_BY_THIS_CHECK');
    expect(result.outboundDisableDoesNotDisableStatusIntake).toBe(true);
    expect(result.blockers).toEqual(
      WHATSAPP_OPERATIONAL_DECISIONS.map(
        (decision) => `OWNER_DECISION_REQUIRED:${decision}`,
      ),
    );
  });

  it('requires complete, attributable evidence for every named decision', () => {
    const decisions: Partial<
      Record<WhatsAppOperationalDecision, WhatsAppDecisionEvidence | null>
    > = { ...approved };
    delete decisions.SECRET_CUSTODY_AND_ROTATION;
    decisions.PRICING_CURRENCY_AND_SPEND_LIMITS = {
      ...approved.PRICING_CURRENCY_AND_SPEND_LIMITS,
      sourceReference: ' ',
    };

    const result = assessWhatsAppOperationalReadiness(input({ decisions }));

    expect(result.blockers).toEqual([
      'OWNER_DECISION_REQUIRED:SECRET_CUSTODY_AND_ROTATION',
      'OWNER_DECISION_REQUIRED:PRICING_CURRENCY_AND_SPEND_LIMITS',
    ]);
    expect(result.status).toBe('NOT_READY');
  });

  it('treats malformed top-level and approval evidence as not ready', () => {
    expect(assessWhatsAppOperationalReadiness(null)).toMatchObject({
      status: 'NOT_READY',
      dispatchState: 'UNKNOWN',
      blockers: ['READINESS_INPUT_INVALID'],
    });

    const decisions = {
      ...approved,
      CONTROL_OPERATORS_AND_SCOPE: {
        ...approved.CONTROL_OPERATORS_AND_SCOPE,
        approvedAt: 'not-a-date',
      },
    } as unknown as Record<
      WhatsAppOperationalDecision,
      WhatsAppDecisionEvidence
    >;

    const result = assessWhatsAppOperationalReadiness(input({ decisions }));

    expect(result.status).toBe('NOT_READY');
    expect(result.blockers).toContain(
      'OWNER_DECISION_REQUIRED:CONTROL_OPERATORS_AND_SCOPE',
    );
  });

  it.each([
    ['missing', null],
    ['non-finite', { ...finiteLimits, rateLimit: Number.NaN }],
    ['non-positive', { ...finiteLimits, workerBatchSize: 0 }],
    ['partial', { rateLimit: 1 }],
  ])('fails closed for %s webhook limits', (_case, webhookLimits) => {
    const result = assessWhatsAppOperationalReadiness(
      input({
        secretResolutionAvailable: false,
        webhookLimits:
          webhookLimits as Partial<WhatsAppOperationalWebhookLimits> | null,
        retentionPolicyApproved: false,
      }),
    );

    expect(result.status).toBe('NOT_READY');
    expect(result.blockers).toContain('SECRET_RESOLUTION_UNAVAILABLE');
    expect(result.blockers).toContain('WEBHOOK_LIMITS_MISSING_OR_INVALID');
    expect(result.blockers).toContain('RETENTION_POLICY_UNAPPROVED');
  });

  it('distinguishes disabled dispatch from prerequisites and grants no release authorization', () => {
    const disabled = assessWhatsAppOperationalReadiness(input());
    const enabled = assessWhatsAppOperationalReadiness(
      input({ outboundDispatchEnabled: true }),
    );

    expect(disabled.dispatchState).toBe('DISABLED');
    expect(enabled.dispatchState).toBe('ENABLED');
    expect(disabled.status).toBe('READY_FOR_SEPARATE_RELEASE_REVIEW');
    expect(enabled.status).toBe('READY_FOR_SEPARATE_RELEASE_REVIEW');
    expect(disabled.releaseAuthorization).toBe('NOT_GRANTED_BY_THIS_CHECK');
    expect(enabled.releaseAuthorization).toBe('NOT_GRANTED_BY_THIS_CHECK');
  });
});
