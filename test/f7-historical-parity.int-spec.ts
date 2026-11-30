import { randomUUID } from 'node:crypto';
import { execSync } from 'node:child_process';
import {
  AdjustmentKind,
  LedgerEntryDirection,
  LedgerEntryStatus,
  LedgerEntryType,
  PrismaClient,
  ReceiptCaptureStatus,
  ReceiptReviewStatus,
  SmsMessageStatus,
  UserRole,
} from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { ReportMaterializerService } from '../src/modules/reports/report-materializer.service';
import { createAttestedDeviceData } from './support/device-attestation';

describe('Lagos historical seven-family report parity', () => {
  let container: Awaited<ReturnType<PostgreSqlContainer['start']>>;
  let prisma: PrismaClient;
  let reports: ReportMaterializerService;
  const tenantId = randomUUID();
  const branchId = randomUUID();
  const userId = randomUUID();
  const deviceId = randomUUID();
  const customerId = randomUUID();
  const cardId = randomUUID();
  const earnReceiptId = randomUUID();
  const earnLedgerId = randomUUID();
  const earnLotId = randomUUID();
  const adjustmentCreditLedgerId = randomUUID();
  const adjustmentCreditId = randomUUID();
  const adjustmentLotId = randomUUID();
  const redemptionReceiptId = randomUUID();
  const redemptionLedgerId = randomUUID();
  const redemptionId = randomUUID();
  const redemptionAllocationId = randomUUID();
  const reversalLedgerId = randomUUID();
  const adjustmentDebitLedgerId = randomUUID();
  const adjustmentDebitId = randomUUID();
  const adjustmentDebitAllocationId = randomUUID();
  const expiryLedgerId = randomUUID();
  const expiryId = randomUUID();
  const asOf = new Date('2026-06-15T12:00:00.000Z');
  const materializedAt = new Date('2026-06-15T12:05:00.000Z');
  const earnAt = new Date('2025-12-31T22:59:59.999Z');
  const adjustmentCreditAt = new Date('2024-03-11T15:00:00.000Z');
  const redemptionAt = new Date('2025-12-31T23:00:00.001Z');
  const reversalAt = new Date('2026-01-01T23:30:00.000Z');
  const adjustmentDebitAt = new Date('2026-01-02T12:00:00.000Z');
  const expiryAt = new Date('2025-03-11T15:00:00.000Z');

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16-alpine').start();
    const databaseUrl = container.getConnectionUri();
    execSync('npx prisma migrate deploy', {
      stdio: 'inherit',
      env: { ...process.env, DATABASE_URL: databaseUrl },
    });
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    await prisma.$connect();
    const config = new ConfigService({ SHOPCITY_TIMEZONE: 'Africa/Lagos' });
    reports = new ReportMaterializerService(prisma as never, config);

    await prisma.tenant.create({
      data: { id: tenantId, name: 'Parity tenant' },
    });
    await prisma.branch.create({
      data: {
        id: branchId,
        tenantId,
        name: 'Lagos parity branch',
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
        username: `parity-${userId}@local.test`,
        role: UserRole.CASHIER,
        status: 'ACTIVE',
      },
    });
    await prisma.device.create({
      data: createAttestedDeviceData({
        id: deviceId,
        tenantId,
        branchId,
        name: 'Parity test device',
        fingerprintHash: `parity-${deviceId}`,
        status: 'ACTIVE',
      }),
    });
    await prisma.customer.create({
      data: {
        id: customerId,
        tenantId,
        branchId,
        fullName: 'Synthetic historical customer',
        phoneE164: '+2348012345678',
        isStaff: false,
        status: 'ACTIVE',
        registeredByTenantId: tenantId,
        registeredBy: userId,
        createdAt: new Date('2024-03-01T03:00:00.000Z'),
      },
    });
    await prisma.card.create({
      data: {
        id: cardId,
        tenantId,
        customerId,
        barcodeValue: `PARITY-${cardId}`,
        status: 'ACTIVE',
        issuedByTenantId: tenantId,
        issuedBy: userId,
      },
    });

    await prisma.$transaction(async (tx) => {
      await tx.receipt.create({
        data: {
          id: earnReceiptId,
          tenantId,
          branchId,
          customerId,
          cardId,
          posReceiptNumber: 'PARITY-EARN-1',
          normalizedPosReceiptNumber: 'PARITY-EARN-1',
          receiptWeekStart: new Date('2025-12-29T00:00:00.000Z'),
          purchaseAmountKobo: 100_000n,
          occurredAt: earnAt,
          capturedByTenantId: tenantId,
          capturedBy: userId,
          captureStatus: ReceiptCaptureStatus.CAPTURED,
          reviewStatus: ReceiptReviewStatus.APPROVED,
          capturedAt: earnAt,
          approvedByTenantId: tenantId,
          approvedBy: userId,
          approvedAt: earnAt,
          createdAt: earnAt,
        },
      });
      await tx.loyaltyLedgerEntry.create({
        data: {
          id: earnLedgerId,
          tenantId,
          customerId,
          receiptId: earnReceiptId,
          type: LedgerEntryType.EARN,
          direction: LedgerEntryDirection.CREDIT,
          amountKobo: 2_000n,
          status: LedgerEntryStatus.CONFIRMED,
          correlationId: `parity-earn-${earnLedgerId}`,
          createdByTenantId: tenantId,
          createdBy: userId,
          effectiveAt: earnAt,
          createdAt: earnAt,
        },
      });
      await tx.creditLot.create({
        data: {
          id: earnLotId,
          tenantId,
          customerId,
          earnLedgerEntryId: earnLedgerId,
          originalAmountKobo: 2_000n,
          remainingAmountKobo: 2_000n,
          earnedAt: earnAt,
          expiresAt: new Date('2026-12-31T22:59:59.999Z'),
          createdAt: earnAt,
        },
      });

      await tx.loyaltyLedgerEntry.create({
        data: {
          id: adjustmentCreditLedgerId,
          tenantId,
          customerId,
          type: LedgerEntryType.ADJUSTMENT,
          direction: LedgerEntryDirection.CREDIT,
          amountKobo: 500n,
          status: LedgerEntryStatus.CONFIRMED,
          correlationId: `parity-adjustment-credit-${adjustmentCreditLedgerId}`,
          createdByTenantId: tenantId,
          createdBy: userId,
          effectiveAt: adjustmentCreditAt,
          createdAt: adjustmentCreditAt,
        },
      });
      await tx.adjustment.create({
        data: {
          id: adjustmentCreditId,
          tenantId,
          customerId,
          kind: AdjustmentKind.CREDIT,
          amountKobo: 500n,
          reason: 'Synthetic historical credit adjustment',
          createdByTenantId: tenantId,
          createdBy: userId,
          ledgerEntryId: adjustmentCreditLedgerId,
          effectiveAt: adjustmentCreditAt,
          createdAt: adjustmentCreditAt,
        },
      });
      await tx.creditLot.create({
        data: {
          id: adjustmentLotId,
          tenantId,
          customerId,
          earnLedgerEntryId: adjustmentCreditLedgerId,
          originalAmountKobo: 500n,
          remainingAmountKobo: 500n,
          earnedAt: adjustmentCreditAt,
          expiresAt: expiryAt,
          createdAt: adjustmentCreditAt,
        },
      });

      await tx.receipt.create({
        data: {
          id: redemptionReceiptId,
          tenantId,
          branchId,
          customerId,
          cardId,
          deviceId,
          posReceiptNumber: 'PARITY-REDEEM-1',
          normalizedPosReceiptNumber: 'PARITY-REDEEM-1',
          receiptWeekStart: new Date('2025-12-29T00:00:00.000Z'),
          purchaseAmountKobo: 1_000n,
          occurredAt: redemptionAt,
          capturedByTenantId: tenantId,
          capturedBy: userId,
          captureStatus: ReceiptCaptureStatus.CAPTURED,
          reviewStatus: ReceiptReviewStatus.APPROVED,
          capturedAt: redemptionAt,
          approvedByTenantId: tenantId,
          approvedBy: userId,
          approvedAt: redemptionAt,
          createdAt: redemptionAt,
        },
      });
      await tx.loyaltyLedgerEntry.create({
        data: {
          id: redemptionLedgerId,
          tenantId,
          customerId,
          receiptId: redemptionReceiptId,
          type: LedgerEntryType.REDEEM,
          direction: LedgerEntryDirection.DEBIT,
          amountKobo: 300n,
          status: LedgerEntryStatus.CONFIRMED,
          correlationId: `parity-redeem-${redemptionLedgerId}`,
          createdByTenantId: tenantId,
          createdBy: userId,
          effectiveAt: redemptionAt,
          createdAt: redemptionAt,
        },
      });
      await tx.redemption.create({
        data: {
          id: redemptionId,
          tenantId,
          branchId,
          customerId,
          cardId,
          deviceId,
          receiptId: redemptionReceiptId,
          requestedByTenantId: tenantId,
          requestedBy: userId,
          requestedAmountKobo: 300n,
          basketAmountKobo: 1_000n,
          maximumAllowedKobo: 300n,
          confirmedAmountKobo: 300n,
          status: 'CONFIRMED',
          policyVersion: 'synthetic-v1',
          ledgerEntryId: redemptionLedgerId,
          requestedAt: redemptionAt,
          confirmedAt: redemptionAt,
          createdAt: redemptionAt,
        },
      });
      await tx.redemptionAllocation.create({
        data: {
          id: redemptionAllocationId,
          tenantId,
          redemptionId,
          redemptionLedgerEntryId: redemptionLedgerId,
          creditLotId: earnLotId,
          amountKobo: 300n,
          allocationOrder: 1,
          createdAt: redemptionAt,
        },
      });
      await tx.creditLot.update({
        where: { tenantId_id: { tenantId, id: earnLotId } },
        data: { remainingAmountKobo: { decrement: 300n } },
      });
      const adjustmentDebit = await tx.loyaltyLedgerEntry.create({
        data: {
          id: adjustmentDebitLedgerId,
          tenantId,
          customerId,
          type: LedgerEntryType.ADJUSTMENT,
          direction: LedgerEntryDirection.DEBIT,
          amountKobo: 100n,
          status: LedgerEntryStatus.CONFIRMED,
          correlationId: `parity-adjustment-debit-${adjustmentDebitLedgerId}`,
          createdByTenantId: tenantId,
          createdBy: userId,
          effectiveAt: adjustmentDebitAt,
          createdAt: adjustmentDebitAt,
        },
      });
      await tx.adjustment.create({
        data: {
          id: adjustmentDebitId,
          tenantId,
          customerId,
          kind: AdjustmentKind.DEBIT,
          amountKobo: 100n,
          reason: 'Synthetic historical debit adjustment',
          createdByTenantId: tenantId,
          createdBy: userId,
          ledgerEntryId: adjustmentDebit.id,
          effectiveAt: adjustmentDebitAt,
          createdAt: adjustmentDebitAt,
        },
      });
      await tx.redemptionAllocation.create({
        data: {
          id: adjustmentDebitAllocationId,
          tenantId,
          adjustmentId: adjustmentDebitId,
          redemptionLedgerEntryId: adjustmentDebitLedgerId,
          creditLotId: earnLotId,
          amountKobo: 100n,
          allocationOrder: 1,
          createdAt: adjustmentDebitAt,
        },
      });
      await tx.creditLot.update({
        where: { tenantId_id: { tenantId, id: earnLotId } },
        data: { remainingAmountKobo: { decrement: 100n } },
      });

      const expiryLedger = await tx.loyaltyLedgerEntry.create({
        data: {
          id: expiryLedgerId,
          tenantId,
          customerId,
          type: LedgerEntryType.EXPIRY,
          direction: LedgerEntryDirection.DEBIT,
          amountKobo: 500n,
          status: LedgerEntryStatus.CONFIRMED,
          correlationId: `parity-expiry-${expiryLedgerId}`,
          createdByTenantId: tenantId,
          createdBy: userId,
          effectiveAt: expiryAt,
          createdAt: expiryAt,
        },
      });
      await tx.creditExpiry.create({
        data: {
          id: expiryId,
          tenantId,
          customerId,
          creditLotId: adjustmentLotId,
          ledgerEntryId: expiryLedger.id,
          amountKobo: 500n,
          expiredAt: expiryAt,
          createdAt: expiryAt,
        },
      });
      await tx.creditLot.update({
        where: { tenantId_id: { tenantId, id: adjustmentLotId } },
        data: { remainingAmountKobo: 0n },
      });
    });

    // Record the valid historical reversal only after the confirmed settlement committed.
    await prisma.$transaction(async (tx) => {
      await tx.loyaltyLedgerEntry.create({
        data: {
          id: reversalLedgerId,
          tenantId,
          customerId,
          type: LedgerEntryType.REVERSAL,
          direction: LedgerEntryDirection.CREDIT,
          amountKobo: 300n,
          status: LedgerEntryStatus.CONFIRMED,
          correlationId: `parity-reversal-${reversalLedgerId}`,
          reversesEntryId: redemptionLedgerId,
          createdByTenantId: tenantId,
          createdBy: userId,
          effectiveAt: reversalAt,
          createdAt: reversalAt,
        },
      });
      await tx.allocationRestoration.create({
        data: {
          tenantId,
          allocationId: redemptionAllocationId,
          reversalLedgerEntryId: reversalLedgerId,
          amountKobo: 300n,
          createdAt: reversalAt,
        },
      });
      await tx.redemption.update({
        where: { tenantId_id: { tenantId, id: redemptionId } },
        data: { status: 'REVERSED', reversedAt: reversalAt },
      });
      await tx.creditLot.update({
        where: { tenantId_id: { tenantId, id: earnLotId } },
        data: { remainingAmountKobo: { increment: 300n } },
      });
    });

    const smsFacts = [
      { status: SmsMessageStatus.QUEUED as const },
      {
        status: SmsMessageStatus.SENT as const,
        sentAt: new Date('2025-12-31T23:30:00.000Z'),
      },
      {
        status: SmsMessageStatus.DELIVERED as const,
        sentAt: new Date('2025-12-31T23:30:00.000Z'),
        deliveredAt: new Date('2025-12-31T23:45:00.000Z'),
      },
      {
        status: SmsMessageStatus.FAILED as const,
        sentAt: new Date('2025-12-31T23:40:00.000Z'),
        failedAt: new Date('2025-12-31T23:50:00.000Z'),
        attempts: 3,
        deadLetteredAt: new Date('2026-01-02T12:00:00.000Z'),
      },
      {
        status: SmsMessageStatus.SUPPRESSED as const,
        suppressedAt: new Date('2026-01-01T01:00:00.000Z'),
      },
    ];
    for (const [index, fact] of smsFacts.entries()) {
      const smsId = randomUUID();
      const eventId = randomUUID();
      await prisma.outboxEvent.create({
        data: {
          id: eventId,
          tenantId,
          aggregateType: 'report-parity',
          aggregateId: smsId,
          eventType: 'sms.send',
          payload: { fixture: 'historical-report-parity' },
          status: 'COMPLETED',
          processedAt: earnAt,
          createdAt: earnAt,
        },
      });
      await prisma.smsMessage.create({
        data: {
          id: smsId,
          tenantId,
          receiptId: earnReceiptId,
          outboxEventId: eventId,
          cardId,
          phoneE164: '+2348012345678',
          template: `parity-${index}`,
          payload: { fixture: 'historical-report-parity' },
          status: fact.status,
          attempts: fact.attempts ?? 1,
          queuedAt: earnAt,
          sentAt: fact.sentAt,
          deliveredAt: fact.deliveredAt,
          failedAt: fact.failedAt,
          suppressedAt: fact.suppressedAt,
          deadLetteredAt: fact.deadLetteredAt,
          createdAt: earnAt,
        },
      });
    }
  }, 240000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await container?.stop();
  }, 120000);

  it('matches independently derived historical totals for all seven persisted output families', async () => {
    const fingerprint180 = reports.f7ConfigurationFingerprint(180);
    const fingerprint90 = reports.f7ConfigurationFingerprint(30);
    expect(fingerprint180).not.toBe(fingerprint90);

    await reports.materializeTenant(tenantId, {
      asOf,
      materializedAt,
      dormantCustomerDays: 180,
    });

    const branchFilter = { tenantId, scope: 'BRANCH', scopeKey: branchId };
    const [daily, cashier, customer, liability, redemption, sms, state] =
      await Promise.all([
        prisma.reportDailyFinancialSummary.findMany({
          where: branchFilter,
          orderBy: { reportDate: 'asc' },
        }),
        prisma.reportCashierDailySummary.findMany({
          where: branchFilter,
          orderBy: { reportDate: 'asc' },
        }),
        prisma.reportCustomerSnapshot.findMany({
          where: { ...branchFilter, customerId },
        }),
        prisma.reportLiabilityBucket.findMany({ where: branchFilter }),
        prisma.reportRedemptionDailySummary.findMany({ where: branchFilter }),
        prisma.reportSmsDailySummary.findMany({ where: branchFilter }),
        prisma.reportMaterializationState.findMany({ where: branchFilter }),
      ]);

    // Lagos boundary fixture: earning at 2025-12-31 22:59:59.999Z is one
    // millisecond before Lagos midnight; redemption at 23:00:00.001Z is one
    // millisecond after midnight. The reversal at 2026-01-01 23:30Z is after
    // Lagos midnight on Jan 2 but before UTC midnight. Independent totals are
    // 2,000 earned, 300 redeemed then reversed, 100 adjusted debit, 500 expired;
    // the Jan 1 close is 1,700 and final live liability is 1,900.
    const activityDay = daily.find(
      (row) => row.reportDate.toISOString() === '2025-12-31T00:00:00.000Z',
    );
    const expiryDay = daily.find(
      (row) => row.reportDate.toISOString() === '2025-03-11T00:00:00.000Z',
    );
    expect(activityDay).toMatchObject({
      registeredCustomers: 1,
      activeCustomers: 1,
      transactionCount: 1,
      loyaltyPurchaseValueKobo: 100_000n,
      creditIssuedKobo: 2_000n,
      creditRedeemedKobo: 0n,
      outstandingLiabilityKobo: 2_000n,
    });
    expect(expiryDay).toMatchObject({
      creditExpiredKobo: 500n,
      outstandingLiabilityKobo: 0n,
    });

    const reversalDay = cashier.find(
      (row) => row.reportDate.toISOString() === '2026-01-02T00:00:00.000Z',
    );
    expect(
      cashier.find(
        (row) => row.reportDate.toISOString() === '2025-12-31T00:00:00.000Z',
      ),
    ).toMatchObject({
      cashierId: userId,
      transactionCount: 1,
      purchaseValueKobo: 100_000n,
      creditIssuedKobo: 2_000n,
      reversalCount: 0,
    });
    expect(reversalDay).toMatchObject({ cashierId: userId, reversalCount: 1 });

    expect(customer).toHaveLength(1);
    expect(customer[0]).toMatchObject({
      purchaseValueKobo: 100_000n,
      currentBalanceKobo: 1_900n,
      visitCount: 1,
      dormant: false,
    });

    expect(liability).toHaveLength(1);
    expect(liability[0]).toMatchObject({
      expiryMonth: '2026-12',
      ageBucket: '90+',
      customerCount: 1,
      lotCount: 1,
      outstandingKobo: 1_900n,
    });

    // Verify the final two materialization families before checking the
    // independently calculated redemption close; the latter is expected 1,700.
    expect(sms).toHaveLength(1);
    expect(sms[0]).toMatchObject({
      reportDate: new Date('2025-12-31T00:00:00.000Z'),
      totalCount: 5,
      queuedCount: 1,
      sentCount: 1,
      deliveredCount: 1,
      failedCount: 1,
      suppressedCount: 1,
      retryCount: 2,
      deadLetterCount: 1,
    });
    expect(state).toHaveLength(1);
    expect(state[0]).toMatchObject({
      status: 'COMPLETED',
      asOf,
      materializedAt,
    });

    expect(redemption).toHaveLength(1);
    expect(redemption[0]).toMatchObject({
      reportDate: new Date('2026-01-01T00:00:00.000Z'),
      redemptionCount: 1,
      requestedKobo: 300n,
      confirmedKobo: 0n,
      reversedKobo: 300n,
      basketRatioBps: 0,
      lotsConsumed: 1,
      allocationCount: 1,
      endingBalanceKobo: 1_700n,
    });

    expect(sms).toHaveLength(1);
    expect(sms[0]).toMatchObject({
      reportDate: new Date('2025-12-31T00:00:00.000Z'),
      totalCount: 5,
      queuedCount: 1,
      sentCount: 1,
      deliveredCount: 1,
      failedCount: 1,
      suppressedCount: 1,
      retryCount: 2,
      deadLetterCount: 1,
    });

    expect(state).toHaveLength(1);
    expect(state[0]).toMatchObject({
      status: 'COMPLETED',
      asOf,
      materializedAt,
    });
  }, 120000);

  it('rebuilds report output after a dormant-threshold configuration change', async () => {
    const laterMaterializedAt = new Date('2026-06-15T12:10:00.000Z');
    await reports.materializeTenant(tenantId, {
      asOf,
      materializedAt: laterMaterializedAt,
      dormantCustomerDays: 180,
    });

    const branchFilter = { tenantId, scope: 'BRANCH', scopeKey: branchId };
    const shiftedDaily = await prisma.reportDailyFinancialSummary.findMany({
      where: branchFilter,
    });
    expect(
      shiftedDaily.find(
        (row) => row.reportDate.toISOString() === '2025-12-31T00:00:00.000Z',
      ),
    ).toMatchObject({
      transactionCount: 1,
      loyaltyPurchaseValueKobo: 100_000n,
      creditIssuedKobo: 2_000n,
    });
    expect(
      await prisma.reportSmsDailySummary.findMany({ where: branchFilter }),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          reportDate: new Date('2025-12-31T00:00:00.000Z'),
          totalCount: 5,
        }),
      ]),
    );
    expect(
      await prisma.reportLiabilityBucket.findMany({ where: branchFilter }),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          expiryMonth: '2026-12',
          outstandingKobo: 1_900n,
        }),
      ]),
    );

    const branch = await prisma.branch.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: branchId } },
      select: { timezone: true },
    });
    expect(branch.timezone).toBe('Africa/Lagos');
    const snapshot180 = await prisma.reportCustomerSnapshot.findFirstOrThrow({
      where: { ...branchFilter, customerId },
    });
    expect(snapshot180.dormant).toBe(false);
    await reports.materializeTenant(tenantId, {
      asOf,
      materializedAt: new Date('2026-06-15T12:15:00.000Z'),
      dormantCustomerDays: 30,
    });
    const snapshot90 = await prisma.reportCustomerSnapshot.findFirstOrThrow({
      where: { ...branchFilter, customerId },
    });
    expect(snapshot90).toMatchObject({
      dormant: true,
      currentBalanceKobo: 1_900n,
    });
  }, 120000);
});
