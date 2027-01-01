import { randomUUID } from 'node:crypto';
import { AuthContext } from '../src/common/auth/session.types';
import {
  CustomerAuthorizationEvidenceRequest,
  CustomerAuthorizationEvidenceVerifier,
  CustomerNotificationPreferenceService,
  VerifiedCustomerAuthorizationEvidence,
} from '../src/common/notifications/customer-notification-preference.service';
import { NotificationSubmissionService } from '../src/common/notifications/notification-submission.service';
import { PrismaService } from '../src/database/prisma.service';
import { getWhatsAppTemplateContentHash } from '../src/jobs/whatsapp.templates';

const p9DatabaseUrl = process.env.SHOPCITY_P9_P4A_DATABASE_URL;
const p4dDatabaseUrl = process.env.SHOPCITY_P4D_DATABASE_URL;
const p4aDatabaseUrl = process.env.SHOPCITY_P4A_DATABASE_URL;
const databaseUrl = p9DatabaseUrl ?? p4dDatabaseUrl ?? p4aDatabaseUrl;
const isP9Target = p9DatabaseUrl !== undefined;
if (process.env.P4D_REQUIRE_DATABASE === 'true' && !p4dDatabaseUrl) {
  throw new Error(
    'P4D_REQUIRE_DATABASE=true requires SHOPCITY_P4D_DATABASE_URL',
  );
}
if (process.env.P4A_REQUIRE_DATABASE === 'true' && !p4aDatabaseUrl) {
  throw new Error(
    'P4A_REQUIRE_DATABASE=true requires SHOPCITY_P4A_DATABASE_URL',
  );
}
const describeP4a = databaseUrl ? describe : describe.skip;
const expectedHost = isP9Target ? '172.28.254.2' : '172.30.254.2';
const expectedDatabase = isP9Target
  ? 'shopcity_p9_integrated'
  : p4dDatabaseUrl
    ? 'shopcity_p4d'
    : 'shopcity_p4a';
const expectedUser = 'p9p6b';
const notificationType = 'earn-confirmed';

type Fixture = {
  tenantId: string;
  branchId: string;
  customerId: string;
  phone: string;
};

class SyntheticEvidenceVerifier implements CustomerAuthorizationEvidenceVerifier {
  private readonly records = new Map<
    string,
    VerifiedCustomerAuthorizationEvidence
  >();
  private readonly syntheticTenants = new Set<string>();

  add(evidence: VerifiedCustomerAuthorizationEvidence) {
    this.records.set(evidence.reference, evidence);
  }

  enableSyntheticTenant(tenantId: string) {
    this.syntheticTenants.add(tenantId);
  }

  isSyntheticPreviewEnabledForTenant(tenantId: string): boolean {
    return this.syntheticTenants.has(tenantId);
  }

  verify(
    request: CustomerAuthorizationEvidenceRequest,
  ): Promise<VerifiedCustomerAuthorizationEvidence | null> {
    const evidence = this.records.get(request.reference);
    if (
      !evidence ||
      evidence.action !== request.action ||
      evidence.decision !== request.decision ||
      evidence.tenantId !== request.tenantId ||
      evidence.customerId !== request.customerId ||
      evidence.purpose !== request.purpose ||
      (request.notificationType !== undefined &&
        evidence.notificationType !== request.notificationType)
    ) {
      return Promise.resolve(null);
    }
    return Promise.resolve(evidence);
  }
}

let prisma: PrismaService;
let service: CustomerNotificationPreferenceService;
let submissions: NotificationSubmissionService;
let evidenceVerifier: SyntheticEvidenceVerifier;
let previousDatabaseUrl: string | undefined;
let previousTemplateStatusMaxAge: string | undefined;

function staff(tenantId: string): AuthContext {
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  return {
    session: {
      id: randomUUID(),
      userId: 'synthetic-staff',
      tenantId,
      status: 'ACTIVE',
      purpose: 'USER',
      expiresAt,
    } as AuthContext['session'],
    user: {
      id: 'synthetic-staff',
      tenantId,
      status: 'ACTIVE',
      role: 'CASHIER',
      tenant: { id: tenantId, status: 'ACTIVE' },
    } as AuthContext['user'],
  };
}

function proof(
  fixture: Fixture,
  action: VerifiedCustomerAuthorizationEvidence['action'],
  decision: VerifiedCustomerAuthorizationEvidence['decision'] = 'AFFIRM',
  overrides: Partial<VerifiedCustomerAuthorizationEvidence> = {},
): VerifiedCustomerAuthorizationEvidence {
  return {
    reference: randomUUID(),
    action,
    decision,
    tenantId: fixture.tenantId,
    customerId: fixture.customerId,
    purpose: 'TRANSACTIONAL_NOTIFICATIONS',
    ...(action.includes('FALLBACK') ? { notificationType } : {}),
    captureMethod: 'STAFF_ASSISTED',
    directCustomerEvidence: true,
    noticeVersion: 1,
    recipientPhoneE164: fixture.phone,
    recipientBindingReference: randomUUID(),
    eligibilityStatus: 'ELIGIBLE',
    eligibilityEvidenceReference: randomUUID(),
    eligibilityCheckedAt: new Date(Date.now() - 1_000),
    eligibilityValidUntil: new Date(Date.now() + 60_000),
    ...overrides,
  };
}

function whatsappProofs(
  fixture: Fixture,
  consentAction: 'GRANT_WHATSAPP' | 'REENROLL_WHATSAPP' = 'GRANT_WHATSAPP',
  consentOverrides: Partial<VerifiedCustomerAuthorizationEvidence> = {},
) {
  const preference = proof(fixture, 'SELECT_WHATSAPP');
  const consent = proof(fixture, consentAction, 'AFFIRM', consentOverrides);
  evidenceVerifier.add(preference);
  evidenceVerifier.add(consent);
  return { preference, consent };
}

function whatsappEvidenceReferences(
  preference: VerifiedCustomerAuthorizationEvidence,
  consent: VerifiedCustomerAuthorizationEvidence,
) {
  return {
    preferenceEvidenceReference: preference.reference,
    consentEvidenceReference: consent.reference,
  };
}

async function createFixture(label: string): Promise<Fixture> {
  const tenantId = randomUUID();
  const branchId = randomUUID();
  const customerId = randomUUID();
  const phone = `+234${String(Math.floor(1_000_000_000 + Math.random() * 8_999_999_999)).slice(0, 10)}`;
  await prisma.$executeRaw`
    INSERT INTO "Tenant" ("id", "name", "createdAt", "updatedAt")
    VALUES (${tenantId}, ${`p4a-${label}-${tenantId.slice(0, 8)}`}, now(), now())
  `;
  await prisma.$executeRaw`
    INSERT INTO "Branch" ("id", "tenantId", "name", "createdAt", "updatedAt")
    VALUES (${branchId}, ${tenantId}, 'P4-A synthetic branch', now(), now())
  `;
  await prisma.$executeRaw`
    INSERT INTO "Customer" (
      "id", "tenantId", "branchId", "fullName", "phoneE164", "createdAt", "updatedAt"
    ) VALUES (
      ${customerId}, ${tenantId}, ${branchId}, 'P4-A synthetic customer', ${phone}, now(), now()
    )
  `;
  return { tenantId, branchId, customerId, phone };
}

