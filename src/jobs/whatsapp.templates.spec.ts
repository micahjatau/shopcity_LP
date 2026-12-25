import {
  buildWhatsAppBodyParameters,
  buildWhatsAppTemplateParameterValues,
  getWhatsAppTemplateContentHash,
  matchesWhatsAppExpectedParameters,
  WHATSAPP_TEMPLATE_REGISTRY,
  WhatsAppTemplateInputError,
} from './whatsapp.templates';

describe('WhatsApp template contracts', () => {
  it('covers exactly the six existing transactional notification types without claiming approval metadata', () => {
    expect(Object.keys(WHATSAPP_TEMPLATE_REGISTRY).sort()).toEqual([
      'balance-adjusted',
      'card-replaced',
      'credit-expiry-reminder-v1',
      'earn-confirmed',
      'redemption-confirmed',
      'transaction-reversed',
    ]);
    for (const contract of Object.values(WHATSAPP_TEMPLATE_REGISTRY)) {
      expect(contract.version).toBe(1);
      expect(contract.parameterFormat).toBe('POSITIONAL');
      expect(contract.proposedLanguage).toBeNull();
      expect(contract.proposedCategory).toBeNull();
      expect(getWhatsAppTemplateContentHash(contract.notificationType)).toMatch(
        /^[a-f0-9]{64}$/,
      );
    }
  });

  it('maps earning and redemption amounts using integer kobo arithmetic and the declared order', () => {
    expect(
      buildWhatsAppBodyParameters({
        notificationType: 'earn-confirmed',
        variables: { receiptId: 'RCPT-TEST-01', creditKobo: 15001n },
      }),
    ).toEqual([
      { type: 'text', text: 'RCPT-TEST-01' },
      { type: 'text', text: 'NGN 150.01' },
    ]);

    expect(
      buildWhatsAppTemplateParameterValues({
        notificationType: 'redemption-confirmed',
        variables: {
          redeemedKobo: '10000',
          receiptId: 'RCPT-TEST-02',
          remainingBalanceKobo: 0n,
        },
      }),
    ).toEqual({
      redeemedAmount: 'NGN 100.00',
      receiptId: 'RCPT-TEST-02',
      remainingBalance: 'NGN 0.00',
    });
  });

  it('maps reversal, adjustment, card replacement and expiry values to typed positional variables', () => {
    expect(
      buildWhatsAppTemplateParameterValues({
        notificationType: 'transaction-reversed',
        variables: { transactionId: 'TXN-TEST-03', receiptId: 'RCPT-TEST-03' },
      }),
    ).toEqual({ transactionReference: 'TXN-TEST-03' });
    expect(
      buildWhatsAppTemplateParameterValues({
        notificationType: 'balance-adjusted',
        variables: {
          transactionId: 'TXN-TEST-04',
          kind: 'DEBIT',
          amountKobo: '12345',
        },
      }),
    ).toEqual({
      changeDirection: 'reduced',
      amount: 'NGN 123.45',
      transactionReference: 'TXN-TEST-04',
    });
    expect(
      buildWhatsAppBodyParameters({
        notificationType: 'card-replaced',
        variables: { replacementSerialSuffix: 'AB12' },
      }),
    ).toEqual([{ type: 'text', text: 'AB12' }]);
    expect(
      buildWhatsAppTemplateParameterValues({
        notificationType: 'credit-expiry-reminder-v1',
        variables: {
          totalExpiringKobo: 10001n,
          earliestExpiresAt: '2026-12-28T00:00:00.000Z',
          latestExpiresAt: '2027-01-02T00:00:00.000Z',
        },
      }),
    ).toEqual({
      totalExpiring: 'NGN 100.01',
      earliestExpiresAt: '2026-12-28T00:00:00.000Z',
      latestExpiresAt: '2027-01-02T00:00:00.000Z',
    });
  });

  it('rejects invalid amounts, missing references, unsafe text, and reversed expiry bounds', () => {
    const invalidInputs = [
      {
        notificationType: 'earn-confirmed' as const,
        variables: { receiptId: 'R', creditKobo: '1.2' },
      },
      {
        notificationType: 'earn-confirmed' as const,
        variables: { receiptId: 'R', creditKobo: '-10' },
      },
      {
        notificationType: 'transaction-reversed' as const,
        variables: { transactionId: null, receiptId: null },
      },
      {
        notificationType: 'card-replaced' as const,
        variables: { replacementSerialSuffix: 'bad\nvalue' },
      },
      {
        notificationType: 'credit-expiry-reminder-v1' as const,
        variables: {
          totalExpiringKobo: '1',
          earliestExpiresAt: '2027-01-03T00:00:00.000Z',
          latestExpiresAt: '2027-01-02T00:00:00.000Z',
        },
      },
    ];
    for (const input of invalidInputs) {
      expect(() => buildWhatsAppTemplateParameterValues(input)).toThrow(
        WhatsAppTemplateInputError,
      );
    }
  });

  it('requires an exact ordered expected-parameter mapping', () => {
    expect(
      matchesWhatsAppExpectedParameters('redemption-confirmed', [
        'redeemedAmount',
        'receiptId',
        'remainingBalance',
      ]),
    ).toBe(true);
    expect(
      matchesWhatsAppExpectedParameters('redemption-confirmed', [
        'receiptId',
        'redeemedAmount',
        'remainingBalance',
      ]),
    ).toBe(false);
    expect(
      matchesWhatsAppExpectedParameters('earn-confirmed', 'receiptId'),
    ).toBe(false);
  });
});
