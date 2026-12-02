import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import type { PrismaService } from '../../database/prisma.service';
import { ReportMaterializerService } from './report-materializer.service';

describe('ReportMaterializerService', () => {
  it('fingerprints the reporting timezone deterministically for F7 eligibility', () => {
    const fingerprintFor = (timeZone: string) =>
      new ReportMaterializerService(
        {} as PrismaService,
        new ConfigService({ SHOPCITY_TIMEZONE: timeZone } as never),
      ).f7ConfigurationFingerprint();

    const lagosFingerprint = fingerprintFor('Africa/Lagos');
    expect(lagosFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(fingerprintFor('Africa/Lagos')).toBe(lagosFingerprint);
    expect(fingerprintFor('America/New_York')).not.toBe(lagosFingerprint);
  });

  it('bounds a tenant rebuild database transaction to 30 seconds', async () => {
    const tx = reportTxStub();
    const stateUpsert = jest.fn().mockResolvedValue(undefined);
    const prisma = prismaStub(tx, stateUpsert);
    const service = new ReportMaterializerService(prisma, configService());

    await service.rebuildTenant('tenant-1', {
      materializedAt: new Date('2026-08-10T12:00:00.000Z'),
      asOf: new Date('2026-08-10T12:00:00.000Z'),
    });

    const transactionMock = Reflect.get(prisma, '$transaction') as jest.Mock<
      unknown,
      unknown[]
    >;
    expect(transactionMock).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      maxWait: 10_000,
      timeout: 30_000,
    });
  });

  it('stores only a safe error class in report failure state', async () => {
    const tx = reportTxStub();
    const stateUpsert = jest
      .fn<Promise<void>, [Prisma.ReportMaterializationStateUpsertArgs]>()
      .mockResolvedValue(undefined);
    const secretLikeError = new Error('sensitive connection header');
    const prisma = prismaStub(tx, stateUpsert);
    jest.spyOn(prisma, '$transaction').mockRejectedValue(secretLikeError);
    const service = new ReportMaterializerService(prisma, configService());

    await expect(
      service.rebuildTenant('tenant-1', {
        materializedAt: new Date('2026-08-10T12:00:00.000Z'),
        asOf: new Date('2026-08-10T12:00:00.000Z'),
      }),
    ).rejects.toBe(secretLikeError);

    expect(stateUpsert).toHaveBeenCalledTimes(2);
    const failedStateUpdate = stateUpsert.mock.calls[1]?.[0].update;
    expect(failedStateUpdate?.status).toBe('FAILED');
    expect(failedStateUpdate?.lastError).toBe('Error');
    expect(JSON.stringify(stateUpsert.mock.calls[1])).not.toContain(
      'sensitive connection header',
    );
  });

  it('acknowledges the captured generation atomically with outputs and schedules local-midnight reconciliation', async () => {
    const tx = reportTxStub();
    tx.$queryRaw
      .mockResolvedValueOnce([{ sourceGeneration: 5n }])
      .mockResolvedValueOnce([{ acknowledged: true }]);
    const service = new ReportMaterializerService(
      prismaStub(tx, jest.fn().mockResolvedValue(undefined)),
      configService(),
    );
    const at = new Date('2026-08-10T12:00:00.000Z');
    const fingerprint = service.f7ConfigurationFingerprint();

    await service.rebuildTenant('tenant-1', {
      materializedAt: at,
      asOf: at,
      f7LeaseToken: 'lease-1',
      f7ConfigurationFingerprint: fingerprint,
    });

    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
    expect(tx.$queryRaw.mock.calls[0]?.[0].join(' ')).toContain(
      'capture_f7_generation',
    );
    const acknowledgementCall = tx.$queryRaw.mock.calls[1];
    expect(acknowledgementCall?.[0].join(' ')).toContain('acknowledge_f7_work');
    expect(acknowledgementCall?.[3]).toBe(5n);
    expect(acknowledgementCall?.[4]).toBe(fingerprint);
    expect((acknowledgementCall?.[6] as Date).toISOString()).toMatch(
      /^2026-08-10T23:00:00\./,
    );
    expect(tx.reportDailyFinancialSummary.createMany).toHaveBeenCalled();
  });

  it('schedules reconciliation at the next New York midnight across the spring DST transition', async () => {
    const tx = reportTxStub() as ReportTxStub & {
      branch: { findMany: jest.Mock };
    };
    tx.branch = {
      findMany: jest
        .fn()
        .mockResolvedValue([{ id: 'branch-1', timezone: 'America/New_York' }]),
    };
    tx.$queryRaw
      .mockResolvedValueOnce([{ sourceGeneration: 5n }])
      .mockResolvedValueOnce([{ acknowledged: true }]);
    const prisma = prismaStub(tx, jest.fn().mockResolvedValue(undefined));
    const service = new ReportMaterializerService(
      prisma,
      new ConfigService({ SHOPCITY_TIMEZONE: 'America/New_York' } as never),
    );
    const at = new Date('2026-03-08T06:30:00.000Z');

    await service.rebuildTenant('tenant-1', {
      materializedAt: at,
      asOf: at,
      f7LeaseToken: 'lease-dst',
      f7ConfigurationFingerprint: service.f7ConfigurationFingerprint(),
    });

    const acknowledgementCall = tx.$queryRaw.mock.calls[1];
    const nextReconciliationAt = acknowledgementCall?.[6] as Date;
    expect(
      Math.abs(
        nextReconciliationAt.getTime() -
          new Date('2026-03-09T04:00:00.000Z').getTime(),
      ),
    ).toBeLessThan(1_000);
  });

  it('uses the same tenant-wide advisory lock for tenant and branch materialization', async () => {
    const tx = reportTxStub();
    const stateUpsert = jest.fn().mockResolvedValue(undefined);
    const prisma = prismaStub(tx, stateUpsert);
    const service = new ReportMaterializerService(prisma, configService());

    await service.materializeTenant('tenant-1', {
      materializedAt: new Date('2026-08-10T12:00:00.000Z'),
      asOf: new Date('2026-08-10T12:00:00.000Z'),
    });
    await service.materializeBranch('tenant-1', 'branch-1', {
      materializedAt: new Date('2026-08-10T12:00:00.000Z'),
      asOf: new Date('2026-08-10T12:00:00.000Z'),
    });

    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
    const executeRawCalls = (tx.$executeRaw as { mock: { calls: unknown[][] } })
      .mock.calls;
    const firstLock = executeRawCalls[0]?.[0];
    const secondLock = executeRawCalls[1]?.[0];

    expect(firstLock).toStrictEqual(secondLock);
  });

  it('materializes tenant and branch reporting rows from authoritative source data', async () => {
    const tx = reportTxStub();
    const stateUpsert = jest.fn().mockResolvedValue(undefined);
    const prisma = prismaStub(tx, stateUpsert);
    const service = new ReportMaterializerService(prisma, configService());

    await service.materializeTenant('tenant-1', {
      materializedAt: new Date('2026-08-10T12:00:00.000Z'),
      asOf: new Date('2026-08-10T12:00:00.000Z'),
    });

    expect(stateUpsert).toHaveBeenCalled();
    expect(tx.$executeRaw).toHaveBeenCalled();
    expect(tx.reportDailyFinancialSummary.createMany).toHaveBeenCalled();

    const payload =
      tx.reportDailyFinancialSummary.createMany.mock.calls[0]?.[0].data;

    const tenantRow = payload.find((row) => row.scopeKey === 'tenant-1');
    const branchRow = payload.find((row) => row.scopeKey === 'branch-1');

    expect(tenantRow).toMatchObject({
      registeredCustomers: 1,
      transactionCount: 1,
      loyaltyPurchaseValueKobo: 1000n,
      creditIssuedKobo: 1000n,
      outstandingLiabilityKobo: 1000n,
    });
    expect(branchRow).toMatchObject({
      registeredCustomers: 1,
      transactionCount: 1,
      loyaltyPurchaseValueKobo: 1000n,
      creditIssuedKobo: 1000n,
      outstandingLiabilityKobo: 1000n,
    });
  });

  it('writes a current outstanding-balance snapshot on quiet business dates', async () => {
    const tx = reportTxStub();
    const stateUpsert = jest.fn().mockResolvedValue(undefined);
    const prisma = prismaStub(tx, stateUpsert);
    const service = new ReportMaterializerService(prisma, configService());
    const asOf = new Date('2026-08-12T12:00:00.000Z');

    await service.materializeTenant('tenant-1', {
      materializedAt: asOf,
      asOf,
    });

    const rows =
      tx.reportDailyFinancialSummary.createMany.mock.calls[0]?.[0].data;
    const currentBranchRow = rows.find(
      (row) =>
        row.scopeKey === 'branch-1' &&
        row.reportDate.toISOString().startsWith('2026-08-12'),
    );
    expect(currentBranchRow).toMatchObject({
      transactionCount: 0,
      loyaltyPurchaseValueKobo: 0n,
      creditIssuedKobo: 0n,
      outstandingLiabilityKobo: 1000n,
    });
  });

  it('reconstructs outstanding and expired liability from expiry evidence across as-of boundaries', async () => {
    const tx = reportTxStub();
    const stateUpsert = jest.fn().mockResolvedValue(undefined);
    const prisma = prismaStub(tx, stateUpsert, {
      creditExpiries: [
        {
          creditLotId: 'lot-1',
          amountKobo: 1000n,
          expiredAt: new Date('2026-09-10T10:00:00.000Z'),
        },
      ],
    });
    const service = new ReportMaterializerService(prisma, configService());

    await service.materializeTenant('tenant-1', {
      materializedAt: new Date('2026-09-09T12:00:00.000Z'),
      asOf: new Date('2026-09-09T12:00:00.000Z'),
    });

    const preExpiryRows =
      tx.reportDailyFinancialSummary.createMany.mock.calls[0]?.[0].data;
    const preExpiryTenantRow = preExpiryRows.find(
      (row) => row.scopeKey === 'tenant-1',
    );

    expect(preExpiryTenantRow).toMatchObject({
      creditExpiredKobo: 0n,
      outstandingLiabilityKobo: 1000n,
    });

    tx.reportDailyFinancialSummary.createMany.mockClear();

    await service.materializeTenant('tenant-1', {
      materializedAt: new Date('2026-09-11T12:00:00.000Z'),
      asOf: new Date('2026-09-11T12:00:00.000Z'),
    });

    const postExpiryRows =
      tx.reportDailyFinancialSummary.createMany.mock.calls[0]?.[0].data;
    const postExpiryTenantRow = postExpiryRows.find(
      (row) =>
        row.scopeKey === 'tenant-1' &&
        row.reportDate.toISOString().startsWith('2026-09-10'),
    );

    expect(postExpiryTenantRow).toMatchObject({
      creditExpiredKobo: 1000n,
      outstandingLiabilityKobo: 0n,
    });
  });

  it('uses the branch timezone when calculating historical day cutoffs', async () => {
    const tx = reportTxStub();
    const stateUpsert = jest.fn().mockResolvedValue(undefined);
    const prisma = prismaStub(tx, stateUpsert, {
      creditExpiries: [
        {
          creditLotId: 'lot-1',
          amountKobo: 1000n,
          expiredAt: new Date('2026-09-10T22:30:00.000Z'),
        },
        {
          creditLotId: 'lot-1',
          amountKobo: 500n,
          expiredAt: new Date('2026-09-10T23:30:00.000Z'),
        },
      ],
    });
    const service = new ReportMaterializerService(prisma, configService());

    await service.materializeTenant('tenant-1', {
      materializedAt: new Date('2026-09-11T12:00:00.000Z'),
      asOf: new Date('2026-09-11T12:00:00.000Z'),
    });

    const rows =
      tx.reportDailyFinancialSummary.createMany.mock.calls[0]?.[0].data;
    const sep10 = rows.find(
      (row) =>
        row.scopeKey === 'tenant-1' &&
        row.reportDate.toISOString().startsWith('2026-09-10'),
    );

    expect(sep10).toMatchObject({
      creditExpiredKobo: 1000n,
      outstandingLiabilityKobo: 0n,
    });
  });

  it('attributes card-linked SMS to the customer branch', async () => {
    const tx = reportTxStub();
    const stateUpsert = jest.fn().mockResolvedValue(undefined);
    const prisma = prismaStub(tx, stateUpsert, {
      smsMessages: [
        {
          id: 'replacement-sms',
          receiptId: null,
          card: { customer: { branchId: 'branch-1' } },
          status: 'SENT',
          attempts: 1,
          deadLetteredAt: null,
          queuedAt: new Date('2026-08-10T10:00:00.000Z'),
          createdAt: new Date('2026-08-10T10:00:00.000Z'),
          sentAt: new Date('2026-08-10T10:01:00.000Z'),
          deliveredAt: null,
          failedAt: null,
          suppressedAt: null,
        },
      ],
    });
    const service = new ReportMaterializerService(prisma, configService());

    await service.materializeBranch('tenant-1', 'branch-1', {
      materializedAt: new Date('2026-08-10T12:00:00.000Z'),
      asOf: new Date('2026-08-10T12:00:00.000Z'),
    });

    const rows = tx.reportSmsDailySummary.createMany.mock.calls[0]?.[0].data;
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          scopeKey: 'branch-1',
          sentCount: 1,
        }),
      ]),
    );
  });

  it('rebuilds redemption and SMS summaries from as-of status snapshots', async () => {
    const tx = reportTxStub();
    const stateUpsert = jest.fn().mockResolvedValue(undefined);
    const prisma = prismaStub(tx, stateUpsert);
    const prismaWithTransaction = {
      ...prisma,
      $transaction: jest.fn(
        async (callback: (client: ReportMaterializationTx) => Promise<void>) =>
          callback({
            ...tx,
            branch: {
              findMany: jest
                .fn()
                .mockResolvedValue([
                  { id: 'branch-1', timezone: 'Africa/Lagos' },
                ]),
            },
            customer: {
              findMany: jest.fn().mockResolvedValue([
                {
                  id: 'customer-1',
                  branchId: 'branch-1',
                  createdAt: new Date('2026-08-10T10:00:00.000Z'),
                },
              ]),
            },
            receipt: {
              findMany: jest.fn().mockResolvedValue([
                {
                  id: 'receipt-1',
                  branchId: 'branch-1',
                  customerId: 'customer-1',
                  capturedBy: 'cashier-1',
                  capturedAt: new Date('2026-08-10T10:00:00.000Z'),
                  occurredAt: new Date('2026-08-10T10:00:00.000Z'),
                  purchaseAmountKobo: 1000n,
                  normalizedPosReceiptNumber: 'POS-1',
                  receiptWeekStart: new Date('2026-08-10T00:00:00.000Z'),
                  captureStatus: 'CAPTURED',
                },
              ]),
            },
            loyaltyLedgerEntry: {
              findMany: jest.fn().mockResolvedValue([
                {
                  id: 'ledger-1',
                  customerId: 'customer-1',
                  receiptId: 'receipt-1',
                  type: 'EARN',
                  direction: 'CREDIT',
                  status: 'CONFIRMED',
                  amountKobo: 1000n,
                  createdBy: 'cashier-1',
                  createdAt: new Date('2026-08-10T10:00:00.000Z'),
                  effectiveAt: new Date('2026-08-10T10:00:00.000Z'),
                },
              ]),
            },
            creditLot: {
              findMany: jest.fn().mockResolvedValue([
                {
                  id: 'lot-1',
                  customerId: 'customer-1',
                  originalAmountKobo: 1000n,
                  earnedAt: new Date('2026-08-10T10:00:00.000Z'),
                  expiresAt: new Date('2026-09-10T10:00:00.000Z'),
                  earnLedgerEntryId: 'ledger-1',
                },
              ]),
            },
            redemption: {
              findMany: jest.fn().mockResolvedValue([
                {
                  id: 'redemption-1',
                  branchId: 'branch-1',
                  customerId: 'customer-1',
                  requestedAmountKobo: 2000n,
                  confirmedAmountKobo: 2000n,
                  status: 'REVERSED',
                  requestedAt: new Date('2026-08-10T10:00:00.000Z'),
                  confirmedAt: new Date('2026-08-10T11:00:00.000Z'),
                  rejectedAt: null,
                  reversedAt: new Date('2026-08-10T13:00:00.000Z'),
                },
              ]),
            },
            creditExpiry: {
              findMany: jest.fn().mockResolvedValue([]),
            },
            smsMessage: {
              findMany: jest.fn().mockResolvedValue([
                {
                  id: 'sms-1',
                  receiptId: 'receipt-1',
                  status: 'SENT',
                  queuedAt: new Date('2026-08-10T10:00:00.000Z'),
                  createdAt: new Date('2026-08-10T10:00:00.000Z'),
                  sentAt: new Date('2026-08-10T13:00:00.000Z'),
                  deliveredAt: null,
                  failedAt: new Date('2026-08-10T11:00:00.000Z'),
                  suppressedAt: null,
                },
              ]),
            },
            approval: {
              findMany: jest.fn().mockResolvedValue([]),
            },
            redemptionAllocation: {
              findMany: jest.fn().mockResolvedValue([]),
            },
            allocationRestoration: {
              findMany: jest.fn().mockResolvedValue([]),
            },
            auditLog: {
              findMany: jest.fn().mockResolvedValue([]),
            },
          }),
      ),
    } as unknown as PrismaService;
    const service = new ReportMaterializerService(
      prismaWithTransaction,
      configService(),
    );
    const asOf = new Date('2026-08-10T12:00:00.000Z');

    await service.materializeTenant('tenant-1', {
      materializedAt: asOf,
      asOf,
    });

    const redemptionRows =
      tx.reportRedemptionDailySummary.createMany.mock.calls[0]?.[0].data;
    const smsRows = tx.reportSmsDailySummary.createMany.mock.calls[0]?.[0].data;
    const dailyRows =
      tx.reportDailyFinancialSummary.createMany.mock.calls[0]?.[0].data;
    const tenantDailyRow = dailyRows.find((row) => row.scopeKey === 'tenant-1');

    expect(redemptionRows[0]).toMatchObject({
      pendingApprovalCount: 0,
      confirmedKobo: 2000n,
      reversedKobo: 0n,
    });
    expect(tenantDailyRow).toMatchObject({
      creditRedeemedKobo: 2000n,
    });
    expect(smsRows[0]).toMatchObject({
      queuedCount: 0,
      sentCount: 0,
      failedCount: 1,
    });
  });
});

