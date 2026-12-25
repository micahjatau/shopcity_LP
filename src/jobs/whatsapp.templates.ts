import { createHash } from 'node:crypto';
import type { NotificationType } from '../common/notifications/notification-routing.policy';

export type WhatsAppTemplateContract = Readonly<{
  notificationType: NotificationType;
  proposedName: string;
  proposedLanguage: null;
  proposedCategory: null;
  version: 1;
  parameterFormat: 'POSITIONAL';
  expectedParameters: readonly string[];
  proposedBody: string;
}>;

const contract = <T extends WhatsAppTemplateContract>(value: T): T => value;

export const WHATSAPP_TEMPLATE_REGISTRY = {
  'earn-confirmed': contract({
    notificationType: 'earn-confirmed',
    proposedName: 'shopcity_earn_confirmed_v1',
    proposedLanguage: null,
    proposedCategory: null,
    version: 1,
    parameterFormat: 'POSITIONAL',
    expectedParameters: ['receiptId', 'creditAmount'],
    proposedBody: 'ShopCity: Your receipt {{1}} earned {{2}}.',
  }),
  'redemption-confirmed': contract({
    notificationType: 'redemption-confirmed',
    proposedName: 'shopcity_redemption_confirmed_v1',
    proposedLanguage: null,
    proposedCategory: null,
    version: 1,
    parameterFormat: 'POSITIONAL',
    expectedParameters: ['redeemedAmount', 'receiptId', 'remainingBalance'],
    proposedBody:
      'ShopCity: Redeemed {{1}} from receipt {{2}}. Remaining balance {{3}}.',
  }),
  'transaction-reversed': contract({
    notificationType: 'transaction-reversed',
    proposedName: 'shopcity_transaction_reversed_v1',
    proposedLanguage: null,
    proposedCategory: null,
    version: 1,
    parameterFormat: 'POSITIONAL',
    expectedParameters: ['transactionReference'],
    proposedBody: 'ShopCity: Your transaction {{1}} was reversed.',
  }),
  'balance-adjusted': contract({
    notificationType: 'balance-adjusted',
    proposedName: 'shopcity_balance_adjusted_v1',
    proposedLanguage: null,
    proposedCategory: null,
    version: 1,
    parameterFormat: 'POSITIONAL',
    expectedParameters: ['changeDirection', 'amount', 'transactionReference'],
    proposedBody:
      'ShopCity: Your balance was {{1}} by {{2}} for transaction {{3}}.',
  }),
  'card-replaced': contract({
    notificationType: 'card-replaced',
    proposedName: 'shopcity_card_replaced_v1',
    proposedLanguage: null,
    proposedCategory: null,
    version: 1,
    parameterFormat: 'POSITIONAL',
    expectedParameters: ['replacementSerialSuffix'],
    proposedBody:
      'ShopCity: Your loyalty card ending {{1}} was replaced. If you did not request this, contact ShopCity.',
  }),
  'credit-expiry-reminder-v1': contract({
    notificationType: 'credit-expiry-reminder-v1',
    proposedName: 'shopcity_credit_expiry_reminder_v1',
    proposedLanguage: null,
    proposedCategory: null,
    version: 1,
    parameterFormat: 'POSITIONAL',
    expectedParameters: [
      'totalExpiring',
      'earliestExpiresAt',
      'latestExpiresAt',
    ],
    proposedBody: 'ShopCity: {{1}} expires soon. Expiry window {{2}} to {{3}}.',
  }),
} satisfies Record<NotificationType, WhatsAppTemplateContract>;

export type WhatsAppTemplateInput =
  | {
      notificationType: 'earn-confirmed';
      variables: { receiptId: string; creditKobo: string | bigint };
    }
  | {
      notificationType: 'redemption-confirmed';
      variables: {
        redeemedKobo: string | bigint;
        receiptId: string;
        remainingBalanceKobo: string | bigint;
      };
    }
  | {
      notificationType: 'transaction-reversed';
      variables: { transactionId?: string | null; receiptId?: string | null };
    }
  | {
      notificationType: 'balance-adjusted';
      variables: {
        transactionId: string;
        kind: 'CREDIT' | 'DEBIT';
        amountKobo: string | bigint;
      };
    }
  | {
      notificationType: 'card-replaced';
      variables: { replacementSerialSuffix: string };
    }
  | {
      notificationType: 'credit-expiry-reminder-v1';
      variables: {
        totalExpiringKobo: string | bigint;
        earliestExpiresAt: string;
        latestExpiresAt: string;
      };
    };

export class WhatsAppTemplateInputError extends Error {
  constructor() {
    super('WhatsApp template input is invalid');
    this.name = 'WhatsAppTemplateInputError';
  }
}

export function getWhatsAppTemplateContract(
  notificationType: NotificationType,
): WhatsAppTemplateContract {
  return WHATSAPP_TEMPLATE_REGISTRY[notificationType];
}

