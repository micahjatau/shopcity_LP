import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../src/database/prisma.service';
import type { AuthContext } from '../src/common/auth/session.types';
import { CustomerNotificationPreferenceService } from '../src/common/notifications/customer-notification-preference.service';
import {
  NotificationSubmissionService,
  type NotificationIntentIdentity,
  type PersistedNotificationChannel,
} from '../src/common/notifications/notification-submission.service';
import {
  notificationIdentity,
  type RoutingDecision,
} from '../src/common/notifications/notification-routing.policy';
import { getWhatsAppTemplateContentHash } from '../src/jobs/whatsapp.templates';

const p9DatabaseUrl = process.env.SHOPCITY_P9_P3B_DATABASE_URL;
const databaseUrl = p9DatabaseUrl ?? process.env.SHOPCITY_P3B_DATABASE_URL;
const describeP3b = databaseUrl ? describe : describe.skip;
const expectedHost = '172.31.252.2';
const expectedDatabase = 'shopcity_p3b';
const expectedP9Host = '172.28.254.2';
const expectedP9Database = 'shopcity_p9_integrated';
const expectedP9User = 'p9p6b';

const notificationType = 'earn-confirmed' as const;
const notificationTypeSql = Prisma.sql`'earn-confirmed'::"NotificationType"`;
const notificationTypesSql = Prisma.sql`ARRAY[
  'earn-confirmed'::"NotificationType",
  'redemption-confirmed'::"NotificationType",
  'transaction-reversed'::"NotificationType",
  'balance-adjusted'::"NotificationType",
  'card-replaced'::"NotificationType",
  'credit-expiry-reminder-v1'::"NotificationType"
]`;
type Fixture = {
  identity: NotificationIntentIdentity;
  channel: PersistedNotificationChannel;
  routeId: string;
  tenantId: string;
  customerId: string;
  phoneE164: string;
  preferenceId: string;
  preferenceEventId: string;
  consentStateId: string | null;
  consentEventId: string | null;
  integrationId: string | null;
  templateBindingId: string | null;
};

let prisma: PrismaService;
let service: NotificationSubmissionService;
let previousDatabaseUrl: string | undefined;
let previousTemplateStatusMaxAge: string | undefined;

function beginSubmissionForFixture(
  caller: NotificationSubmissionService,
  fixture: Fixture,
  ownerId: string,
  token: string,
  fence: number,
) {
  return caller.beginSubmission(fixture.identity, ownerId, token, fence);
}

function syntheticStaffContext(tenantId: string): AuthContext {
  const staffId = randomUUID();
  return {
    user: {
      id: staffId,
      tenantId,
      status: 'ACTIVE',
      role: 'ADMIN',
      tenant: { id: tenantId, status: 'ACTIVE' },
    },
    session: {
      userId: staffId,
      status: 'ACTIVE',
      expiresAt: new Date(Date.now() + 60_000),
    },
  } as unknown as AuthContext;
}