function configService(): ConfigService {
  return new ConfigService({ SHOPCITY_TIMEZONE: 'Africa/Lagos' } as never);
}

type ReportMaterializationTx = {
  branch: {
    findMany: jest.Mock;
  };
  customer: {
    findMany: jest.Mock;
  };
  receipt: {
    findMany: jest.Mock;
  };
  loyaltyLedgerEntry: {
    findMany: jest.Mock;
  };
  creditLot: {
    findMany: jest.Mock;
  };
  redemption: {
    findMany: jest.Mock;
  };
  creditExpiry: {
    findMany: jest.Mock;
  };
  smsMessage: {
    findMany: jest.Mock;
  };
  approval: {
    findMany: jest.Mock;
  };
  redemptionAllocation: {
    findMany: jest.Mock;
  };
  allocationRestoration: {
    findMany: jest.Mock;
  };
  auditLog: {
    findMany: jest.Mock;
  };
};

function prismaStub(
  tx: ReportTxStub,
  stateUpsert: jest.Mock,
  options: {
    creditExpiries?: Array<{
      creditLotId: string;
      amountKobo: bigint;
      expiredAt: Date;
    }>;
    smsMessages?: Array<Record<string, unknown>>;
  } = {},
): PrismaService {
  return {
    branch: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ id: 'branch-1', timezone: 'Africa/Lagos' }]),
    },
    customer: {
      findMany: jest.fn().mockResolvedValue([
        {
          id: 'customer-1',
          branchId: 'branch-1',
          createdAt: new Date('2026-08-10T10:00:00.000Z'),
        },
      ]),
    },
    receipt: {
      findMany: jest.fn().mockResolvedValue([
        {
          id: 'receipt-1',
          branchId: 'branch-1',
          customerId: 'customer-1',
          capturedBy: 'cashier-1',
          capturedAt: new Date('2026-08-10T10:00:00.000Z'),
          occurredAt: new Date('2026-08-10T10:00:00.000Z'),
          purchaseAmountKobo: 1000n,
          normalizedPosReceiptNumber: 'POS-1',
          receiptWeekStart: new Date('2026-08-10T00:00:00.000Z'),
          captureStatus: 'CAPTURED',
        },
      ]),
    },
    loyaltyLedgerEntry: {
      findMany: jest.fn().mockResolvedValue([
        {
          id: 'ledger-1',
          customerId: 'customer-1',
          receiptId: 'receipt-1',
          type: 'EARN',
          direction: 'CREDIT',
          status: 'CONFIRMED',
          amountKobo: 1000n,
          createdBy: 'cashier-1',
          createdAt: new Date('2026-08-10T10:00:00.000Z'),
          effectiveAt: new Date('2026-08-10T10:00:00.000Z'),
        },
      ]),
    },
    creditLot: {
      findMany: jest.fn().mockResolvedValue([
        {
          id: 'lot-1',
          customerId: 'customer-1',
          originalAmountKobo: 1000n,
          earnedAt: new Date('2026-08-10T10:00:00.000Z'),
          expiresAt: new Date('2026-09-10T10:00:00.000Z'),
          earnLedgerEntryId: 'ledger-1',
        },
      ]),
    },
    redemption: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    creditExpiry: {
      findMany: jest.fn().mockResolvedValue(options.creditExpiries ?? []),
    },
    smsMessage: {
      findMany: jest.fn().mockResolvedValue(options.smsMessages ?? []),
    },
    approval: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    redemptionAllocation: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    allocationRestoration: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    auditLog: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    reportMaterializationState: {
      upsert: stateUpsert,
    },
    $executeRaw: jest.fn().mockResolvedValue(undefined),
    $transaction: jest.fn(
      async (callback: (client: unknown) => Promise<void>) =>
        callback({
          ...({
            branch: {
              findMany: jest
                .fn()
                .mockResolvedValue([
                  { id: 'branch-1', timezone: 'Africa/Lagos' },
                ]),
            },
            customer: {
              findMany: jest.fn().mockResolvedValue([
                {
                  id: 'customer-1',
                  branchId: 'branch-1',
                  createdAt: new Date('2026-08-10T10:00:00.000Z'),
                },
              ]),
            },
            receipt: {
              findMany: jest.fn().mockResolvedValue([
                {
                  id: 'receipt-1',
                  branchId: 'branch-1',
                  customerId: 'customer-1',
                  capturedBy: 'cashier-1',
                  capturedAt: new Date('2026-08-10T10:00:00.000Z'),
                  occurredAt: new Date('2026-08-10T10:00:00.000Z'),
                  purchaseAmountKobo: 1000n,
                  normalizedPosReceiptNumber: 'POS-1',
                  receiptWeekStart: new Date('2026-08-10T00:00:00.000Z'),
                  captureStatus: 'CAPTURED',
                },
              ]),
            },
            loyaltyLedgerEntry: {
              findMany: jest.fn().mockResolvedValue([
                {
                  id: 'ledger-1',
                  customerId: 'customer-1',
                  receiptId: 'receipt-1',
                  type: 'EARN',
                  direction: 'CREDIT',
                  status: 'CONFIRMED',
                  amountKobo: 1000n,
                  createdBy: 'cashier-1',
                  createdAt: new Date('2026-08-10T10:00:00.000Z'),
                  effectiveAt: new Date('2026-08-10T10:00:00.000Z'),
                },
              ]),
            },
            creditLot: {
              findMany: jest.fn().mockResolvedValue([
                {
                  id: 'lot-1',
                  customerId: 'customer-1',
                  originalAmountKobo: 1000n,
                  earnedAt: new Date('2026-08-10T10:00:00.000Z'),
                  expiresAt: new Date('2026-09-10T10:00:00.000Z'),
                  earnLedgerEntryId: 'ledger-1',
                },
              ]),
            },
            redemption: {
              findMany: jest.fn().mockResolvedValue([]),
            },
            creditExpiry: {
              findMany: jest
                .fn()
                .mockResolvedValue(options.creditExpiries ?? []),
            },
            smsMessage: {
              findMany: jest.fn().mockResolvedValue(options.smsMessages ?? []),
            },
            approval: {
              findMany: jest.fn().mockResolvedValue([]),
            },
            redemptionAllocation: {
              findMany: jest.fn().mockResolvedValue([]),
            },
            allocationRestoration: {
              findMany: jest.fn().mockResolvedValue([]),
            },
            auditLog: {
              findMany: jest.fn().mockResolvedValue([]),
            },
            reportMaterializationState: {
              upsert: stateUpsert,
            },
          } as const),
          ...tx,
        }),
    ),
  } as unknown as PrismaService;
}

