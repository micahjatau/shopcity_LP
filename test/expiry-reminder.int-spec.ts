import { randomUUID } from 'node:crypto';
import { execSync } from 'node:child_process';
import {
  LedgerEntryDirection,
  LedgerEntryStatus,
  LedgerEntryType,
  PrismaClient,
  ReceiptCaptureStatus,
  ReceiptReviewStatus,
  SmsMessageStatus,
  UserRole,
} from '@prisma/client';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { ExpiryReminderService } from '../src/modules/credit-expiry/expiry-reminder.service';
import { createAttestedDeviceData } from './support/device-attestation';

describe('expiry reminders (int)', () => {
  let pgContainer: Awaited<ReturnType<PostgreSqlContainer['start']>>;
  let prisma: PrismaClient;
  let databaseUrl: string;
  let reminderService: ExpiryReminderService;
  let fixture: Awaited<ReturnType<typeof createBaseFixture>>;

  beforeAll(async () => {
    pgContainer = await new PostgreSqlContainer('postgres:16-alpine').start();
    databaseUrl = pgContainer.getConnectionUri();

    execSync('npx prisma migrate deploy', {
      stdio: 'inherit',
      env: { ...process.env, DATABASE_URL: databaseUrl },
    });

    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    await prisma.$connect();
    reminderService = new ExpiryReminderService(prisma as never);
    fixture = await createBaseFixture(prisma);
  }, 120000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await pgContainer?.stop();
  }, 120000);

  it('aggregates multiple qualifying lots into one customer-day reminder and dedupes on repeat sweep', async () => {
    await createEarnCreditLot(
      prisma,
      fixture,
      2_000n,
      'REM-START',
      new Date('2027-08-01T00:00:00.000Z'),
    );
    await createEarnCreditLot(
      prisma,
      fixture,
      5_000n,
      'REM-A',
      new Date('2027-08-01T08:00:00.000Z'),
    );
    await createEarnCreditLot(
      prisma,
      fixture,
      7_000n,
      'REM-B',
      new Date('2027-08-01T10:00:00.000Z'),
    );
    await createEarnCreditLot(
      prisma,
      fixture,
      4_000n,
      'REM-END',
      new Date('2027-08-02T00:00:00.000Z'),
    );

    const now = new Date('2027-07-02T00:00:00.000Z');
    const [beforeWindow] = await prisma.$queryRaw<
      Array<{ eligible: boolean }>
    >`SELECT shopcity_scheduler.f2_has_eligible_work(${new Date('2027-07-01T23:59:59.999Z')}, 30) AS eligible`;
    expect(beforeWindow.eligible).toBe(false);
    const [eligible] = await prisma.$queryRaw<
      Array<{ eligible: boolean }>
    >`SELECT shopcity_scheduler.f2_has_eligible_work(${now}, 30) AS eligible`;
    expect(eligible.eligible).toBe(true);

    const concurrentResults = await Promise.all([
      reminderService.enqueueDueReminders({
        now,
        reminderDays: 30,
        batchSize: 10,
      }),
      reminderService.enqueueDueReminders({
        now,
        reminderDays: 30,
        batchSize: 10,
      }),
    ]);
    expect(concurrentResults).toEqual(
      expect.arrayContaining([
        { customers: 1, amountKobo: 14_000n },
        { customers: 0, amountKobo: 0n },
      ]),
    );

    const [afterWindow] = await prisma.$queryRaw<
      Array<{ eligible: boolean }>
    >`SELECT shopcity_scheduler.f2_has_eligible_work(${now}, 30) AS eligible`;
    expect(afterWindow.eligible).toBe(false);

    const reminders = await prisma.creditExpiryReminder.findMany({
      where: { tenantId: fixture.tenantId, customerId: fixture.customerId },
    });
    const smsMessages = await prisma.smsMessage.findMany({
      where: {
        tenantId: fixture.tenantId,
        template: 'credit-expiry-reminder-v1',
      },
    });

    expect(reminders).toHaveLength(1);
    expect(reminders[0].totalExpiringKobo).toBe(14_000n);
    expect(smsMessages).toHaveLength(1);
  }, 120000);

  it('keeps reminder evidence and SMS intents tenant-scoped', async () => {
    const firstFixture = await createBaseFixture(prisma);
    const secondFixture = await createBaseFixture(prisma);
    const reminderDate = new Date('2027-08-01T00:00:00.000Z');
    const tenantLots = [
      {
        fixture: firstFixture,
        amountKobo: 5_000n,
        prefix: 'REM-TENANT-ONE',
      },
      { fixture: secondFixture, amountKobo: 7_000n, prefix: 'REM-TENANT-TWO' },
    ];

    for (const tenantLot of tenantLots) {
      await createEarnCreditLot(
        prisma,
        tenantLot.fixture,
        tenantLot.amountKobo,
        tenantLot.prefix,
        new Date('2027-08-01T08:00:00.000Z'),
      );
    }

    await expect(
      reminderService.enqueueDueReminders({
        now: new Date('2027-07-02T00:00:00.000Z'),
        reminderDays: 30,
        batchSize: 10,
      }),
    ).resolves.toEqual({ customers: 2, amountKobo: 12_000n });

    const tenantIds = [firstFixture.tenantId, secondFixture.tenantId];
    const reminders = await prisma.creditExpiryReminder.findMany({
      where: { tenantId: { in: tenantIds }, reminderDate },
      select: { tenantId: true, customerId: true, totalExpiringKobo: true },
    });
    expect(reminders).toHaveLength(2);
    expect(reminders).toEqual(
      expect.arrayContaining([
        {
          tenantId: firstFixture.tenantId,
          customerId: firstFixture.customerId,
          totalExpiringKobo: 5_000n,
        },
        {
          tenantId: secondFixture.tenantId,
          customerId: secondFixture.customerId,
          totalExpiringKobo: 7_000n,
        },
      ]),
    );

    const smsRows = await prisma.smsMessage.findMany({
      where: {
        tenantId: { in: tenantIds },
        template: 'credit-expiry-reminder-v1',
      },
      select: { tenantId: true, outboxEventId: true, payload: true },
    });
    expect(smsRows).toHaveLength(2);
    for (const tenantLot of tenantLots) {
      const sms = smsRows.find(
        (row) => row.tenantId === tenantLot.fixture.tenantId,
      );
      expect(sms).toBeDefined();
      expect(sms?.payload).toMatchObject({
        customerId: tenantLot.fixture.customerId,
        totalExpiringKobo: tenantLot.amountKobo.toString(),
      });
      await expect(
        prisma.outboxEvent.findUniqueOrThrow({
          where: {
            tenantId_id: {
              tenantId: tenantLot.fixture.tenantId,
              id: sms!.outboxEventId,
            },
          },
          select: { tenantId: true, aggregateId: true, eventType: true },
        }),
      ).resolves.toEqual({
        tenantId: tenantLot.fixture.tenantId,
        aggregateId: tenantLot.fixture.customerId,
        eventType: 'sms.send',
      });
    }
  }, 120000);

  it('revalidates the balance after a lot changes between candidate selection and transaction', async () => {
    const staleFixture = await createBaseFixture(prisma);
    const lot = await createEarnCreditLot(
      prisma,
      staleFixture,
      5_000n,
      'REM-STALE-CANDIDATE',
      new Date('2027-08-01T08:00:00.000Z'),
    );
    const transaction = prisma.$transaction.bind(prisma);
    let candidateChanged = false;
    const interleavedPrisma = {
      $queryRaw: prisma.$queryRaw.bind(prisma),
      $transaction: async (
        callback: (...args: never[]) => Promise<unknown>,
      ) => {
        if (!candidateChanged) {
          candidateChanged = true;
          await consumeCreditLot(
            prisma,
            staleFixture,
            lot.id,
            2_000n,
            'REM-STALE-CANDIDATE-CONSUME',
          );
        }
        return transaction(callback as never);
      },
    };
    const interleavedReminderService = new ExpiryReminderService(
      interleavedPrisma as never,
    );

    await expect(
      interleavedReminderService.enqueueDueReminders({
        now: new Date('2027-07-02T00:00:00.000Z'),
        reminderDays: 30,
        batchSize: 10,
      }),
    ).resolves.toEqual({ customers: 1, amountKobo: 3_000n });
    expect(candidateChanged).toBe(true);

    const reminder = await prisma.creditExpiryReminder.findUniqueOrThrow({
      where: {
        tenantId_customerId_reminderDate: {
          tenantId: staleFixture.tenantId,
          customerId: staleFixture.customerId,
          reminderDate: new Date('2027-08-01T00:00:00.000Z'),
        },
      },
      include: { outboxEvent: true },
    });
    expect(reminder.totalExpiringKobo).toBe(3_000n);
    expect(reminder.outboxEvent.payload).toMatchObject({
      totalExpiringKobo: '3000',
    });
    await expect(
      prisma.smsMessage.count({
        where: {
          tenantId: staleFixture.tenantId,
          outboxEventId: reminder.outboxEventId,
          status: 'QUEUED',
        },
      }),
    ).resolves.toBe(1);
  }, 120000);

  it('excludes fully consumed lots and SMS failure does not alter lot validity', async () => {
    const lot = await createEarnCreditLot(
      prisma,
      fixture,
      9_000n,
      'REM-CONSUMED',
      new Date('2027-08-01T12:00:00.000Z'),
    );

    await consumeCreditLot(prisma, fixture, lot.id, 9_000n, 'REM-CONSUMED-RED');

    await expect(
      reminderService.enqueueDueReminders({
        now: new Date('2027-07-02T00:00:00.000Z'),
        reminderDays: 30,
        batchSize: 10,
      }),
    ).resolves.toEqual({ customers: 0, amountKobo: 0n });

    const validLot = await createEarnCreditLot(
      prisma,
      fixture,
      6_000n,
      'REM-FAIL',
      new Date('2027-08-01T14:00:00.000Z'),
    );

    await reminderService.enqueueDueReminders({
      now: new Date('2027-07-02T00:00:00.000Z'),
      reminderDays: 30,
      batchSize: 10,
    });

    const smsMessage = await prisma.smsMessage.findFirstOrThrow({
      where: {
        tenantId: fixture.tenantId,
        template: 'credit-expiry-reminder-v1',
      },
      orderBy: { createdAt: 'desc' },
    });

    await prisma.smsMessage.update({
      where: { id: smsMessage.id },
      data: {
        status: SmsMessageStatus.FAILED,
        failedAt: new Date('2027-07-02T01:00:00.000Z'),
      },
    });

    const refreshedLot = await prisma.creditLot.findUniqueOrThrow({
      where: { tenantId_id: { tenantId: fixture.tenantId, id: validLot.id } },
    });

    expect(refreshedLot.remainingAmountKobo).toBe(6_000n);
    expect(refreshedLot.expiresAt.toISOString()).toBe(
      '2027-08-01T14:00:00.000Z',
    );
  }, 120000);

  it('does not backfill a reminder date missed by the existing daily window', async () => {
    const missedFixture = await createBaseFixture(prisma);
    await createEarnCreditLot(
      prisma,
      missedFixture,
      5_000n,
      'REM-MISSED',
      new Date('2027-09-01T00:00:00.000Z'),
    );
    const now = new Date('2027-08-03T12:00:00.000Z');
    const [eligible] = await prisma.$queryRaw<
      Array<{ eligible: boolean }>
    >`SELECT shopcity_scheduler.f2_has_eligible_work(${now}, 30::integer) AS eligible`;

    expect(eligible.eligible).toBe(false);
    await expect(
      reminderService.enqueueDueReminders({
        now,
        reminderDays: 30,
        batchSize: 10,
      }),
    ).resolves.toEqual({ customers: 0, amountKobo: 0n });
    await expect(
      prisma.creditExpiryReminder.count({
        where: { tenantId: missedFixture.tenantId },
      }),
    ).resolves.toBe(0);
  }, 120000);

  it('matches reminder eligibility and Nest UTC-day boundaries across timezones and DST', async () => {
    const timezones = [
      'UTC',
      'Africa/Lagos',
      'Europe/Berlin',
      'Pacific/Auckland',
      'America/New_York',
    ];
    const instants = [
      new Date('2026-03-29T01:00:00.000Z'),
      new Date('2026-11-01T06:00:00.000Z'),
    ];

    for (const [timezoneIndex, timezone] of timezones.entries()) {
      const timezoneUrl = new URL(databaseUrl);
      timezoneUrl.searchParams.set('options', `-c TimeZone=${timezone}`);
      const timezonePrisma = new PrismaClient({
        datasources: { db: { url: timezoneUrl.toString() } },
      });
      await timezonePrisma.$connect();
      const timezoneReminderService = new ExpiryReminderService(
        timezonePrisma as never,
      );

      try {
        const [session] = await timezonePrisma.$queryRaw<
          Array<{ timezone: string }>
        >`SELECT current_setting('TimeZone') AS timezone`;
        expect(session.timezone).toBe(timezone);
        const reminderDays = 7 + timezoneIndex * 20;

        for (const now of instants) {
          const reminderDate = new Date(
            Date.UTC(
              now.getUTCFullYear(),
              now.getUTCMonth(),
              now.getUTCDate() + reminderDays,
            ),
          );
          const reminderDateEnd = new Date(
            reminderDate.getTime() + 24 * 60 * 60 * 1000,
          );
          const suffix = `${timezone.replace(/[^A-Za-z]/g, '')}-${now.getUTCMonth()}`;
          await createEarnCreditLot(
            prisma,
            fixture,
            1_000n,
            `${suffix}-before`,
            new Date(reminderDate.getTime() - 1),
          );
          await createEarnCreditLot(
            prisma,
            fixture,
            5_000n,
            `${suffix}-start`,
            reminderDate,
          );
          await createEarnCreditLot(
            prisma,
            fixture,
            2_000n,
            `${suffix}-end`,
            reminderDateEnd,
          );

          const [eligible] = await timezonePrisma.$queryRaw<
            Array<{ eligible: boolean }>
          >`SELECT shopcity_scheduler.f2_has_eligible_work(${now}, ${reminderDays}::integer) AS eligible`;
          expect(eligible.eligible).toBe(true);

          if (timezoneIndex === 0 && now === instants[0]) {
            await timezonePrisma.$executeRaw`SET enable_seqscan = off`;
            try {
              const indexPlan = await timezonePrisma.$queryRaw<
                Array<{ 'QUERY PLAN': string }>
              >`
                EXPLAIN (ANALYZE, BUFFERS)
                SELECT lot."tenantId", lot."customerId", customer."phoneE164"
                FROM public."CreditLot" AS lot
                JOIN public."Customer" AS customer
                  ON customer."tenantId" = lot."tenantId"
                 AND customer."id" = lot."customerId"
                WHERE lot."remainingAmountKobo" > 0
                  AND lot."expiresAt" >= (${reminderDate}::timestamptz AT TIME ZONE 'UTC')
                  AND lot."expiresAt" < (${reminderDateEnd}::timestamptz AT TIME ZONE 'UTC')
                  AND NOT EXISTS (
                    SELECT 1
                    FROM public."CreditExpiryReminder" AS reminder
                    WHERE reminder."tenantId" = lot."tenantId"
                      AND reminder."customerId" = lot."customerId"
                      AND reminder."reminderDate" = (${reminderDate}::timestamptz AT TIME ZONE 'UTC')
                  )
                GROUP BY lot."tenantId", lot."customerId", customer."phoneE164"
                ORDER BY lot."tenantId" ASC, lot."customerId" ASC
                LIMIT 10
              `;
              const indexPlanText = indexPlan
                .map((line) => line['QUERY PLAN'])
                .join('\n');
              expect(indexPlanText).toContain(
                'CreditLot_scheduler_expiry_due_idx',
              );
              console.info(
                'F2 forced synthetic eligibility plan:\n',
                indexPlanText,
              );
            } finally {
              await timezonePrisma.$executeRaw`SET enable_seqscan = on`;
            }
          }

          await expect(
            timezoneReminderService.enqueueDueReminders({
              now,
              reminderDays,
              batchSize: 10,
            }),
          ).resolves.toEqual({ customers: 1, amountKobo: 5_000n });

          const [eligibleAfter] = await timezonePrisma.$queryRaw<
            Array<{ eligible: boolean }>
          >`SELECT shopcity_scheduler.f2_has_eligible_work(${now}, ${reminderDays}::integer) AS eligible`;
          expect(eligibleAfter.eligible).toBe(false);
        }
      } finally {
        await timezonePrisma.$disconnect();
      }
    }
  }, 120000);
});