describeP3b('NotificationSubmissionService (task-owned PostgreSQL)', () => {
  beforeAll(async () => {
    if (!databaseUrl) throw new Error('P3-B database URL is required');
    const parsed = new URL(databaseUrl);
    const isLegacyP3bTarget =
      p9DatabaseUrl === undefined &&
      parsed.hostname === expectedHost &&
      parsed.port === '5432' &&
      parsed.pathname === `/${expectedDatabase}`;
    const queryParameters = [...parsed.searchParams.keys()];
    const isAuthorizedP9Target =
      p9DatabaseUrl === databaseUrl &&
      parsed.protocol === 'postgresql:' &&
      parsed.hostname === expectedP9Host &&
      parsed.port === '5432' &&
      parsed.pathname === `/${expectedP9Database}` &&
      parsed.username === expectedP9User &&
      parsed.password.length > 0 &&
      (queryParameters.length === 1 ||
        (queryParameters.length === 2 &&
          queryParameters.includes('schema') &&
          queryParameters.includes('connection_limit') &&
          parsed.searchParams.get('connection_limit') === '10')) &&
      parsed.searchParams.get('schema') === 'public';
    if (!isLegacyP3bTarget && !isAuthorizedP9Target) {
      throw new Error(
        'P3-B integration tests require the exact task-owned database',
      );
    }

    previousDatabaseUrl = process.env.DATABASE_URL;
    previousTemplateStatusMaxAge =
      process.env.WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS;
    process.env.DATABASE_URL = databaseUrl;
    process.env.WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS = '3600000';
    prisma = new PrismaService();
    service = new NotificationSubmissionService(prisma);
    await prisma.$connect();
    const target = await prisma.$queryRaw<
      Array<{
        database: string;
        address: string | null;
        user: string;
        isStandby: boolean;
      }>
    >`SELECT current_database() AS "database",
        host(inet_server_addr()) AS "address",
        current_user AS "user",
        pg_is_in_recovery() AS "isStandby"`;
    const identityMatches = isAuthorizedP9Target
      ? target[0]?.database === expectedP9Database &&
        target[0]?.address === expectedP9Host &&
        target[0]?.user === expectedP9User &&
        target[0]?.isStandby === false
      : target[0]?.database === expectedDatabase &&
        target[0]?.address === expectedHost;
    if (!identityMatches) {
      await prisma.$disconnect();
      throw new Error(
        'Connected PostgreSQL identity did not match the P3-B disposable target',
      );
    }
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

  it('lets exactly one concurrent owner reserve the stable intent', async () => {
    const fixture = await createFixture('WHATSAPP');
    const owners = [randomUUID(), randomUUID()];
    const results = await Promise.all(
      owners.map((ownerId) =>
        service.reserve(fixture.identity, 'WHATSAPP', ownerId, 30_000),
      ),
    );
    expect(
      results.filter((result) => result.status === 'RESERVED'),
    ).toHaveLength(1);
    expect(results.filter((result) => result.status === 'DENIED')).toHaveLength(
      1,
    );
    expect(results.find((result) => result.status === 'DENIED')).toMatchObject({
      reason: 'ALREADY_RESERVED',
    });

    const state = await routeState(fixture.routeId);
    expect(state.reservationState).toBe('ACTIVE');
    expect(state.reservationFence).toBe(1);
    expect(state.reservationTokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(owners).toContain(state.reservationOwnerId);
  });

  it('atomically authorizes one current WhatsApp submission and binds the recipient and template', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await service.reserve(
      fixture.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    expect(lease.status).toBe('RESERVED');
    if (lease.status !== 'RESERVED') return;

    const started = await beginSubmissionForFixture(
      service,
      fixture,
      lease.ownerId,
      lease.token,
      lease.fence,
    );
    expect(started).toMatchObject({
      status: 'SUBMISSION_STARTED',
      channel: 'WHATSAPP',
      integrationId: fixture.integrationId,
      phoneNumberId: `phone-${fixture.integrationId}`,
      templateBindingId: fixture.templateBindingId,
    });
    expect(started.recipientPhoneE164).toMatch(/^\+[1-9][0-9]{1,14}$/);
    const message = await prisma.whatsAppMessage.findFirstOrThrow({
      where: { tenantId: fixture.tenantId, routingDecisionId: fixture.routeId },
    });
    expect(message.submissionState).toBe('IN_FLIGHT');
    expect(message.reservationState).toBe('ACTIVE');
  });

  it('allows only one concurrent worker to cross the WhatsApp submission boundary', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await service.reserve(
      fixture.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    expect(lease.status).toBe('RESERVED');
    if (lease.status !== 'RESERVED') return;

    const results = await Promise.all([
      beginSubmissionForFixture(
        service,
        fixture,
        lease.ownerId,
        lease.token,
        lease.fence,
      ),
      beginSubmissionForFixture(
        service,
        fixture,
        lease.ownerId,
        lease.token,
        lease.fence,
      ),
    ]);
    expect(
      results.filter((result) => result.status === 'SUBMISSION_STARTED'),
    ).toHaveLength(1);
    expect(results.filter((result) => result.status === 'DENIED')).toHaveLength(
      1,
    );
    expect((await routeState(fixture.routeId)).submissionState).toBe(
      'IN_FLIGHT',
    );
  });

  it('denies integration disablement committed while authorization waits for the integration lock', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await service.reserve(
      fixture.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    expect(lease.status).toBe('RESERVED');
    if (lease.status !== 'RESERVED' || !fixture.integrationId) return;

    let beginPromise: ReturnType<typeof beginSubmissionForFixture> | undefined;
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`
        SELECT "id" FROM "WhatsAppTenantIntegration"
        WHERE "tenantId" = ${fixture.tenantId} AND "id" = ${fixture.integrationId}
        FOR UPDATE
      `);
      beginPromise = beginSubmissionForFixture(
        service,
        fixture,
        lease.ownerId,
        lease.token,
        lease.fence,
      );
      await waitForBlockedQuery('WhatsAppTenantIntegration');
      await tx.$executeRaw(Prisma.sql`
        UPDATE "WhatsAppTenantIntegration" SET "enabled" = FALSE
        WHERE "tenantId" = ${fixture.tenantId} AND "id" = ${fixture.integrationId}
      `);
    });
    expect(await beginPromise).toEqual({
      status: 'DENIED',
      reason: 'WHATSAPP_INTEGRATION_NOT_READY',
    });
    const route = await routeState(fixture.routeId);
    expect(route.submissionState).toBe('NEVER_SUBMITTED');
    expect(route.reservationState).toBe('NONE');
    expect(route.reservationOwnerId).toBeNull();
    expect(route.reservationTokenHash).toBeNull();
    expect(route.reservationFence).toBe(lease.fence);
  });

  it('uses the committed integration phone-number mapping after waiting for its lock', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await service.reserve(
      fixture.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    expect(lease.status).toBe('RESERVED');
    if (lease.status !== 'RESERVED' || !fixture.integrationId) return;

    const newPhoneNumberId = `p6a-phone-${randomUUID()}`;
    let beginPromise: ReturnType<typeof beginSubmissionForFixture> | undefined;
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`
        SELECT "id" FROM "WhatsAppTenantIntegration"
        WHERE "tenantId" = ${fixture.tenantId} AND "id" = ${fixture.integrationId}
        FOR UPDATE
      `);
      beginPromise = beginSubmissionForFixture(
        service,
        fixture,
        lease.ownerId,
        lease.token,
        lease.fence,
      );
      await waitForBlockedQuery('WhatsAppTenantIntegration');
      await tx.$executeRaw(Prisma.sql`
        UPDATE "WhatsAppTenantIntegration" SET "phoneNumberId" = ${newPhoneNumberId}
        WHERE "tenantId" = ${fixture.tenantId} AND "id" = ${fixture.integrationId}
      `);
    });
    expect(await beginPromise).toMatchObject({
      status: 'SUBMISSION_STARTED',
      phoneNumberId: newPhoneNumberId,
    });
    expect((await routeState(fixture.routeId)).submissionState).toBe(
      'IN_FLIGHT',
    );
  });

  it('locks integration, control, template, then message in the documented order', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await service.reserve(
      fixture.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    expect(lease.status).toBe('RESERVED');
    if (
      lease.status !== 'RESERVED' ||
      !fixture.integrationId ||
      !fixture.templateBindingId
    ) {
      return;
    }

    const blockers: Array<{
      release: () => void;
      transaction: Promise<unknown>;
    }> = [];
    const holdRow = async (query: Prisma.Sql): Promise<void> => {
      let signalAcquired!: () => void;
      let release!: () => void;
      const acquired = new Promise<void>((resolve) => {
        signalAcquired = resolve;
      });
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      const transaction = prisma.$transaction(async (tx) => {
        await tx.$queryRaw(query);
        signalAcquired();
        await released;
      });
      blockers.push({ release: () => release(), transaction });
      await acquired;
    };

    let beginPromise: ReturnType<typeof beginSubmissionForFixture> | undefined;
    try {
      await holdRow(Prisma.sql`
        SELECT "id" FROM "WhatsAppDispatchControl"
        WHERE "tenantId" = ${fixture.tenantId}
          AND "integrationId" = ${fixture.integrationId}
        FOR UPDATE
      `);
      await holdRow(Prisma.sql`
        SELECT "id" FROM "WhatsAppTemplateBinding"
        WHERE "tenantId" = ${fixture.tenantId}
          AND "id" = ${fixture.templateBindingId}
        FOR UPDATE
      `);
      await holdRow(Prisma.sql`
        SELECT "id" FROM "WhatsAppMessage"
        WHERE "tenantId" = ${fixture.tenantId}
          AND "routingDecisionId" = ${fixture.routeId}
        FOR UPDATE
      `);
      await holdRow(Prisma.sql`
        SELECT "id" FROM "WhatsAppTenantIntegration"
        WHERE "tenantId" = ${fixture.tenantId}
          AND "id" = ${fixture.integrationId}
        FOR UPDATE
      `);

      beginPromise = beginSubmissionForFixture(
        service,
        fixture,
        lease.ownerId,
        lease.token,
        lease.fence,
      );
      await waitForBlockedQuery('WhatsAppTenantIntegration');
      blockers[3]?.release();
      await blockers[3]?.transaction;
      await waitForBlockedQuery('WhatsAppDispatchControl');
      blockers[0]?.release();
      await blockers[0]?.transaction;
      await waitForBlockedQuery('WhatsAppTemplateBinding');
      blockers[1]?.release();
      await blockers[1]?.transaction;
      await waitForBlockedQuery('WhatsAppMessage');
      blockers[2]?.release();
      await blockers[2]?.transaction;
      expect(await beginPromise).toMatchObject({
        status: 'SUBMISSION_STARTED',
      });
    } finally {
      for (const blocker of blockers) blocker.release();
      await Promise.all(blockers.map((blocker) => blocker.transaction));
      if (beginPromise) await beginPromise.catch(() => undefined);
    }
    expect((await routeState(fixture.routeId)).submissionState).toBe(
      'IN_FLIGHT',
    );
  });

  it('denies tenant dispatch disablement committed while authorization waits for the control lock', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await service.reserve(
      fixture.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    expect(lease.status).toBe('RESERVED');
    if (lease.status !== 'RESERVED' || !fixture.integrationId) return;

    let beginPromise: ReturnType<typeof beginSubmissionForFixture> | undefined;
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`
        SELECT "id" FROM "WhatsAppDispatchControl"
        WHERE "tenantId" = ${fixture.tenantId}
          AND "integrationId" = ${fixture.integrationId}
        FOR UPDATE
      `);
      beginPromise = beginSubmissionForFixture(
        service,
        fixture,
        lease.ownerId,
        lease.token,
        lease.fence,
      );
      await waitForBlockedQuery('WhatsAppDispatchControl');
      await tx.$executeRaw(Prisma.sql`
        UPDATE "WhatsAppDispatchControl" SET "enabled" = FALSE, "changedAt" = now()
        WHERE "tenantId" = ${fixture.tenantId}
          AND "integrationId" = ${fixture.integrationId}
      `);
    });
    expect(await beginPromise).toEqual({
      status: 'DENIED',
      reason: 'WHATSAPP_DISPATCH_DISABLED',
    });
    const route = await routeState(fixture.routeId);
    expect(route.submissionState).toBe('NEVER_SUBMITTED');
    expect(route.reservationState).toBe('NONE');
    expect(route.reservationOwnerId).toBeNull();
    expect(route.reservationTokenHash).toBeNull();
    expect(route.reservationFence).toBe(lease.fence);
  });

  it('denies template disablement committed while authorization waits for the exact template lock', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await service.reserve(
      fixture.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    expect(lease.status).toBe('RESERVED');
    if (lease.status !== 'RESERVED' || !fixture.templateBindingId) return;

    let beginPromise: ReturnType<typeof beginSubmissionForFixture> | undefined;
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`
        SELECT "id" FROM "WhatsAppTemplateBinding"
        WHERE "tenantId" = ${fixture.tenantId}
          AND "id" = ${fixture.templateBindingId}
        FOR UPDATE
      `);
      beginPromise = beginSubmissionForFixture(
        service,
        fixture,
        lease.ownerId,
        lease.token,
        lease.fence,
      );
      await waitForBlockedQuery('WhatsAppTemplateBinding');
      await tx.$executeRaw(Prisma.sql`
        UPDATE "WhatsAppTemplateBinding" SET "enabled" = FALSE
        WHERE "tenantId" = ${fixture.tenantId}
          AND "id" = ${fixture.templateBindingId}
      `);
    });
    expect(await beginPromise).toEqual({
      status: 'DENIED',
      reason: 'WHATSAPP_TEMPLATE_NOT_READY',
    });
    expect((await routeState(fixture.routeId)).submissionState).toBe(
      'NEVER_SUBMITTED',
    );
  });

  it('fails closed when the server template-status age is missing or invalid', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await service.reserve(
      fixture.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    expect(lease.status).toBe('RESERVED');
    if (lease.status !== 'RESERVED') return;

    const configuredAge = process.env.WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS;
    process.env.WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS = 'not-a-number';
    try {
      expect(
        await beginSubmissionForFixture(
          service,
          fixture,
          lease.ownerId,
          lease.token,
          lease.fence,
        ),
      ).toEqual({ status: 'DENIED', reason: 'WHATSAPP_TEMPLATE_NOT_READY' });
    } finally {
      if (configuredAge === undefined) {
        delete process.env.WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS;
      } else {
        process.env.WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS = configuredAge;
      }
    }
    expect((await routeState(fixture.routeId)).submissionState).toBe(
      'NEVER_SUBMITTED',
    );
  });

  it('rejects a database template whose approved hash differs from the trusted P5 registry', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await service.reserve(
      fixture.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    expect(lease.status).toBe('RESERVED');
    if (lease.status !== 'RESERVED' || !fixture.templateBindingId) {
      return;
    }
    await prisma.$executeRaw(Prisma.sql`
      UPDATE "WhatsAppTemplateBinding" SET "approvedContentHash" = ${'0'.repeat(64)}
      WHERE "tenantId" = ${fixture.tenantId}
        AND "id" = ${fixture.templateBindingId}
    `);
    expect(
      await beginSubmissionForFixture(
        service,
        fixture,
        lease.ownerId,
        lease.token,
        lease.fence,
      ),
    ).toEqual({ status: 'DENIED', reason: 'WHATSAPP_TEMPLATE_NOT_READY' });
    expect((await routeState(fixture.routeId)).submissionState).toBe(
      'NEVER_SUBMITTED',
    );
  });

  it('rejects a template status observation that aged beyond the server freshness limit', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await service.reserve(
      fixture.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    expect(lease.status).toBe('RESERVED');
    if (lease.status !== 'RESERVED' || !fixture.templateBindingId) return;

    const configuredAge = process.env.WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS;
    process.env.WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS = '1000';
    try {
      await prisma.$executeRaw(Prisma.sql`
        UPDATE "WhatsAppTemplateBinding" SET "statusVerifiedAt" = ${new Date(Date.now() - 10_000)}
        WHERE "tenantId" = ${fixture.tenantId}
          AND "id" = ${fixture.templateBindingId}
      `);
      expect(
        await beginSubmissionForFixture(
          service,
          fixture,
          lease.ownerId,
          lease.token,
          lease.fence,
        ),
      ).toEqual({ status: 'DENIED', reason: 'WHATSAPP_TEMPLATE_NOT_READY' });
    } finally {
      if (configuredAge === undefined) {
        delete process.env.WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS;
      } else {
        process.env.WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS = configuredAge;
      }
    }
    expect((await routeState(fixture.routeId)).submissionState).toBe(
      'NEVER_SUBMITTED',
    );
  });

  it('rolls back route and message transitions when append-only event persistence fails', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await service.reserve(
      fixture.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    expect(lease.status).toBe('RESERVED');
    if (lease.status !== 'RESERVED') return;

    await prisma.$executeRaw(Prisma.sql`
      INSERT INTO "NotificationSubmissionStateEvent" (
        "id", "tenantId", "customerId", "notificationType", "routingDecisionId",
        "transitionVersion", "channel", "transition", "fromSubmissionState",
        "toSubmissionState", "fromReservationState", "toReservationState",
        "intentDisposition", "reservationFence", "reservationOwnerId",
        "preferenceEvidenceId", "consentEvidenceId"
      ) VALUES (
        ${randomUUID()}, ${fixture.tenantId}, ${fixture.customerId},
        ${fixture.identity.notificationType}::"NotificationType", ${fixture.routeId},
        2, 'WHATSAPP'::"NotificationChannel", 'SUBMISSION_STARTED'::"NotificationSubmissionTransition",
        'NEVER_SUBMITTED'::"NotificationSubmissionState",
        'IN_FLIGHT'::"NotificationSubmissionState", 'ACTIVE'::"ReservationState",
        'ACTIVE'::"ReservationState", 'OPEN'::"NotificationIntentDisposition",
        ${lease.fence}, ${lease.ownerId}, ${fixture.preferenceEventId}, ${fixture.consentEventId}
      )
    `);

    await expect(
      beginSubmissionForFixture(
        service,
        fixture,
        lease.ownerId,
        lease.token,
        lease.fence,
      ),
    ).rejects.toThrow();
    expect(await routeState(fixture.routeId)).toMatchObject({
      submissionState: 'NEVER_SUBMITTED',
      reservationState: 'ACTIVE',
      transitionVersion: 1,
    });
    const message = await prisma.whatsAppMessage.findFirstOrThrow({
      where: { tenantId: fixture.tenantId, routingDecisionId: fixture.routeId },
    });
    expect(message.submissionState).toBe('NEVER_SUBMITTED');
  });

  it('retries PostgreSQL deadlock/serialization codes before any work escapes the transaction', async () => {
    const transaction = jest
      .fn()
      .mockRejectedValueOnce({ code: '40P01' })
      .mockImplementationOnce((work: (tx: object) => Promise<string>) =>
        work({}),
      );
    const fakePrisma = {
      $transaction: transaction,
    } as unknown as PrismaService;
    const retryService = new NotificationSubmissionService(fakePrisma);
    const serializable = (
      retryService as unknown as {
        serializable: <T>(work: (tx: object) => Promise<T>) => Promise<T>;
      }
    ).serializable.bind(retryService);

    await expect(serializable(() => Promise.resolve('retried'))).resolves.toBe(
      'retried',
    );
    expect(transaction).toHaveBeenCalledTimes(2);
  });

  it('rejects a cross-tenant integration substitution at the persisted message boundary', async () => {
    const first = await createFixture('WHATSAPP');
    const second = await createFixture('WHATSAPP');
    const firstLease = await service.reserve(
      first.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    const secondLease = await service.reserve(
      second.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    expect(firstLease.status).toBe('RESERVED');
    expect(secondLease.status).toBe('RESERVED');
    if (firstLease.status !== 'RESERVED' || secondLease.status !== 'RESERVED') {
      return;
    }
    expect(
      await beginSubmissionForFixture(
        service,
        second,
        firstLease.ownerId,
        firstLease.token,
        firstLease.fence,
      ),
    ).toEqual({ status: 'DENIED', reason: 'INVALID_RESERVATION' });
    expect(first.integrationId).toBeTruthy();
    expect(second.integrationId).toBeTruthy();
    await expect(
      prisma.$executeRaw(Prisma.sql`
        UPDATE "WhatsAppMessage" SET "integrationId" = ${second.integrationId}
        WHERE "tenantId" = ${first.tenantId}
          AND "routingDecisionId" = ${first.routeId}
      `),
    ).rejects.toThrow();
    const message = await prisma.whatsAppMessage.findFirstOrThrow({
      where: { tenantId: first.tenantId, routingDecisionId: first.routeId },
    });
    expect(message.integrationId).toBe(first.integrationId);
    expect((await routeState(first.routeId)).submissionState).toBe(
      'NEVER_SUBMITTED',
    );
    expect((await routeState(second.routeId)).submissionState).toBe(
      'NEVER_SUBMITTED',
    );
  });

  it('keeps a reservation exclusive across service/client instances', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await service.reserve(
      fixture.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    expect(lease.status).toBe('RESERVED');
    if (lease.status !== 'RESERVED') return;

    const restartedPrisma = new PrismaService();
    await restartedPrisma.$connect();
    try {
      const restartedService = new NotificationSubmissionService(
        restartedPrisma,
      );
      expect(
        await restartedService.reserve(
          fixture.identity,
          'WHATSAPP',
          randomUUID(),
          30_000,
        ),
      ).toEqual({ status: 'DENIED', reason: 'ALREADY_RESERVED' });
      expect(
        await beginSubmissionForFixture(
          restartedService,
          fixture,
          lease.ownerId,
          lease.token,
          lease.fence,
        ),
      ).toMatchObject({ status: 'SUBMISSION_STARTED' });
    } finally {
      await restartedPrisma.$disconnect();
    }
  });

  it('arbitrates SMS and WhatsApp through the same existing identity', async () => {
    const fixture = await createFixture('WHATSAPP');
    const result = await service.reserve(
      fixture.identity,
      'SMS',
      randomUUID(),
      30_000,
    );
    expect(result).toEqual({ status: 'DENIED', reason: 'CHANNEL_MISMATCH' });
    expect((await routeState(fixture.routeId)).reservationState).toBe('NONE');
  });

  it('reassigns an expired pre-submission lease with a higher fence', async () => {
    const fixture = await createFixture('WHATSAPP');
    const first = await service.reserve(
      fixture.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    expect(first.status).toBe('RESERVED');
    if (first.status !== 'RESERVED') return;

    await prisma.$executeRaw(Prisma.sql`
      UPDATE "NotificationRoutingDecision"
      SET "reservationExpiresAt" = ((clock_timestamp() - interval '1 second') AT TIME ZONE 'UTC')::timestamp(3)
      WHERE "id" = ${fixture.routeId}
    `);
    const second = await service.reserve(
      fixture.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    expect(second.status).toBe('RESERVED');
    if (second.status !== 'RESERVED') return;
    expect(second.fence).toBe(first.fence + 1);
    expect(
      await beginSubmissionForFixture(
        service,
        fixture,
        first.ownerId,
        first.token,
        first.fence,
      ),
    ).toEqual({ status: 'DENIED', reason: 'INVALID_RESERVATION' });
  });

  it('rejects a late non-submission result after an in-flight lease expires', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await reserveAndBegin(fixture);
    await prisma.$executeRaw(Prisma.sql`
      UPDATE "NotificationRoutingDecision"
      SET "reservationExpiresAt" = ((clock_timestamp() - interval '1 second') AT TIME ZONE 'UTC')::timestamp(3)
      WHERE "id" = ${fixture.routeId}
    `);

    expect(
      await service.recordOutcome(
        fixture.identity,
        lease.ownerId,
        lease.token,
        lease.fence,
        {
          kind: 'confirmed-non-submission',
          proof: 'DOCUMENTED_PROVIDER_REJECTION',
          proofReference: randomUUID(),
          safeFailureCategory: 'provider.rejected',
        },
      ),
    ).toEqual({ status: 'DENIED', reason: 'RECONCILIATION_REQUIRED' });
    expect(await routeState(fixture.routeId)).toMatchObject({
      submissionState: 'OUTCOME_UNKNOWN',
      reservationState: 'UNKNOWN',
      reconciliationRequired: true,
    });
  });

  it('requires reconciliation when a lease expires after IN_FLIGHT', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await reserveAndBegin(fixture);
    await prisma.$executeRaw(Prisma.sql`
      UPDATE "NotificationRoutingDecision"
      SET "reservationExpiresAt" = ((clock_timestamp() - interval '1 second') AT TIME ZONE 'UTC')::timestamp(3)
      WHERE "id" = ${fixture.routeId}
    `);

    expect(
      await service.reserve(fixture.identity, 'WHATSAPP', randomUUID(), 30_000),
    ).toEqual({ status: 'DENIED', reason: 'RECONCILIATION_REQUIRED' });
    expect(await routeState(fixture.routeId)).toMatchObject({
      submissionState: 'OUTCOME_UNKNOWN',
      reservationState: 'UNKNOWN',
      reconciliationRequired: true,
    });
    expect(
      await service.recordOutcome(
        fixture.identity,
        lease.ownerId,
        lease.token,
        lease.fence,
        {
          kind: 'provider-accepted',
          providerMessageId: 'wamid.p3b-test-accepted',
        },
      ),
    ).toEqual({ status: 'DENIED', reason: 'INVALID_RESERVATION' });
  });

  it('blocks submission after current WhatsApp consent is withdrawn', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await service.reserve(
      fixture.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    expect(lease.status).toBe('RESERVED');
    if (lease.status !== 'RESERVED') return;
    await withdrawConsent(fixture);

    expect(
      await beginSubmissionForFixture(
        service,
        fixture,
        lease.ownerId,
        lease.token,
        lease.fence,
      ),
    ).toEqual({ status: 'DENIED', reason: 'CONSENT_NOT_CURRENT' });
    expect((await routeState(fixture.routeId)).submissionState).toBe(
      'NEVER_SUBMITTED',
    );
  });

  it('serializes a consent withdrawal that locks before submission authorization', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await service.reserve(
      fixture.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    expect(lease.status).toBe('RESERVED');
    if (lease.status !== 'RESERVED') return;

    let beginPromise:
      ReturnType<NotificationSubmissionService['beginSubmission']> | undefined;
    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw(Prisma.sql`
          SELECT "id" FROM "Customer"
          WHERE "tenantId" = ${fixture.tenantId}
            AND "id" = ${fixture.customerId}
          FOR UPDATE
        `);
        beginPromise = beginSubmissionForFixture(
          service,
          fixture,
          lease.ownerId,
          lease.token,
          lease.fence,
        );
        await waitForBlockedQuery('Customer');
        const eventId = randomUUID();
        await insertConsentEventWithClient(
          tx,
          fixture.tenantId,
          fixture.customerId,
          eventId,
          'WITHDRAW',
          false,
        );
        await tx.$executeRaw(Prisma.sql`
          UPDATE "WhatsAppConsentState"
          SET "status" = 'WITHDRAWN'::"ConsentStateStatus",
              "authorized" = false,
              "currentEventId" = ${eventId},
              "capturedAt" = now()
          WHERE "id" = ${fixture.consentStateId}
        `);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    expect(beginPromise).toBeDefined();
    expect(await beginPromise).toEqual({
      status: 'DENIED',
      reason: 'CONSENT_NOT_CURRENT',
    });
    expect((await routeState(fixture.routeId)).submissionState).toBe(
      'NEVER_SUBMITTED',
    );
  });

  it('serializes a preference change that locks before submission authorization', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await service.reserve(
      fixture.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    expect(lease.status).toBe('RESERVED');
    if (lease.status !== 'RESERVED') return;

    let beginPromise:
      ReturnType<NotificationSubmissionService['beginSubmission']> | undefined;
    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw(Prisma.sql`
          SELECT "id" FROM "Customer"
          WHERE "tenantId" = ${fixture.tenantId}
            AND "id" = ${fixture.customerId}
          FOR UPDATE
        `);
        beginPromise = beginSubmissionForFixture(
          service,
          fixture,
          lease.ownerId,
          lease.token,
          lease.fence,
        );
        await waitForBlockedQuery('Customer');
        const eventId = randomUUID();
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "CustomerNotificationPreferenceEvent" (
            "id", "tenantId", "customerId", "preferenceId", "channel",
            "source", "changedAt", "version"
          ) VALUES (
            ${eventId}, ${fixture.tenantId}, ${fixture.customerId}, ${fixture.preferenceId},
            'SMS'::"NotificationChannel", 'p3b-integration-test', now(), 2
          )
        `);
        await tx.$executeRaw(Prisma.sql`
          UPDATE "CustomerNotificationPreference"
          SET "channel" = 'SMS'::"NotificationChannel",
              "source" = 'p3b-integration-test',
              "changedAt" = now(),
              "version" = 2,
              "currentEventId" = ${eventId}
          WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}
        `);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    expect(beginPromise).toBeDefined();
    expect(await beginPromise).toEqual({
      status: 'DENIED',
      reason: 'STALE_PREFERENCE_EVIDENCE',
    });
    expect((await routeState(fixture.routeId)).submissionState).toBe(
      'NEVER_SUBMITTED',
    );
  });

  it('serializes a recipient-number change before WhatsApp authorization', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await service.reserve(
      fixture.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    expect(lease.status).toBe('RESERVED');
    if (lease.status !== 'RESERVED') return;

    const preferenceService = new CustomerNotificationPreferenceService(
      prisma,
      {
        verify: () => Promise.resolve(null),
      },
    );
    let beginPromise:
      ReturnType<NotificationSubmissionService['beginSubmission']> | undefined;
    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw(Prisma.sql`
          SELECT "id" FROM "Customer"
          WHERE "tenantId" = ${fixture.tenantId}
            AND "id" = ${fixture.customerId}
          FOR UPDATE
        `);
        beginPromise = beginSubmissionForFixture(
          service,
          fixture,
          lease.ownerId,
          lease.token,
          lease.fence,
        );
        await waitForBlockedQuery('Customer');
        const changedPhone = `+234${String(Date.now()).slice(-10)}9`;
        await tx.$executeRaw(Prisma.sql`
          UPDATE "Customer" SET "phoneE164" = ${changedPhone}, "updatedAt" = now()
          WHERE "tenantId" = ${fixture.tenantId} AND "id" = ${fixture.customerId}
        `);
        await preferenceService.invalidateRecipientBindingInTransaction(
          tx,
          syntheticStaffContext(fixture.tenantId),
          fixture.customerId,
        );
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    expect(beginPromise).toBeDefined();
    expect(await beginPromise).toMatchObject({ status: 'DENIED' });
    expect((await routeState(fixture.routeId)).submissionState).toBe(
      'NEVER_SUBMITTED',
    );
    const customer = await prisma.customer.findUniqueOrThrow({
      where: { id: fixture.customerId },
      select: { phoneE164: true },
    });
    expect(customer.phoneE164).not.toBe(fixture.phoneE164);
  });

  it('does not silently reroute after the submission boundary wins a consent race', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await reserveAndBegin(fixture);
    await withdrawConsent(fixture);

    expect((await routeState(fixture.routeId)).submissionState).toBe(
      'IN_FLIGHT',
    );
    expect(
      await service.reserveSmsFallback(
        fixture.identity,
        fallbackDecision(fixture.identity),
        randomUUID(),
        30_000,
      ),
    ).toEqual({ status: 'DENIED', reason: 'RECONCILIATION_REQUIRED' });
    expect((await routeState(fixture.routeId)).reconciliationRequired).toBe(
      true,
    );
    expect(lease.fence).toBe(1);
  });

  it('blocks submission when the preference evidence changes after reservation', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await service.reserve(
      fixture.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    expect(lease.status).toBe('RESERVED');
    if (lease.status !== 'RESERVED') return;
    await changePreference(fixture, 'SMS');

    expect(
      await beginSubmissionForFixture(
        service,
        fixture,
        lease.ownerId,
        lease.token,
        lease.fence,
      ),
    ).toEqual({ status: 'DENIED', reason: 'STALE_PREFERENCE_EVIDENCE' });
    expect((await routeState(fixture.routeId)).submissionState).toBe(
      'NEVER_SUBMITTED',
    );
  });

  it('requires explicit current fallback authorization and proven non-submission', async () => {
    const fixture = await createFixture('WHATSAPP');
    const decision = fallbackDecision(fixture.identity);
    expect(
      await service.reserveSmsFallback(
        fixture.identity,
        decision,
        randomUUID(),
        30_000,
      ),
    ).toEqual({ status: 'DENIED', reason: 'FALLBACK_NOT_AUTHORIZED' });
    expect((await routeState(fixture.routeId)).channel).toBe('WHATSAPP');
  });

  it('releases an owned reservation only before the submission boundary', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await service.reserve(
      fixture.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    expect(lease.status).toBe('RESERVED');
    if (lease.status !== 'RESERVED') return;

    expect(
      await service.releaseBeforeSubmission(
        fixture.identity,
        lease.ownerId,
        lease.token,
        lease.fence,
        'local.pre_send',
      ),
    ).toMatchObject({ status: 'RELEASED' });
    expect(await routeState(fixture.routeId)).toMatchObject({
      submissionState: 'NEVER_SUBMITTED',
      reservationState: 'NONE',
      reservationOwnerId: null,
      reservationTokenHash: null,
    });
  });

  it('allows fallback after a typed WhatsApp non-submission proof', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await reserveAndBegin(fixture);
    expect(
      await service.recordOutcome(
        fixture.identity,
        lease.ownerId,
        lease.token,
        lease.fence,
        {
          kind: 'confirmed-non-submission',
          proof: 'DOCUMENTED_PROVIDER_REJECTION',
          proofReference: randomUUID(),
          safeFailureCategory: 'provider.rejected',
        },
      ),
    ).toMatchObject({ submissionState: 'CONFIRMED_NON_SUBMISSION' });
    await changePreference(fixture, 'SMS');
    await authorizeSmsFallback(fixture);

    expect(
      await service.reserveSmsFallback(
        fixture.identity,
        fallbackDecision(fixture.identity),
        randomUUID(),
        30_000,
      ),
    ).toMatchObject({ status: 'RESERVED', channel: 'SMS' });
  });

  it('records an authorized SMS fallback, submits once, and completes on provider acceptance', async () => {
    const fixture = await createFixture('WHATSAPP');
    await changePreference(fixture, 'SMS');
    await authorizeSmsFallback(fixture);
    const lease = await service.reserveSmsFallback(
      fixture.identity,
      fallbackDecision(fixture.identity),
      randomUUID(),
      30_000,
    );
    expect(lease.status).toBe('RESERVED');
    if (lease.status !== 'RESERVED') return;

    const started = await service.beginSubmission(
      fixture.identity,
      lease.ownerId,
      lease.token,
      lease.fence,
    );
    expect(started.status).toBe('SUBMISSION_STARTED');
    const accepted = await service.recordOutcome(
      fixture.identity,
      lease.ownerId,
      lease.token,
      lease.fence,
      { kind: 'provider-accepted', providerMessageId: 'SM.p3b-test-accepted' },
    );
    expect(accepted).toMatchObject({
      status: 'RECORDED',
      submissionState: 'PROVIDER_ACCEPTED',
      disposition: 'COMPLETED',
      reconciliationRequired: false,
    });
    expect(await routeState(fixture.routeId)).toMatchObject({
      channel: 'SMS',
      intentDisposition: 'COMPLETED',
      submissionState: 'PROVIDER_ACCEPTED',
      reservationState: 'NONE',
    });
    const revisions = await prisma.$queryRaw<
      Array<{ count: bigint }>
    >(Prisma.sql`
      SELECT COUNT(*) AS "count"
      FROM "NotificationRouteRevision"
      WHERE "tenantId" = ${fixture.tenantId} AND "decisionId" = ${fixture.routeId}
    `);
    expect(Number(revisions[0]?.count)).toBe(2);
  });

  it('rejects malformed non-submission evidence without changing IN_FLIGHT state', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await reserveAndBegin(fixture);
    expect(
      await service.recordOutcome(
        fixture.identity,
        lease.ownerId,
        lease.token,
        lease.fence,
        {
          kind: 'confirmed-non-submission',
          proof: 'DOCUMENTED_PROVIDER_REJECTION',
          proofReference: 'recipient-phone-must-not-be-an-evidence-id',
          safeFailureCategory: 'provider.rejected',
        },
      ),
    ).toEqual({ status: 'DENIED', reason: 'INVALID_OUTCOME' });
    expect((await routeState(fixture.routeId)).submissionState).toBe(
      'IN_FLIGHT',
    );
  });

  it('allows a new fenced attempt only after typed proof of non-submission', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await reserveAndBegin(fixture);
    const result = await service.recordOutcome(
      fixture.identity,
      lease.ownerId,
      lease.token,
      lease.fence,
      {
        kind: 'confirmed-non-submission',
        proof: 'LOCAL_PRE_SEND',
        proofReference: randomUUID(),
        safeFailureCategory: 'local.pre_send',
      },
    );
    expect(result).toMatchObject({
      status: 'RECORDED',
      submissionState: 'CONFIRMED_NON_SUBMISSION',
      disposition: 'OPEN',
      reconciliationRequired: false,
    });
    const retry = await service.reserve(
      fixture.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    expect(retry.status).toBe('RESERVED');
  });

  it('keeps ambiguous outcomes closed for reconciliation and makes history append-only', async () => {
    const fixture = await createFixture('WHATSAPP');
    const lease = await reserveAndBegin(fixture);
    const result = await service.recordOutcome(
      fixture.identity,
      lease.ownerId,
      lease.token,
      lease.fence,
      { kind: 'outcome-unknown', safeFailureCategory: 'provider.timeout' },
    );
    expect(result).toMatchObject({
      status: 'RECORDED',
      submissionState: 'OUTCOME_UNKNOWN',
      reconciliationRequired: true,
    });
    expect(
      await service.reserve(fixture.identity, 'WHATSAPP', randomUUID(), 30_000),
    ).toEqual({ status: 'DENIED', reason: 'RECONCILIATION_REQUIRED' });

    const events = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT "id" FROM "NotificationSubmissionStateEvent"
      WHERE "tenantId" = ${fixture.tenantId}
        AND "routingDecisionId" = ${fixture.routeId}
      ORDER BY "transitionVersion"
    `);
    const firstEvent = events[0];
    if (!firstEvent) {
      throw new Error(
        'Expected submission-state history for immutability assertion',
      );
    }
    await expect(
      prisma.$executeRaw(Prisma.sql`
        UPDATE "NotificationSubmissionStateEvent"
        SET "safeFailureCategory" = 'changed'
        WHERE "id" = ${firstEvent.id} AND "tenantId" = ${fixture.tenantId}
      `),
    ).rejects.toThrow();
  });

  it('suppresses only before the submission boundary and isolates tenant scope', async () => {
    const fixture = await createFixture('SMS');
    expect(
      await service.suppressBeforeSubmission(
        fixture.identity,
        'consent.withdrawn',
      ),
    ).toMatchObject({ status: 'SUPPRESSED' });
    expect(
      await service.reserve(fixture.identity, 'SMS', randomUUID(), 30_000),
    ).toEqual({ status: 'DENIED', reason: 'TERMINAL' });

    expect(
      await service.reserve(
        { ...fixture.identity, tenantId: randomUUID() },
        'SMS',
        randomUUID(),
        30_000,
      ),
    ).toEqual({ status: 'DENIED', reason: 'INTENT_NOT_FOUND' });
  });

  it('keeps duplicate business-event processing on the existing unique identity', async () => {
    const fixture = await createFixture('SMS');
    await expect(
      prisma.$executeRaw(Prisma.sql`
        INSERT INTO "NotificationRoutingDecision" (
          "id", "tenantId", "customerId", "notificationType", "occurrenceId",
          "channel", "decision", "action", "reason", "preferenceEvidenceId"
        ) VALUES (
          ${randomUUID()}, ${fixture.tenantId}, ${fixture.customerId},
          ${notificationTypeSql}, ${fixture.identity.occurrenceId},
          'WHATSAPP'::"NotificationChannel", 'ROUTE_SELECTED', 'route',
          'ROUTE_SELECTED', ${fixture.preferenceEventId}
        )
      `),
    ).rejects.toThrow();
  });

  async function createFixture(
    channel: PersistedNotificationChannel,
  ): Promise<Fixture> {
    const tenantId = randomUUID();
    const branchId = randomUUID();
    const customerId = randomUUID();
    const preferenceId = randomUUID();
    const preferenceEventId = randomUUID();
    const routeId = randomUUID();
    const integrationId = channel === 'WHATSAPP' ? randomUUID() : null;
    const templateBindingId = channel === 'WHATSAPP' ? randomUUID() : null;
    const consentStateId = channel === 'WHATSAPP' ? randomUUID() : null;
    const consentEventId = channel === 'WHATSAPP' ? randomUUID() : null;
    const identity: NotificationIntentIdentity = {
      tenantId,
      customerId,
      notificationType,
      occurrenceId: randomUUID(),
    };
    const phone = `+234${String(Date.now()).slice(-10)}${String(Math.floor(Math.random() * 10))}`;

    await prisma.$executeRaw(Prisma.sql`
      INSERT INTO "Tenant" ("id", "name", "createdAt", "updatedAt")
      VALUES (${tenantId}, ${`p3b-${tenantId.slice(0, 8)}`}, now(), now())
    `);
    await prisma.$executeRaw(Prisma.sql`
      INSERT INTO "Branch" ("id", "tenantId", "name", "createdAt", "updatedAt")
      VALUES (${branchId}, ${tenantId}, 'P3-B disposable test branch', now(), now())
    `);
    await prisma.$executeRaw(Prisma.sql`
      INSERT INTO "Customer" (
        "id", "tenantId", "branchId", "fullName", "phoneE164", "createdAt", "updatedAt"
      ) VALUES (
        ${customerId}, ${tenantId}, ${branchId}, 'P3-B disposable test customer', ${phone}, now(), now()
      )
    `);
    if (channel === 'WHATSAPP' && integrationId && templateBindingId) {
      await prisma.$executeRaw(Prisma.sql`
        INSERT INTO "WhatsAppTenantIntegration" (
          "id", "tenantId", "wabaId", "phoneNumberId", "enabled",
          "accessTokenSecretReference", "createdAt"
        ) VALUES (
          ${integrationId}, ${tenantId}, ${`waba-${integrationId}`},
          ${`phone-${integrationId}`}, TRUE, 'test://synthetic-token', now()
        )
      `);
      await prisma.$executeRaw(Prisma.sql`
        INSERT INTO "WhatsAppDispatchControl" (
          "id", "tenantId", "integrationId", "enabled", "changedAt"
        ) VALUES (
          ${randomUUID()}, ${tenantId}, ${integrationId}, TRUE, now()
        )
      `);
      await prisma.$executeRaw(Prisma.sql`
        INSERT INTO "WhatsAppTemplateBinding" (
          "id", "tenantId", "integrationId", "notificationType", "templateId",
          "templateName", "language", "category", "version", "status", "enabled",
          "approvedAt", "statusVerifiedAt", "parameterFormat", "expectedParameters",
          "approvedContentHash"
        ) VALUES (
          ${templateBindingId}, ${tenantId}, ${integrationId}, ${notificationTypeSql},
          'synthetic-template-id', 'shopcity_earn_confirmed_v1', 'en_US', 'UTILITY', 1,
          'APPROVED'::"WhatsAppTemplateStatus", TRUE, now(), now(), 'POSITIONAL',
          ${JSON.stringify(['receiptId', 'creditAmount'])}::jsonb,
          ${getWhatsAppTemplateContentHash('earn-confirmed')}
        )
      `);
    }
    await prisma.$executeRaw(Prisma.sql`
      INSERT INTO "CustomerNotificationPreference" (
        "id", "tenantId", "customerId", "channel", "source", "changedAt", "version"
      ) VALUES (
        ${preferenceId}, ${tenantId}, ${customerId}, ${channel}::"NotificationChannel",
        'p3b-integration-test', now(), 1
      )
    `);
    await prisma.$executeRaw(Prisma.sql`
      INSERT INTO "CustomerNotificationPreferenceEvent" (
        "id", "tenantId", "customerId", "preferenceId", "channel", "source", "changedAt", "version"
      ) VALUES (
        ${preferenceEventId}, ${tenantId}, ${customerId}, ${preferenceId},
        ${channel}::"NotificationChannel", 'p3b-integration-test', now(), 1
      )
    `);
    await prisma.$executeRaw(Prisma.sql`
      UPDATE "CustomerNotificationPreference"
      SET "currentEventId" = ${preferenceEventId}
      WHERE "tenantId" = ${tenantId} AND "customerId" = ${customerId}
    `);

    if (channel === 'WHATSAPP') {
      await insertConsentEvent(
        tenantId,
        customerId,
        consentEventId!,
        'GRANT',
        true,
      );
      await prisma.$executeRaw(Prisma.sql`
        INSERT INTO "WhatsAppConsentState" (
          "id", "tenantId", "customerId", "status", "authorized", "notificationTypes",
          "noticeVersion", "validFrom", "validUntil", "captureMethod",
          "directCustomerEvidence", "capturedAt", "currentEventId"
        ) VALUES (
          ${consentStateId}, ${tenantId}, ${customerId}, 'ACTIVE'::"ConsentStateStatus",
          true, ${notificationTypesSql}, 1, now() - interval '1 minute', NULL,
          'CUSTOMER_DIRECT'::"EvidenceCaptureMethod", true, now(), ${consentEventId}
        )
      `);
    }

    await prisma.$executeRaw(Prisma.sql`
      INSERT INTO "NotificationRoutingDecision" (
        "id", "tenantId", "customerId", "notificationType", "occurrenceId",
        "channel", "decision", "action", "reason", "preferenceEvidenceId", "consentEvidenceId"
      ) VALUES (
        ${routeId}, ${tenantId}, ${customerId}, ${notificationTypeSql}, ${identity.occurrenceId},
        ${channel}::"NotificationChannel", 'ROUTE_SELECTED', 'route', 'ROUTE_SELECTED',
        ${preferenceEventId}, ${consentEventId}
      )
    `);
    await prisma.$executeRaw(Prisma.sql`
      INSERT INTO "NotificationRouteRevision" (
        "id", "tenantId", "customerId", "notificationType", "decisionId",
        "revision", "channel", "decision", "action", "reason",
        "preferenceEvidenceId", "consentEvidenceId", "fallbackEvidenceId"
      ) VALUES (
        ${randomUUID()}, ${tenantId}, ${customerId}, ${notificationTypeSql}, ${routeId},
        1, ${channel}::"NotificationChannel", 'ROUTE_SELECTED', 'route', 'ROUTE_SELECTED',
        ${preferenceEventId}, ${consentEventId}, NULL
      )
    `);
    if (channel === 'WHATSAPP' && integrationId && templateBindingId) {
      await prisma.$executeRaw(Prisma.sql`
        INSERT INTO "WhatsAppMessage" (
          "id", "tenantId", "customerId", "routingDecisionId", "integrationId",
          "templateBindingId", "templateNameSnapshot", "templateLanguageSnapshot"
        ) VALUES (
          ${randomUUID()}, ${tenantId}, ${customerId}, ${routeId}, ${integrationId},
          ${templateBindingId}, 'shopcity_earn_confirmed_v1', 'en_US'
        )
      `);
    }

    return {
      identity,
      channel,
      routeId,
      tenantId,
      customerId,
      phoneE164: phone,
      preferenceId,
      preferenceEventId,
      consentStateId,
      consentEventId,
      integrationId,
      templateBindingId,
    };
  }

  async function insertConsentEvent(
    tenantId: string,
    customerId: string,
    eventId: string,
    action: 'GRANT' | 'WITHDRAW',
    authorized: boolean,
  ): Promise<void> {
    await insertConsentEventWithClient(
      prisma,
      tenantId,
      customerId,
      eventId,
      action,
      authorized,
    );
  }

  async function insertConsentEventWithClient(
    client: { $executeRaw: Prisma.TransactionClient['$executeRaw'] },
    tenantId: string,
    customerId: string,
    eventId: string,
    action: 'GRANT' | 'WITHDRAW',
    authorized: boolean,
  ): Promise<void> {
    await client.$executeRaw(Prisma.sql`
      INSERT INTO "WhatsAppConsentEvent" (
        "id", "tenantId", "customerId", "action", "authorized", "notificationTypes",
        "noticeVersion", "validFrom", "validUntil", "captureMethod",
        "directCustomerEvidence", "capturedAt"
      ) VALUES (
        ${eventId}, ${tenantId}, ${customerId}, ${action}::"ConsentEventAction",
        ${authorized}, ${notificationTypesSql}, 1, now() - interval '1 minute', NULL,
        'CUSTOMER_DIRECT'::"EvidenceCaptureMethod", true, now()
      )
    `);
  }

  async function withdrawConsent(fixture: Fixture): Promise<void> {
    const eventId = randomUUID();
    await insertConsentEvent(
      fixture.tenantId,
      fixture.customerId,
      eventId,
      'WITHDRAW',
      false,
    );
    await prisma.$executeRaw(Prisma.sql`
      UPDATE "WhatsAppConsentState"
      SET "status" = 'WITHDRAWN'::"ConsentStateStatus",
          "authorized" = false,
          "currentEventId" = ${eventId},
          "capturedAt" = now()
      WHERE "id" = ${fixture.consentStateId}
    `);
  }

  async function changePreference(
    fixture: Fixture,
    channel: PersistedNotificationChannel,
  ): Promise<void> {
    const eventId = randomUUID();
    await prisma.$executeRaw(Prisma.sql`
      INSERT INTO "CustomerNotificationPreferenceEvent" (
        "id", "tenantId", "customerId", "preferenceId", "channel", "source", "changedAt", "version"
      ) VALUES (
        ${eventId}, ${fixture.tenantId}, ${fixture.customerId}, ${fixture.preferenceId},
        ${channel}::"NotificationChannel", 'p3b-integration-test', now(), 2
      )
    `);
    await prisma.$executeRaw(Prisma.sql`
      UPDATE "CustomerNotificationPreference"
      SET "channel" = ${channel}::"NotificationChannel",
          "source" = 'p3b-integration-test',
          "changedAt" = now(),
          "version" = 2,
          "currentEventId" = ${eventId}
      WHERE "tenantId" = ${fixture.tenantId} AND "customerId" = ${fixture.customerId}
    `);
  }

  async function authorizeSmsFallback(fixture: Fixture): Promise<void> {
    const authorizationId = randomUUID();
    const eventId = randomUUID();
    await prisma.$executeRaw(Prisma.sql`
      INSERT INTO "SmsFallbackAuthorization" (
        "id", "tenantId", "customerId", "notificationType", "authorized", "validFrom",
        "validUntil", "captureMethod", "directCustomerEvidence", "capturedAt"
      ) VALUES (
        ${authorizationId}, ${fixture.tenantId}, ${fixture.customerId}, ${notificationTypeSql},
        true, now() - interval '1 minute', NULL,
        'CUSTOMER_DIRECT'::"EvidenceCaptureMethod", true, now()
      )
    `);
    await prisma.$executeRaw(Prisma.sql`
      INSERT INTO "SmsFallbackAuthorizationEvent" (
        "id", "tenantId", "customerId", "authorizationId", "notificationType", "authorized",
        "validFrom", "validUntil", "captureMethod", "directCustomerEvidence", "capturedAt"
      ) VALUES (
        ${eventId}, ${fixture.tenantId}, ${fixture.customerId}, ${authorizationId},
        ${notificationTypeSql}, true, now() - interval '1 minute', NULL,
        'CUSTOMER_DIRECT'::"EvidenceCaptureMethod", true, now()
      )
    `);
    await prisma.$executeRaw(Prisma.sql`
      UPDATE "SmsFallbackAuthorization"
      SET "currentEventId" = ${eventId}
      WHERE "id" = ${authorizationId}
    `);
  }

  async function waitForBlockedQuery(tableName: string): Promise<void> {
    const deadline = Date.now() + 2_000;
    while (Date.now() < deadline) {
      const rows = await prisma.$queryRaw<Array<{ blocked: boolean }>>(
        Prisma.sql`
          SELECT EXISTS (
            SELECT 1
            FROM pg_stat_activity
            WHERE pid <> pg_backend_pid()
              AND wait_event_type = 'Lock'
              AND query ILIKE ${`%${tableName}%`}
          ) AS "blocked"
        `,
      );
      if (rows[0]?.blocked) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error(`Timed out waiting for a row lock on ${tableName}`);
  }

  async function routeState(routeId: string): Promise<{
    channel: PersistedNotificationChannel | null;
    submissionState: string;
    reservationState: string;
    intentDisposition: string;
    reservationFence: number;
    reservationOwnerId: string | null;
    reservationTokenHash: string | null;
    transitionVersion: number;
    reconciliationRequired: boolean;
  }> {
    const rows = await prisma.$queryRaw<
      Array<{
        channel: PersistedNotificationChannel | null;
        submissionState: string;
        reservationState: string;
        intentDisposition: string;
        reservationFence: number;
        reservationOwnerId: string | null;
        reservationTokenHash: string | null;
        transitionVersion: number;
        reconciliationRequired: boolean;
      }>
    >(Prisma.sql`
      SELECT
        "channel", "submissionState", "reservationState", "intentDisposition",
        "reservationFence", "reservationOwnerId", "reservationTokenHash",
        "transitionVersion", "reconciliationRequired"
      FROM "NotificationRoutingDecision"
      WHERE "id" = ${routeId}
    `);
    const route = rows[0];
    if (!route) {
      throw new Error(`Notification route ${routeId} was not found`);
    }
    return route;
  }

  async function reserveAndBegin(fixture: Fixture): Promise<{
    ownerId: string;
    token: string;
    fence: number;
  }> {
    const lease = await service.reserve(
      fixture.identity,
      'WHATSAPP',
      randomUUID(),
      30_000,
    );
    expect(lease.status).toBe('RESERVED');
    if (lease.status !== 'RESERVED')
      throw new Error('Fixture reservation failed');
    const started = await beginSubmissionForFixture(
      service,
      fixture,
      lease.ownerId,
      lease.token,
      lease.fence,
    );
    expect(started.status).toBe('SUBMISSION_STARTED');
    if (started.status !== 'SUBMISSION_STARTED') {
      throw new Error('Fixture submission authorization failed');
    }
    return { ownerId: lease.ownerId, token: lease.token, fence: lease.fence };
  }

  function fallbackDecision(
    identity: NotificationIntentIdentity,
  ): RoutingDecision {
    return {
      action: 'route',
      channel: 'sms',
      identity: notificationIdentity(identity),
      reason: 'ROUTE_SELECTED',
    };
  }
});
