import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import { AuditService } from '../src/modules/audit/audit.service';
import type { AuthContext } from '../src/common/auth/session.types';
import {
  CustomerNotificationPreferenceService,
  type CustomerAuthorizationEvidenceRequest,
  type CustomerAuthorizationEvidenceVerifier,
  type InitialNotificationRegistration,
  type VerifiedCustomerAuthorizationEvidence,
} from '../src/common/notifications/customer-notification-preference.service';
import { CustomersService } from '../src/modules/customers/customers.service';
import type {
  CustomerRegistrationEvidenceCaptureRequest,
  CustomerRegistrationNotificationEvidenceCapture,
} from '../src/modules/customers/customer-registration-notification-capture';
import { PrismaService } from '../src/database/prisma.service';

const p9DatabaseUrl = process.env.SHOPCITY_P9_P4B_DATABASE_URL;
const p4dDatabaseUrl = process.env.SHOPCITY_P4D_DATABASE_URL;
const p4bDatabaseUrl = process.env.SHOPCITY_P4B_DATABASE_URL;
const databaseUrl = p9DatabaseUrl ?? p4dDatabaseUrl ?? p4bDatabaseUrl;
const isP9Target = p9DatabaseUrl !== undefined;
if (process.env.P4D_REQUIRE_DATABASE === 'true' && !p4dDatabaseUrl) {
  throw new Error(
    'P4D_REQUIRE_DATABASE=true requires SHOPCITY_P4D_DATABASE_URL',
  );
}
if (process.env.P4B_REQUIRE_DATABASE === 'true' && !p4bDatabaseUrl) {
  throw new Error(
    'P4B_REQUIRE_DATABASE=true requires SHOPCITY_P4B_DATABASE_URL',
  );
}
const describeP4b = databaseUrl ? describe : describe.skip;
const expectedHost = isP9Target ? '172.28.254.2' : '172.30.254.2';
const expectedDatabase = isP9Target
  ? 'shopcity_p9_integrated'
  : p4dDatabaseUrl
    ? 'shopcity_p4d'
    : 'shopcity_p4b';
const expectedUser = 'p9p6b';

type Fixture = {
  tenantId: string;
  branchId: string;
  staffId: string;
  actor: AuthContext;
};

class TestOnlySyntheticEvidenceVerifier implements CustomerAuthorizationEvidenceVerifier {
  private readonly records = new Map<
    string,
    VerifiedCustomerAuthorizationEvidence
  >();

  add(evidence: VerifiedCustomerAuthorizationEvidence): void {
    this.records.set(evidence.reference, evidence);
  }

  verify(
    request: CustomerAuthorizationEvidenceRequest,
  ): Promise<VerifiedCustomerAuthorizationEvidence | null> {
    const evidence = this.records.get(request.reference);
    if (
      !evidence ||
      evidence.action !== request.action ||
      evidence.tenantId !== request.tenantId ||
      evidence.customerId !== request.customerId ||
      evidence.purpose !== request.purpose ||
      evidence.recipientPhoneE164 !== request.recipientPhoneE164 ||
      (request.notificationType !== undefined &&
        evidence.notificationType !== request.notificationType)
    ) {
      return Promise.resolve(null);
    }
    return Promise.resolve(evidence);
  }
}

class TestOnlySyntheticRegistrationCapture implements CustomerRegistrationNotificationEvidenceCapture {
  constructor(
    private readonly verifier: TestOnlySyntheticEvidenceVerifier,
    private readonly overrides: {
      unknownReference?: boolean;
      invalidEligibility?: boolean;
      wrongRecipientBinding?: boolean;
      omitFallback?: boolean;
    } = {},
  ) {}

  isReady(): boolean {
    return true;
  }