async function createBaseFixture(prisma: PrismaClient) {
  const tenantId = randomUUID();
  const branchId = randomUUID();
  const cashierUserId = randomUUID();
  const deviceId = randomUUID();
  const customerId = randomUUID();
  const cardId = randomUUID();

  await prisma.tenant.create({
    data: { id: tenantId, name: 'Reminder Tenant' },
  });
  await prisma.branch.create({
    data: {
      id: branchId,
      tenantId,
      name: 'Main Branch',
      timezone: 'Africa/Lagos',
      receiptWeekStartDay: 1,
      status: 'ACTIVE',
    },
  });
  await prisma.user.create({
    data: {
      id: cashierUserId,
      tenantId,
      branchId,
      username: `cashier-${tenantId}@shopcity.local`,
      role: UserRole.CASHIER,
      status: 'ACTIVE',
    },
  });
  await prisma.device.create({
    data: createAttestedDeviceData({
      id: deviceId,
      tenantId,
      branchId,
      name: 'Reminder Device',
      fingerprintHash: `reminder-device-${tenantId}`,
      status: 'ACTIVE',
    }),
  });
  await prisma.customer.create({
    data: {
      id: customerId,
      tenantId,
      branchId,
      fullName: 'Reminder Customer',
      phoneE164: `+2348${Math.floor(Math.random() * 1_000_000_000)
        .toString()
        .padStart(9, '0')}`,
      isStaff: false,
      status: 'ACTIVE',
      registeredByTenantId: tenantId,
      registeredBy: cashierUserId,
    },
  });
  await prisma.card.create({
    data: {
      id: cardId,
      tenantId,
      customerId,
      barcodeValue: `CARD-${tenantId}`,
      status: 'ACTIVE',
      issuedByTenantId: tenantId,
      issuedBy: cashierUserId,
    },
  });

  return { tenantId, branchId, cashierUserId, deviceId, customerId, cardId };
}

