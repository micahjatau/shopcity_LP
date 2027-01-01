import {
  assessWhatsAppSpend,
  FailClosedWhatsAppSpendGuard,
  type WhatsAppSpendPolicy,
} from './whatsapp-spending.guard';

const policy: WhatsAppSpendPolicy = {
  approved: true,
  currency: 'NGN',
  priceSourceVersion: 'synthetic-v1',
  periodStart: new Date('2026-12-01T00:00:00.000Z'),
  periodEnd: new Date('2027-01-01T00:00:00.000Z'),
  unitCostMinorUnits: '25',
  hardLimitMinorUnits: '100',
  softLimitMinorUnits: '75',
};
const now = new Date('2026-12-22T00:00:00.000Z');

describe('assessWhatsAppSpend', () => {
  it('uses integer minor units and permits the exact hard-cap boundary', () => {
    expect(
      assessWhatsAppSpend({
        policy,
        accruedSpendMinorUnits: '50',
        requestedMessages: 2,
        now,
      }),
    ).toEqual({
      status: 'AUTHORIZED',
      projectedSpendMinorUnits: '100',
      softThresholdReached: true,
    });
  });

  it('blocks one minor unit over the hard cap without changing accrued state', () => {
    expect(
      assessWhatsAppSpend({
        policy: { ...policy, unitCostMinorUnits: '26' },
        accruedSpendMinorUnits: '75',
        requestedMessages: 1,
        now,
      }),
    ).toMatchObject({ status: 'BLOCKED_HARD_LIMIT' });
  });

  it('treats the spend-period start as inclusive and the end as exclusive', () => {
    const assessAt = (at: Date) =>
      assessWhatsAppSpend({
        policy,
        accruedSpendMinorUnits: '0',
        requestedMessages: 1,
        now: at,
      }).status;

    expect(assessAt(policy.periodStart)).toBe('AUTHORIZED');
    expect(assessAt(new Date(policy.periodEnd.getTime() - 1))).toBe(
      'AUTHORIZED',
    );
    expect(assessAt(new Date(policy.periodStart.getTime() - 1))).toBe(
      'BLOCKED_OUTSIDE_PERIOD',
    );
    expect(assessAt(policy.periodEnd)).toBe('BLOCKED_OUTSIDE_PERIOD');
  });

  it('blocks missing approval and malformed, floating-point, or stale policy values', () => {
    expect(
      assessWhatsAppSpend({
        policy: { ...policy, approved: false },
        accruedSpendMinorUnits: '0',
        requestedMessages: 1,
        now,
      }).status,
    ).toBe('BLOCKED_UNAPPROVED');
    expect(
      assessWhatsAppSpend({
        policy: { ...policy, unitCostMinorUnits: '1.5' },
        accruedSpendMinorUnits: '0',
        requestedMessages: 1,
        now,
      }).status,
    ).toBe('BLOCKED_INVALID_POLICY');
    expect(
      assessWhatsAppSpend({
        policy,
        accruedSpendMinorUnits: '0',
        requestedMessages: 1,
        now: policy.periodEnd,
      }).status,
    ).toBe('BLOCKED_OUTSIDE_PERIOD');
  });

  it('does not round or implicitly convert an unapproved FX amount', () => {
    expect(
      assessWhatsAppSpend({
        policy: {
          ...policy,
          currency: 'USD',
          unitCostMinorUnits: '25.5',
        },
        accruedSpendMinorUnits: '0',
        requestedMessages: 1,
        now,
      }).status,
    ).toBe('BLOCKED_INVALID_POLICY');
  });

  it('keeps the production spend guard fail-closed when no ledger is wired', async () => {
    const guard = new FailClosedWhatsAppSpendGuard();
    await expect(
      guard.authorize({
        tenantId: 'tenant-synthetic',
        messageId: 'message-synthetic',
      }),
    ).resolves.toEqual({
      allowed: false,
      reasonCode: 'whatsapp.spend_policy_unavailable',
    });
  });
});