  capture(
    request: CustomerRegistrationEvidenceCaptureRequest,
  ): Promise<InitialNotificationRegistration> {
    if (this.overrides.unknownReference) {
      return Promise.resolve({
        choice: request.intent.choice,
        preferenceEvidenceReference: randomUUID(),
        ...(request.intent.choice === 'WHATSAPP'
          ? { whatsappConsentEvidenceReference: randomUUID() }
          : {}),
      });
    }

    const addEvidence = (
      action: VerifiedCustomerAuthorizationEvidence['action'],
      decision: VerifiedCustomerAuthorizationEvidence['decision'],
      notificationType?: string,
    ) => {
      const reference = randomUUID();
      const evidence: VerifiedCustomerAuthorizationEvidence = {
        reference,
        action,
        decision,
        tenantId: request.tenantId,
        customerId: request.customerId,
        purpose: 'TRANSACTIONAL_NOTIFICATIONS',
        ...(notificationType ? { notificationType } : {}),
        captureMethod: 'STAFF_ASSISTED',
        directCustomerEvidence: true,
        noticeVersion: 1,
        recipientPhoneE164: this.overrides.wrongRecipientBinding
          ? '+2348099999999'
          : request.recipientPhoneE164,
        recipientBindingReference: randomUUID(),
        ...(action === 'GRANT_WHATSAPP' || action === 'SELECT_WHATSAPP'
          ? {
              eligibilityStatus: this.overrides.invalidEligibility
                ? 'UNKNOWN'
                : 'ELIGIBLE',
              eligibilityEvidenceReference: randomUUID(),
              eligibilityCheckedAt: new Date(Date.now() - 1_000),
              eligibilityValidUntil: new Date(Date.now() + 60_000),
            }
          : {}),
      };
      this.verifier.add(evidence);
      return reference;
    };

    const choice = request.intent.choice;
    const preferenceEvidenceReference = addEvidence(
      choice === 'WHATSAPP'
        ? 'SELECT_WHATSAPP'
        : choice === 'SMS'
          ? 'SELECT_SMS'
          : choice === 'EMAIL'
            ? 'SELECT_EMAIL'
            : 'DECLINE_NOTIFICATIONS',
      choice === 'NOT_SELECTED' ? 'REFUSE' : 'AFFIRM',
    );
    const whatsappConsentEvidenceReference =
      choice === 'WHATSAPP'
        ? addEvidence('GRANT_WHATSAPP', 'AFFIRM')
        : undefined;
    const fallbackTypes = request.intent.smsFallbackNotificationTypes ?? [];
    const smsFallbackEvidence = this.overrides.omitFallback
      ? {}
      : Object.fromEntries(
          fallbackTypes.map((notificationType) => [
            notificationType,
            addEvidence('GRANT_SMS_FALLBACK', 'AFFIRM', notificationType),
          ]),
        );

    return Promise.resolve({
      choice,
      preferenceEvidenceReference,
      ...(whatsappConsentEvidenceReference
        ? { whatsappConsentEvidenceReference }
        : {}),
      ...(Object.keys(smsFallbackEvidence).length
        ? { smsFallbackEvidence }
        : {}),
    });
  }
}

let prisma: PrismaService;
let previousDatabaseUrl: string | undefined;

async function createFixture(label: string): Promise<Fixture> {
  const tenantId = randomUUID();
  const branchId = randomUUID();
  const staffId = randomUUID();
  await prisma.tenant.create({
    data: { id: tenantId, name: `p4b-${label}-${tenantId.slice(0, 8)}` },
  });
  await prisma.branch.create({
    data: { id: branchId, tenantId, name: 'P4-B synthetic branch' },
  });
  await prisma.user.create({
    data: {
      id: staffId,
      tenantId,
      branchId,
      username: `p4b-${staffId}`,
      role: 'SUPERVISOR',
      status: 'ACTIVE',
    },
  });
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  return {
    tenantId,
    branchId,
    staffId,
    actor: {
      user: {
        id: staffId,
        tenantId,
        branchId,
        role: 'SUPERVISOR',
        status: 'ACTIVE',
        tenant: { id: tenantId, status: 'ACTIVE' },
        branch: { id: branchId, status: 'ACTIVE' },
      },
      session: {
        id: randomUUID(),
        userId: staffId,
        tenantId,
        status: 'ACTIVE',
        purpose: 'USER',
        expiresAt,
      },
    } as AuthContext,
  };
}