async function createEarnCreditLot(
  prisma: PrismaClient,
  fixture: Awaited<ReturnType<typeof createBaseFixture>>,
  amountKobo: bigint,
  prefix: string,
  expiresAt: Date,
) {
  const receiptId = randomUUID();
  const ledgerEntryId = randomUUID();
  const lotId = randomUUID();
  const earnedAt = new Date(expiresAt.getTime() - 365 * 24 * 60 * 60 * 1000);
  const receiptNumber = `${prefix}-${receiptId.slice(0, 8)}`;

  await prisma.$transaction(async (tx) => {
    await tx.receipt.create({
      data: {
        id: receiptId,
        tenantId: fixture.tenantId,
        branchId: fixture.branchId,
        customerId: fixture.customerId,
        cardId: fixture.cardId,
        deviceId: null,
        posReceiptNumber: receiptNumber,
        normalizedPosReceiptNumber: receiptNumber,
        receiptWeekStart: new Date('2026-07-27T00:00:00.000Z'),
        purchaseAmountKobo: amountKobo,
        occurredAt: earnedAt,
        capturedByTenantId: fixture.tenantId,
        capturedBy: fixture.cashierUserId,
        captureStatus: ReceiptCaptureStatus.CAPTURED,
        reviewStatus: ReceiptReviewStatus.APPROVED,
        capturedAt: earnedAt,
        approvedByTenantId: fixture.tenantId,
        approvedBy: fixture.cashierUserId,
        approvedAt: earnedAt,
      },
    });

    await tx.loyaltyLedgerEntry.create({
      data: {
        id: ledgerEntryId,
        tenantId: fixture.tenantId,
        customerId: fixture.customerId,
        receiptId,
        type: 'EARN',
        direction: 'CREDIT',
        amountKobo,
        status: 'CONFIRMED',
        correlationId: `earn-${prefix}-${randomUUID()}`,
        createdByTenantId: fixture.tenantId,
        createdBy: fixture.cashierUserId,
        effectiveAt: earnedAt,
      },
    });

    await tx.creditLot.create({
      data: {
        id: lotId,
        tenantId: fixture.tenantId,
        customerId: fixture.customerId,
        earnLedgerEntryId: ledgerEntryId,
        originalAmountKobo: amountKobo,
        remainingAmountKobo: amountKobo,
        earnedAt,
        expiresAt,
      },
    });
  });

  return { id: lotId };
}