async function createWhatsAppDispatchArtifacts(
  fixture: Fixture,
  routeId: string,
): Promise<void> {
  const integrationId = randomUUID();
  const templateBindingId = randomUUID();
  await prisma.$executeRaw`
    INSERT INTO "WhatsAppTenantIntegration" (
      "id", "tenantId", "wabaId", "phoneNumberId", "enabled",
      "accessTokenSecretReference", "createdAt"
    ) VALUES (
      ${integrationId}, ${fixture.tenantId}, ${`p4a-waba-${integrationId}`},
      ${`p4a-phone-${integrationId}`}, TRUE, 'test://synthetic-token', now()
    )
  `;
  await prisma.$executeRaw`
    INSERT INTO "WhatsAppDispatchControl" (
      "id", "tenantId", "integrationId", "enabled", "changedAt"
    ) VALUES (${randomUUID()}, ${fixture.tenantId}, ${integrationId}, TRUE, now())
  `;
  await prisma.$executeRaw`
    INSERT INTO "WhatsAppTemplateBinding" (
      "id", "tenantId", "integrationId", "notificationType", "templateId",
      "templateName", "language", "category", "version", "status", "enabled",
      "approvedAt", "statusVerifiedAt", "parameterFormat", "expectedParameters",
      "approvedContentHash"
    ) VALUES (
      ${templateBindingId}, ${fixture.tenantId}, ${integrationId},
      ${notificationType}::"NotificationType", 'p4a-synthetic-template-id',
      'shopcity_earn_confirmed_v1', 'en_US', 'UTILITY', 1,
      'APPROVED'::"WhatsAppTemplateStatus", TRUE, now(), now(), 'POSITIONAL',
      ${JSON.stringify(['receiptId', 'creditAmount'])}::jsonb,
      ${getWhatsAppTemplateContentHash('earn-confirmed')}
    )
  `;
  await prisma.$executeRaw`
    INSERT INTO "WhatsAppMessage" (
      "id", "tenantId", "customerId", "routingDecisionId", "integrationId",
      "templateBindingId", "templateNameSnapshot", "templateLanguageSnapshot",
      "reservationState"
    ) VALUES (
      ${randomUUID()}, ${fixture.tenantId}, ${fixture.customerId}, ${routeId},
      ${integrationId}, ${templateBindingId}, 'shopcity_earn_confirmed_v1', 'en_US',
      'NONE'::"ReservationState"
    )
  `;
}

async function getConsent(fixture: Fixture) {
  const rows = await prisma.$queryRaw<
    Array<{
      id: string;
      status: string;
      authorized: boolean;
      currentEventId: string;
      evidenceReference: string | null;
      captureMethod: string;
      directCustomerEvidence: boolean;
    }>
  >`
    SELECT "id", "status", "authorized", "currentEventId", "evidenceReference",
      "captureMethod", "directCustomerEvidence"
    FROM "WhatsAppConsentState"
    WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}
      AND "purpose" = 'TRANSACTIONAL_NOTIFICATIONS'::"NotificationPurpose"
  `;
  return rows[0] ?? null;
}

async function getPreference(fixture: Fixture) {
  const rows = await prisma.$queryRaw<
    Array<{
      channel: string | null;
      currentEventId: string | null;
      version: number;
      evidenceReference: string | null;
      source: string;
    }>
  >`
    SELECT "channel", "currentEventId", "version", "evidenceReference", "source"
    FROM "CustomerNotificationPreference"
    WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}
  `;
  return rows[0] ?? null;
}

async function getFallback(fixture: Fixture) {
  const rows = await prisma.$queryRaw<
    Array<{
      authorized: boolean;
      captureMethod: string;
      currentEventId: string | null;
    }>
  >`
    SELECT "authorized", "captureMethod", "currentEventId" FROM "SmsFallbackAuthorization"
    WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}
      AND "notificationType" = ${notificationType}::"NotificationType"
      AND "channel" = 'SMS'::"NotificationChannel"
  `;
  return rows[0] ?? null;
}

