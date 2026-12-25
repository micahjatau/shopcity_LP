import { randomUUID } from 'node:crypto';
import { execSync } from 'node:child_process';
import {
  Prisma,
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
import { NotificationSubmissionService } from '../src/common/notifications/notification-submission.service';
import { createAttestedDeviceData } from './support/device-attestation';

describe('expiry reminders (int)', () => {
  let pgContainer: Awaited<ReturnType<PostgreSqlContainer['start']>>;
  let prisma: PrismaClient;
  let reminderService: ExpiryReminderService;
  let fixture: Awaited<ReturnType<typeof createBaseFixture>>;
  let databaseUrl: string;

  beforeAll(async () => {
    const isolatedUrl = process.env.SHOPCITY_P3C_DATABASE_URL;
    if (isolatedUrl) {
      const target = new URL(isolatedUrl);
      if (
        target.hostname !== '172.31.253.2' ||
        target.port !== '5432' ||
        target.pathname !== '/shopcity_p3c'
      ) {
        throw new Error(
          'P3-C tests require the task-owned disposable database',
        );
      }
    } else {
      pgContainer = await new PostgreSqlContainer('postgres:16-alpine').start();
    }
    databaseUrl = isolatedUrl ?? pgContainer!.getConnectionUri();

    execSync('./node_modules/.bin/prisma migrate deploy', {
      stdio: 'inherit',
      env: { ...process.env, DATABASE_URL: databaseUrl },
    });

    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    await prisma.$connect();
    if (isolatedUrl) {
      const identity = await prisma.$queryRaw<
        Array<{ database: string; address: string | null }>
      >`SELECT current_database() AS "database", host(inet_server_addr()) AS "address"`;
      if (
        identity[0]?.database !== 'shopcity_p3c' ||
        identity[0]?.address !== '172.31.253.2'
      ) {
        await prisma.$disconnect();
        throw new Error(
          'Connected database identity did not match P3-C target',
        );
      }
    }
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

    await expect(
      reminderService.enqueueDueReminders({
        now: new Date('2027-07-02T00:00:00.000Z'),
        reminderDays: 30,
        batchSize: 10,
      }),
    ).resolves.toEqual({ customers: 1, amountKobo: 12_000n });

    await expect(
      reminderService.enqueueDueReminders({
        now: new Date('2027-07-02T00:00:00.000Z'),
        reminderDays: 30,
        batchSize: 10,
      }),
    ).resolves.toEqual({ customers: 0, amountKobo: 0n });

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
    expect(reminders[0].totalExpiringKobo).toBe(12_000n);
    expect(smsMessages).toHaveLength(1);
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

  it('keeps P3-C selection-required intent out of legacy SMS dispatch', async () => {
    const p3cFixture = await createBaseFixture(prisma);
    await createEarnCreditLot(
      prisma,
      p3cFixture,
      2_500n,
      'P3C-SELECT',
      new Date('2027-08-01T08:00:00.000Z'),
    );
    const service = createP3cService(prisma, false);

    await expect(
      service.enqueueDueReminders({
        now: new Date('2027-07-02T00:00:00.000Z'),
        reminderDays: 30,
        batchSize: 10,
      }),
    ).resolves.toEqual({ customers: 1, amountKobo: 2_500n });

    const result = await prisma.$queryRaw<
      Array<{
        channel: string | null;
        action: string;
        reason: string;
        submissionState: string;
        reservationState: string;
        eventCount: bigint;
        linkedOutboxId: string | null;
      }>
    >`SELECT route."channel"::text AS "channel", route."action", route."reason",
             route."submissionState"::text AS "submissionState",
             route."reservationState"::text AS "reservationState",
             (SELECT COUNT(*) FROM "NotificationSubmissionStateEvent" event
               WHERE event."routingDecisionId" = route."id") AS "eventCount",
             reminder."outboxEventId" AS "linkedOutboxId"
      FROM "CreditExpiryReminder" reminder
      JOIN "NotificationRoutingDecision" route
        ON route."tenantId" = reminder."tenantId"
       AND route."customerId" = reminder."customerId"
       AND route."id" = reminder."routingDecisionId"
      WHERE reminder."tenantId" = ${p3cFixture.tenantId}`;
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      channel: null,
      action: 'select-preference',
      reason: 'PREFERENCE_REQUIRED',
      submissionState: 'NEVER_SUBMITTED',
      reservationState: 'NONE',
      linkedOutboxId: null,
    });
    expect(result[0].eventCount).toBe(0n);
    expect(
      await prisma.smsMessage.count({
        where: { tenantId: p3cFixture.tenantId },
      }),
    ).toBe(0);
    expect(
      await prisma.outboxEvent.count({
        where: { tenantId: p3cFixture.tenantId },
      }),
    ).toBe(0);
  }, 120000);

  it.each([
    ['EMAIL', 'EMAIL_CHANNEL_UNAVAILABLE'],
    ['NONE', 'PREFERENCE_DECLINED'],
  ] as const)(
    'keeps explicit %s out of expiry reminder dispatch',
    async (channel, reason) => {
      const p4dFixture = await createBaseFixture(prisma);
      await setPreference(prisma, p4dFixture, channel);
      await createEarnCreditLot(
        prisma,
        p4dFixture,
        2_500n,
        `P4D-${channel}`,
        new Date('2027-08-01T08:00:00.000Z'),
      );
      const service = createP3cService(prisma, false);

      await expect(
        service.enqueueDueReminders({
          now: new Date('2027-07-02T00:00:00.000Z'),
          reminderDays: 30,
          batchSize: 10,
        }),
      ).resolves.toEqual({ customers: 1, amountKobo: 2_500n });
      expect(
        await findP3cRoute(prisma, p4dFixture.tenantId, p4dFixture.customerId),
      ).toMatchObject({
        channel: null,
        action: 'reject',
        reason,
        submissionState: 'NEVER_SUBMITTED',
        reservationState: 'NONE',
      });
      expect(
        await prisma.smsMessage.count({
          where: { tenantId: p4dFixture.tenantId },
        }),
      ).toBe(0);
      expect(
        await prisma.outboxEvent.count({
          where: { tenantId: p4dFixture.tenantId },
        }),
      ).toBe(0);
    },
  );

  it('reserves and releases an explicit SMS route atomically without creating a send', async () => {
    const p3cFixture = await createBaseFixture(prisma);
    await setPreference(prisma, p3cFixture, 'SMS');
    await createEarnCreditLot(
      prisma,
      p3cFixture,
      3_500n,
      'P3C-SMS',
      new Date('2027-08-01T08:00:00.000Z'),
    );
    const service = createP3cService(prisma, false);

    await service.enqueueDueReminders({
      now: new Date('2027-07-02T00:00:00.000Z'),
      reminderDays: 30,
      batchSize: 10,
    });
    await expect(
      service.enqueueDueReminders({
        now: new Date('2027-07-02T00:00:00.000Z'),
        reminderDays: 30,
        batchSize: 10,
      }),
    ).resolves.toEqual({ customers: 0, amountKobo: 0n });

    const route = await findP3cRoute(
      prisma,
      p3cFixture.tenantId,
      p3cFixture.customerId,
    );
    expect(route).toMatchObject({
      channel: 'SMS',
      action: 'route',
      submissionState: 'NEVER_SUBMITTED',
      reservationState: 'NONE',
      reservationFence: 1,
    });
    const events = await prisma.$queryRaw<
      Array<{ transition: string; safeFailureCategory: string | null }>
    >`SELECT "transition"::text AS "transition", "safeFailureCategory"
      FROM "NotificationSubmissionStateEvent"
      WHERE "tenantId" = ${p3cFixture.tenantId}
        AND "routingDecisionId" = ${route.id}
      ORDER BY "transitionVersion" ASC`;
    expect(events.map((event) => event.transition)).toEqual([
      'RESERVATION_ACQUIRED',
      'RESERVATION_RELEASED',
    ]);
    expect(events[1]?.safeFailureCategory).toBe(
      'dispatch.disabled.p3d_required',
    );
    expect(
      await prisma.smsMessage.count({
        where: { tenantId: p3cFixture.tenantId },
      }),
    ).toBe(0);
    expect(
      await prisma.outboxEvent.count({
        where: { tenantId: p3cFixture.tenantId },
      }),
    ).toBe(0);
  }, 120000);

  it('arbitrates concurrent sweeps into one complete intent/reminder unit', async () => {
    const p3cFixture = await createBaseFixture(prisma);
    await setPreference(prisma, p3cFixture, 'SMS');
    await createEarnCreditLot(
      prisma,
      p3cFixture,
      3_750n,
      'P3C-RACE',
      new Date('2027-08-01T08:00:00.000Z'),
    );
    const service = createP3cService(prisma, false);
    const results = await Promise.all([
      service.enqueueDueReminders({
        now: new Date('2027-07-02T00:00:00.000Z'),
        reminderDays: 30,
        batchSize: 10,
      }),
      service.enqueueDueReminders({
        now: new Date('2027-07-02T00:00:00.000Z'),
        reminderDays: 30,
        batchSize: 10,
      }),
    ]);
    expect(results.reduce((sum, result) => sum + result.customers, 0)).toBe(1);
    expect(results.reduce((sum, result) => sum + result.amountKobo, 0n)).toBe(
      3_750n,
    );
    const routeCount = await prisma.$queryRaw<
      Array<{ count: bigint }>
    >`SELECT COUNT(*) AS "count" FROM "NotificationRoutingDecision"
      WHERE "tenantId" = ${p3cFixture.tenantId}
        AND "customerId" = ${p3cFixture.customerId}`;
    expect(routeCount[0]?.count).toBe(1n);
    expect(
      await prisma.creditExpiryReminder.count({
        where: {
          tenantId: p3cFixture.tenantId,
          customerId: p3cFixture.customerId,
        },
      }),
    ).toBe(1);
  }, 120000);

  it('routes eligible WhatsApp preference only with current consent and gates', async () => {
    const p3cFixture = await createBaseFixture(prisma);
    await setPreference(prisma, p3cFixture, 'WHATSAPP');
    await setWhatsAppConsent(prisma, p3cFixture, 'ACTIVE');
    await setWhatsAppReadiness(prisma, p3cFixture);
    await createEarnCreditLot(
      prisma,
      p3cFixture,
      4_500n,
      'P3C-WA',
      new Date('2027-08-01T08:00:00.000Z'),
    );
    const service = createP3cService(prisma, true);

    await service.enqueueDueReminders({
      now: new Date('2027-07-02T00:00:00.000Z'),
      reminderDays: 30,
      batchSize: 10,
    });
    const route = await findP3cRoute(
      prisma,
      p3cFixture.tenantId,
      p3cFixture.customerId,
    );
    expect(route).toMatchObject({
      channel: 'WHATSAPP',
      action: 'route',
      submissionState: 'NEVER_SUBMITTED',
      reservationState: 'NONE',
    });
    expect(typeof route.consentEvidenceId).toBe('string');
    expect(
      await prisma.smsMessage.count({
        where: { tenantId: p3cFixture.tenantId },
      }),
    ).toBe(0);
    expect(
      await prisma.outboxEvent.count({
        where: { tenantId: p3cFixture.tenantId },
      }),
    ).toBe(0);
  }, 120000);

  it('rejects a credit reminder linked across tenant/customer scope', async () => {
    const source = await createBaseFixture(prisma);
    const target = await createBaseFixture(prisma);
    await setPreference(prisma, source, 'SMS');
    await createEarnCreditLot(
      prisma,
      source,
      5_000n,
      'P3C-TENANT-SOURCE',
      new Date('2027-08-01T08:00:00.000Z'),
    );
    await createP3cService(prisma, false).enqueueDueReminders({
      now: new Date('2027-07-02T00:00:00.000Z'),
      reminderDays: 30,
      batchSize: 10,
    });
    const route = await findP3cRoute(
      prisma,
      source.tenantId,
      source.customerId,
    );

    await expect(
      prisma.$executeRaw(Prisma.sql`
        INSERT INTO "CreditExpiryReminder" (
          "id", "tenantId", "customerId", "reminderDate", "totalExpiringKobo",
          "earliestExpiresAt", "latestExpiresAt", "outboxEventId", "routingDecisionId"
        ) VALUES (
          ${randomUUID()}, ${target.tenantId}, ${target.customerId},
          ${new Date('2027-08-01T00:00:00.000Z')}, 1,
          ${new Date('2027-08-01T08:00:00.000Z')},
          ${new Date('2027-08-01T08:00:00.000Z')}, NULL, ${route.id}
        )
      `),
    ).rejects.toThrow();
    expect(
      await prisma.creditExpiryReminder.count({
        where: { tenantId: target.tenantId, customerId: target.customerId },
      }),
    ).toBe(0);
  }, 120000);

  it('rolls back route, reservation history and reminder when the business insert fails', async () => {
    const p3cFixture = await createBaseFixture(prisma);
    await setPreference(prisma, p3cFixture, 'SMS');
    await createEarnCreditLot(
      prisma,
      p3cFixture,
      5_250n,
      'P3C-ROLLBACK',
      new Date('2027-08-01T08:00:00.000Z'),
    );
    await prisma.$executeRawUnsafe(`
      CREATE FUNCTION p3c_test_reject_reminder() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'p3c deterministic failure'; END;
      $$ LANGUAGE plpgsql
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TRIGGER p3c_test_reject_reminder
      BEFORE INSERT ON "CreditExpiryReminder"
      FOR EACH ROW EXECUTE FUNCTION p3c_test_reject_reminder()
    `);
    try {
      await expect(
        createP3cService(prisma, false).enqueueDueReminders({
          now: new Date('2027-07-02T00:00:00.000Z'),
          reminderDays: 30,
          batchSize: 10,
        }),
      ).rejects.toThrow();
      const routeCount = await prisma.$queryRaw<
        Array<{ count: bigint }>
      >`SELECT COUNT(*) AS "count" FROM "NotificationRoutingDecision"
        WHERE "tenantId" = ${p3cFixture.tenantId}`;
      const eventCount = await prisma.$queryRaw<
        Array<{ count: bigint }>
      >`SELECT COUNT(*) AS "count" FROM "NotificationSubmissionStateEvent"
        WHERE "tenantId" = ${p3cFixture.tenantId}`;
      expect(routeCount[0]?.count).toBe(0n);
      expect(eventCount[0]?.count).toBe(0n);
      expect(
        await prisma.creditExpiryReminder.count({
          where: { tenantId: p3cFixture.tenantId },
        }),
      ).toBe(0);
    } finally {
      await prisma.$executeRawUnsafe(
        'DROP TRIGGER IF EXISTS p3c_test_reject_reminder ON "CreditExpiryReminder"',
      );
      await prisma.$executeRawUnsafe(
        'DROP FUNCTION IF EXISTS p3c_test_reject_reminder()',
      );
    }
  }, 120000);

  it('fails closed for withdrawn WhatsApp consent without acquiring a reservation', async () => {
    const p3cFixture = await createBaseFixture(prisma);
    await setPreference(prisma, p3cFixture, 'WHATSAPP');
    await setWhatsAppConsent(prisma, p3cFixture, 'WITHDRAWN');
    await setWhatsAppReadiness(prisma, p3cFixture);
    await createEarnCreditLot(
      prisma,
      p3cFixture,
      5_500n,
      'P3C-WITHDRAWN',
      new Date('2027-08-01T08:00:00.000Z'),
    );

    await createP3cService(prisma, true).enqueueDueReminders({
      now: new Date('2027-07-02T00:00:00.000Z'),
      reminderDays: 30,
      batchSize: 10,
    });
    const route = await findP3cRoute(
      prisma,
      p3cFixture.tenantId,
      p3cFixture.customerId,
    );
    expect(route).toMatchObject({
      channel: null,
      action: 'reject',
      reason: 'UNKNOWN_EVIDENCE',
      reservationState: 'NONE',
    });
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

async function findP3cRoute(
  prisma: PrismaClient,
  tenantId: string,
  customerId: string,
) {
  const rows = await prisma.$queryRaw<
    Array<{
      id: string;
      channel: string | null;
      action: string;
      reason: string;
      submissionState: string;
      reservationState: string;
      reservationFence: number;
      consentEvidenceId: string | null;
    }>
  >(Prisma.sql`
    SELECT "id", "channel"::text AS "channel", "action", "reason",
           "submissionState"::text AS "submissionState",
           "reservationState"::text AS "reservationState",
           "reservationFence", "consentEvidenceId"
    FROM "NotificationRoutingDecision"
    WHERE "tenantId" = ${tenantId} AND "customerId" = ${customerId}
      AND "notificationType" = 'credit-expiry-reminder-v1'::"NotificationType"
  `);
  if (!rows[0]) throw new Error('P3-C route was not persisted');
  return rows[0];
}

function createP3cService(prisma: PrismaClient, whatsappEnabled: boolean) {
  const values: Record<string, boolean | string> = {
    P3C_CREDIT_EXPIRY_ROUTING_ENABLED: true,
    WHATSAPP_ENABLED: whatsappEnabled,
    SMS_PROVIDER_MODE: 'deterministic',
  };
  const config = {
    get: (key: string) => values[key],
  };
  return new ExpiryReminderService(
    prisma as never,
    new NotificationSubmissionService(prisma as never),
    config as never,
  );
}

async function setPreference(
  prisma: PrismaClient,
  fixture: Awaited<ReturnType<typeof createBaseFixture>>,
  channel: string,
) {
  const now = new Date('2027-01-01T00:00:00.000Z');
  const preferenceId = randomUUID();
  const eventId = randomUUID();
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "CustomerNotificationPreference" (
      "id", "tenantId", "customerId", "channel", "source", "changedAt", "version"
    ) VALUES (
      ${preferenceId}, ${fixture.tenantId}, ${fixture.customerId},
      ${channel}::"NotificationChannel", 'p3c-integration-test', ${now}, 1
    )
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "CustomerNotificationPreferenceEvent" (
      "id", "tenantId", "customerId", "preferenceId", "channel",
      "source", "changedAt", "version"
    ) VALUES (
      ${eventId}, ${fixture.tenantId}, ${fixture.customerId}, ${preferenceId},
      ${channel}::"NotificationChannel", 'p3c-integration-test', ${now}, 1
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
  fixture: Awaited<ReturnType<typeof createBaseFixture>>,
  status: 'ACTIVE' | 'WITHDRAWN',
) {
  const eventId = randomUUID();
  const authorized = status === 'ACTIVE';
  const eventAt = new Date('2027-01-01T00:00:00.000Z');
  const applicableTypes = Prisma.sql`ARRAY[
    'earn-confirmed'::"NotificationType",
    'redemption-confirmed'::"NotificationType",
    'transaction-reversed'::"NotificationType",
    'balance-adjusted'::"NotificationType",
    'card-replaced'::"NotificationType",
    'credit-expiry-reminder-v1'::"NotificationType"
  ]`;
  const action = authorized ? 'GRANT' : 'WITHDRAW';
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "WhatsAppConsentEvent" (
      "id", "tenantId", "customerId", "channel", "purpose", "action",
      "authorized", "notificationTypes", "noticeVersion", "validFrom",
      "captureMethod", "directCustomerEvidence", "capturedAt"
    ) VALUES (
      ${eventId}, ${fixture.tenantId}, ${fixture.customerId},
      'WHATSAPP'::"NotificationChannel",
      'TRANSACTIONAL_NOTIFICATIONS'::"NotificationPurpose",
      ${action}::"ConsentEventAction", ${authorized}, ${applicableTypes}, 1,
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
      ${status}::"ConsentStateStatus", ${authorized}, ${applicableTypes}, 1,
      ${eventAt}, 'CUSTOMER_DIRECT'::"EvidenceCaptureMethod", TRUE,
      ${eventAt}, ${eventId}
    )
  `);
}

async function setWhatsAppReadiness(
  prisma: PrismaClient,
  fixture: Awaited<ReturnType<typeof createBaseFixture>>,
) {
  const integrationId = randomUUID();
  const changedAt = new Date('2027-01-01T00:00:00.000Z');
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "WhatsAppTenantIntegration" (
      "id", "tenantId", "wabaId", "enabled", "phoneNumberId"
    ) VALUES (
      ${integrationId}, ${fixture.tenantId}, ${`waba-${integrationId}`},
      TRUE, ${`phone-${integrationId}`}
    )
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "WhatsAppDispatchControl" (
      "id", "tenantId", "integrationId", "enabled", "changedAt"
    ) VALUES (${randomUUID()}, ${fixture.tenantId}, ${integrationId}, TRUE, ${changedAt})
  `);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "WhatsAppTemplateBinding" (
      "id", "tenantId", "integrationId", "notificationType", "templateName",
      "language", "version", "status", "approvedAt"
    ) VALUES (
      ${randomUUID()}, ${fixture.tenantId}, ${integrationId},
      'credit-expiry-reminder-v1'::"NotificationType",
      ${`credit_expiry_${integrationId.replaceAll('-', '')}`}, 'en', 1,
      'APPROVED'::"WhatsAppTemplateStatus", ${changedAt}
    )
  `);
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