export function buildWhatsAppTemplateParameterValues(
  input: WhatsAppTemplateInput,
): Readonly<Record<string, string>> {
  switch (input.notificationType) {
    case 'earn-confirmed':
      return {
        receiptId: requiredText(input.variables.receiptId),
        creditAmount: formatKobo(input.variables.creditKobo, false),
      };
    case 'redemption-confirmed':
      return {
        redeemedAmount: formatKobo(input.variables.redeemedKobo, false),
        receiptId: requiredText(input.variables.receiptId),
        remainingBalance: formatKobo(
          input.variables.remainingBalanceKobo,
          true,
        ),
      };
    case 'transaction-reversed': {
      const transactionReference =
        optionalText(input.variables.transactionId) ??
        optionalText(input.variables.receiptId);
      if (!transactionReference) throw new WhatsAppTemplateInputError();
      return { transactionReference };
    }
    case 'balance-adjusted':
      return {
        changeDirection:
          input.variables.kind === 'CREDIT'
            ? 'increased'
            : input.variables.kind === 'DEBIT'
              ? 'reduced'
              : invalidInput(),
        amount: formatKobo(input.variables.amountKobo, false),
        transactionReference: requiredText(input.variables.transactionId),
      };
    case 'card-replaced':
      return {
        replacementSerialSuffix: requiredText(
          input.variables.replacementSerialSuffix,
        ),
      };
    case 'credit-expiry-reminder-v1': {
      const earliestExpiresAt = normalizeIsoDate(
        input.variables.earliestExpiresAt,
      );
      const latestExpiresAt = normalizeIsoDate(input.variables.latestExpiresAt);
      if (Date.parse(earliestExpiresAt) > Date.parse(latestExpiresAt)) {
        throw new WhatsAppTemplateInputError();
      }
      return {
        totalExpiring: formatKobo(input.variables.totalExpiringKobo, false),
        earliestExpiresAt,
        latestExpiresAt,
      };
    }
  }
}

export function buildWhatsAppBodyParameters(
  input: WhatsAppTemplateInput,
): ReadonlyArray<{ type: 'text'; text: string }> {
  const template = getWhatsAppTemplateContract(input.notificationType);
  const values = buildWhatsAppTemplateParameterValues(input);
  const names = Object.keys(values).sort();
  const expectedNames = [...template.expectedParameters].sort();
  if (
    names.length !== expectedNames.length ||
    names.some((name, index) => name !== expectedNames[index])
  ) {
    throw new WhatsAppTemplateInputError();
  }
  return template.expectedParameters.map((name) => ({
    type: 'text',
    text: values[name],
  }));
}

export function getWhatsAppTemplateContentHash(
  notificationType: NotificationType,
): string {
  return createHash('sha256')
    .update(getWhatsAppTemplateContract(notificationType).proposedBody, 'utf8')
    .digest('hex');
}

export function matchesWhatsAppExpectedParameters(
  notificationType: NotificationType,
  value: unknown,
): boolean {
  if (
    !Array.isArray(value) ||
    value.some((entry) => typeof entry !== 'string')
  ) {
    return false;
  }
  const expected =
    getWhatsAppTemplateContract(notificationType).expectedParameters;
  return (
    value.length === expected.length &&
    value.every((entry, index) => entry === expected[index])
  );
}

function formatKobo(value: string | bigint, allowZero: boolean): string {
  let amount: bigint;
  try {
    if (typeof value === 'bigint') {
      amount = value;
    } else if (/^\d+$/.test(value)) {
      amount = BigInt(value);
    } else {
      throw new WhatsAppTemplateInputError();
    }
  } catch {
    throw new WhatsAppTemplateInputError();
  }
  if (amount < 0n || (!allowZero && amount === 0n)) {
    throw new WhatsAppTemplateInputError();
  }
  return `NGN ${amount / 100n}.${(amount % 100n).toString().padStart(2, '0')}`;
}

function requiredText(value: string): string {
  const normalized = optionalText(value);
  if (!normalized) throw new WhatsAppTemplateInputError();
  return normalized;
}

function optionalText(value: string | null | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim();
  if (
    !normalized ||
    normalized.length > 512 ||
    hasControlCharacters(normalized)
  ) {
    return undefined;
  }
  return normalized;
}

function hasControlCharacters(value: string): boolean {
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (codePoint !== undefined && (codePoint < 32 || codePoint === 127)) {
      return true;
    }
  }
  return false;
}

function normalizeIsoDate(value: string): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(value)) {
    throw new WhatsAppTemplateInputError();
  }
  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) throw new WhatsAppTemplateInputError();
  return new Date(timestamp).toISOString();
}

function invalidInput(): never {
  throw new WhatsAppTemplateInputError();
}
