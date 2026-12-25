import { randomUUID } from 'node:crypto';
import { execFileSync, execSync } from 'node:child_process';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Prisma, PrismaClient } from '@prisma/client';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { NotificationSubmissionService } from '../src/common/notifications/notification-submission.service';
import { TransactionalProducerRoutingService } from '../src/common/notifications/transactional-producer-routing.service';
import { CardsService } from '../src/modules/cards/cards.service';
import { AdjustmentsService } from '../src/modules/adjustments/adjustments.service';

describe('P3-D transactional producer routing (int)', () => {
  let pgContainer: Awaited<ReturnType<PostgreSqlContainer['start']>>;
  let databaseUrl: string;
  let prisma: PrismaClient;
  let whatsappEnabled = false;
  let routeService: TransactionalProducerRoutingService;

  beforeAll(async () => {
    pgContainer = await new PostgreSqlContainer('postgres:17.6-alpine').start();
    databaseUrl = pgContainer.getConnectionUri();
    execSync('./node_modules/.bin/prisma migrate deploy', {
      stdio: 'inherit',
      env: { ...process.env, DATABASE_URL: databaseUrl },
    });
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    await prisma.$connect();
    const config = {
      get: (key: string) => {
        if (key === 'P3D_TRANSACTIONAL_NOTIFICATION_ROUTING_ENABLED') {
          return true;
        }
        if (key === 'WHATSAPP_ENABLED') return whatsappEnabled;
        if (key === 'SMS_PROVIDER_MODE') return 'deterministic';
        return undefined;
      },
    };
    routeService = new TransactionalProducerRoutingService(
      config as never,
      new NotificationSubmissionService(prisma as never),
    );
  }, 180_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await pgContainer?.stop();
  }, 120_000);

  it('persists selection-required as a non-dispatchable route', async () => {
    const fixture = await createBaseFixture(prisma);
    const occurrenceId = randomUUID();

    const routeId = await prisma.$transaction(
      (tx) =>
        routeService.routeInTransaction(tx, {
          ...fixture,
          notificationType: 'earn-confirmed',
          occurrenceId,
          now: new Date('2026-12-20T12:00:00.000Z'),
        }),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    const route = await readRoute(
      prisma,
      fixture,
      'earn-confirmed',
      occurrenceId,
    );
    expect(route).toMatchObject({
      id: routeId,
      channel: null,
      action: 'select-preference',
      reason: 'PREFERENCE_REQUIRED',
      submissionState: 'NEVER_SUBMITTED',
      reservationState: 'NONE',
    });
    expect(await countRouteStateEvents(prisma, fixture.tenantId, routeId)).toBe(
      0,
    );
    await expectNoDispatchRows(prisma, fixture.tenantId);
  }, 120_000);

  it.each([
    ['EMAIL', 'EMAIL_CHANNEL_UNAVAILABLE'],
    ['NONE', 'PREFERENCE_DECLINED'],
  ] as const)(
    'persists %s as an explicit non-dispatchable preference',
    async (channel, reason) => {
      const fixture = await createBaseFixture(prisma);
      await setPreference(prisma, fixture, channel);
      const occurrenceId = randomUUID();
      const routeId = await prisma.$transaction((tx) =>
        routeService.routeInTransaction(tx, {
          ...fixture,
          notificationType: 'earn-confirmed',
          occurrenceId,
          now: new Date('2026-12-20T12:00:30.000Z'),
        }),
      );

      expect(
        await readRoute(prisma, fixture, 'earn-confirmed', occurrenceId),
      ).toMatchObject({
        id: routeId,
        channel: null,
        action: 'reject',
        reason,
        submissionState: 'NEVER_SUBMITTED',
        reservationState: 'NONE',
      });
      await expectNoDispatchRows(prisma, fixture.tenantId);
    },
  );

  it('reserves and releases an explicit SMS route inside the transaction without creating dispatch rows', async () => {
    const fixture = await createBaseFixture(prisma);
    await setPreference(prisma, fixture, 'SMS');
    const occurrenceId = randomUUID();

    const routeId = await prisma.$transaction(
      (tx) =>
        routeService.routeInTransaction(tx, {
          ...fixture,
          notificationType: 'balance-adjusted',
          occurrenceId,
          now: new Date('2026-12-20T12:01:00.000Z'),
        }),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    const route = await readRoute(
      prisma,
      fixture,
      'balance-adjusted',
      occurrenceId,
    );
    expect(route).toMatchObject({
      id: routeId,
      channel: 'SMS',
      action: 'route',
      reason: 'ROUTE_SELECTED',
      submissionState: 'NEVER_SUBMITTED',
      reservationState: 'NONE',
      intentDisposition: 'OPEN',
      reservationFence: 1,
      transitionVersion: 2,
    });
    const events = await prisma.$queryRaw<
      Array<{ transitionType: string; safeFailureCategory: string | null }>
    >(Prisma.sql`
      SELECT "transition"::text AS "transitionType",
             "safeFailureCategory"
      FROM "NotificationSubmissionStateEvent"
      WHERE "tenantId" = ${fixture.tenantId}
        AND "routingDecisionId" = ${routeId}
      ORDER BY "transitionVersion"
    `);
    expect(events).toEqual([
      { transitionType: 'RESERVATION_ACQUIRED', safeFailureCategory: null },
      {
        transitionType: 'RESERVATION_RELEASED',
        safeFailureCategory: 'dispatch.disabled.p3d_required',
      },
    ]);
    await expectNoDispatchRows(prisma, fixture.tenantId);
  }, 120_000);

  it('scopes preference evidence and stable route identity across tenants', async () => {
    const preferredTenant = await createBaseFixture(prisma);
    const unconfiguredTenant = await createBaseFixture(prisma);
    await setPreference(prisma, preferredTenant, 'SMS');
    const occurrenceId = randomUUID();
    const notificationType = 'earn-confirmed' as const;

    const preferredRouteId = await prisma.$transaction((tx) =>
      routeService.routeInTransaction(tx, {
        ...preferredTenant,
        notificationType,
        occurrenceId,
        now: new Date('2026-12-20T12:04:00.000Z'),
      }),
    );
    const unconfiguredRouteId = await prisma.$transaction((tx) =>
      routeService.routeInTransaction(tx, {
        ...unconfiguredTenant,
        notificationType,
        occurrenceId,
        now: new Date('2026-12-20T12:04:00.000Z'),
      }),
    );

    expect(
      await readRoute(prisma, preferredTenant, notificationType, occurrenceId),
    ).toMatchObject({
      id: preferredRouteId,
      channel: 'SMS',
      action: 'route',
    });
    expect(
      await readRoute(
        prisma,
        unconfiguredTenant,
        notificationType,
        occurrenceId,
      ),
    ).toMatchObject({
      id: unconfiguredRouteId,
      channel: null,
      action: 'select-preference',
      reason: 'PREFERENCE_REQUIRED',
    });
    expect(
      await countRoutes(
        prisma,
        preferredTenant.tenantId,
        preferredTenant.customerId,
        notificationType,
        occurrenceId,
      ),
    ).toBe(1);
    expect(
      await countRoutes(
        prisma,
        unconfiguredTenant.tenantId,
        unconfiguredTenant.customerId,
        notificationType,
        occurrenceId,
      ),
    ).toBe(1);
    await expectNoDispatchRows(prisma, preferredTenant.tenantId);
    await expectNoDispatchRows(prisma, unconfiguredTenant.tenantId);
  }, 120_000);

  it('routes WhatsApp only with current consent, enabled gates, and an approved producer template', async () => {
    const fixture = await createBaseFixture(prisma);
    await setPreference(prisma, fixture, 'WHATSAPP');
    await setWhatsAppConsent(prisma, fixture);
    await setWhatsAppReadiness(prisma, fixture, 'earn-confirmed');
    whatsappEnabled = true;
    const occurrenceId = randomUUID();

    try {
      const routeId = await prisma.$transaction(
        (tx) =>
          routeService.routeInTransaction(tx, {
            ...fixture,
            notificationType: 'earn-confirmed',
            occurrenceId,
            now: new Date('2026-12-20T12:04:00.000Z'),
          }),
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      const route = await readRoute(
        prisma,
        fixture,
        'earn-confirmed',
        occurrenceId,
      );

      expect(route).toMatchObject({
        id: routeId,
        channel: 'WHATSAPP',
        action: 'route',
        reason: 'ROUTE_SELECTED',
        reservationState: 'NONE',
        reservationFence: 1,
        transitionVersion: 2,
      });
      await expectNoDispatchRows(prisma, fixture.tenantId);
    } finally {
      whatsappEnabled = false;
    }
  }, 120_000);

  it('routes an actual credit adjustment through PostgreSQL without dispatch', async () => {
    const fixture = await createBaseFixture(prisma);
    const adminId = randomUUID();
    await prisma.user.create({
      data: {
        id: adminId,
        tenantId: fixture.tenantId,
        branchId: fixture.branchId,
        username: `p3d-admin-${adminId}@shopcity.local`,
        role: 'ADMIN',
        status: 'ACTIVE',
      },
    });
    const auditService = {
      recordWithClient: jest.fn().mockResolvedValue(undefined),
    };
    const activeBalanceService = {
      getActiveBalanceKobo: jest.fn().mockResolvedValue(1_000n),
    };
    const configService = {
      get: (key: string): number | undefined => {
        if (key === 'ADJUSTMENT_AMOUNT_CEILING_KOBO') return 100_000_000;
        if (key === 'ADJUSTMENT_CREDIT_EXPIRY_MONTHS') return 12;
        return undefined;
      },
    };
    const service = new AdjustmentsService(
      prisma as never,
      activeBalanceService as never,
      {} as never,
      auditService as never,
      configService as never,
      routeService,
    );
    const actor = {
      user: {
        id: adminId,
        tenantId: fixture.tenantId,
        branchId: fixture.branchId,
        role: 'ADMIN',
        status: 'ACTIVE',
      },
    } as never;

    const result = await service.createAdjustment(
      fixture.tenantId,
      actor,
      `p3d-adjustment-${adminId}`,
      {
        customerId: fixture.customerId,
        kind: 'CREDIT',
        amountKobo: 1_000,
        reason: 'Synthetic P3-D integration credit',
        effectiveAt: '2026-12-20T12:05:00.000Z',
      },
    );

    const route = await readRoute(
      prisma,
      fixture,
      'balance-adjusted',
      result.adjustmentId,
    );
    expect(result.smsStatus).toBeNull();
    expect(route).toMatchObject({
      channel: null,
      action: 'select-preference',
      reason: 'PREFERENCE_REQUIRED',
      reservationState: 'NONE',
    });
    expect(auditService.recordWithClient).toHaveBeenCalledTimes(1);
    await expectNoDispatchRows(prisma, fixture.tenantId);
  }, 120_000);

  it('routes actual card replacement through PostgreSQL without dispatch', async () => {
    const fixture = await createBaseFixture(prisma);
    const oldCardId = randomUUID();
    await prisma.card.create({
      data: {
        id: oldCardId,
        tenantId: fixture.tenantId,
        customerId: fixture.customerId,
        barcodeValue: `CARD-${oldCardId}`,
        status: 'ACTIVE',
        issuedByTenantId: fixture.tenantId,
        issuedBy: fixture.userId,
      },
    });
    const auditService = {
      recordWithClient: jest.fn().mockResolvedValue(undefined),
    };
    const service = new CardsService(
      prisma as never,
      auditService as never,
      undefined,
      undefined,
      routeService,
    );
    const actor = {
      user: {
        id: fixture.userId,
        tenantId: fixture.tenantId,
        branchId: fixture.branchId,
        role: 'CASHIER',
        status: 'ACTIVE',
      },
    } as never;

    const replacementResult: unknown = await service.replaceCard(
      fixture.tenantId,
      actor,
      oldCardId,
      { serialNumber: `CARD-REPLACEMENT-${oldCardId}` },
      `p3d-card-${oldCardId}`,
    );
    if (
      !replacementResult ||
      typeof replacementResult !== 'object' ||
      !('id' in replacementResult) ||
      typeof replacementResult.id !== 'string'
    ) {
      throw new Error('Card replacement response is missing its ID');
    }
    const replacementId = replacementResult.id;

    const route = await readRoute(
      prisma,
      fixture,
      'card-replaced',
      replacementId,
    );
    expect(route).toMatchObject({
      channel: null,
      action: 'select-preference',
      reason: 'PREFERENCE_REQUIRED',
      reservationState: 'NONE',
    });
    expect(
      await prisma.card.count({
        where: {
          tenantId: fixture.tenantId,
          id: oldCardId,
          status: 'REPLACED',
          replacedByCardId: replacementId,
        },
      }),
    ).toBe(1);
    expect(auditService.recordWithClient).toHaveBeenCalledTimes(1);
    await expectNoDispatchRows(prisma, fixture.tenantId);
  }, 120_000);

  it('rolls back an actual card replacement when route persistence fails', async () => {
    const fixture = await createBaseFixture(prisma);
    const oldCardId = randomUUID();
    await prisma.card.create({
      data: {
        id: oldCardId,
        tenantId: fixture.tenantId,
        customerId: fixture.customerId,
        barcodeValue: `CARD-${oldCardId}`,
        status: 'ACTIVE',
        issuedByTenantId: fixture.tenantId,
        issuedBy: fixture.userId,
      },
    });
    const routeFailure = new Error('synthetic route persistence failure');
    const failingRoutingService = {
      enabled: true,
      routeInTransaction: jest.fn().mockRejectedValue(routeFailure),
    };
    const service = new CardsService(
      prisma as never,
      { recordWithClient: jest.fn().mockResolvedValue(undefined) } as never,
      undefined,
      undefined,
      failingRoutingService as never,
    );
    const actor = {
      user: {
        id: fixture.userId,
        tenantId: fixture.tenantId,
        branchId: fixture.branchId,
        role: 'CASHIER',
        status: 'ACTIVE',
      },
    } as never;

    await expect(
      service.replaceCard(
        fixture.tenantId,
        actor,
        oldCardId,
        { serialNumber: `CARD-FAILED-${oldCardId}` },
        `p3d-card-failure-${oldCardId}`,
      ),
    ).rejects.toThrow('synthetic route persistence failure');

    expect(
      await prisma.card.count({
        where: { tenantId: fixture.tenantId, id: oldCardId, status: 'ACTIVE' },
      }),
    ).toBe(1);
    expect(
      await prisma.card.count({
        where: {
          tenantId: fixture.tenantId,
          barcodeValue: `CARD-FAILED-${oldCardId}`,
        },
      }),
    ).toBe(0);
    expect(
      await prisma.idempotencyRecord.count({
        where: {
          tenantId: fixture.tenantId,
          endpoint: 'cards.replace',
          idempotencyKey: `p3d-card-failure-${oldCardId}`,
        },
      }),
    ).toBe(0);
    await expectNoDispatchRows(prisma, fixture.tenantId);
  }, 120_000);

  it('rolls back both a synthetic business write and route after an enclosing transaction failure', async () => {
    const fixture = await createBaseFixture(prisma);
    await setPreference(prisma, fixture, 'SMS');
    const occurrenceId = randomUUID();
    const originalName = 'P3-D Synthetic Customer';

    await expect(
      prisma.$transaction(
        async (tx) => {
          await tx.customer.update({
            where: {
              tenantId_id: {
                tenantId: fixture.tenantId,
                id: fixture.customerId,
              },
            },
            data: { fullName: 'Rolled Back Customer' },
          });
          await routeService.routeInTransaction(tx, {
            ...fixture,
            notificationType: 'card-replaced',
            occurrenceId,
            now: new Date('2026-12-20T12:02:00.000Z'),
          });
          throw new Error('synthetic business transaction failure');
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    ).rejects.toThrow('synthetic business transaction failure');

    const customer = await prisma.customer.findUniqueOrThrow({
      where: {
        tenantId_id: { tenantId: fixture.tenantId, id: fixture.customerId },
      },
    });
    expect(customer.fullName).toBe(originalName);
    expect(
      await countRoutes(
        prisma,
        fixture.tenantId,
        fixture.customerId,
        'card-replaced',
        occurrenceId,
      ),
    ).toBe(0);
    await expectNoDispatchRows(prisma, fixture.tenantId);
  }, 120_000);

  it('rolls back the enclosing business write when stable route identity is duplicated', async () => {
    const fixture = await createBaseFixture(prisma);
    await setPreference(prisma, fixture, 'SMS');
    const occurrenceId = randomUUID();
    const input = {
      ...fixture,
      notificationType: 'card-replaced' as const,
      occurrenceId,
      now: new Date('2026-12-20T12:03:00.000Z'),
    };
    await prisma.$transaction((tx) =>
      routeService.routeInTransaction(tx, input),
    );

    await expect(
      prisma.$transaction(
        async (tx) => {
          await tx.customer.update({
            where: {
              tenantId_id: {
                tenantId: fixture.tenantId,
                id: fixture.customerId,
              },
            },
            data: { fullName: 'Duplicate Route Customer' },
          });
          await routeService.routeInTransaction(tx, input);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    ).rejects.toThrow();

    const customer = await prisma.customer.findUniqueOrThrow({
      where: {
        tenantId_id: { tenantId: fixture.tenantId, id: fixture.customerId },
      },
    });
    expect(customer.fullName).toBe('P3-D Synthetic Customer');
    expect(
      await countRoutes(
        prisma,
        fixture.tenantId,
        fixture.customerId,
        'card-replaced',
        occurrenceId,
      ),
    ).toBe(1);
    await expectNoDispatchRows(prisma, fixture.tenantId);
  }, 120_000);

  it('restores a custom-format backup with matching schema and synthetic route data', async () => {
    const backupDirectory = mkdtempSync(join(tmpdir(), 'shopcity-p3d-'));
    const backupPath = join(backupDirectory, 'p3d-disposable.dump');
    const restoreDatabaseName = `p3d_restore_${randomUUID().replaceAll('-', '')}`;
    const adminUrl = new URL(databaseUrl);
    adminUrl.pathname = '/postgres';
    const restoreUrl = new URL(databaseUrl);
    restoreUrl.pathname = `/${restoreDatabaseName}`;
    let restorePrisma: PrismaClient | undefined;

    try {
      execFileSync(
        'pg_dump',
        [
          '--format=custom',
          '--no-owner',
          '--no-acl',
          '--file',
          backupPath,
          databaseUrl,
        ],
        { stdio: 'pipe' },
      );
      expect(statSync(backupPath).size).toBeGreaterThan(0);
      execFileSync(
        'psql',
        [
          adminUrl.toString(),
          '-v',
          'ON_ERROR_STOP=1',
          '-c',
          `CREATE DATABASE "${restoreDatabaseName}"`,
        ],
        { stdio: 'pipe' },
      );
      execFileSync(
        'pg_restore',
        [
          '--no-owner',
          '--no-acl',
          '--dbname',
          restoreUrl.toString(),
          backupPath,
        ],
        { stdio: 'pipe' },
      );
      restorePrisma = new PrismaClient({
        datasources: { db: { url: restoreUrl.toString() } },
      });
      await restorePrisma.$connect();
      const sourceFingerprint = await readDatabaseFingerprint(prisma);
      const restoredFingerprint = await readDatabaseFingerprint(restorePrisma);
      expect(restoredFingerprint).toEqual(sourceFingerprint);
    } finally {
      await restorePrisma?.$disconnect();
      execFileSync(
        'psql',
        [
          adminUrl.toString(),
          '-v',
          'ON_ERROR_STOP=1',
          '-c',
          `DROP DATABASE IF EXISTS "${restoreDatabaseName}"`,
        ],
        { stdio: 'pipe' },
      );
      rmSync(backupDirectory, { recursive: true, force: true });
    }
  }, 120_000);

  it('arbitrates concurrent duplicate identities to one persisted route', async () => {
    const fixture = await createBaseFixture(prisma);
    await setPreference(prisma, fixture, 'SMS');
    const occurrenceId = randomUUID();
    const input = {
      ...fixture,
      notificationType: 'transaction-reversed' as const,
      occurrenceId,
      now: new Date('2026-12-20T12:03:00.000Z'),
    };

    const outcomes = await Promise.allSettled([
      prisma.$transaction((tx) => routeService.routeInTransaction(tx, input), {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      }),
      prisma.$transaction((tx) => routeService.routeInTransaction(tx, input), {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      }),
    ]);

    expect(
      outcomes.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      outcomes.filter((result) => result.status === 'rejected'),
    ).toHaveLength(1);
    expect(
      await countRoutes(
        prisma,
        fixture.tenantId,
        fixture.customerId,
        'transaction-reversed',
        occurrenceId,
      ),
    ).toBe(1);
    await expectNoDispatchRows(prisma, fixture.tenantId);
  }, 120_000);
});

async function createBaseFixture(prisma: PrismaClient) {
  const tenantId = randomUUID();
  const branchId = randomUUID();
  const userId = randomUUID();
  const customerId = randomUUID();
  await prisma.tenant.create({ data: { id: tenantId, name: 'P3-D Tenant' } });
  await prisma.branch.create({
    data: {
      id: branchId,
      tenantId,
      name: 'P3-D Branch',
      timezone: 'Africa/Lagos',
      receiptWeekStartDay: 1,
      status: 'ACTIVE',
    },
  });
  await prisma.user.create({
    data: {
      id: userId,
      tenantId,
      branchId,
      username: `p3d-${tenantId}@shopcity.local`,
      role: 'CASHIER',
      status: 'ACTIVE',
    },
  });
  await prisma.customer.create({
    data: {
      id: customerId,
      tenantId,
      branchId,
      fullName: 'P3-D Synthetic Customer',
      phoneE164: `+2348${Math.floor(Math.random() * 1_000_000_000)
        .toString()
        .padStart(9, '0')}`,
      isStaff: false,
      status: 'ACTIVE',
      registeredByTenantId: tenantId,
      registeredBy: userId,
    },
  });
  return { tenantId, customerId, branchId, userId };
}

async function setPreference(
  prisma: PrismaClient,
  fixture: { tenantId: string; customerId: string },
  channel: string,
) {
  const now = new Date('2026-12-20T12:00:00.000Z');
  const preferenceId = randomUUID();
  const eventId = randomUUID();
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "CustomerNotificationPreference" (
      "id", "tenantId", "customerId", "channel", "source", "changedAt", "version"
    ) VALUES (
      ${preferenceId}, ${fixture.tenantId}, ${fixture.customerId},
      ${channel}::"NotificationChannel", 'p3d-integration-test', ${now}, 1
    )
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "CustomerNotificationPreferenceEvent" (
      "id", "tenantId", "customerId", "preferenceId", "channel",
      "source", "changedAt", "version"
    ) VALUES (
      ${eventId}, ${fixture.tenantId}, ${fixture.customerId}, ${preferenceId},
      ${channel}::"NotificationChannel", 'p3d-integration-test', ${now}, 1
    )
  `);
  await prisma.$executeRaw(Prisma.sql`
    UPDATE "CustomerNotificationPreference"
    SET "currentEventId" = ${eventId}
    WHERE "tenantId" = ${fixture.tenantId}
      AND "customerId" = ${fixture.customerId}
  `);
}

async function setWhatsAppConsent(
  prisma: PrismaClient,
  fixture: { tenantId: string; customerId: string },
) {
  const eventId = randomUUID();
  const eventAt = new Date('2026-12-01T00:00:00.000Z');
  const applicableTypes = Prisma.sql`ARRAY[
    'earn-confirmed'::"NotificationType",
    'redemption-confirmed'::"NotificationType",
    'transaction-reversed'::"NotificationType",
    'balance-adjusted'::"NotificationType",
    'card-replaced'::"NotificationType",
    'credit-expiry-reminder-v1'::"NotificationType"
  ]`;
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "WhatsAppConsentEvent" (
      "id", "tenantId", "customerId", "channel", "purpose", "action",
      "authorized", "notificationTypes", "noticeVersion", "validFrom",
      "captureMethod", "directCustomerEvidence", "capturedAt"
    ) VALUES (
      ${eventId}, ${fixture.tenantId}, ${fixture.customerId},
      'WHATSAPP'::"NotificationChannel",
      'TRANSACTIONAL_NOTIFICATIONS'::"NotificationPurpose",
      'GRANT'::"ConsentEventAction", TRUE, ${applicableTypes}, 1,
      ${eventAt}, 'CUSTOMER_DIRECT'::"EvidenceCaptureMethod", TRUE, ${eventAt}
    )
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "WhatsAppConsentState" (
      "id", "tenantId", "customerId", "channel", "purpose", "status",
      "authorized", "notificationTypes", "noticeVersion", "validFrom",
      "captureMethod", "directCustomerEvidence", "capturedAt", "currentEventId"
    ) VALUES (
      ${randomUUID()}, ${fixture.tenantId}, ${fixture.customerId},
      'WHATSAPP'::"NotificationChannel",
      'TRANSACTIONAL_NOTIFICATIONS'::"NotificationPurpose",
      'ACTIVE'::"ConsentStateStatus", TRUE, ${applicableTypes}, 1,
      ${eventAt}, 'CUSTOMER_DIRECT'::"EvidenceCaptureMethod", TRUE,
      ${eventAt}, ${eventId}
    )
  `);
}

async function setWhatsAppReadiness(
  prisma: PrismaClient,
  fixture: { tenantId: string },
  notificationType: string,
) {
  const [untemplatedIntegrationId, templatedIntegrationId] = [
    randomUUID(),
    randomUUID(),
  ].sort();
  const changedAt = new Date('2026-12-01T00:00:00.000Z');
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "WhatsAppTenantIntegration" (
      "id", "tenantId", "wabaId", "enabled", "phoneNumberId"
    ) VALUES
      (
        ${untemplatedIntegrationId}, ${fixture.tenantId},
        ${`waba-${untemplatedIntegrationId}`}, TRUE,
        ${`phone-${untemplatedIntegrationId}`}
      ),
      (
        ${templatedIntegrationId}, ${fixture.tenantId},
        ${`waba-${templatedIntegrationId}`}, TRUE,
        ${`phone-${templatedIntegrationId}`}
      )
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "WhatsAppDispatchControl" (
      "id", "tenantId", "integrationId", "enabled", "changedAt"
    ) VALUES
      (${randomUUID()}, ${fixture.tenantId}, ${untemplatedIntegrationId}, TRUE, ${changedAt}),
      (${randomUUID()}, ${fixture.tenantId}, ${templatedIntegrationId}, TRUE, ${changedAt})
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "WhatsAppTemplateBinding" (
      "id", "tenantId", "integrationId", "notificationType", "templateName",
      "language", "version", "status", "approvedAt"
    ) VALUES (
      ${randomUUID()}, ${fixture.tenantId}, ${templatedIntegrationId},
      ${notificationType}::"NotificationType",
      ${`template_${templatedIntegrationId.replace(/-/g, '')}`}, 'en', 1,
      'APPROVED'::"WhatsAppTemplateStatus", ${changedAt}
    )
  `);
}

async function readRoute(
  prisma: PrismaClient,
  fixture: { tenantId: string; customerId: string },
  notificationType: string,
  occurrenceId: string,
) {
  const rows = await prisma.$queryRaw<
    Array<{
      id: string;
      channel: string | null;
      action: string;
      reason: string;
      submissionState: string;
      reservationState: string;
      intentDisposition: string;
      reservationFence: number;
      transitionVersion: number;
    }>
  >(Prisma.sql`
    SELECT "id", "channel"::text AS "channel", "action", "reason",
           "submissionState"::text AS "submissionState",
           "reservationState"::text AS "reservationState",
           "intentDisposition"::text AS "intentDisposition",
           "reservationFence", "transitionVersion"
    FROM "NotificationRoutingDecision"
    WHERE "tenantId" = ${fixture.tenantId}
      AND "customerId" = ${fixture.customerId}
      AND "notificationType" = ${notificationType}::"NotificationType"
      AND "occurrenceId" = ${occurrenceId}
  `);
  if (!rows[0]) throw new Error('P3-D route was not persisted');
  return rows[0];
}

async function countRoutes(
  prisma: PrismaClient,
  tenantId: string,
  customerId: string,
  notificationType: string,
  occurrenceId: string,
) {
  const rows = await prisma.$queryRaw<Array<{ count: number }>>(Prisma.sql`
    SELECT COUNT(*)::int AS "count"
    FROM "NotificationRoutingDecision"
    WHERE "tenantId" = ${tenantId}
      AND "customerId" = ${customerId}
      AND "notificationType" = ${notificationType}::"NotificationType"
      AND "occurrenceId" = ${occurrenceId}
  `);
  return rows[0]?.count ?? 0;
}

async function countRouteStateEvents(
  prisma: PrismaClient,
  tenantId: string,
  routingDecisionId: string,
) {
  const rows = await prisma.$queryRaw<Array<{ count: number }>>(Prisma.sql`
    SELECT COUNT(*)::int AS "count"
    FROM "NotificationSubmissionStateEvent"
    WHERE "tenantId" = ${tenantId}
      AND "routingDecisionId" = ${routingDecisionId}
  `);
  return rows[0]?.count ?? 0;
}

async function readDatabaseFingerprint(prisma: PrismaClient) {
  const rows = await prisma.$queryRaw<
    Array<{
      tableCount: number;
      migrationCount: number;
      tenantCount: number;
      routeCount: number;
      stateEventCount: number;
      smsOutboxCount: number;
      smsMessageCount: number;
      whatsappMessageCount: number;
    }>
  >(Prisma.sql`
    SELECT
      (SELECT COUNT(*)::int FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE') AS "tableCount",
      (SELECT COUNT(*)::int FROM "_prisma_migrations") AS "migrationCount",
      (SELECT COUNT(*)::int FROM "Tenant") AS "tenantCount",
      (SELECT COUNT(*)::int FROM "NotificationRoutingDecision") AS "routeCount",
      (SELECT COUNT(*)::int FROM "NotificationSubmissionStateEvent") AS "stateEventCount",
      (SELECT COUNT(*)::int FROM "OutboxEvent" WHERE "eventType" = 'sms.send') AS "smsOutboxCount",
      (SELECT COUNT(*)::int FROM "SmsMessage") AS "smsMessageCount",
      (SELECT COUNT(*)::int FROM "WhatsAppMessage") AS "whatsappMessageCount"
  `);
  return rows[0];
}

async function expectNoDispatchRows(prisma: PrismaClient, tenantId: string) {
  const rows = await prisma.$queryRaw<
    Array<{ smsOutbox: number; smsMessages: number; whatsappMessages: number }>
  >(Prisma.sql`
    SELECT
      (SELECT COUNT(*)::int FROM "OutboxEvent"
       WHERE "tenantId" = ${tenantId} AND "eventType" = 'sms.send') AS "smsOutbox",
      (SELECT COUNT(*)::int FROM "SmsMessage"
       WHERE "tenantId" = ${tenantId}) AS "smsMessages",
      (SELECT COUNT(*)::int FROM "WhatsAppMessage"
       WHERE "tenantId" = ${tenantId}) AS "whatsappMessages"
  `);
  expect(rows[0]).toEqual({
    smsOutbox: 0,
    smsMessages: 0,
    whatsappMessages: 0,
  });
}