function reportTxStub(): ReportTxStub {
  return {
    reportDailyFinancialSummary: reportTableStub(),
    reportCashierDailySummary: reportTableStub(),
    reportCustomerSnapshot: reportTableStub(),
    reportLiabilityBucket: reportTableStub(),
    reportRedemptionDailySummary: reportTableStub(),
    reportSmsDailySummary: reportTableStub(),
    reportMaterializationState: {
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      upsert: jest.fn().mockResolvedValue(undefined),
    },
    $executeRaw: jest.fn().mockResolvedValue(undefined),
    $queryRaw: jest
      .fn<Promise<unknown>, [TemplateStringsArray, ...unknown[]]>()
      .mockResolvedValue([]),
  };
}

function reportTableStub<
  T extends Record<string, unknown>,
>(): ReportTableStub<T> {
  const deleteMany = jest.fn().mockResolvedValue({ count: 0 });
  const createMany = jest.fn<Promise<{ count: number }>, [{ data: T[] }]>();
  createMany.mockResolvedValue({ count: 1 });

  return {
    deleteMany,
    createMany,
  };
}

type DailySummaryRow = {
  scopeKey: string;
  reportDate: Date;
  registeredCustomers: number;
  transactionCount: number;
  loyaltyPurchaseValueKobo: bigint;
  creditIssuedKobo: bigint;
  outstandingLiabilityKobo: bigint;
};

type ReportTableStub<T extends Record<string, unknown>> = {
  deleteMany: jest.Mock;
  createMany: jest.Mock<Promise<{ count: number }>, [{ data: T[] }]>;
};

type ReportTxStub = {
  reportDailyFinancialSummary: ReportTableStub<DailySummaryRow>;
  reportCashierDailySummary: ReportTableStub<Record<string, unknown>>;
  reportCustomerSnapshot: ReportTableStub<Record<string, unknown>>;
  reportLiabilityBucket: ReportTableStub<Record<string, unknown>>;
  reportRedemptionDailySummary: ReportTableStub<Record<string, unknown>>;
  reportSmsDailySummary: ReportTableStub<Record<string, unknown>>;
  reportMaterializationState: {
    deleteMany: jest.Mock;
    upsert: jest.Mock;
  };
  $executeRaw: jest.Mock;
  $queryRaw: jest.Mock<Promise<unknown>, [TemplateStringsArray, ...unknown[]]>;
};