function createServices(
  verifier: TestOnlySyntheticEvidenceVerifier,
  captureOverrides: ConstructorParameters<
    typeof TestOnlySyntheticRegistrationCapture
  >[1] = {},
  enabled = true,
) {
  const preferences = new CustomerNotificationPreferenceService(
    prisma,
    verifier,
  );
  const capture = new TestOnlySyntheticRegistrationCapture(
    verifier,
    captureOverrides,
  );
  const config = {
    get: (name: string) =>
      name === 'P4B_STAFF_REGISTRATION_CAPTURE_ENABLED' ? enabled : undefined,
  } as unknown as ConfigService;
  const customers = new CustomersService(
    prisma,
    new AuditService(prisma),
    {
      getActiveBalanceKobo: jest.fn(),
      getActiveBalancesKobo: jest.fn(),
    } as never,
    preferences,
    config,
    capture,
  );
  return { customers, capture, preferences };
}

function registrationData(
  notificationRegistration?: {
    choice: 'SMS' | 'WHATSAPP' | 'EMAIL' | 'NOT_SELECTED';
    whatsappConsent?: boolean;
    smsFallbackNotificationTypes?: string[];
  },
  marketingOptIn = false,
) {
  return {
    fullName: 'Synthetic P4-B customer',
    phone: '+234 801 234 5678',
    cardSerialNumber: `P4B-${randomUUID()}`,
    loyaltyConsent: true,
    marketingOptIn,
    ...(notificationRegistration ? { notificationRegistration } : {}),
  };
}

async function countForTenant(
  table: string,
  tenantId: string,
): Promise<number> {
  const allowedTables = new Set([
    'Customer',
    'CustomerConsent',
    'Card',
    'IdempotencyRecord',
    'CustomerNotificationPreference',
    'CustomerNotificationPreferenceEvent',
    'WhatsAppConsentState',
    'WhatsAppConsentEvent',
    'SmsFallbackAuthorization',
    'SmsFallbackAuthorizationEvent',
    'WhatsAppMessage',
    'SmsMessage',
    'OutboxEvent',
    'NotificationRoutingDecision',
  ]);
  if (!allowedTables.has(table)) throw new Error('Unapproved audit table');
  const rows = await prisma.$queryRawUnsafe<Array<{ count: bigint }>>(
    `SELECT count(*)::bigint AS count FROM "${table}" WHERE "tenantId" = $1`,
    tenantId,
  );
  return Number(rows[0]?.count ?? 0n);
}

