import { randomUUID } from 'node:crypto';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { AuthContext } from '../src/common/auth/session.types';
import {
  CustomerNotificationPreferenceService,
  type CustomerAuthorizationEvidenceRequest,
  type CustomerAuthorizationEvidenceVerifier,
  type VerifiedCustomerAuthorizationEvidence,
} from '../src/common/notifications/customer-notification-preference.service';
import { CustomersService } from '../src/modules/customers/customers.service';
import type {
  CustomerWhatsAppWithdrawalEvidenceCapture,
  CustomerWhatsAppWithdrawalEvidenceCaptureRequest,
} from '../src/modules/customers/customer-whatsapp-withdrawal-capture';
import { PrismaService } from '../src/database/prisma.service';
import {
  NotificationSubmissionService,
  type NotificationIntentIdentity,
  type NotificationReservation,
} from '../src/common/notifications/notification-submission.service';
import { getWhatsAppTemplateContentHash } from '../src/jobs/whatsapp.templates';

const p9DatabaseUrl = process.env.SHOPCITY_P9_P4C_DATABASE_URL;
const databaseUrl = p9DatabaseUrl ?? process.env.SHOPCITY_P4C_DATABASE_URL;
const isP9Target = p9DatabaseUrl !== undefined;
if (process.env.P4C_REQUIRE_DATABASE === 'true' && !databaseUrl) {
  throw new Error(
    'P4C_REQUIRE_DATABASE=true requires SHOPCITY_P4C_DATABASE_URL',
  );
}
const describeP4c = databaseUrl ? describe : describe.skip;
const expectedHost = isP9Target ? '172.28.254.2' : '172.30.254.2';
const expectedDatabase = isP9Target ? 'shopcity_p9_integrated' : 'shopcity_p4c';
const expectedUser = 'p9p6b';
type Fixture = {
  tenantId: string;
  branchId: string;
  staffId: string;
  customerId: string;
  phone: string;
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
      evidence.recipientPhoneE164 !== request.recipientPhoneE164
    ) {
      return Promise.resolve(null);
    }
    return Promise.resolve(evidence);
  }
}

class TestOnlySyntheticWithdrawalCapture implements CustomerWhatsAppWithdrawalEvidenceCapture {
  calls: CustomerWhatsAppWithdrawalEvidenceCaptureRequest[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly verifier: TestOnlySyntheticEvidenceVerifier,
  ) {}

  isReady(): boolean {
    return true;
  }

  async capture(
    request: CustomerWhatsAppWithdrawalEvidenceCaptureRequest,
  ): Promise<string> {
    this.calls.push(request);
    const customer = await this.prisma.customer.findFirst({
      where: {
        id: request.customerId,
        tenantId: request.authContext.user.tenantId,
      },
      select: { phoneE164: true },
    });
    if (!customer) throw new Error('Synthetic customer was not found');
    const reference = randomUUID();
    this.verifier.add({
      reference,
      action: 'WITHDRAW_WHATSAPP',
      decision: 'AFFIRM',
      tenantId: request.authContext.user.tenantId,
      customerId: request.customerId,
      purpose: 'TRANSACTIONAL_NOTIFICATIONS',
      captureMethod: 'STAFF_ASSISTED',
      directCustomerEvidence: true,
      noticeVersion: 1,
      recipientPhoneE164: customer.phoneE164,
      recipientBindingReference: randomUUID(),
    });
    return reference;
  }
}

let prisma: PrismaService;
let preferenceService: CustomerNotificationPreferenceService;
let customersService: CustomersService;
let evidenceVerifier: TestOnlySyntheticEvidenceVerifier;
let withdrawalCapture: TestOnlySyntheticWithdrawalCapture;
let submissions: NotificationSubmissionService;
let previousDatabaseUrl: string | undefined;
let previousTemplateStatusMaxAge: string | undefined;