async function consumeCreditLot(
  prisma: PrismaClient,
  fixture: Awaited<ReturnType<typeof createBaseFixture>>,
  creditLotId: string,
  amountKobo: bigint,
  prefix: string,
) {
  const receiptId = randomUUID();
  const redemptionId = randomUUID();
  const ledgerEntryId = randomUUID();
  const occurredAt = new Date('2027-01-02T10:00:00.000Z');
  const receiptNumber = `${prefix}-${receiptId.slice(0, 8)}`;

  await prisma.$transaction(async (tx) => {
    await tx.receipt.create({
      data: {
        id: receiptId,
        tenantId: fixture.tenantId,
        branchId: fixture.branchId,
        customerId: fixture.customerId,
        cardId: fixture.cardId,
        deviceId: null,
        posReceiptNumber: receiptNumber,
        normalizedPosReceiptNumber: receiptNumber,
        receiptWeekStart: new Date('2026-12-28T00:00:00.000Z'),
        purchaseAmountKobo: 30_000n,
        occurredAt,
        capturedByTenantId: fixture.tenantId,
        capturedBy: fixture.cashierUserId,
        captureStatus: ReceiptCaptureStatus.CAPTURED,
        reviewStatus: ReceiptReviewStatus.APPROVED,
        capturedAt: occurredAt,
        approvedByTenantId: fixture.tenantId,
        approvedBy: fixture.cashierUserId,
        approvedAt: occurredAt,
      },
    });

    await tx.loyaltyLedgerEntry.create({
      data: {
        id: ledgerEntryId,
        tenantId: fixture.tenantId,
        customerId: fixture.customerId,
        receiptId,
        type: LedgerEntryType.REDEEM,
        direction: LedgerEntryDirection.DEBIT,
        amountKobo,
        status: LedgerEntryStatus.CONFIRMED,
        correlationId: `redeem-${prefix}-${randomUUID()}`,
        createdByTenantId: fixture.tenantId,
        createdBy: fixture.cashierUserId,
        effectiveAt: occurredAt,
      },
    });

    await tx.redemption.create({
      data: {
        id: redemptionId,
        tenantId: fixture.tenantId,
        branchId: fixture.branchId,
        customerId: fixture.customerId,
        cardId: fixture.cardId,
        deviceId: fixture.deviceId,
        receiptId,
        requestedByTenantId: fixture.tenantId,
        requestedBy: fixture.cashierUserId,
        requestedAmountKobo: amountKobo,
        basketAmountKobo: 30_000n,
        maximumAllowedKobo: amountKobo,
        confirmedAmountKobo: amountKobo,
        status: 'CONFIRMED',
        policyVersion: 'policy-v1',
        ledgerEntryId,
        requestedAt: occurredAt,
        confirmedAt: occurredAt,
      },
    });

    await tx.redemptionAllocation.create({
      data: {
        id: randomUUID(),
        tenantId: fixture.tenantId,
        redemptionId,
        redemptionLedgerEntryId: ledgerEntryId,
        creditLotId,
        amountKobo,
        allocationOrder: 1,
      },
    });

    await tx.creditLot.update({
      where: { tenantId_id: { tenantId: fixture.tenantId, id: creditLotId } },
      data: { remainingAmountKobo: { decrement: amountKobo } },
    });
  });
}