describeP4b(
  'Customer registration preference integration (task-owned PostgreSQL only)',
  () => {
    beforeAll(async () => {
      if (!databaseUrl)
        throw new Error(
          'Disposable registration preference database URL is required',
        );
      const parsed = new URL(databaseUrl);
      const queryParameters = [...parsed.searchParams.keys()];
      const isAuthorizedP9Target =
        isP9Target &&
        p9DatabaseUrl === databaseUrl &&
        parsed.protocol === 'postgresql:' &&
        parsed.hostname === expectedHost &&
        parsed.port === '5432' &&
        parsed.pathname === `/${expectedDatabase}` &&
        parsed.username === expectedUser &&
        parsed.password.length > 0 &&
        queryParameters.length === 1 &&
        queryParameters[0] === 'schema' &&
        parsed.searchParams.get('schema') === 'public';
      const isLegacyTarget =
        !isP9Target &&
        parsed.hostname === expectedHost &&
        parsed.port === '5432' &&
        parsed.pathname === `/${expectedDatabase}`;
      if (!isAuthorizedP9Target && !isLegacyTarget) {
        throw new Error(
          'Registration preference tests require the exact task-owned database',
        );
      }
      previousDatabaseUrl = process.env.DATABASE_URL;
      process.env.DATABASE_URL = databaseUrl;
      prisma = new PrismaService();
      await prisma.$connect();
      const target = await prisma.$queryRaw<
        Array<{
          database: string;
          address: string | null;
          user: string;
          isStandby: boolean;
        }>
      >`
        SELECT current_database() AS "database",
          host(inet_server_addr()) AS "address",
          current_user AS "user",
          pg_is_in_recovery() AS "isStandby"
      `;
      if (
        target[0]?.database !== expectedDatabase ||
        target[0]?.address !== expectedHost ||
        (isAuthorizedP9Target &&
          (target[0]?.user !== expectedUser || target[0]?.isStandby !== false))
      ) {
        await prisma.$disconnect();
        throw new Error(
          'Disposable registration preference PostgreSQL identity check failed',
        );
      }
    });

    afterAll(async () => {
      if (prisma) await prisma.$disconnect();
      if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previousDatabaseUrl;
    });

    it('records an explicit SMS preference without creating consent or dispatch rows', async () => {
      const fixture = await createFixture('sms');
      const verifier = new TestOnlySyntheticEvidenceVerifier();
      const { customers } = createServices(verifier);
      const response = await customers.createCustomer(
        fixture.tenantId,
        fixture.actor,
        registrationData({ choice: 'SMS' }),
        `p4b-sms-${randomUUID()}`,
      );
      expect(response).toHaveProperty(
        'notificationRegistration.preferenceChannel',
        'SMS',
      );
      expect(
        await countForTenant(
          'CustomerNotificationPreference',
          fixture.tenantId,
        ),
      ).toBe(1);
      expect(
        await countForTenant(
          'CustomerNotificationPreferenceEvent',
          fixture.tenantId,
        ),
      ).toBe(1);
      expect(
        await countForTenant('WhatsAppConsentState', fixture.tenantId),
      ).toBe(0);
      expect(
        await countForTenant('WhatsAppConsentEvent', fixture.tenantId),
      ).toBe(0);
      expect(await countForTenant('WhatsAppMessage', fixture.tenantId)).toBe(0);
      expect(await countForTenant('SmsMessage', fixture.tenantId)).toBe(0);
      expect(await countForTenant('OutboxEvent', fixture.tenantId)).toBe(0);
      expect(
        await countForTenant('NotificationRoutingDecision', fixture.tenantId),
      ).toBe(0);
    });

    it('records WhatsApp consent and only the separately authorized fallback types', async () => {
      const fixture = await createFixture('whatsapp');
      const verifier = new TestOnlySyntheticEvidenceVerifier();
      const { customers } = createServices(verifier);
      const response = await customers.createCustomer(
        fixture.tenantId,
        fixture.actor,
        registrationData({
          choice: 'WHATSAPP',
          whatsappConsent: true,
          smsFallbackNotificationTypes: ['earn-confirmed', 'card-replaced'],
        }),
        `p4b-whatsapp-${randomUUID()}`,
      );
      expect(response).toHaveProperty(
        'notificationRegistration.preferenceChannel',
        'WHATSAPP',
      );
      expect(response).toHaveProperty(
        'notificationRegistration.consentStatus',
        'ACTIVE',
      );
      expect(
        await countForTenant(
          'CustomerNotificationPreferenceEvent',
          fixture.tenantId,
        ),
      ).toBe(1);
      expect(
        await countForTenant('WhatsAppConsentEvent', fixture.tenantId),
      ).toBe(1);
      expect(
        await countForTenant('SmsFallbackAuthorizationEvent', fixture.tenantId),
      ).toBe(2);
      expect(await countForTenant('WhatsAppMessage', fixture.tenantId)).toBe(0);
      expect(await countForTenant('SmsMessage', fixture.tenantId)).toBe(0);
      expect(await countForTenant('OutboxEvent', fixture.tenantId)).toBe(0);
    });

    it('records Email preference without creating consent or dispatch rows', async () => {
      const fixture = await createFixture('email-preference');
      const verifier = new TestOnlySyntheticEvidenceVerifier();
      const { customers } = createServices(verifier);
      const response = await customers.createCustomer(
        fixture.tenantId,
        fixture.actor,
        registrationData({ choice: 'EMAIL' }, true),
        `p4d-email-registration-${randomUUID()}`,
      );
      expect(response).toHaveProperty(
        'notificationRegistration.preferenceChannel',
        'EMAIL',
      );
      expect(
        await countForTenant(
          'CustomerNotificationPreferenceEvent',
          fixture.tenantId,
        ),
      ).toBe(1);
      expect(
        await countForTenant('WhatsAppConsentEvent', fixture.tenantId),
      ).toBe(0);
      expect(
        await countForTenant('SmsFallbackAuthorizationEvent', fixture.tenantId),
      ).toBe(0);
      expect(await countForTenant('WhatsAppMessage', fixture.tenantId)).toBe(0);
      expect(await countForTenant('SmsMessage', fixture.tenantId)).toBe(0);
      expect(await countForTenant('OutboxEvent', fixture.tenantId)).toBe(0);
    });

    it('records explicit refusal and still preserves independent marketing consent', async () => {
      const fixture = await createFixture('refusal');
      const verifier = new TestOnlySyntheticEvidenceVerifier();
      const { customers } = createServices(verifier);
      const response = await customers.createCustomer(
        fixture.tenantId,
        fixture.actor,
        registrationData({ choice: 'NOT_SELECTED' }, true),
        `p4b-refusal-${randomUUID()}`,
      );
      expect(response).toHaveProperty(
        'notificationRegistration.preferenceChannel',
        'NONE',
      );
      expect(
        await countForTenant(
          'CustomerNotificationPreferenceEvent',
          fixture.tenantId,
        ),
      ).toBe(1);
      expect(
        await countForTenant('WhatsAppConsentEvent', fixture.tenantId),
      ).toBe(0);
      const consent = await prisma.customerConsent.findFirstOrThrow({
        where: { tenantId: fixture.tenantId },
      });
      expect(consent.marketingOptIn).toBe(true);
      expect(await countForTenant('WhatsAppMessage', fixture.tenantId)).toBe(0);
      expect(await countForTenant('OutboxEvent', fixture.tenantId)).toBe(0);
    });

    it('leaves preference unset when intent is omitted and registration remains successful', async () => {
      const fixture = await createFixture('unset');
      const verifier = new TestOnlySyntheticEvidenceVerifier();
      const { customers } = createServices(verifier);
      const response = await customers.createCustomer(
        fixture.tenantId,
        fixture.actor,
        registrationData(undefined, true),
        `p4b-unset-${randomUUID()}`,
      );
      expect(response).not.toHaveProperty('notificationRegistration');
      expect(await countForTenant('Customer', fixture.tenantId)).toBe(1);
      expect(await countForTenant('CustomerConsent', fixture.tenantId)).toBe(1);
      expect(await countForTenant('Card', fixture.tenantId)).toBe(1);
      expect(
        await countForTenant(
          'CustomerNotificationPreference',
          fixture.tenantId,
        ),
      ).toBe(0);
      expect(
        await countForTenant(
          'CustomerNotificationPreferenceEvent',
          fixture.tenantId,
        ),
      ).toBe(0);
      expect(
        await countForTenant('WhatsAppConsentEvent', fixture.tenantId),
      ).toBe(0);
      expect(await countForTenant('WhatsAppMessage', fixture.tenantId)).toBe(0);
      expect(await countForTenant('SmsMessage', fixture.tenantId)).toBe(0);
      expect(await countForTenant('OutboxEvent', fixture.tenantId)).toBe(0);
    });

    it('does not backfill notification preference or consent for existing customers', async () => {
      const fixture = await createFixture('no-backfill');
      const existingCustomerId = randomUUID();
      await prisma.customer.create({
        data: {
          id: existingCustomerId,
          tenantId: fixture.tenantId,
          branchId: fixture.branchId,
          fullName: 'Synthetic existing customer',
          phoneE164: '+2348099999998',
        },
      });
      const verifier = new TestOnlySyntheticEvidenceVerifier();
      const { customers } = createServices(verifier);
      await customers.createCustomer(
        fixture.tenantId,
        fixture.actor,
        registrationData({ choice: 'SMS' }),
        `p4b-no-backfill-${randomUUID()}`,
      );
      const rows = await prisma.$queryRaw<
        Array<{ preferenceCount: bigint; consentCount: bigint }>
      >`
        SELECT
          (SELECT count(*) FROM "CustomerNotificationPreference"
            WHERE "tenantId" = ${fixture.tenantId}
              AND "customerId" = ${existingCustomerId}) AS "preferenceCount",
          (SELECT count(*) FROM "WhatsAppConsentState"
            WHERE "tenantId" = ${fixture.tenantId}
              AND "customerId" = ${existingCustomerId}) AS "consentCount"
      `;
      expect(rows[0]?.preferenceCount).toBe(0n);
      expect(rows[0]?.consentCount).toBe(0n);
      expect(
        await countForTenant(
          'CustomerNotificationPreference',
          fixture.tenantId,
        ),
      ).toBe(1);
    });

    it('replays idempotently and does not duplicate customer, card, consent or preference history', async () => {
      const fixture = await createFixture('replay');
      const verifier = new TestOnlySyntheticEvidenceVerifier();
      const { customers } = createServices(verifier);
      const data = registrationData({
        choice: 'WHATSAPP',
        whatsappConsent: true,
        smsFallbackNotificationTypes: ['earn-confirmed'],
      });
      const key = `p4b-replay-${randomUUID()}`;
      const first = await customers.createCustomer(
        fixture.tenantId,
        fixture.actor,
        data,
        key,
      );
      const replay = await customers.createCustomer(
        fixture.tenantId,
        fixture.actor,
        data,
        key,
      );
      expect(replay).toEqual(JSON.parse(JSON.stringify(first)));
      expect(await countForTenant('Customer', fixture.tenantId)).toBe(1);
      expect(await countForTenant('CustomerConsent', fixture.tenantId)).toBe(1);
      expect(await countForTenant('Card', fixture.tenantId)).toBe(1);
      expect(
        await countForTenant(
          'CustomerNotificationPreferenceEvent',
          fixture.tenantId,
        ),
      ).toBe(1);
      expect(
        await countForTenant('WhatsAppConsentEvent', fixture.tenantId),
      ).toBe(1);
      expect(
        await countForTenant('SmsFallbackAuthorizationEvent', fixture.tenantId),
      ).toBe(1);
    });

    it.each([
      ['unknown reference', { unknownReference: true }],
      ['unknown eligibility', { invalidEligibility: true }],
      ['recipient mismatch', { wrongRecipientBinding: true }],
      ['missing requested fallback evidence', { omitFallback: true }],
    ])(
      'rolls back all registration writes when evidence fails: %s',
      async (_label, overrides) => {
        const fixture = await createFixture(
          `rollback-${String(_label).replaceAll(' ', '-')}`,
        );
        const verifier = new TestOnlySyntheticEvidenceVerifier();
        const { customers } = createServices(verifier, overrides);
        const beforeCustomerCount = await countForTenant(
          'Customer',
          fixture.tenantId,
        );
        const beforeConsentCount = await countForTenant(
          'CustomerConsent',
          fixture.tenantId,
        );
        const beforeCardCount = await countForTenant('Card', fixture.tenantId);
        const data = registrationData({
          choice: 'WHATSAPP',
          whatsappConsent: true,
          smsFallbackNotificationTypes: ['earn-confirmed'],
        });
        await expect(
          customers.createCustomer(
            fixture.tenantId,
            fixture.actor,
            data,
            `p4b-rollback-${randomUUID()}`,
          ),
        ).rejects.toThrow();
        expect(await countForTenant('Customer', fixture.tenantId)).toBe(
          beforeCustomerCount,
        );
        expect(await countForTenant('CustomerConsent', fixture.tenantId)).toBe(
          beforeConsentCount,
        );
        expect(await countForTenant('Card', fixture.tenantId)).toBe(
          beforeCardCount,
        );
        expect(
          await countForTenant('IdempotencyRecord', fixture.tenantId),
        ).toBe(0);
        expect(
          await countForTenant(
            'CustomerNotificationPreference',
            fixture.tenantId,
          ),
        ).toBe(0);
        expect(
          await countForTenant(
            'CustomerNotificationPreferenceEvent',
            fixture.tenantId,
          ),
        ).toBe(0);
        expect(
          await countForTenant('WhatsAppConsentState', fixture.tenantId),
        ).toBe(0);
        expect(
          await countForTenant('WhatsAppConsentEvent', fixture.tenantId),
        ).toBe(0);
        expect(
          await countForTenant('SmsFallbackAuthorization', fixture.tenantId),
        ).toBe(0);
        expect(
          await countForTenant(
            'SmsFallbackAuthorizationEvent',
            fixture.tenantId,
          ),
        ).toBe(0);
        expect(await countForTenant('WhatsAppMessage', fixture.tenantId)).toBe(
          0,
        );
        expect(await countForTenant('SmsMessage', fixture.tenantId)).toBe(0);
        expect(await countForTenant('OutboxEvent', fixture.tenantId)).toBe(0);
      },
    );

    it('fails closed across tenant identity and creates no customer in another tenant', async () => {
      const fixture = await createFixture('tenant-source');
      const otherTenant = await createFixture('tenant-other');
      const verifier = new TestOnlySyntheticEvidenceVerifier();
      const { customers } = createServices(verifier);
      await expect(
        customers.createCustomer(
          otherTenant.tenantId,
          fixture.actor,
          registrationData({ choice: 'SMS' }),
          `p4b-cross-tenant-${randomUUID()}`,
        ),
      ).rejects.toThrow();
      expect(await countForTenant('Customer', otherTenant.tenantId)).toBe(0);
      expect(
        await countForTenant('CustomerConsent', otherTenant.tenantId),
      ).toBe(0);
      expect(
        await countForTenant(
          'CustomerNotificationPreference',
          otherTenant.tenantId,
        ),
      ).toBe(0);
      expect(await countForTenant('SmsMessage', otherTenant.tenantId)).toBe(0);
      expect(
        await countForTenant('WhatsAppMessage', otherTenant.tenantId),
      ).toBe(0);
    });

    it('rejects capture when the server-side feature flag is disabled', async () => {
      const fixture = await createFixture('disabled');
      const verifier = new TestOnlySyntheticEvidenceVerifier();
      const { customers } = createServices(verifier, {}, false);
      await expect(
        customers.createCustomer(
          fixture.tenantId,
          fixture.actor,
          registrationData({ choice: 'SMS' }),
          `p4b-disabled-${randomUUID()}`,
        ),
      ).rejects.toThrow(
        'Customer notification preference capture is unavailable',
      );
      expect(await countForTenant('Customer', fixture.tenantId)).toBe(0);
      expect(await countForTenant('CustomerConsent', fixture.tenantId)).toBe(0);
      expect(await countForTenant('Card', fixture.tenantId)).toBe(0);
      expect(
        await countForTenant(
          'CustomerNotificationPreferenceEvent',
          fixture.tenantId,
        ),
      ).toBe(0);
    });
  },
);
