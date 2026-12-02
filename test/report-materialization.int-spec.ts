import { randomUUID } from 'node:crypto';
import { execSync } from 'node:child_process';
import { ConfigService } from '@nestjs/config';
import { Prisma, UserRole } from '@prisma/client';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { AuditService } from '../src/modules/audit/audit.service';
import { LoyaltyService } from '../src/modules/loyalty/loyalty.service';
import { ReportMaterializerService } from '../src/modules/reports/report-materializer.service';
import { PrismaService } from '../src/database/prisma.service';
import { createAttestedDeviceData } from './support/device-attestation';

describe('report materialization (int)', () => {
  let pgContainer: Awaited<ReturnType<PostgreSqlContainer['start']>>;
  let prisma: PrismaService;
  let loyaltyService: LoyaltyService;
  let reportMaterializer: ReportMaterializerService;
  let tenant: { id: string };
  let branch: { id: string };
  let cashier: Awaited<ReturnType<typeof createStaffUser>>;
  let configValues: Record<string, number>;

  beforeAll(async () => {
    pgContainer = await new PostgreSqlContainer('postgres:16-alpine').start();
    const databaseUrl = pgContainer.getConnectionUri();

    execSync('npx prisma migrate deploy', {
      stdio: 'inherit',
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
      },
    });

    process.env.DATABASE_URL = databaseUrl;

    prisma = new PrismaService();
    await prisma.$connect();

    tenant = await prisma.tenant.create({
      data: { id: randomUUID(), name: 'Reporting Tenant', status: 'ACTIVE' },
    });

    branch = await prisma.branch.create({
      data: {
        id: randomUUID(),
        tenantId: tenant.id,
        name: 'Reporting Branch',
        timezone: 'Africa/Lagos',
        receiptWeekStartDay: 1,
        status: 'ACTIVE',
      },
    });

    cashier = await createStaffUser(
      prisma,
      tenant.id,
      branch.id,
      UserRole.CASHIER,
      'cashier@reporting.local',
    );

    configValues = {
      DEFAULT_EARN_RATE_BPS: 200,
      PURCHASE_FLAG_THRESHOLD_KOBO: 10_000_000,
      PURCHASE_APPROVAL_THRESHOLD_KOBO: 20_000_000,
      PURCHASE_AMOUNT_CEILING_KOBO: 100_000_000,
    };
    const configService = { get: (key: string) => configValues[key] } as never;

    const auditService = new AuditService(prisma);
    loyaltyService = new LoyaltyService(prisma, auditService, configService);
    reportMaterializer = new ReportMaterializerService(
      prisma,
      new ConfigService({ SHOPCITY_TIMEZONE: 'Africa/Lagos' }),
    );
  }, 120000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await pgContainer?.stop();
  }, 120000);

  it('tracks durable source generations and skips F7 only after an atomic tenant rebuild', async () => {
    const configurationFingerprint =
      reportMaterializer.f7ConfigurationFingerprint();
    const initialWork =
      await prisma.reportMaterializationWork.findUniqueOrThrow({
        where: { tenantId: tenant.id },
      });
    expect(initialWork.sourceGeneration).toBeGreaterThan(
      initialWork.materializedGeneration,
    );

    const [eligibleBefore] = await prisma.$queryRaw<
      Array<{ eligible: boolean }>
    >`
      SELECT shopcity_scheduler.f7_has_eligible_work(
        ${new Date()}::timestamptz,
        ${configurationFingerprint}
      ) AS eligible
    `;
    expect(eligibleBefore?.eligible).toBe(true);

    const leaseToken = randomUUID();
    const [claim] = await prisma.$queryRaw<
      Array<{ tenantId: string; leaseToken: string; sourceGeneration: bigint }>
    >`
      SELECT "tenantId", "leaseToken", "sourceGeneration"
      FROM shopcity_scheduler.claim_f7_work(
        ${new Date()}::timestamptz,
        ${configurationFingerprint},
        ${leaseToken},
        420
      )
    `;
    expect(claim?.tenantId).toBe(tenant.id);

    const now = new Date();
    await reportMaterializer.rebuildTenant(tenant.id, {
      asOf: now,
      materializedAt: now,
      f7LeaseToken: leaseToken,
      f7ConfigurationFingerprint: configurationFingerprint,
    });

    const completeWork =
      await prisma.reportMaterializationWork.findUniqueOrThrow({
        where: { tenantId: tenant.id },
      });
    expect(completeWork.sourceGeneration).toBe(
      completeWork.materializedGeneration,
    );
    expect(completeWork.configurationFingerprint).toBe(
      configurationFingerprint,
    );
    expect(completeWork.leaseToken).toBeNull();

    const [eligibleAfter] = await prisma.$queryRaw<
      Array<{ eligible: boolean }>
    >`
      SELECT shopcity_scheduler.f7_has_eligible_work(
        ${new Date()}::timestamptz,
        ${configurationFingerprint}
      ) AS eligible
    `;
    expect(eligibleAfter?.eligible).toBe(false);

    await prisma.branch.update({
      where: { id: branch.id },
      data: { timezone: 'Europe/London' },
    });
    const invalidatedWork =
      await prisma.reportMaterializationWork.findUniqueOrThrow({
        where: { tenantId: tenant.id },
      });
    expect(invalidatedWork.sourceGeneration).toBeGreaterThan(
      invalidatedWork.materializedGeneration,
    );
  });

  it('stores lease and attempt timestamps as UTC-naive across a non-UTC database session', async () => {
    const timezoneTenantId = randomUUID();
    await prisma.tenant.create({
      data: { id: timezoneTenantId, name: 'F7 Timezone Tenant' },
    });
    const configurationFingerprint =
      reportMaterializer.f7ConfigurationFingerprint();
    const claimedAt = new Date(Date.now() + 1_000);
    const leaseToken = randomUUID();
    const claims = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL TIME ZONE 'America/New_York'`;
      return tx.$queryRaw<
        Array<{
          tenantId: string;
          leaseToken: string;
          sourceGeneration: bigint;
        }>
      >`
        SELECT "tenantId", "leaseToken", "sourceGeneration"
        FROM shopcity_scheduler.claim_f7_work(
          ${claimedAt}::timestamptz,
          ${configurationFingerprint},
          ${leaseToken},
          420
        )
      `;
    });
    expect(claims[0]?.tenantId).toBe(timezoneTenantId);

    const claimedWork =
      await prisma.reportMaterializationWork.findUniqueOrThrow({
        where: { tenantId: timezoneTenantId },
      });
    expect(claimedWork.lastAttemptAt?.toISOString()).toBe(
      claimedAt.toISOString(),
    );
    expect(claimedWork.leaseExpiresAt?.toISOString()).toBe(
      new Date(claimedAt.getTime() + 420_000).toISOString(),
    );

    const now = new Date();
    await reportMaterializer.rebuildTenant(timezoneTenantId, {
      asOf: now,
      materializedAt: now,
      f7LeaseToken: leaseToken,
      f7ConfigurationFingerprint: configurationFingerprint,
    });

    const timezoneBranch = await prisma.branch.create({
      data: {
        id: randomUUID(),
        tenantId: timezoneTenantId,
        name: 'F7 Timezone Branch',
        timezone: 'Africa/Lagos',
      },
    });
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL TIME ZONE 'America/New_York'`;
      await tx.branch.update({
        where: { id: timezoneBranch.id },
        data: { timezone: 'Europe/London' },
      });
    });
    const sourceInvalidationWork =
      await prisma.reportMaterializationWork.findUniqueOrThrow({
        where: { tenantId: timezoneTenantId },
      });
    expect(sourceInvalidationWork.sourceGeneration).toBeGreaterThan(
      sourceInvalidationWork.materializedGeneration,
    );
    expect(
      Math.abs(sourceInvalidationWork.updatedAt.getTime() - Date.now()),
    ).toBeLessThan(5_000);

    for (let attempt = 0; attempt < 8; attempt += 1) {
      const cleanupToken = randomUUID();
      const [nextWork] = await prisma.$queryRaw<
        Array<{
          tenantId: string;
          leaseToken: string;
          sourceGeneration: bigint;
        }>
      >`
        SELECT "tenantId", "leaseToken", "sourceGeneration"
        FROM shopcity_scheduler.claim_f7_work(
          ${new Date()}::timestamptz,
          ${configurationFingerprint},
          ${cleanupToken},
          420
        )
      `;
      if (!nextWork) break;
      const refreshedAt = new Date();
      await reportMaterializer.rebuildTenant(nextWork.tenantId, {
        asOf: refreshedAt,
        materializedAt: refreshedAt,
        f7LeaseToken: cleanupToken,
        f7ConfigurationFingerprint: configurationFingerprint,
      });
    }
    const [allCurrent] = await prisma.$queryRaw<Array<{ eligible: boolean }>>`
      SELECT shopcity_scheduler.f7_has_eligible_work(
        ${new Date()}::timestamptz, ${configurationFingerprint}
      ) AS eligible
    `;
    expect(allCurrent?.eligible).toBe(false);
  });

  it('rejects a stale generation CAS when source DML commits during a Repeatable Read rebuild', async () => {
    const configurationFingerprint =
      reportMaterializer.f7ConfigurationFingerprint();
    await prisma.branch.update({
      where: { id: branch.id },
      data: { timezone: 'Africa/Accra' },
    });
    const leaseToken = randomUUID();
    const [claim] = await prisma.$queryRaw<
      Array<{ tenantId: string; leaseToken: string; sourceGeneration: bigint }>
    >`
      SELECT "tenantId", "leaseToken", "sourceGeneration"
      FROM shopcity_scheduler.claim_f7_work(
        ${new Date()}::timestamptz,
        ${configurationFingerprint},
        ${leaseToken},
        420
      )
    `;
    expect(claim?.tenantId).toBe(tenant.id);

    let rejected = false;
    try {
      await prisma.$transaction(
        async (tx) => {
          const [captured] = await tx.$queryRaw<
            Array<{ sourceGeneration: bigint }>
          >`
            SELECT shopcity_scheduler.capture_f7_generation(
              ${tenant.id}, ${leaseToken}
            ) AS "sourceGeneration"
          `;
          await prisma.branch.update({
            where: { id: branch.id },
            data: { timezone: 'Europe/London' },
          });
          const [acknowledged] = await tx.$queryRaw<
            Array<{ acknowledged: boolean }>
          >`
            SELECT shopcity_scheduler.acknowledge_f7_work(
              ${tenant.id},
              ${leaseToken},
              ${captured?.sourceGeneration},
              ${configurationFingerprint},
              ${new Date()}::timestamptz,
              ${new Date(Date.now() + 60 * 60 * 1000)}::timestamptz
            ) AS acknowledged
          `;
          if (!acknowledged?.acknowledged) {
            throw new Error('stale report generation CAS was rejected');
          }
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );
    } catch {
      rejected = true;
    }

    expect(rejected).toBe(true);
    const work = await prisma.reportMaterializationWork.findUniqueOrThrow({
      where: { tenantId: tenant.id },
    });
    expect(work.sourceGeneration).toBeGreaterThan(work.materializedGeneration);
  });

  it('backs off a failed tenant while continuing to a healthy tenant and retrying fairly', async () => {
    const failedTenantId = '00000000-0000-4000-8000-000000000001';
    const healthyTenantId = '00000000-0000-4000-8000-000000000002';
    await prisma.tenant.createMany({
      data: [
        { id: failedTenantId, name: 'Retry Tenant' },
        { id: healthyTenantId, name: 'Healthy Tenant' },
      ],
    });
    const configurationFingerprint =
      reportMaterializer.f7ConfigurationFingerprint();
    const firstNow = new Date(Date.now() + 1_000);
    const firstToken = randomUUID();
    const [firstClaim] = await prisma.$queryRaw<
      Array<{ tenantId: string; leaseToken: string; sourceGeneration: bigint }>
    >`
      SELECT "tenantId", "leaseToken", "sourceGeneration"
      FROM shopcity_scheduler.claim_f7_work(
        ${firstNow}::timestamptz,
        ${configurationFingerprint},
        ${firstToken},
        420
      )
    `;
    expect(firstClaim?.tenantId).toBe(failedTenantId);

    const [firstFailure] = await prisma.$queryRaw<
      Array<{ recorded: boolean; retry_count: number; next_attempt_at: Date }>
    >`
      SELECT * FROM shopcity_scheduler.fail_f7_work(
        ${failedTenantId}, ${firstToken}, ${firstNow}::timestamptz, 'TestError'
      )
    `;
    expect(firstFailure).toMatchObject({ recorded: true, retry_count: 1 });
    expect(firstFailure?.next_attempt_at.getTime()).toBeGreaterThan(
      firstNow.getTime(),
    );

    const healthyToken = randomUUID();
    const [healthyClaim] = await prisma.$queryRaw<
      Array<{ tenantId: string; leaseToken: string; sourceGeneration: bigint }>
    >`
      SELECT "tenantId", "leaseToken", "sourceGeneration"
      FROM shopcity_scheduler.claim_f7_work(
        ${firstNow}::timestamptz,
        ${configurationFingerprint},
        ${healthyToken},
        420
      )
    `;
    expect(healthyClaim?.tenantId).toBe(healthyTenantId);

    const idleEligible = await prisma.$queryRaw<Array<{ eligible: boolean }>>`
      SELECT shopcity_scheduler.f7_has_eligible_work(
        ${firstNow}::timestamptz, ${configurationFingerprint}
      ) AS eligible
    `;
    expect(idleEligible[0]?.eligible).toBe(false);

    const [requeued] = await prisma.$queryRaw<Array<{ requeued: boolean }>>`
      SELECT shopcity_scheduler.requeue_f7_work(
        ${failedTenantId}, 'authorized local recovery test'
      ) AS requeued
    `;
    expect(requeued?.requeued).toBe(true);
    const [recoveryAudit] = await prisma.$queryRaw<
      Array<{ requestedBy: string; reason: string }>
    >`
      SELECT "requestedBy", "reason"
      FROM shopcity_scheduler.report_materialization_recovery_audit
      WHERE "tenantId" = ${failedTenantId}
      ORDER BY "id" DESC
      LIMIT 1
    `;
    expect(recoveryAudit?.reason).toBe('authorized local recovery test');
    expect(recoveryAudit?.requestedBy).toBeTruthy();
    await expect(
      prisma.$executeRaw`
        UPDATE shopcity_scheduler.report_materialization_recovery_audit
        SET "reason" = 'tampered'
        WHERE "tenantId" = ${failedTenantId}
      `,
    ).rejects.toThrow('F7 recovery audit is append-only');
    await expect(
      prisma.$executeRaw`
        DELETE FROM shopcity_scheduler.report_materialization_recovery_audit
        WHERE "tenantId" = ${failedTenantId}
      `,
    ).rejects.toThrow('F7 recovery audit is append-only');
    await expect(
      prisma.$executeRaw`
        TRUNCATE shopcity_scheduler.report_materialization_recovery_audit
      `,
    ).rejects.toThrow('F7 recovery audit is append-only');

    const retryToken = randomUUID();
    const [retryClaim] = await prisma.$queryRaw<
      Array<{ tenantId: string; leaseToken: string; sourceGeneration: bigint }>
    >`
      SELECT "tenantId", "leaseToken", "sourceGeneration"
      FROM shopcity_scheduler.claim_f7_work(
        ${new Date()}::timestamptz,
        ${configurationFingerprint},
        ${retryToken},
        420
      )
    `;
    expect(retryClaim?.tenantId).toBe(failedTenantId);

    const work = await prisma.reportMaterializationWork.findUniqueOrThrow({
      where: { tenantId: failedTenantId },
    });
    expect(work.consecutiveFailures).toBe(1);
    expect(work.lastFailureCategory).toBe('TestError');
    expect(work.leaseToken).toBe(retryToken);
  });

  it('rebuilds report rows from authoritative source data', async () => {
    const fixture = await createEarnFixture(
      prisma,
      tenant.id,
      branch.id,
      cashier.id,
      'POS-REPORT-0001',
    );

    const now = Date.now();
    const occurredAt = new Date(now - 60 * 60 * 1000).toISOString();
    await prisma.customer.update({
      where: { id: fixture.customer.id },
      data: { createdAt: new Date(now - 90 * 60 * 1000) },
    });
    const initialMaterializedAt = new Date(now - 2 * 60 * 60 * 1000);
    const finalMaterializedAt = new Date(now + 60 * 60 * 1000);
    const expectedReportDate = toReportDateUtc(occurredAt, 'Africa/Lagos');
    const expectedAsOfReportDate = toReportDateUtc(
      finalMaterializedAt.toISOString(),
      'Africa/Lagos',
    );
    const earn = await loyaltyService.earn(
      tenant.id,
      makeContext(
        {
          id: cashier.id,
          tenantId: tenant.id,
          branchId: branch.id,
          role: UserRole.CASHIER,
        },
        fixture.device.id,
      ),
      'report-materialization-earn-1',
      {
        posReceiptNumber: fixture.posReceiptNumber,
        cardSerialNumber: fixture.card.barcodeValue,
        purchaseAmountKobo: 1_000_000,
        occurredAt,
      },
    );

    await reportMaterializer.materializeTenant(tenant.id, {
      materializedAt: initialMaterializedAt,
      asOf: initialMaterializedAt,
    });

    const summaryBefore = await prisma.reportDailyFinancialSummary.findMany({
      where: { tenantId: tenant.id, scope: 'TENANT', scopeKey: tenant.id },
    });
    const customerSnapshotBefore = await prisma.reportCustomerSnapshot.findMany(
      {
        where: {
          tenantId: tenant.id,
          scope: 'TENANT',
          scopeKey: tenant.id,
          customerId: fixture.customer.id,
        },
      },
    );
    const liabilityRowsBefore = await prisma.reportLiabilityBucket.findMany({
      where: { tenantId: tenant.id, scope: 'TENANT', scopeKey: tenant.id },
    });
    const cashierRowsBefore = await prisma.reportCashierDailySummary.findMany({
      where: { tenantId: tenant.id, scope: 'TENANT', scopeKey: tenant.id },
    });
    const redemptionRowsBefore =
      await prisma.reportRedemptionDailySummary.findMany({
        where: { tenantId: tenant.id, scope: 'TENANT', scopeKey: tenant.id },
      });
    const smsRowsBefore = await prisma.reportSmsDailySummary.findMany({
      where: { tenantId: tenant.id, scope: 'TENANT', scopeKey: tenant.id },
    });
    const stateRowsBefore = await prisma.reportMaterializationState.findMany({
      where: { tenantId: tenant.id, scope: 'TENANT', scopeKey: tenant.id },
    });

    expect(summaryBefore).toHaveLength(1);
    expect(summaryBefore[0]).toMatchObject({
      reportDate: toReportDateUtc(
        initialMaterializedAt.toISOString(),
        'Africa/Lagos',
      ),
      transactionCount: 0,
      loyaltyPurchaseValueKobo: BigInt(0),
      creditIssuedKobo: BigInt(0),
      outstandingLiabilityKobo: BigInt(0),
    });
    expect(customerSnapshotBefore).toHaveLength(0);
    expect(liabilityRowsBefore).toHaveLength(0);
    expect(cashierRowsBefore).toHaveLength(0);
    expect(redemptionRowsBefore).toHaveLength(0);
    expect(smsRowsBefore).toHaveLength(0);
    expect(stateRowsBefore).toHaveLength(1);
    expect(stateRowsBefore[0]).toMatchObject({
      status: 'COMPLETED',
      materializedAt: initialMaterializedAt,
    });

    await reportMaterializer.materializeTenant(tenant.id, {
      materializedAt: finalMaterializedAt,
      asOf: finalMaterializedAt,
    });

    const [
      summary,
      cashierRows,
      customerSnapshot,
      liabilityRows,
      redemptionRows,
      smsRows,
      stateRows,
    ] = await Promise.all([
      prisma.reportDailyFinancialSummary.findMany({
        where: { tenantId: tenant.id, scope: 'TENANT', scopeKey: tenant.id },
      }),
      prisma.reportCashierDailySummary.findMany({
        where: { tenantId: tenant.id, scope: 'TENANT', scopeKey: tenant.id },
      }),
      prisma.reportCustomerSnapshot.findMany({
        where: {
          tenantId: tenant.id,
          scope: 'TENANT',
          scopeKey: tenant.id,
          customerId: fixture.customer.id,
        },
      }),
      prisma.reportLiabilityBucket.findMany({
        where: { tenantId: tenant.id, scope: 'TENANT', scopeKey: tenant.id },
      }),
      prisma.reportRedemptionDailySummary.findMany({
        where: { tenantId: tenant.id, scope: 'TENANT', scopeKey: tenant.id },
      }),
      prisma.reportSmsDailySummary.findMany({
        where: { tenantId: tenant.id, scope: 'TENANT', scopeKey: tenant.id },
      }),
      prisma.reportMaterializationState.findMany({
        where: { tenantId: tenant.id, scope: 'TENANT', scopeKey: tenant.id },
      }),
    ]);

    const expectedReportDates = new Set([
      expectedReportDate.toISOString(),
      expectedAsOfReportDate.toISOString(),
    ]);
    expect(summary).toHaveLength(expectedReportDates.size);
    const activitySummary = summary.find(
      (row) => row.reportDate.getTime() === expectedReportDate.getTime(),
    );
    const currentSnapshot = summary.find(
      (row) => row.reportDate.getTime() === expectedAsOfReportDate.getTime(),
    );
    expect(activitySummary).toMatchObject({
      reportDate: expectedReportDate,
      registeredCustomers: 1,
      activeCustomers: 1,
      transactionCount: 1,
      loyaltyPurchaseValueKobo: BigInt(1_000_000),
      creditIssuedKobo: BigInt(20_000),
      creditRedeemedKobo: BigInt(0),
      outstandingLiabilityKobo: BigInt(20_000),
    });
    expect(currentSnapshot).toMatchObject({
      reportDate: expectedAsOfReportDate,
      outstandingLiabilityKobo: BigInt(20_000),
    });
    if (expectedAsOfReportDate.getTime() !== expectedReportDate.getTime()) {
      expect(currentSnapshot).toMatchObject({
        transactionCount: 0,
        loyaltyPurchaseValueKobo: BigInt(0),
        creditIssuedKobo: BigInt(0),
      });
    }

    expect(cashierRows).toHaveLength(1);
    expect(cashierRows[0]).toMatchObject({
      reportDate: expectedReportDate,
      branchId: branch.id,
      cashierId: cashier.id,
      transactionCount: 1,
      purchaseValueKobo: BigInt(1_000_000),
      creditIssuedKobo: BigInt(20_000),
      redemptionCount: 0,
      redemptionValueKobo: BigInt(0),
    });

    expect(customerSnapshot).toHaveLength(1);
    expect(customerSnapshot[0]).toMatchObject({
      purchaseValueKobo: BigInt(1_000_000),
      currentBalanceKobo: BigInt(20_000),
      visitCount: 1,
      dormant: false,
    });

    expect(liabilityRows).toHaveLength(1);
    expect(liabilityRows[0]?.outstandingKobo).toBe(BigInt(20_000));
    expect(redemptionRows).toHaveLength(0);

    expect(smsRows).toHaveLength(1);
    expect(smsRows[0]).toMatchObject({
      queuedCount: 1,
      sentCount: 0,
      deliveredCount: 0,
      failedCount: 0,
      suppressedCount: 0,
    });

    expect(stateRows).toHaveLength(1);
    expect(stateRows[0]).toMatchObject({
      status: 'COMPLETED',
      materializedAt: finalMaterializedAt,
    });

    expect(
      await prisma.reportDailyFinancialSummary.count({
        where: { tenantId: tenant.id, scope: 'TENANT', scopeKey: tenant.id },
      }),
    ).toBe(expectedReportDates.size);
    expect(
      await prisma.reportCustomerSnapshot.count({
        where: {
          tenantId: tenant.id,
          scope: 'TENANT',
          scopeKey: tenant.id,
          customerId: fixture.customer.id,
        },
      }),
    ).toBe(1);
    expect(
      await prisma.reportSmsDailySummary.count({
        where: { tenantId: tenant.id, scope: 'TENANT', scopeKey: tenant.id },
      }),
    ).toBe(1);

    expect(earn.creditKobo).toBe(20_000);
  }, 120000);

  it('excludes next-local-day activity from the prior day liability snapshot', async () => {
    const reportDate = toReportDateUtc(
      new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
      'Africa/Lagos',
    );
    const firstOccurredAt = new Date(
      reportDate.getTime() + 22 * 60 * 60 * 1000,
    );
    const nextLocalDayOccurredAt = new Date(
      reportDate.getTime() + 23.5 * 60 * 60 * 1000,
    );
    const firstFixture = await createEarnFixture(
      prisma,
      tenant.id,
      branch.id,
      cashier.id,
      'POS-REPORT-BOUNDARY-1',
    );
    const secondFixture = await createEarnFixture(
      prisma,
      tenant.id,
      branch.id,
      cashier.id,
      'POS-REPORT-BOUNDARY-2',
    );
    const context = (deviceId: string) =>
      makeContext(
        {
          id: cashier.id,
          tenantId: tenant.id,
          branchId: branch.id,
          role: UserRole.SUPERVISOR,
        },
        deviceId,
      );

    await loyaltyService.earn(
      tenant.id,
      context(firstFixture.device.id),
      'report-boundary-earn-1',
      {
        posReceiptNumber: firstFixture.posReceiptNumber,
        cardSerialNumber: firstFixture.card.barcodeValue,
        purchaseAmountKobo: 1_000_000,
        occurredAt: firstOccurredAt.toISOString(),
        overrideReason: 'Historical report boundary fixture',
      },
    );
    await loyaltyService.earn(
      tenant.id,
      context(secondFixture.device.id),
      'report-boundary-earn-2',
      {
        posReceiptNumber: secondFixture.posReceiptNumber,
        cardSerialNumber: secondFixture.card.barcodeValue,
        purchaseAmountKobo: 1_000_000,
        occurredAt: nextLocalDayOccurredAt.toISOString(),
        overrideReason: 'Historical report boundary fixture',
      },
    );

    const asOf = new Date();
    await reportMaterializer.materializeTenant(tenant.id, {
      materializedAt: asOf,
      asOf,
    });

    const row = await prisma.reportDailyFinancialSummary.findFirst({
      where: {
        tenantId: tenant.id,
        scope: 'TENANT',
        scopeKey: tenant.id,
        reportDate,
      },
    });
    expect(row).toMatchObject({
      reportDate,
      outstandingLiabilityKobo: BigInt(20_000),
    });
  }, 120000);

  it('includes card-linked replacement SMS in branch reports', async () => {
    const fixture = await createEarnFixture(
      prisma,
      tenant.id,
      branch.id,
      cashier.id,
      'POS-REPORT-CARD-SMS',
    );
    const queuedAt = new Date();
    const event = await prisma.outboxEvent.create({
      data: {
        tenantId: tenant.id,
        aggregateType: 'card',
        aggregateId: fixture.card.id,
        eventType: 'sms.send',
        payload: { kind: 'card.replaced' },
        status: 'COMPLETED',
        processedAt: queuedAt,
      },
    });
    await prisma.smsMessage.create({
      data: {
        tenantId: tenant.id,
        cardId: fixture.card.id,
        outboxEventId: event.id,
        phoneE164: fixture.customer.phoneE164,
        template: 'card-replaced',
        payload: { kind: 'card.replaced' },
        status: 'SENT',
        queuedAt,
        sentAt: new Date(queuedAt.getTime() + 1000),
      },
    });

    await reportMaterializer.materializeBranch(tenant.id, branch.id, {
      materializedAt: new Date(queuedAt.getTime() + 2000),
      asOf: new Date(queuedAt.getTime() + 2000),
    });

    const rows = await prisma.reportSmsDailySummary.findMany({
      where: {
        tenantId: tenant.id,
        scope: 'BRANCH',
        scopeKey: branch.id,
      },
    });
    expect(rows).toEqual(
      expect.arrayContaining([expect.objectContaining({ sentCount: 1 })]),
    );
    expect(rows.reduce((sum, row) => sum + row.sentCount, 0)).toBeGreaterThan(
      0,
    );
  }, 120000);
});