function proof(
  fixture: Fixture,
  action: 'SELECT_WHATSAPP' | 'GRANT_WHATSAPP',
): VerifiedCustomerAuthorizationEvidence {
  return {
    reference: randomUUID(),
    action,
    decision: 'AFFIRM',
    tenantId: fixture.tenantId,
    customerId: fixture.customerId,
    purpose: 'TRANSACTIONAL_NOTIFICATIONS',
    captureMethod: 'STAFF_ASSISTED',
    directCustomerEvidence: true,
    noticeVersion: 1,
    recipientPhoneE164: fixture.phone,
    recipientBindingReference: randomUUID(),
    eligibilityStatus: 'ELIGIBLE',
    eligibilityEvidenceReference: randomUUID(),
    eligibilityCheckedAt: new Date(Date.now() - 1_000),
    eligibilityValidUntil: new Date(Date.now() + 60_000),
  };
}

async function createFixture(label: string): Promise<Fixture> {
  const tenantId = randomUUID();
  const branchId = randomUUID();
  const staffId = randomUUID();
  const customerId = randomUUID();
  const phone = `+234${String(Math.floor(1_000_000_000 + Math.random() * 8_999_999_999)).slice(0, 10)}`;
  await prisma.tenant.create({
    data: { id: tenantId, name: `p4c-${label}-${tenantId.slice(0, 8)}` },
  });
  await prisma.branch.create({
    data: { id: branchId, tenantId, name: 'P4-C synthetic branch' },
  });
  await prisma.user.create({
    data: {
      id: staffId,
      tenantId,
      branchId,
      username: `p4c-${staffId}`,
      role: 'SUPERVISOR',
      status: 'ACTIVE',
    },
  });
  await prisma.customer.create({
    data: {
      id: customerId,
      tenantId,
      branchId,
      fullName: 'P4-C synthetic customer',
      phoneE164: phone,
    },
  });
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  return {
    tenantId,
    branchId,
    staffId,
    customerId,
    phone,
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

async function grantWhatsApp(fixture: Fixture): Promise<string> {
  const preference = proof(fixture, 'SELECT_WHATSAPP');
  const consent = proof(fixture, 'GRANT_WHATSAPP');
  evidenceVerifier.add(preference);
  evidenceVerifier.add(consent);
  const result = await preferenceService.grantWhatsAppConsent(
    fixture.actor,
    fixture.customerId,
    {
      preferenceEvidenceReference: preference.reference,
      consentEvidenceReference: consent.reference,
    },
  );
  if (result.consentStatus !== 'ACTIVE' || !result.consentEventId) {
    throw new Error('Synthetic WhatsApp consent was not activated');
  }
  return result.consentEventId;
}

async function createReservedWhatsAppSubmission(fixture: Fixture): Promise<{
  identity: NotificationIntentIdentity;
  routeId: string;
  reservation: NotificationReservation;
}> {
  const preferenceRows = await prisma.$queryRaw<
    Array<{ currentEventId: string | null }>
  >`
    SELECT "currentEventId" FROM "CustomerNotificationPreference"
    WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}
  `;
  const consentRows = await prisma.$queryRaw<
    Array<{ currentEventId: string | null }>
  >`
    SELECT "currentEventId" FROM "WhatsAppConsentState"
    WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}
      AND "purpose" = 'TRANSACTIONAL_NOTIFICATIONS'::"NotificationPurpose"
  `;
  const preferenceEventId = preferenceRows[0]?.currentEventId;
  const consentEventId = consentRows[0]?.currentEventId;
  if (!preferenceEventId || !consentEventId) {
    throw new Error('Synthetic WhatsApp preference evidence is missing');
  }
  const identity: NotificationIntentIdentity = {
    tenantId: fixture.tenantId,
    customerId: fixture.customerId,
    notificationType: 'earn-confirmed',
    occurrenceId: randomUUID(),
  };
  const routeId = randomUUID();
  await prisma.$executeRaw`
    INSERT INTO "NotificationRoutingDecision" (
      "id", "tenantId", "customerId", "notificationType", "occurrenceId", "channel",
      "decision", "action", "reason", "preferenceEvidenceId", "consentEvidenceId"
    ) VALUES (
      ${routeId}, ${fixture.tenantId}, ${fixture.customerId},
      ${identity.notificationType}::"NotificationType", ${identity.occurrenceId},
      'WHATSAPP'::"NotificationChannel", 'ROUTE_SELECTED', 'route', 'ROUTE_SELECTED',
      ${preferenceEventId}, ${consentEventId}
    )
  `;
  await prisma.$executeRaw`
    INSERT INTO "NotificationRouteRevision" (
      "id", "tenantId", "customerId", "notificationType", "decisionId",
      "revision", "channel", "decision", "action", "reason",
      "preferenceEvidenceId", "consentEvidenceId"
    ) VALUES (
      ${randomUUID()}, ${fixture.tenantId}, ${fixture.customerId},
      ${identity.notificationType}::"NotificationType", ${routeId}, 1,
      'WHATSAPP'::"NotificationChannel", 'ROUTE_SELECTED', 'route', 'ROUTE_SELECTED',
      ${preferenceEventId}, ${consentEventId}
    )
  `;
  const integrationId = randomUUID();
  const templateBindingId = randomUUID();
  await prisma.$executeRaw`
    INSERT INTO "WhatsAppTenantIntegration" (
      "id", "tenantId", "wabaId", "phoneNumberId", "enabled",
      "accessTokenSecretReference", "createdAt"
    ) VALUES (
      ${integrationId}, ${fixture.tenantId}, ${`waba-${integrationId}`},
      ${`phone-${integrationId}`}, TRUE, 'test://synthetic-token', now()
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
      ${identity.notificationType}::"NotificationType", 'synthetic-template-id',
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
      'ACTIVE'::"ReservationState"
    )
  `;
  const reservation = await submissions.reserve(
    identity,
    'WHATSAPP',
    randomUUID(),
    30_000,
  );
  if (reservation.status !== 'RESERVED') {
    throw new Error(
      `Synthetic WhatsApp route was not reserved: ${reservation.reason}`,
    );
  }
  return { identity, routeId, reservation };
}

async function expectNoFallbackOrMessages(
  fixture: Fixture,
  allowSubmissionMessage = false,
  expectedAttemptCount = 0,
): Promise<void> {
  const rows = await prisma.$queryRaw<
    Array<{
      fallbackCount: number;
      outboxEventCount: number;
      smsMessageCount: number;
      whatsappMessageCount: number;
      whatsappSubmissionAttemptCount: number;
    }>
  >`
    SELECT
      (SELECT COUNT(*)::int FROM "SmsFallbackAuthorization"
       WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}) AS "fallbackCount",
      (SELECT COUNT(*)::int FROM "OutboxEvent"
       WHERE "tenantId" = ${fixture.tenantId}) AS "outboxEventCount",
      (SELECT COUNT(*)::int FROM "SmsMessage"
       WHERE "tenantId" = ${fixture.tenantId}
         AND "routingDecisionCustomerId" = ${fixture.customerId}) AS "smsMessageCount",
      (SELECT COUNT(*)::int FROM "WhatsAppMessage"
       WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}) AS "whatsappMessageCount",
      (SELECT COUNT(*)::int FROM "WhatsAppSubmissionAttempt" AS attempt
       JOIN "WhatsAppMessage" AS message
         ON message."tenantId" = attempt."tenantId" AND message."id" = attempt."messageId"
       WHERE message."tenantId" = ${fixture.tenantId}
         AND message."customerId" = ${fixture.customerId}) AS "whatsappSubmissionAttemptCount"
  `;
  expect(rows[0]).toEqual({
    fallbackCount: 0,
    outboxEventCount: 0,
    smsMessageCount: 0,
    whatsappMessageCount: allowSubmissionMessage ? 1 : 0,
    whatsappSubmissionAttemptCount: expectedAttemptCount,
  });
}

describeP4c('P4-C customer WhatsApp withdrawal (task-owned PostgreSQL)', () => {
  beforeAll(async () => {
    if (!databaseUrl) throw new Error('P4-C database URL is required');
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
        'P4-C integration tests require the exact task-owned database',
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
      throw new Error('P4-C database identity check failed');
    }
    evidenceVerifier = new TestOnlySyntheticEvidenceVerifier();
    preferenceService = new CustomerNotificationPreferenceService(
      prisma,
      evidenceVerifier,
    );
    withdrawalCapture = new TestOnlySyntheticWithdrawalCapture(
      prisma,
      evidenceVerifier,
    );
    customersService = new CustomersService(
      prisma,
      {} as never,
      undefined,
      preferenceService,
      undefined,
      undefined,
      withdrawalCapture,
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

  it('records an attributed append-only withdrawal, preserves preference and does not create routing or dispatch work', async () => {
    const fixture = await createFixture('withdraw');
    const grantedEventId = await grantWhatsApp(fixture);

    const before = await customersService.getCustomerNotificationPreferences(
      fixture.actor,
      fixture.customerId,
    );
    expect(before).toMatchObject({
      preference: { channel: 'WHATSAPP' },
      whatsappConsent: {
        status: 'ACTIVE',
        authorized: true,
        currentEventId: grantedEventId,
      },
      whatsappWithdrawalAvailable: true,
    });

    const result = await customersService.withdrawWhatsAppConsent(
      fixture.actor,
      fixture.customerId,
      grantedEventId,
    );
    expect(result).toMatchObject({
      status: 'APPLIED',
      preferenceChannel: 'WHATSAPP',
      consentStatus: 'WITHDRAWN',
      reconciliationRequiredCount: 0,
    });
    expect(withdrawalCapture.calls).toHaveLength(1);
    expect(withdrawalCapture.calls[0]).toMatchObject({
      customerId: fixture.customerId,
      expectedCurrentEventId: grantedEventId,
    });

    const after = await customersService.getCustomerNotificationPreferences(
      fixture.actor,
      fixture.customerId,
    );
    expect(after).toMatchObject({
      preference: { channel: 'WHATSAPP' },
      whatsappConsent: { status: 'WITHDRAWN', authorized: false },
      whatsappWithdrawalAvailable: false,
    });
    const events = await prisma.$queryRaw<
      Array<{
        id: string;
        action: string;
        authorized: boolean;
        actorReference: string | null;
        supersedesEventId: string | null;
      }>
    >`
        SELECT "id", "action", "authorized", "actorReference", "supersedesEventId"
        FROM "WhatsAppConsentEvent"
        WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}
          AND "purpose" = 'TRANSACTIONAL_NOTIFICATIONS'::"NotificationPurpose"
        ORDER BY "capturedAt" ASC
      `;
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      id: grantedEventId,
      action: 'GRANT',
      authorized: true,
    });
    expect(events[1]).toMatchObject({
      action: 'WITHDRAW',
      authorized: false,
      actorReference: fixture.staffId,
      supersedesEventId: grantedEventId,
    });
    const preferenceRows = await prisma.$queryRaw<
      Array<{ channel: string | null }>
    >`
        SELECT "channel" FROM "CustomerNotificationPreference"
        WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}
      `;
    expect(preferenceRows[0]).toEqual({ channel: 'WHATSAPP' });
    const fallbackRows = await prisma.$queryRaw<Array<{ count: number }>>`
        SELECT COUNT(*)::int AS "count" FROM "SmsFallbackAuthorization"
        WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}
      `;
    expect(fallbackRows[0]?.count).toBe(0);
    const routeRows = await prisma.$queryRaw<Array<{ count: number }>>`
        SELECT COUNT(*)::int AS "count" FROM "NotificationRoutingDecision"
        WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}
      `;
    expect(routeRows[0]?.count).toBe(0);
    const messageRows = await prisma.$queryRaw<Array<{ count: number }>>`
        SELECT COUNT(*)::int AS "count" FROM "WhatsAppMessage"
        WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}
      `;
    expect(messageRows[0]?.count).toBe(0);
  });

  it('keeps repeated withdrawal idempotent and rejects a cross-tenant read', async () => {
    const fixture = await createFixture('repeat');
    const grantedEventId = await grantWhatsApp(fixture);
    await customersService.withdrawWhatsAppConsent(
      fixture.actor,
      fixture.customerId,
      grantedEventId,
    );
    const captureCalls = withdrawalCapture.calls.length;

    const repeated = await customersService.withdrawWhatsAppConsent(
      fixture.actor,
      fixture.customerId,
      grantedEventId,
    );
    expect(repeated.status).toBe('ALREADY_APPLIED');
    expect(withdrawalCapture.calls).toHaveLength(captureCalls);
    const eventCount = await prisma.$queryRaw<Array<{ count: number }>>`
        SELECT COUNT(*)::int AS "count" FROM "WhatsAppConsentEvent"
        WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}
          AND "purpose" = 'TRANSACTIONAL_NOTIFICATIONS'::"NotificationPurpose"
      `;
    expect(eventCount[0]?.count).toBe(2);

    const otherTenantId = randomUUID();
    const otherUserId = randomUUID();
    const otherActor = {
      user: {
        id: otherUserId,
        tenantId: otherTenantId,
        role: 'SUPERVISOR',
        status: 'ACTIVE',
        tenant: { id: otherTenantId, status: 'ACTIVE' },
      },
      session: {
        id: randomUUID(),
        userId: otherUserId,
        tenantId: otherTenantId,
        status: 'ACTIVE',
        purpose: 'USER',
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    } as AuthContext;
    await expect(
      customersService.getCustomerNotificationPreferences(
        otherActor,
        fixture.customerId,
      ),
    ).rejects.toThrow('Customer not found in staff tenant');
  });

  it('rejects a stale consent pointer before capture or persistence', async () => {
    const fixture = await createFixture('stale-pointer');
    const grantedEventId = await grantWhatsApp(fixture);
    const captureCalls = withdrawalCapture.calls.length;

    await expect(
      customersService.withdrawWhatsAppConsent(
        fixture.actor,
        fixture.customerId,
        randomUUID(),
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(withdrawalCapture.calls).toHaveLength(captureCalls);
    const current = await customersService.getCustomerNotificationPreferences(
      fixture.actor,
      fixture.customerId,
    );
    expect(current).toMatchObject({
      preference: { channel: 'WHATSAPP' },
      whatsappConsent: {
        status: 'ACTIVE',
        currentEventId: grantedEventId,
      },
    });
    const withdrawals = await prisma.$queryRaw<Array<{ count: number }>>`
      SELECT COUNT(*)::int AS "count" FROM "WhatsAppConsentEvent"
      WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}
        AND "action" = 'WITHDRAW'::"ConsentEventAction"
    `;
    expect(withdrawals[0]?.count).toBe(0);
  });

  it('makes withdrawal win against a reserved but not-yet-submitted P3-B route', async () => {
    const fixture = await createFixture('withdrawal-first');
    const grantedEventId = await grantWhatsApp(fixture);
    const { identity, routeId, reservation } =
      await createReservedWhatsAppSubmission(fixture);

    const result = await customersService.withdrawWhatsAppConsent(
      fixture.actor,
      fixture.customerId,
      grantedEventId,
    );
    expect(result).toMatchObject({
      status: 'APPLIED',
      consentStatus: 'WITHDRAWN',
      preferenceChannel: 'WHATSAPP',
      reconciliationRequiredCount: 0,
    });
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
    const routes = await prisma.$queryRaw<
      Array<{ submissionState: string; reconciliationRequired: boolean }>
    >`
      SELECT "submissionState", "reconciliationRequired"
      FROM "NotificationRoutingDecision" WHERE "id" = ${routeId}
    `;
    expect(routes[0]).toMatchObject({
      submissionState: 'NEVER_SUBMITTED',
      reconciliationRequired: false,
    });
    await expectNoFallbackOrMessages(fixture, true);
  });

  it('keeps an in-flight P3-B submission non-recallable and reports it for reconciliation', async () => {
    const fixture = await createFixture('submission-first');
    const grantedEventId = await grantWhatsApp(fixture);
    const { identity, routeId, reservation } =
      await createReservedWhatsAppSubmission(fixture);
    const started = await submissions.beginSubmission(
      identity,
      reservation.ownerId,
      reservation.token,
      reservation.fence,
    );
    expect(started).toMatchObject({ status: 'SUBMISSION_STARTED' });

    const result = await customersService.withdrawWhatsAppConsent(
      fixture.actor,
      fixture.customerId,
      grantedEventId,
    );
    expect(result.reconciliationRequiredCount).toBe(1);
    const routes = await prisma.$queryRaw<
      Array<{ submissionState: string; reconciliationRequired: boolean }>
    >`
      SELECT "submissionState", "reconciliationRequired"
      FROM "NotificationRoutingDecision" WHERE "id" = ${routeId}
    `;
    expect(routes[0]).toMatchObject({
      submissionState: 'IN_FLIGHT',
      reconciliationRequired: false,
    });
    const preferences =
      await customersService.getCustomerNotificationPreferences(
        fixture.actor,
        fixture.customerId,
      );
    expect(preferences).toMatchObject({
      preference: { channel: 'WHATSAPP' },
      whatsappConsent: { status: 'WITHDRAWN' },
    });
    await expectNoFallbackOrMessages(fixture, true);
  });

  it('counts an ambiguous P3-B outcome and preserves its reconciliation flag', async () => {
    const fixture = await createFixture('ambiguous-submission');
    const grantedEventId = await grantWhatsApp(fixture);
    const { identity, routeId, reservation } =
      await createReservedWhatsAppSubmission(fixture);
    expect(
      await submissions.beginSubmission(
        identity,
        reservation.ownerId,
        reservation.token,
        reservation.fence,
      ),
    ).toMatchObject({ status: 'SUBMISSION_STARTED' });
    expect(
      await submissions.recordOutcome(
        identity,
        reservation.ownerId,
        reservation.token,
        reservation.fence,
        {
          kind: 'outcome-unknown',
          safeFailureCategory: 'provider-outcome-unknown',
        },
      ),
    ).toMatchObject({
      status: 'RECORDED',
      submissionState: 'OUTCOME_UNKNOWN',
      reconciliationRequired: true,
    });

    const result = await customersService.withdrawWhatsAppConsent(
      fixture.actor,
      fixture.customerId,
      grantedEventId,
    );
    expect(result.reconciliationRequiredCount).toBe(1);
    const routes = await prisma.$queryRaw<
      Array<{ submissionState: string; reconciliationRequired: boolean }>
    >`
      SELECT "submissionState", "reconciliationRequired"
      FROM "NotificationRoutingDecision" WHERE "id" = ${routeId}
    `;
    expect(routes[0]).toMatchObject({
      submissionState: 'OUTCOME_UNKNOWN',
      reconciliationRequired: true,
    });
    await expectNoFallbackOrMessages(fixture, true, 1);
  });

  it('serializes simultaneous P4-C withdrawals into one append-only withdrawal event', async () => {
    const fixture = await createFixture('concurrent-withdrawal');
    const grantedEventId = await grantWhatsApp(fixture);
    const results = await Promise.all([
      customersService.withdrawWhatsAppConsent(
        fixture.actor,
        fixture.customerId,
        grantedEventId,
      ),
      customersService.withdrawWhatsAppConsent(
        fixture.actor,
        fixture.customerId,
        grantedEventId,
      ),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([
      'ALREADY_APPLIED',
      'APPLIED',
    ]);
    const withdrawals = await prisma.$queryRaw<Array<{ count: number }>>`
      SELECT COUNT(*)::int AS "count" FROM "WhatsAppConsentEvent"
      WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}
        AND "action" = 'WITHDRAW'::"ConsentEventAction"
    `;
    expect(withdrawals[0]?.count).toBe(1);
    expect(
      await customersService.getCustomerNotificationPreferences(
        fixture.actor,
        fixture.customerId,
      ),
    ).toMatchObject({
      preference: { channel: 'WHATSAPP' },
      whatsappConsent: { status: 'WITHDRAWN', authorized: false },
    });
    await expectNoFallbackOrMessages(fixture);
  });

  it('rolls back when captured evidence is not verified', async () => {
    const fixture = await createFixture('unverified-capture');
    const grantedEventId = await grantWhatsApp(fixture);
    const unverifiedCapture: CustomerWhatsAppWithdrawalEvidenceCapture = {
      isReady: () => true,
      capture: () => Promise.resolve(randomUUID()),
    };
    const serviceWithUnverifiedCapture = new CustomersService(
      prisma,
      {} as never,
      undefined,
      preferenceService,
      undefined,
      undefined,
      unverifiedCapture,
    );

    await expect(
      serviceWithUnverifiedCapture.withdrawWhatsAppConsent(
        fixture.actor,
        fixture.customerId,
        grantedEventId,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    const current = await customersService.getCustomerNotificationPreferences(
      fixture.actor,
      fixture.customerId,
    );
    expect(current).toMatchObject({
      preference: { channel: 'WHATSAPP' },
      whatsappConsent: {
        status: 'ACTIVE',
        currentEventId: grantedEventId,
      },
    });
    const withdrawals = await prisma.$queryRaw<Array<{ count: number }>>`
      SELECT COUNT(*)::int AS "count" FROM "WhatsAppConsentEvent"
      WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}
        AND "action" = 'WITHDRAW'::"ConsentEventAction"
    `;
    expect(withdrawals[0]?.count).toBe(0);
    await expectNoFallbackOrMessages(fixture);
  });
});