describeP4a(
  'Customer notification preference service (task-owned PostgreSQL)',
  () => {
    beforeAll(async () => {
      if (!databaseUrl)
        throw new Error('Disposable preference database URL is required');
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
          'Preference integration tests require the exact task-owned database',
        );
      }
      previousDatabaseUrl = process.env.DATABASE_URL;
      previousTemplateStatusMaxAge =
        process.env.WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS;
      process.env.DATABASE_URL = databaseUrl;
      process.env.WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS = '3600000';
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
          'Connected PostgreSQL identity did not match the disposable target',
        );
      }
      evidenceVerifier = new SyntheticEvidenceVerifier();
      service = new CustomerNotificationPreferenceService(
        prisma,
        evidenceVerifier,
      );
      submissions = new NotificationSubmissionService(prisma);
    });

    afterAll(async () => {
      if (prisma) await prisma.$disconnect();
      if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previousDatabaseUrl;
      if (previousTemplateStatusMaxAge === undefined) {
        delete process.env.WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS;
      } else {
        process.env.WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS =
          previousTemplateStatusMaxAge;
      }
    });

    it('accepts synthetic channel evidence only for the enabled tenant and rejects atomic reference reuse', async () => {
      const fixture = await createFixture('synthetic-preview-single-use');
      evidenceVerifier.enableSyntheticTenant(fixture.tenantId);
      const syntheticOverrides: Partial<VerifiedCustomerAuthorizationEvidence> =
        {
          captureMethod: 'SYSTEM',
          directCustomerEvidence: false,
          evidenceMode: 'SYNTHETIC_PREVIEW',
        };
      const smsPreference = proof(
        fixture,
        'SELECT_SMS',
        'AFFIRM',
        syntheticOverrides,
      );
      const emailPreference = proof(
        fixture,
        'SELECT_EMAIL',
        'AFFIRM',
        syntheticOverrides,
      );
      evidenceVerifier.add(smsPreference);
      evidenceVerifier.add(emailPreference);
      const actor = staff(fixture.tenantId);

      await expect(
        service.selectSms(actor, fixture.customerId, smsPreference.reference),
      ).resolves.toMatchObject({
        status: 'APPLIED',
        preferenceChannel: 'SMS',
      });
      const smsState = await getPreference(fixture);
      expect(smsState?.evidenceReference).toBe(smsPreference.reference);
      expect(smsState?.source).toBe('SYNTHETIC_PREVIEW:P4_SMS_SELECTION');
      expect(await getConsent(fixture)).toBeNull();

      await service.updateNotificationPreference(
        actor,
        fixture.customerId,
        smsState?.currentEventId ?? null,
        {
          choice: 'EMAIL',
          preferenceEvidenceReference: emailPreference.reference,
        },
      );
      await expect(
        service.selectSms(actor, fixture.customerId, smsPreference.reference),
      ).rejects.toThrow(
        'Customer authorization evidence must be fresh and single-use',
      );
    });

    it('rejects synthetic channel evidence when the exact tenant gate is disabled', async () => {
      const fixture = await createFixture('synthetic-preview-tenant-gate-off');
      const preference = proof(fixture, 'SELECT_SMS', 'AFFIRM', {
        captureMethod: 'SYSTEM',
        directCustomerEvidence: false,
        evidenceMode: 'SYNTHETIC_PREVIEW',
      });
      evidenceVerifier.add(preference);

      await expect(
        service.selectSms(
          staff(fixture.tenantId),
          fixture.customerId,
          preference.reference,
        ),
      ).rejects.toThrow('Verified customer authorization evidence is required');
      expect(await getPreference(fixture)).toBeNull();
    });

    it('accepts a synthetic notification-decline preference without creating consent', async () => {
      const fixture = await createFixture('synthetic-preview-decline-choice');
      evidenceVerifier.enableSyntheticTenant(fixture.tenantId);
      const preference = proof(fixture, 'DECLINE_NOTIFICATIONS', 'REFUSE', {
        captureMethod: 'SYSTEM',
        directCustomerEvidence: false,
        evidenceMode: 'SYNTHETIC_PREVIEW',
      });
      evidenceVerifier.add(preference);

      await expect(
        service.registerInitialNotificationPreferences(
          staff(fixture.tenantId),
          fixture.customerId,
          {
            choice: 'NONE',
            preferenceEvidenceReference: preference.reference,
          },
        ),
      ).resolves.toMatchObject({
        status: 'APPLIED',
        preferenceChannel: 'NONE',
      });
      expect((await getPreference(fixture))?.evidenceReference).toBe(
        preference.reference,
      );
      expect((await getPreference(fixture))?.source).toBe(
        'SYNTHETIC_PREVIEW:P4_INITIAL_NOTIFICATION_REGISTRATION',
      );
      await expect(
        service.registerInitialNotificationPreferences(
          staff(fixture.tenantId),
          fixture.customerId,
          {
            choice: 'NONE',
            preferenceEvidenceReference: preference.reference,
          },
        ),
      ).resolves.toMatchObject({
        status: 'ALREADY_APPLIED',
        preferenceChannel: 'NONE',
      });
      expect(await getConsent(fixture)).toBeNull();
    });

    it('preserves synthetic existing-customer enrollment idempotency in the source marker', async () => {
      const fixture = await createFixture(
        'synthetic-preview-existing-enrollment',
      );
      evidenceVerifier.enableSyntheticTenant(fixture.tenantId);
      const preference = proof(fixture, 'SELECT_EMAIL', 'AFFIRM', {
        captureMethod: 'SYSTEM',
        directCustomerEvidence: false,
        evidenceMode: 'SYNTHETIC_PREVIEW',
      });
      evidenceVerifier.add(preference);
      const actor = staff(fixture.tenantId);
      const input = {
        choice: 'EMAIL' as const,
        preferenceEvidenceReference: preference.reference,
      };

      await expect(
        service.enrollExistingCustomerOnce(actor, fixture.customerId, input),
      ).resolves.toMatchObject({
        status: 'APPLIED',
        preferenceChannel: 'EMAIL',
      });
      expect((await getPreference(fixture))?.source).toBe(
        'SYNTHETIC_PREVIEW:P4_EXISTING_CUSTOMER_ENROLMENT',
      );
      await expect(
        service.enrollExistingCustomerOnce(actor, fixture.customerId, input),
      ).resolves.toMatchObject({ status: 'ALREADY_APPLIED' });
    });

    it('rejects synthetic WhatsApp consent before any consent or preference write', async () => {
      const fixture = await createFixture(
        'synthetic-preview-consent-rejection',
      );
      evidenceVerifier.enableSyntheticTenant(fixture.tenantId);
      const syntheticOverrides: Partial<VerifiedCustomerAuthorizationEvidence> =
        {
          captureMethod: 'SYSTEM',
          directCustomerEvidence: false,
          evidenceMode: 'SYNTHETIC_PREVIEW',
        };
      const preference = proof(
        fixture,
        'SELECT_WHATSAPP',
        'AFFIRM',
        syntheticOverrides,
      );
      const consent = proof(
        fixture,
        'GRANT_WHATSAPP',
        'AFFIRM',
        syntheticOverrides,
      );
      evidenceVerifier.add(preference);
      evidenceVerifier.add(consent);

      await expect(
        service.registerInitialNotificationPreferences(
          staff(fixture.tenantId),
          fixture.customerId,
          {
            choice: 'WHATSAPP',
            preferenceEvidenceReference: preference.reference,
            whatsappConsentEvidenceReference: consent.reference,
          },
        ),
      ).rejects.toThrow(
        'Synthetic evidence cannot authorize consent or fallback changes',
      );
      expect(await getPreference(fixture)).toBeNull();
      expect(await getConsent(fixture)).toBeNull();
    });

    it('rejects synthetic withdrawal before changing active consent', async () => {
      const fixture = await createFixture(
        'synthetic-preview-withdrawal-rejection',
      );
      evidenceVerifier.enableSyntheticTenant(fixture.tenantId);
      const actor = staff(fixture.tenantId);
      const initial = whatsappProofs(fixture);
      await service.registerInitialNotificationPreferences(
        actor,
        fixture.customerId,
        {
          choice: 'WHATSAPP',
          preferenceEvidenceReference: initial.preference.reference,
          whatsappConsentEvidenceReference: initial.consent.reference,
        },
      );
      const current = await getConsent(fixture);
      if (!current)
        throw new Error('Expected active consent for withdrawal test');
      const syntheticWithdrawal = proof(
        fixture,
        'WITHDRAW_WHATSAPP',
        'AFFIRM',
        {
          captureMethod: 'SYSTEM',
          directCustomerEvidence: false,
          evidenceMode: 'SYNTHETIC_PREVIEW',
        },
      );
      evidenceVerifier.add(syntheticWithdrawal);

      await expect(
        service.withdrawWhatsAppConsent(
          actor,
          fixture.customerId,
          current.currentEventId,
          syntheticWithdrawal.reference,
        ),
      ).rejects.toThrow(
        'Synthetic evidence cannot authorize consent or fallback changes',
      );
      expect(await getConsent(fixture)).toMatchObject({
        status: 'ACTIVE',
        currentEventId: current.currentEventId,
      });
    });

    it('rejects synthetic re-enrollment without changing withdrawn consent', async () => {
      const fixture = await createFixture(
        'synthetic-preview-reenrollment-rejection',
      );
      evidenceVerifier.enableSyntheticTenant(fixture.tenantId);
      const actor = staff(fixture.tenantId);
      const initial = whatsappProofs(fixture);
      await service.registerInitialNotificationPreferences(
        actor,
        fixture.customerId,
        {
          choice: 'WHATSAPP',
          preferenceEvidenceReference: initial.preference.reference,
          whatsappConsentEvidenceReference: initial.consent.reference,
        },
      );
      const active = await getConsent(fixture);
      if (!active) throw new Error('Expected active consent before withdrawal');
      const directWithdrawal = proof(fixture, 'WITHDRAW_WHATSAPP');
      evidenceVerifier.add(directWithdrawal);
      await service.withdrawWhatsAppConsent(
        actor,
        fixture.customerId,
        active.currentEventId,
        directWithdrawal.reference,
      );
      const withdrawn = await getConsent(fixture);
      if (!withdrawn)
        throw new Error('Expected withdrawn consent before re-enrollment');
      const syntheticPreference = proof(fixture, 'SELECT_WHATSAPP', 'AFFIRM', {
        captureMethod: 'SYSTEM',
        directCustomerEvidence: false,
        evidenceMode: 'SYNTHETIC_PREVIEW',
      });
      const syntheticReenrollment = proof(
        fixture,
        'REENROLL_WHATSAPP',
        'AFFIRM',
        {
          captureMethod: 'SYSTEM',
          directCustomerEvidence: false,
          evidenceMode: 'SYNTHETIC_PREVIEW',
        },
      );
      evidenceVerifier.add(syntheticPreference);
      evidenceVerifier.add(syntheticReenrollment);

      await expect(
        service.reenrollWhatsAppConsent(
          actor,
          fixture.customerId,
          withdrawn.currentEventId,
          {
            preferenceEvidenceReference: syntheticPreference.reference,
            consentEvidenceReference: syntheticReenrollment.reference,
          },
        ),
      ).rejects.toThrow(
        'Synthetic evidence cannot authorize consent or fallback changes',
      );
      expect(await getConsent(fixture)).toMatchObject({
        status: 'WITHDRAWN',
        currentEventId: withdrawn.currentEventId,
      });
      const eventCounts = await prisma.$queryRaw<Array<{ count: bigint }>>`
        SELECT COUNT(*) AS "count"
        FROM "WhatsAppConsentEvent"
        WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}
      `;
      expect(Number(eventCounts[0]?.count ?? 0)).toBe(2);
    });

    it('rejects synthetic SMS-fallback evidence even when the injected verifier returns it', async () => {
      const fixture = await createFixture('synthetic-preview-fallback-refusal');
      evidenceVerifier.enableSyntheticTenant(fixture.tenantId);
      const fallback = proof(fixture, 'GRANT_SMS_FALLBACK', 'AFFIRM', {
        captureMethod: 'SYSTEM',
        directCustomerEvidence: false,
        evidenceMode: 'SYNTHETIC_PREVIEW',
      });
      evidenceVerifier.add(fallback);

      await expect(
        service.grantSmsFallback(
          staff(fixture.tenantId),
          fixture.customerId,
          notificationType,
          fallback.reference,
        ),
      ).rejects.toThrow(
        'Synthetic evidence cannot authorize consent or fallback changes',
      );
      expect(await getFallback(fixture)).toBeNull();
    });

    it('allows only one concurrent transaction to consume a synthetic channel reference', async () => {
      const fixture = await createFixture(
        'synthetic-preview-concurrent-single-use',
      );
      evidenceVerifier.enableSyntheticTenant(fixture.tenantId);
      const preference = proof(fixture, 'SELECT_SMS', 'AFFIRM', {
        captureMethod: 'SYSTEM',
        directCustomerEvidence: false,
        evidenceMode: 'SYNTHETIC_PREVIEW',
      });
      evidenceVerifier.add(preference);
      const actor = staff(fixture.tenantId);

      const results = await Promise.all([
        service.selectSms(actor, fixture.customerId, preference.reference),
        service.selectSms(actor, fixture.customerId, preference.reference),
      ]);
      expect(results.map((result) => result.status).sort()).toEqual([
        'ALREADY_APPLIED',
        'APPLIED',
      ]);
      expect((await getPreference(fixture))?.evidenceReference).toBe(
        preference.reference,
      );
      expect((await getPreference(fixture))?.source).toBe(
        'SYNTHETIC_PREVIEW:P4_SMS_SELECTION',
      );
      expect(await getConsent(fixture)).toBeNull();
      const eventCounts = await prisma.$queryRaw<Array<{ count: bigint }>>`
        SELECT COUNT(*) AS "count"
        FROM "CustomerNotificationPreferenceEvent"
        WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}
      `;
      expect(Number(eventCounts[0]?.count ?? 0)).toBe(1);
    });

    it('records initial WhatsApp choice, independent fallback, evidence provenance and no dispatch rows', async () => {
      const reusedFixture = await createFixture('same-wa-evidence-ref');
      const sharedReference = randomUUID();
      await expect(
        service.registerInitialNotificationPreferences(
          staff(reusedFixture.tenantId),
          reusedFixture.customerId,
          {
            choice: 'WHATSAPP',
            preferenceEvidenceReference: sharedReference,
            whatsappConsentEvidenceReference: sharedReference,
          },
        ),
      ).rejects.toThrow(
        'WhatsApp preference and consent require distinct evidence references',
      );
      await expect(
        service.grantWhatsAppConsent(
          staff(reusedFixture.tenantId),
          reusedFixture.customerId,
          {
            preferenceEvidenceReference: sharedReference,
            consentEvidenceReference: sharedReference,
          },
        ),
      ).rejects.toThrow(
        'WhatsApp preference and consent require distinct evidence references',
      );
      expect(await getConsent(reusedFixture)).toBeNull();
      expect(await getPreference(reusedFixture)).toBeNull();

      const fixture = await createFixture('initial-wa');
      const { preference, consent: consentProof } = whatsappProofs(fixture);
      const fallbackProof = proof(fixture, 'GRANT_SMS_FALLBACK');
      evidenceVerifier.add(fallbackProof);

      const result = await service.registerInitialNotificationPreferences(
        staff(fixture.tenantId),
        fixture.customerId,
        {
          choice: 'WHATSAPP',
          preferenceEvidenceReference: preference.reference,
          whatsappConsentEvidenceReference: consentProof.reference,
          smsFallbackEvidence: { [notificationType]: fallbackProof.reference },
        },
      );

      expect(result).toMatchObject({
        status: 'APPLIED',
        preferenceChannel: 'WHATSAPP',
        consentStatus: 'ACTIVE',
      });
      const consent = await getConsent(fixture);
      expect(consent).toMatchObject({
        status: 'ACTIVE',
        authorized: true,
        captureMethod: 'STAFF_ASSISTED',
        directCustomerEvidence: true,
        evidenceReference: consentProof.reference,
      });
      const event = await prisma.$queryRaw<
        Array<{ action: string; supersedesEventId: string | null }>
      >`
      SELECT "action", "supersedesEventId" FROM "WhatsAppConsentEvent" WHERE "id" = ${consent.currentEventId}
    `;
      expect(event[0]).toEqual({ action: 'GRANT', supersedesEventId: null });
      expect((await getPreference(fixture))?.evidenceReference).toBe(
        preference.reference,
      );
      expect((await getFallback(fixture))?.authorized).toBe(true);
      await expect(
        service.grantSmsFallback(
          staff(fixture.tenantId),
          fixture.customerId,
          'card-replaced',
          fallbackProof.reference,
        ),
      ).rejects.toThrow('Verified customer authorization evidence is required');
      const crossTypeFallback = await prisma.$queryRaw<
        Array<{ count: bigint }>
      >`
        SELECT COUNT(*) AS "count" FROM "SmsFallbackAuthorization"
        WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}
          AND "notificationType" = 'card-replaced'::"NotificationType"
      `;
      expect(Number(crossTypeFallback[0].count)).toBe(0);
      const dispatchRows = await prisma.$queryRaw<
        Array<{ sms: bigint; whatsapp: bigint; outbox: bigint }>
      >`
      SELECT
        (SELECT COUNT(*) FROM "SmsMessage"
         WHERE "tenantId" = ${fixture.tenantId}) AS "sms",
        (SELECT COUNT(*) FROM "WhatsAppMessage"
         WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}) AS "whatsapp",
        (SELECT COUNT(*) FROM "OutboxEvent"
         WHERE "tenantId" = ${fixture.tenantId}) AS "outbox"
    `;
      expect(
        Number(dispatchRows[0].sms) +
          Number(dispatchRows[0].whatsapp) +
          Number(dispatchRows[0].outbox),
      ).toBe(0);
    });

    it('fails closed for missing evidence, unknown eligibility, mismatched recipient and stale evidence reuse', async () => {
      const missingFixture = await createFixture('missing-evidence');
      await expect(
        service.grantWhatsAppConsent(
          staff(missingFixture.tenantId),
          missingFixture.customerId,
          {
            preferenceEvidenceReference: randomUUID(),
            consentEvidenceReference: randomUUID(),
          },
        ),
      ).rejects.toThrow('Verified customer authorization evidence is required');

      const unknownFixture = await createFixture('unknown-eligibility');
      const unknownPair = whatsappProofs(unknownFixture, 'GRANT_WHATSAPP', {
        eligibilityStatus: 'UNKNOWN',
      });
      await expect(
        service.grantWhatsAppConsent(
          staff(unknownFixture.tenantId),
          unknownFixture.customerId,
          whatsappEvidenceReferences(
            unknownPair.preference,
            unknownPair.consent,
          ),
        ),
      ).rejects.toThrow(
        'Fail-closed WhatsApp eligibility evidence is required',
      );

      const staleFixture = await createFixture('stale-eligibility');
      const stalePair = whatsappProofs(staleFixture, 'GRANT_WHATSAPP', {
        eligibilityValidUntil: new Date(Date.now() - 1),
      });
      await expect(
        service.grantWhatsAppConsent(
          staff(staleFixture.tenantId),
          staleFixture.customerId,
          whatsappEvidenceReferences(stalePair.preference, stalePair.consent),
        ),
      ).rejects.toThrow(
        'Fail-closed WhatsApp eligibility evidence is required',
      );

      const mismatchFixture = await createFixture('mismatch-recipient');
      const mismatchPair = whatsappProofs(mismatchFixture, 'GRANT_WHATSAPP', {
        recipientPhoneE164: '+2348099999999',
      });
      await expect(
        service.grantWhatsAppConsent(
          staff(mismatchFixture.tenantId),
          mismatchFixture.customerId,
          whatsappEvidenceReferences(
            mismatchPair.preference,
            mismatchPair.consent,
          ),
        ),
      ).rejects.toThrow(
        'Current recipient-number binding evidence is required',
      );

      const usedFixture = await createFixture('used-evidence');
      const original = whatsappProofs(usedFixture);
      await service.grantWhatsAppConsent(
        staff(usedFixture.tenantId),
        usedFixture.customerId,
        whatsappEvidenceReferences(original.preference, original.consent),
      );
      expect((await getPreference(usedFixture))?.evidenceReference).toBe(
        original.preference.reference,
      );
      expect((await getConsent(usedFixture))?.evidenceReference).toBe(
        original.consent.reference,
      );
      const sameReference = randomUUID();
      const consentBeforeBadReenrol = await getConsent(usedFixture);
      const preferenceBeforeBadReenrol = await getPreference(usedFixture);
      const evidenceCountsBeforeBadReenrol = await prisma.$queryRaw<
        Array<{ preference: bigint; consent: bigint }>
      >`
        SELECT
          (SELECT COUNT(*) FROM "CustomerNotificationPreferenceEvent"
           WHERE "tenantId" = ${usedFixture.tenantId} AND "customerId" = ${usedFixture.customerId}) AS "preference",
          (SELECT COUNT(*) FROM "WhatsAppConsentEvent"
           WHERE "tenantId" = ${usedFixture.tenantId} AND "customerId" = ${usedFixture.customerId}) AS "consent"
      `;
      await expect(
        service.reenrollWhatsAppConsent(
          staff(usedFixture.tenantId),
          usedFixture.customerId,
          consentBeforeBadReenrol.currentEventId,
          {
            preferenceEvidenceReference: sameReference,
            consentEvidenceReference: sameReference,
          },
        ),
      ).rejects.toThrow(
        'WhatsApp preference and consent require distinct evidence references',
      );
      expect(await getConsent(usedFixture)).toEqual(consentBeforeBadReenrol);
      expect(await getPreference(usedFixture)).toEqual(
        preferenceBeforeBadReenrol,
      );
      const evidenceCountsAfterBadReenrol = await prisma.$queryRaw<
        Array<{ preference: bigint; consent: bigint }>
      >`
        SELECT
          (SELECT COUNT(*) FROM "CustomerNotificationPreferenceEvent"
           WHERE "tenantId" = ${usedFixture.tenantId} AND "customerId" = ${usedFixture.customerId}) AS "preference",
          (SELECT COUNT(*) FROM "WhatsAppConsentEvent"
           WHERE "tenantId" = ${usedFixture.tenantId} AND "customerId" = ${usedFixture.customerId}) AS "consent"
      `;
      expect(evidenceCountsAfterBadReenrol).toEqual(
        evidenceCountsBeforeBadReenrol,
      );
      evidenceVerifier.add({
        ...original.consent,
        action: 'REENROLL_WHATSAPP',
      });
      const newPreference = proof(usedFixture, 'SELECT_WHATSAPP');
      evidenceVerifier.add(newPreference);
      const current = await getConsent(usedFixture);
      await expect(
        service.reenrollWhatsAppConsent(
          staff(usedFixture.tenantId),
          usedFixture.customerId,
          current.currentEventId,
          whatsappEvidenceReferences(newPreference, original.consent),
        ),
      ).rejects.toThrow(
        'Customer authorization evidence must be fresh and single-use',
      );
    });

    it('records explicit SMS and refusal without implicit WhatsApp consent or a default channel', async () => {
      const smsFixture = await createFixture('explicit-sms');
      const smsProof = proof(smsFixture, 'SELECT_SMS');
      evidenceVerifier.add(smsProof);
      await service.registerInitialNotificationPreferences(
        staff(smsFixture.tenantId),
        smsFixture.customerId,
        {
          choice: 'SMS',
          preferenceEvidenceReference: smsProof.reference,
        },
      );
      expect((await getPreference(smsFixture))?.channel).toBe('SMS');
      expect(await getConsent(smsFixture)).toBeNull();
      await expect(
        service.selectSms(
          staff(smsFixture.tenantId),
          smsFixture.customerId,
          smsProof.reference,
        ),
      ).rejects.toThrow(
        'Customer authorization evidence must be fresh and single-use',
      );

      const refusalFixture = await createFixture('explicit-refusal');
      const refusal = proof(refusalFixture, 'DECLINE_NOTIFICATIONS', 'REFUSE');
      evidenceVerifier.add(refusal);
      await service.registerInitialNotificationPreferences(
        staff(refusalFixture.tenantId),
        refusalFixture.customerId,
        {
          choice: 'NOT_SELECTED',
          preferenceEvidenceReference: refusal.reference,
        },
      );
      expect((await getPreference(refusalFixture))?.channel).toBe('NONE');
      expect(await getConsent(refusalFixture)).toBeNull();
    });

    it('stores Email and explicit None without enabling email delivery or fallback', async () => {
      const fixture = await createFixture('email-none-preferences');
      const actor = staff(fixture.tenantId);
      const email = proof(fixture, 'SELECT_EMAIL');
      evidenceVerifier.add(email);
      await service.enrollExistingCustomerOnce(actor, fixture.customerId, {
        choice: 'EMAIL',
        preferenceEvidenceReference: email.reference,
      });
      expect((await getPreference(fixture))?.channel).toBe('EMAIL');

      const none = proof(fixture, 'DECLINE_NOTIFICATIONS', 'REFUSE');
      evidenceVerifier.add(none);
      const emailPreference = await getPreference(fixture);
      expect(emailPreference).not.toBeNull();
      if (!emailPreference)
        throw new Error('Email preference was not recorded');
      await service.updateNotificationPreference(
        actor,
        fixture.customerId,
        emailPreference.currentEventId,
        {
          choice: 'NONE',
          preferenceEvidenceReference: none.reference,
        },
      );
      expect((await getPreference(fixture))?.channel).toBe('NONE');
      expect(await getConsent(fixture)).toBeNull();
      expect(await getFallback(fixture)).toBeNull();

      const history = await prisma.$queryRaw<Array<{ count: bigint }>>`
        SELECT COUNT(*) AS "count" FROM "CustomerNotificationPreferenceEvent"
        WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}
      `;
      expect(Number(history[0].count)).toBe(2);
      const dispatchRows = await prisma.$queryRaw<
        Array<{ outbox: number; sms: number; whatsapp: number }>
      >`
        SELECT
          (SELECT COUNT(*)::int FROM "OutboxEvent" WHERE "tenantId" = ${fixture.tenantId}) AS "outbox",
          (SELECT COUNT(*)::int FROM "SmsMessage" WHERE "tenantId" = ${fixture.tenantId}) AS "sms",
          (SELECT COUNT(*)::int FROM "WhatsAppMessage" WHERE "tenantId" = ${fixture.tenantId}) AS "whatsapp"
      `;
      expect(dispatchRows[0]).toEqual({ outbox: 0, sms: 0, whatsapp: 0 });
    });

    it('serializes one-time existing-customer enrolment and keeps the original account', async () => {
      const fixture = await createFixture('one-time-enrol');
      const first = proof(fixture, 'SELECT_SMS');
      const second = proof(fixture, 'DECLINE_NOTIFICATIONS', 'REFUSE');
      evidenceVerifier.add(first);
      evidenceVerifier.add(second);
      const actor = staff(fixture.tenantId);
      const results = await Promise.all([
        service.enrollExistingCustomerOnce(actor, fixture.customerId, {
          choice: 'SMS',
          preferenceEvidenceReference: first.reference,
        }),
        service.enrollExistingCustomerOnce(actor, fixture.customerId, {
          choice: 'NOT_SELECTED',
          preferenceEvidenceReference: second.reference,
        }),
      ]);
      expect(results.map((item) => item.status).sort()).toEqual([
        'ALREADY_APPLIED',
        'APPLIED',
      ]);
      const markers = await prisma.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(*) AS "count" FROM "CustomerNotificationPreferenceEvent"
      WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}
        AND "source" = 'P4_EXISTING_CUSTOMER_ENROLMENT'
    `;
      expect(Number(markers[0].count)).toBe(1);
      const customers = await prisma.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(*) AS "count" FROM "Customer" WHERE "tenantId" = ${fixture.tenantId} AND "id" = ${fixture.customerId}
    `;
      expect(Number(customers[0].count)).toBe(1);
    });

    it('keeps withdrawal distinct from fallback and requires fresh, current-version re-enrolment', async () => {
      const fixture = await createFixture('withdraw-reenroll');
      const initial = whatsappProofs(fixture);
      const fallback = proof(fixture, 'GRANT_SMS_FALLBACK');
      const withdraw = proof(fixture, 'WITHDRAW_WHATSAPP');
      const fallbackWithdrawal = proof(fixture, 'WITHDRAW_SMS_FALLBACK');
      const reenrollPreference = proof(fixture, 'SELECT_WHATSAPP');
      const reenroll = proof(fixture, 'REENROLL_WHATSAPP');
      for (const item of [
        fallback,
        withdraw,
        fallbackWithdrawal,
        reenrollPreference,
        reenroll,
      ])
        evidenceVerifier.add(item);
      const actor = staff(fixture.tenantId);
      await service.grantWhatsAppConsent(
        actor,
        fixture.customerId,
        whatsappEvidenceReferences(initial.preference, initial.consent),
      );
      await service.grantSmsFallback(
        actor,
        fixture.customerId,
        notificationType,
        fallback.reference,
      );
      const before = await getConsent(fixture);
      const withdrawn = await service.withdrawWhatsAppConsent(
        actor,
        fixture.customerId,
        before.currentEventId,
        withdraw.reference,
      );
      expect(withdrawn.consentStatus).toBe('WITHDRAWN');
      expect((await getFallback(fixture))?.authorized).toBe(true);
      const withdrawalEvent = await prisma.$queryRaw<
        Array<{ action: string; supersedesEventId: string | null }>
      >`
      SELECT "action", "supersedesEventId" FROM "WhatsAppConsentEvent" WHERE "id" = ${withdrawn.consentEventId!}
    `;
      expect(withdrawalEvent[0]).toEqual({
        action: 'WITHDRAW',
        supersedesEventId: before.currentEventId,
      });
      await service.withdrawSmsFallback(
        actor,
        fixture.customerId,
        notificationType,
        fallbackWithdrawal.reference,
      );
      expect((await getFallback(fixture))?.authorized).toBe(false);
      await expect(
        service.grantSmsFallback(
          actor,
          fixture.customerId,
          notificationType,
          fallback.reference,
        ),
      ).rejects.toThrow(
        'Customer authorization evidence must be fresh and single-use',
      );
      const current = await getConsent(fixture);
      const reactivated = await service.reenrollWhatsAppConsent(
        actor,
        fixture.customerId,
        current.currentEventId,
        whatsappEvidenceReferences(reenrollPreference, reenroll),
      );
      expect(reactivated.consentStatus).toBe('ACTIVE');
      expect((await getConsent(fixture))?.evidenceReference).toBe(
        reenroll.reference,
      );
      expect((await getPreference(fixture))?.evidenceReference).toBe(
        reenrollPreference.reference,
      );
      expect((await getFallback(fixture))?.authorized).toBe(false);
      await expect(
        service.withdrawWhatsAppConsent(
          actor,
          fixture.customerId,
          before.currentEventId,
          withdraw.reference,
        ),
      ).rejects.toThrow('WhatsApp consent changed; refresh before withdrawal');
    });

    it('serializes formal re-enrolment against a stale withdrawal pointer', async () => {
      const fixture = await createFixture('reenroll-withdraw-race');
      const initial = whatsappProofs(fixture);
      const withdrawal = proof(fixture, 'WITHDRAW_WHATSAPP');
      evidenceVerifier.add(withdrawal);
      const actor = staff(fixture.tenantId);
      await service.grantWhatsAppConsent(
        actor,
        fixture.customerId,
        whatsappEvidenceReferences(initial.preference, initial.consent),
      );
      const active = await getConsent(fixture);
      if (!active) throw new Error('Active consent was not recorded');
      await service.withdrawWhatsAppConsent(
        actor,
        fixture.customerId,
        active.currentEventId,
        withdrawal.reference,
      );
      const withdrawn = await getConsent(fixture);
      if (!withdrawn) throw new Error('Withdrawal was not recorded');
      const reenrollment = whatsappProofs(fixture, 'REENROLL_WHATSAPP');
      const staleWithdrawal = proof(fixture, 'WITHDRAW_WHATSAPP');
      evidenceVerifier.add(staleWithdrawal);

      const race = await Promise.allSettled([
        service.reenrollWhatsAppConsent(
          actor,
          fixture.customerId,
          withdrawn.currentEventId,
          whatsappEvidenceReferences(
            reenrollment.preference,
            reenrollment.consent,
          ),
        ),
        service.withdrawWhatsAppConsent(
          actor,
          fixture.customerId,
          withdrawn.currentEventId,
          staleWithdrawal.reference,
        ),
      ]);

      expect(race[0].status).toBe('fulfilled');
      if (race[1].status === 'fulfilled') {
        expect(race[1].value.status).toBe('ALREADY_APPLIED');
      } else {
        expect(race[1].reason).toMatchObject({ status: 409 });
      }
      expect(await getConsent(fixture)).toMatchObject({
        status: 'ACTIVE',
        evidenceReference: reenrollment.consent.reference,
      });
      const events = await prisma.$queryRaw<Array<{ count: bigint }>>`
        SELECT COUNT(*) AS "count" FROM "WhatsAppConsentEvent"
        WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}
      `;
      expect(Number(events[0].count)).toBe(3);
      expect(await getFallback(fixture)).toBeNull();
    });

    it('invalidates recipient-bound consent and fallback atomically; re-enrolment does not restore fallback', async () => {
      const fixture = await createFixture('recipient-invalidation');
      const initial = whatsappProofs(fixture);
      const fallback = proof(fixture, 'GRANT_SMS_FALLBACK');
      evidenceVerifier.add(fallback);
      const actor = staff(fixture.tenantId);
      await service.grantWhatsAppConsent(
        actor,
        fixture.customerId,
        whatsappEvidenceReferences(initial.preference, initial.consent),
      );
      await service.grantSmsFallback(
        actor,
        fixture.customerId,
        notificationType,
        fallback.reference,
      );
      const oldConsent = await getConsent(fixture);
      const updatedPhone = '+2348098765432';
      const invalidation = await prisma.$transaction(async (tx) => {
        await tx.customer.update({
          where: { id: fixture.customerId },
          data: { phoneE164: updatedPhone },
        });
        return service.invalidateRecipientBindingInTransaction(
          tx,
          actor,
          fixture.customerId,
        );
      });
      expect(invalidation).toMatchObject({
        invalidatedConsent: true,
        revokedFallbackCount: 1,
      });
      const superseded = await getConsent(fixture);
      expect(superseded).toMatchObject({
        status: 'SUPERSEDED',
        authorized: false,
        captureMethod: 'SYSTEM',
        directCustomerEvidence: false,
      });
      const event = await prisma.$queryRaw<
        Array<{
          action: string;
          supersedesEventId: string | null;
          captureMethod: string;
        }>
      >`
      SELECT "action", "supersedesEventId", "captureMethod" FROM "WhatsAppConsentEvent" WHERE "id" = ${superseded.currentEventId}
    `;
      expect(event[0]).toEqual({
        action: 'SUPERSEDE',
        supersedesEventId: oldConsent.currentEventId,
        captureMethod: 'SYSTEM',
      });
      expect((await getPreference(fixture))?.channel).toBeNull();
      expect(await getFallback(fixture)).toMatchObject({
        authorized: false,
        captureMethod: 'SYSTEM',
      });

      const newBindingProofs = whatsappProofs(
        { ...fixture, phone: updatedPhone },
        'REENROLL_WHATSAPP',
        { recipientPhoneE164: updatedPhone },
      );
      await service.reenrollWhatsAppConsent(
        actor,
        fixture.customerId,
        superseded.currentEventId,
        whatsappEvidenceReferences(
          newBindingProofs.preference,
          newBindingProofs.consent,
        ),
      );
      expect((await getConsent(fixture))?.status).toBe('ACTIVE');
      expect((await getFallback(fixture))?.authorized).toBe(false);
    });

    it('withdrawal-first denies P3-B begin and preserves NEVER_SUBMITTED state', async () => {
      const fixture = await createFixture('withdrawal-before-begin');
      const initial = whatsappProofs(fixture);
      const withdraw = proof(fixture, 'WITHDRAW_WHATSAPP');
      evidenceVerifier.add(withdraw);
      const actor = staff(fixture.tenantId);
      await service.grantWhatsAppConsent(
        actor,
        fixture.customerId,
        whatsappEvidenceReferences(initial.preference, initial.consent),
      );
      const consent = await getConsent(fixture);
      const preference = await getPreference(fixture);
      const identity = {
        tenantId: fixture.tenantId,
        customerId: fixture.customerId,
        notificationType: notificationType as 'earn-confirmed',
        occurrenceId: randomUUID(),
      };
      const routeId = randomUUID();
      await prisma.$executeRaw`
        INSERT INTO "NotificationRoutingDecision" (
          "id", "tenantId", "customerId", "notificationType", "occurrenceId", "channel",
          "decision", "action", "reason", "preferenceEvidenceId", "consentEvidenceId"
        ) VALUES (
          ${routeId}, ${fixture.tenantId}, ${fixture.customerId}, ${notificationType}::"NotificationType",
          ${identity.occurrenceId}, 'WHATSAPP'::"NotificationChannel", 'ROUTE_SELECTED', 'route',
          'ROUTE_SELECTED', ${preference.currentEventId}, ${consent.currentEventId}
        )
      `;
      await createWhatsAppDispatchArtifacts(fixture, routeId);
      const reservation = await submissions.reserve(
        identity,
        'WHATSAPP',
        randomUUID(),
        30_000,
      );
      expect(reservation.status).toBe('RESERVED');
      if (reservation.status !== 'RESERVED') return;

      const result = await service.withdrawWhatsAppConsent(
        actor,
        fixture.customerId,
        consent.currentEventId,
        withdraw.reference,
      );
      expect(result.reconciliationRequiredCount).toBe(0);
      const denied = await submissions.beginSubmission(
        identity,
        reservation.ownerId,
        reservation.token,
        reservation.fence,
      );
      expect(denied).toMatchObject({
        status: 'DENIED',
        reason: 'CONSENT_NOT_CURRENT',
      });
      const route = await prisma.$queryRaw<
        Array<{ submissionState: string; reconciliationRequired: boolean }>
      >`
        SELECT "submissionState", "reconciliationRequired"
        FROM "NotificationRoutingDecision" WHERE "id" = ${routeId}
      `;
      expect(route[0]).toMatchObject({
        submissionState: 'NEVER_SUBMITTED',
        reconciliationRequired: false,
      });
    });

    it('submission-first remains non-recallable and is counted for reconciliation', async () => {
      const fixture = await createFixture('begin-before-withdrawal');
      const initial = whatsappProofs(fixture);
      const withdraw = proof(fixture, 'WITHDRAW_WHATSAPP');
      evidenceVerifier.add(withdraw);
      const actor = staff(fixture.tenantId);
      await service.grantWhatsAppConsent(
        actor,
        fixture.customerId,
        whatsappEvidenceReferences(initial.preference, initial.consent),
      );
      const consent = await getConsent(fixture);
      const preference = await getPreference(fixture);
      const identity = {
        tenantId: fixture.tenantId,
        customerId: fixture.customerId,
        notificationType: notificationType as 'earn-confirmed',
        occurrenceId: randomUUID(),
      };
      const routeId = randomUUID();
      await prisma.$executeRaw`
        INSERT INTO "NotificationRoutingDecision" (
          "id", "tenantId", "customerId", "notificationType", "occurrenceId", "channel",
          "decision", "action", "reason", "preferenceEvidenceId", "consentEvidenceId"
        ) VALUES (
          ${routeId}, ${fixture.tenantId}, ${fixture.customerId}, ${notificationType}::"NotificationType",
          ${identity.occurrenceId}, 'WHATSAPP'::"NotificationChannel", 'ROUTE_SELECTED', 'route',
          'ROUTE_SELECTED', ${preference.currentEventId}, ${consent.currentEventId}
        )
      `;
      await createWhatsAppDispatchArtifacts(fixture, routeId);
      const reservation = await submissions.reserve(
        identity,
        'WHATSAPP',
        randomUUID(),
        30_000,
      );
      expect(reservation.status).toBe('RESERVED');
      if (reservation.status !== 'RESERVED') return;
      await prisma.$executeRaw`
        INSERT INTO "NotificationRouteRevision" (
          "id", "tenantId", "customerId", "notificationType", "decisionId",
          "revision", "channel", "decision", "action", "reason",
          "preferenceEvidenceId", "consentEvidenceId"
        ) VALUES (
          ${randomUUID()}, ${fixture.tenantId}, ${fixture.customerId},
          ${notificationType}::"NotificationType", ${routeId}, 1,
          'WHATSAPP'::"NotificationChannel", 'ROUTE_SELECTED', 'route', 'ROUTE_SELECTED',
          ${preference.currentEventId}, ${consent.currentEventId}
        )
      `;
      expect(
        await submissions.beginSubmission(
          identity,
          reservation.ownerId,
          reservation.token,
          reservation.fence,
        ),
      ).toMatchObject({ status: 'SUBMISSION_STARTED' });

      const result = await service.withdrawWhatsAppConsent(
        actor,
        fixture.customerId,
        consent.currentEventId,
        withdraw.reference,
      );
      expect(result.reconciliationRequiredCount).toBe(1);
      const route = await prisma.$queryRaw<
        Array<{ submissionState: string; reconciliationRequired: boolean }>
      >`
        SELECT "submissionState", "reconciliationRequired"
        FROM "NotificationRoutingDecision" WHERE "id" = ${routeId}
      `;
      // The returned count tracks active/uncertain routes for outcome monitoring.
      // The route flag is set only once an outcome is actually ambiguous.
      expect(route[0]).toMatchObject({
        submissionState: 'IN_FLIGHT',
        reconciliationRequired: false,
      });
      expect(
        await submissions.reserve(identity, 'WHATSAPP', randomUUID(), 30_000),
      ).toMatchObject({
        status: 'DENIED',
        reason: 'ALREADY_RESERVED',
      });
    });

    it('rejects preference reads and writes across tenant boundaries', async () => {
      const first = await createFixture('tenant-one');
      const second = await createFixture('tenant-two');
      await expect(
        service.getNotificationPreferences(
          staff(first.tenantId),
          second.customerId,
        ),
      ).rejects.toThrow('Customer not found in staff tenant');
      await expect(
        service.registerInitialNotificationPreferences(
          staff(first.tenantId),
          second.customerId,
          {
            choice: 'NOT_SELECTED',
            preferenceEvidenceReference: randomUUID(),
          },
        ),
      ).rejects.toThrow('Customer not found in staff tenant');
      const events = await prisma.$queryRaw<Array<{ count: bigint }>>`
        SELECT COUNT(*) AS "count" FROM "CustomerNotificationPreferenceEvent"
        WHERE "tenantId" = ${second.tenantId} AND "customerId" = ${second.customerId}
      `;
      expect(Number(events[0].count)).toBe(0);
    });
  },
);