async function createStaffUser(
  prisma: PrismaService,
  tenantId: string,
  branchId: string,
  role: UserRole,
  username: string,
) {
  return prisma.user.create({
    data: {
      id: randomUUID(),
      tenantId,
      branchId,
      username,
      role,
      status: 'ACTIVE',
    },
  });
}

async function createEarnFixture(
  prisma: PrismaService,
  tenantId: string,
  branchId: string,
  cashierId: string,
  receiptNumber: string,
) {
  const device = await prisma.device.create({
    data: createAttestedDeviceData({
      id: randomUUID(),
      tenantId,
      branchId,
      name: `Device-${receiptNumber}`,
      fingerprintHash: `fingerprint-${receiptNumber}`,
      status: 'ACTIVE',
    }),
  });

  const customer = await prisma.customer.create({
    data: {
      id: randomUUID(),
      tenantId,
      branchId,
      fullName: `Customer ${receiptNumber}`,
      phoneE164: `+23480123${Math.floor(Math.random() * 1_000_000)
        .toString()
        .padStart(6, '0')}`,
      isStaff: false,
      status: 'ACTIVE',
      registeredByTenantId: tenantId,
      registeredBy: cashierId,
    },
  });

  const card = await prisma.card.create({
    data: {
      id: randomUUID(),
      tenantId,
      customerId: customer.id,
      barcodeValue: `CARD-${receiptNumber}`,
      status: 'ACTIVE',
      issuedByTenantId: tenantId,
      issuedBy: cashierId,
    },
  });

  return {
    device,
    customer,
    card,
    posReceiptNumber: receiptNumber,
  };
}

function toReportDateUtc(value: string, timeZone: string): Date {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(value));

  const year = Number(parts.find((part) => part.type === 'year')?.value);
  const month = Number(parts.find((part) => part.type === 'month')?.value);
  const day = Number(parts.find((part) => part.type === 'day')?.value);

  return new Date(
    `${year.toString().padStart(4, '0')}-${month
      .toString()
      .padStart(2, '0')}-${day.toString().padStart(2, '0')}T00:00:00.000Z`,
  );
}

function makeContext(
  user: {
    id: string;
    tenantId: string;
    branchId: string | null;
    role: UserRole;
  },
  deviceId?: string,
): {
  session: {
    id: string;
    userId: string;
    deviceId: string | null;
    sessionTokenHash: string;
    csrfTokenHash: string;
    status: 'ACTIVE';
    expiresAt: Date;
    revokedAt: Date | null;
    lastUsedAt: Date;
    createdAt: Date;
    updatedAt: Date;
  };
  user: {
    id: string;
    tenantId: string;
    branchId: string | null;
    username: string;
    role: UserRole;
    status: 'ACTIVE';
    createdAt: Date;
    updatedAt: Date;
    lastLoginAt: Date | null;
    supabaseAuthId: string | null;
    tenant: null;
    branch: null;
  };
} {
  const now = new Date();

  return {
    session: {
      id: randomUUID(),
      userId: user.id,
      deviceId: deviceId ?? null,
      sessionTokenHash: 'session-token-hash',
      csrfTokenHash: 'csrf-token-hash',
      status: 'ACTIVE',
      expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
      revokedAt: null,
      lastUsedAt: now,
      createdAt: now,
      updatedAt: now,
    },
    user: {
      id: user.id,
      tenantId: user.tenantId,
      branchId: user.branchId,
      username: `${user.role.toLowerCase()}@reporting.local`,
      role: user.role,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      lastLoginAt: now,
      supabaseAuthId: null,
      tenant: null,
      branch: null,
    },
  };
}
