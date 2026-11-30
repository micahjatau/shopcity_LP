import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { redemptionStatusAt, smsStatusAt } from './report-snapshot';

const DEFAULT_DORMANT_CUSTOMER_DAYS = 90;
const DEFAULT_REPORT_TIME_ZONE = 'Africa/Lagos';
const REPORT_DEFINITION_VERSION = 'f7-tenant-full-rebuild-v1';
const MAX_RECONCILIATION_INTERVAL_MS = 24 * 60 * 60 * 1000;
const REPORT_SNAPSHOT_RETRY_LIMIT = 2;

type ReportScope = 'TENANT' | 'BRANCH';

interface MaterializeOptions {
  asOf?: Date;
  materializedAt?: Date;
  dormantCustomerDays?: number;
  f7LeaseToken?: string;
  f7ConfigurationFingerprint?: string;
}

interface BranchRecord {
  id: string;
  timezone: string;
}

interface CustomerRecord {
  id: string;
  branchId: string;
  createdAt: Date;
}

interface ReceiptRecord {
  id: string;
  branchId: string;
  customerId: string;
  capturedBy: string;
  capturedAt: Date;
  occurredAt: Date;
  purchaseAmountKobo: bigint;
  normalizedPosReceiptNumber: string;
  receiptWeekStart: Date;
  captureStatus: string;
}

interface LedgerEntryRecord {
  id: string;
  customerId: string;
  receiptId: string | null;
  reversesEntryId: string | null;
  type: string;
  direction: string;
  status: string;
  amountKobo: bigint;
  createdBy: string;
  createdAt: Date;
  effectiveAt: Date;
}

interface CreditLotRecord {
  id: string;
  customerId: string;
  originalAmountKobo: bigint;
  earnedAt: Date;
  expiresAt: Date;
  earnLedgerEntryId: string;
}

interface RedemptionRecord {
  id: string;
  branchId: string;
  customerId: string;
  requestedAmountKobo: bigint;
  basketAmountKobo: bigint;
  confirmedAmountKobo: bigint | null;
  status: string;
  requestedAt: Date;
  confirmedAt: Date | null;
  rejectedAt: Date | null;
  reversedAt: Date | null;
}

interface CreditExpiryRecord {
  creditLotId: string;
  amountKobo: bigint;
  expiredAt: Date;
}

interface SmsMessageRecord {
  id: string;
  receiptId: string | null;
  cardBranchId: string | null;
  status: string;
  attempts: number;
  deadLetteredAt: Date | null;
  queuedAt: Date;
  createdAt: Date;
  sentAt: Date | null;
  deliveredAt: Date | null;
  failedAt: Date | null;
  suppressedAt: Date | null;
}

interface ApprovalRecord {
  id: string;
  requestedBy: string;
  requestedAt: Date;
  status: string;
  receiptId: string | null;
  redemptionId: string | null;
  expiresAt: Date;
  decidedAt: Date | null;
  executedAt: Date | null;
}

interface RedemptionAllocationRecord {
  id: string;
  redemptionId: string | null;
  creditLotId: string;
  amountKobo: bigint;
  createdAt: Date;
}

interface AllocationRestorationRecord {
  allocationId: string;
  amountKobo: bigint;
  createdAt: Date;
}

interface FraudFlagRecord {
  branchId: string | null;
  cashierId: string | null;
  firstDetectedAt: Date;
}

interface AuditLogRecord {
  action: string;
  entityType: string;
  entityId: string | null;
  actorId: string | null;
  createdAt: Date;
  metadata: Prisma.JsonValue | null;
}

interface SourceData {
  branches: BranchRecord[];
  customers: CustomerRecord[];
  receipts: ReceiptRecord[];
  ledgerEntries: LedgerEntryRecord[];
  creditLots: CreditLotRecord[];
  redemptions: RedemptionRecord[];
  creditExpiries: CreditExpiryRecord[];
  smsMessages: SmsMessageRecord[];
  approvals: ApprovalRecord[];
  redemptionAllocations: RedemptionAllocationRecord[];
  allocationRestorations: AllocationRestorationRecord[];
  fraudFlags: FraudFlagRecord[];
  auditLogs: AuditLogRecord[];
}

type ReportMaterializationStateRow =
  Prisma.ReportMaterializationStateCreateManyInput;
type ReportDailyFinancialSummaryRow =
  Prisma.ReportDailyFinancialSummaryCreateManyInput;
type ReportCashierDailySummaryRow =
  Prisma.ReportCashierDailySummaryCreateManyInput;
type ReportCustomerSnapshotRow = Prisma.ReportCustomerSnapshotCreateManyInput;
type ReportLiabilityBucketRow = Prisma.ReportLiabilityBucketCreateManyInput;
type ReportRedemptionDailySummaryRow =
  Prisma.ReportRedemptionDailySummaryCreateManyInput;
type ReportSmsDailySummaryRow = Prisma.ReportSmsDailySummaryCreateManyInput;

interface PlanRows {
  materializationStates: ReportMaterializationStateRow[];
  dailyFinancialSummaries: ReportDailyFinancialSummaryRow[];
  cashierDailySummaries: ReportCashierDailySummaryRow[];
  customerSnapshots: ReportCustomerSnapshotRow[];
  liabilityBuckets: ReportLiabilityBucketRow[];
  redemptionDailySummaries: ReportRedemptionDailySummaryRow[];
  smsDailySummaries: ReportSmsDailySummaryRow[];
}

@Injectable()
export class ReportMaterializerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {}

  async materializeTenant(
    tenantId: string,
    options: MaterializeOptions = {},
  ): Promise<void> {
    await this.materialize(tenantId, null, options);
  }

  async materializeBranch(
    tenantId: string,
    branchId: string,
    options: MaterializeOptions = {},
  ): Promise<void> {
    await this.materialize(tenantId, branchId, options);
  }

  async rebuildTenant(
    tenantId: string,
    options: MaterializeOptions = {},
  ): Promise<void> {
    await this.materialize(tenantId, null, options);
  }

  f7ConfigurationFingerprint(
    dormantCustomerDays = DEFAULT_DORMANT_CUSTOMER_DAYS,
  ): string {
    const configuration = {
      reportDefinition: REPORT_DEFINITION_VERSION,
      reportTimeZone: this.reportTimeZone(),
      dormantCustomerDays,
      maxReconciliationIntervalMs: MAX_RECONCILIATION_INTERVAL_MS,
      liabilityAgeBucketsDays: [30, 60, 90],
    };
    return createHash('sha256')
      .update(JSON.stringify(configuration))
      .digest('hex');
  }

  private async materialize(
    tenantId: string,
    branchId: string | null,
    options: MaterializeOptions,
  ): Promise<void> {
    const materializedAt = options.materializedAt ?? new Date();
    const asOf = options.asOf ?? materializedAt;
    const dormantCustomerDays =
      options.dormantCustomerDays ?? DEFAULT_DORMANT_CUSTOMER_DAYS;
    const reportTimeZone = this.reportTimeZone();
    const configurationFingerprint =
      options.f7ConfigurationFingerprint ??
      this.f7ConfigurationFingerprint(dormantCustomerDays);

    if (options.f7LeaseToken && branchId) {
      throw new Error('F7 work leases are valid only for tenant rebuilds.');
    }

    await this.upsertState(tenantId, branchId, {
      asOf,
      materializedAt,
      status: 'RUNNING',
      lastError: null,
    });

    try {
      let lastSnapshotError: unknown;
      for (
        let attempt = 0;
        attempt <= REPORT_SNAPSHOT_RETRY_LIMIT;
        attempt += 1
      ) {
        try {
          await this.prisma.$transaction(
            async (tx) => {
              await acquireMaterializationLock(tx, tenantId);
              let sourceGeneration: bigint | null = null;
              if (options.f7LeaseToken) {
                const [captured] = await tx.$queryRaw<
                  Array<{ sourceGeneration: bigint }>
                >`
                  SELECT shopcity_scheduler.capture_f7_generation(
                    ${tenantId}, ${options.f7LeaseToken}
                  ) AS "sourceGeneration"
                `;
                sourceGeneration = captured?.sourceGeneration ?? null;
                if (sourceGeneration === null) {
                  throw new Error('F7 source generation was not captured.');
                }
              }

              const source = await this.loadSourceData(tx, tenantId, asOf);
              const plan = branchId
                ? buildBranchPlan(
                    source,
                    tenantId,
                    branchId,
                    asOf,
                    materializedAt,
                    dormantCustomerDays,
                    reportTimeZone,
                  )
                : buildTenantPlan(
                    source,
                    tenantId,
                    asOf,
                    materializedAt,
                    dormantCustomerDays,
                    reportTimeZone,
                  );

              if (branchId) {
                await deleteBranchRows(tx, tenantId, branchId);
              } else {
                await deleteTenantRows(tx, tenantId);
              }

              await insertRows(tx, plan);
              await upsertStates(tx, tenantId, plan.materializationStates);

              if (options.f7LeaseToken && sourceGeneration !== null) {
                const nextReconciliationAt = nextReportReconciliationAt(
                  materializedAt,
                  [
                    reportTimeZone,
                    ...source.branches.map((branch) => branch.timezone),
                  ],
                );
                const [acknowledgement] = await tx.$queryRaw<
                  Array<{ acknowledged: boolean }>
                >`
                  SELECT shopcity_scheduler.acknowledge_f7_work(
                    ${tenantId},
                    ${options.f7LeaseToken},
                    ${sourceGeneration},
                    ${configurationFingerprint},
                    ${materializedAt}::timestamptz,
                    ${nextReconciliationAt}::timestamptz
                  ) AS acknowledged
                `;
                if (!acknowledgement?.acknowledged) {
                  throw new ReportMaterializationSnapshotConflictError();
                }
              }
            },
            {
              isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
              maxWait: 10_000,
              timeout: 30_000,
            },
          );
          lastSnapshotError = undefined;
          break;
        } catch (error) {
          lastSnapshotError = error;
          if (
            !isReportSnapshotConflict(error) ||
            attempt >= REPORT_SNAPSHOT_RETRY_LIMIT
          ) {
            throw error instanceof Error
              ? error
              : new Error('Report snapshot failed.');
          }
        }
      }
      if (lastSnapshotError !== undefined) {
        throw lastSnapshotError instanceof Error
          ? lastSnapshotError
          : new Error('Report snapshot failed.');
      }
    } catch (error) {
      const failure =
        error instanceof Error
          ? error
          : new Error('Report materialization failed.');
      await this.upsertState(tenantId, branchId, {
        asOf,
        materializedAt: null,
        status: 'FAILED',
        lastError: failure.name,
      });
      throw failure;
    }

    await this.upsertState(tenantId, branchId, {
      asOf,
      materializedAt,
      status: 'COMPLETED',
      lastError: null,
    });
  }

  private async loadSourceData(
    client: Prisma.TransactionClient,
    tenantId: string,
    asOf: Date,
  ): Promise<SourceData> {
    const [
      branches,
      customers,
      receipts,
      ledgerEntries,
      creditLots,
      redemptions,
      creditExpiries,
      smsMessages,
      approvals,
      redemptionAllocations,
      allocationRestorations,
      fraudFlags,
      auditLogs,
    ] = await Promise.all([
      client.branch.findMany({
        where: { tenantId },
        select: {
          id: true,
          timezone: true,
        },
      }),
      client.customer.findMany({
        where: { tenantId },
        select: {
          id: true,
          branchId: true,
          createdAt: true,
        },
      }),
      client.receipt.findMany({
        where: { tenantId },
        select: {
          id: true,
          branchId: true,
          customerId: true,
          capturedBy: true,
          capturedAt: true,
          occurredAt: true,
          purchaseAmountKobo: true,
          normalizedPosReceiptNumber: true,
          receiptWeekStart: true,
          captureStatus: true,
        },
      }),
      client.loyaltyLedgerEntry.findMany({
        where: { tenantId },
        select: {
          id: true,
          customerId: true,
          receiptId: true,
          type: true,
          direction: true,
          status: true,
          amountKobo: true,
          createdBy: true,
          createdAt: true,
          effectiveAt: true,
          reversesEntryId: true,
        },
      }),
      client.creditLot.findMany({
        where: { tenantId },
        select: {
          id: true,
          customerId: true,
          originalAmountKobo: true,
          earnedAt: true,
          expiresAt: true,
          earnLedgerEntryId: true,
        },
      }),
      client.redemption.findMany({
        where: { tenantId },
        select: {
          id: true,
          branchId: true,
          customerId: true,
          requestedAmountKobo: true,
          basketAmountKobo: true,
          confirmedAmountKobo: true,
          status: true,
          requestedAt: true,
          confirmedAt: true,
          rejectedAt: true,
          reversedAt: true,
        },
      }),
      client.creditExpiry.findMany({
        where: { tenantId, expiredAt: { lte: asOf } },
        select: {
          creditLotId: true,
          amountKobo: true,
          expiredAt: true,
        },
      }),
      client.smsMessage.findMany({
        where: { tenantId },
        select: {
          id: true,
          receiptId: true,
          card: {
            select: {
              customer: {
                select: { branchId: true },
              },
            },
          },
          status: true,
          attempts: true,
          deadLetteredAt: true,
          queuedAt: true,
          createdAt: true,
          sentAt: true,
          deliveredAt: true,
          failedAt: true,
          suppressedAt: true,
        },
      }),
      client.approval.findMany({
        where: { tenantId },
        select: {
          id: true,
          requestedBy: true,
          requestedAt: true,
          status: true,
          receiptId: true,
          redemptionId: true,
          expiresAt: true,
          decidedAt: true,
          executedAt: true,
        },
      }),
      client.redemptionAllocation.findMany({
        where: { tenantId, createdAt: { lte: asOf } },
        select: {
          id: true,
          redemptionId: true,
          creditLotId: true,
          amountKobo: true,
          createdAt: true,
        },
      }),
      client.allocationRestoration.findMany({
        where: { tenantId, createdAt: { lte: asOf } },
        select: {
          allocationId: true,
          amountKobo: true,
          createdAt: true,
        },
      }),
      client.fraudFlag?.findMany({
        where: { tenantId, firstDetectedAt: { lte: asOf } },
        select: {
          branchId: true,
          cashierId: true,
          firstDetectedAt: true,
        },
      }) ?? Promise.resolve([]),
      client.auditLog.findMany({
        where: {
          tenantId,
          action: 'RECEIPT_DUPLICATE_ATTEMPT_RECORDED',
          createdAt: { lte: asOf },
        },
        select: {
          action: true,
          entityType: true,
          entityId: true,
          actorId: true,
          createdAt: true,
          metadata: true,
        },
      }),
    ]);

    return {
      branches,
      customers: customers.filter((customer) => customer.createdAt <= asOf),
      receipts: receipts.filter((receipt) => receipt.occurredAt <= asOf),
      ledgerEntries: ledgerEntries.filter((entry) => entry.effectiveAt <= asOf),
      creditLots: creditLots.filter((lot) => lot.earnedAt <= asOf),
      redemptions: redemptions.filter(
        (redemption) => redemption.requestedAt <= asOf,
      ),
      creditExpiries,
      smsMessages: smsMessages
        .filter((sms) => sms.queuedAt <= asOf)
        .map(({ card, ...sms }) => ({
          ...sms,
          cardBranchId: card?.customer.branchId ?? null,
        })),
      approvals: approvals.filter((approval) => approval.requestedAt <= asOf),
      redemptionAllocations,
      allocationRestorations,
      fraudFlags,
      auditLogs,
    };
  }

  private async upsertState(
    tenantId: string,
    branchId: string | null,
    input: {
      asOf: Date;
      materializedAt: Date | null;
      status: string;
      lastError: string | null;
    },
  ): Promise<void> {
    const scope = branchId ? 'BRANCH' : 'TENANT';
    const scopeKey = branchId ?? tenantId;

    await this.prisma.reportMaterializationState.upsert({
      where: {
        tenantId_scope_scopeKey: {
          tenantId,
          scope,
          scopeKey,
        },
      },
      create: {
        tenantId,
        scope,
        scopeKey,
        branchId,
        asOf: input.asOf,
        status: input.status,
        lastError: input.lastError,
        materializedAt: input.materializedAt,
      },
      update: {
        branchId,
        asOf: input.asOf,
        status: input.status,
        lastError: input.lastError,
        materializedAt: input.materializedAt,
      },
    });
  }

  private reportTimeZone(): string {
    return (
      this.configService.get<string>('SHOPCITY_TIMEZONE') ??
      DEFAULT_REPORT_TIME_ZONE
    );
  }
}

function buildTenantPlan(
  source: SourceData,
  tenantId: string,
  asOf: Date,
  materializedAt: Date,
  dormantCustomerDays: number,
  defaultTimeZone: string,
): PlanRows {
  const plan: PlanRows = emptyPlan();
  const scope: ScopeDefinition = {
    scope: 'TENANT',
    scopeKey: tenantId,
    branchId: null,
    timezone: defaultTimeZone,
  };

  plan.materializationStates.push(
    buildStateRow(tenantId, scope, asOf, materializedAt),
  );
  plan.dailyFinancialSummaries.push(
    ...buildDailyFinancialSummaries(
      source,
      tenantId,
      scope,
      asOf,
      materializedAt,
    ),
  );
  plan.cashierDailySummaries.push(
    ...buildCashierSummaries(source, tenantId, scope, materializedAt),
  );
  plan.customerSnapshots.push(
    ...buildCustomerSnapshots(
      source,
      tenantId,
      scope,
      asOf,
      materializedAt,
      dormantCustomerDays,
    ),
  );
  plan.liabilityBuckets.push(
    ...buildLiabilityBuckets(source, tenantId, scope, asOf, materializedAt),
  );
  plan.redemptionDailySummaries.push(
    ...buildRedemptionSummaries(source, tenantId, scope, asOf, materializedAt),
  );
  plan.smsDailySummaries.push(
    ...buildSmsSummaries(source, tenantId, scope, asOf, materializedAt),
  );

  for (const branch of source.branches) {
    const branchScope: ScopeDefinition = {
      scope: 'BRANCH',
      scopeKey: branch.id,
      branchId: branch.id,
      timezone: branch.timezone,
    };

    plan.materializationStates.push(
      buildStateRow(tenantId, branchScope, asOf, materializedAt),
    );
    plan.dailyFinancialSummaries.push(
      ...buildDailyFinancialSummaries(
        source,
        tenantId,
        branchScope,
        asOf,
        materializedAt,
      ),
    );
    plan.cashierDailySummaries.push(
      ...buildCashierSummaries(source, tenantId, branchScope, materializedAt),
    );
    plan.customerSnapshots.push(
      ...buildCustomerSnapshots(
        source,
        tenantId,
        branchScope,
        asOf,
        materializedAt,
        dormantCustomerDays,
      ),
    );
    plan.liabilityBuckets.push(
      ...buildLiabilityBuckets(
        source,
        tenantId,
        branchScope,
        asOf,
        materializedAt,
      ),
    );
    plan.redemptionDailySummaries.push(
      ...buildRedemptionSummaries(
        source,
        tenantId,
        branchScope,
        asOf,
        materializedAt,
      ),
    );
    plan.smsDailySummaries.push(
      ...buildSmsSummaries(source, tenantId, branchScope, asOf, materializedAt),
    );
  }

  return plan;
}

function buildBranchPlan(
  source: SourceData,
  tenantId: string,
  branchId: string,
  asOf: Date,
  materializedAt: Date,
  dormantCustomerDays: number,
  defaultTimeZone: string,
): PlanRows {
  const branch: BranchRecord | undefined = source.branches.find(
    (item) => item.id === branchId,
  );
  const timezone = branch ? branch.timezone : defaultTimeZone;
  const scope: ScopeDefinition = {
    scope: 'BRANCH',
    scopeKey: branchId,
    branchId,
    timezone,
  };
  const plan: PlanRows = emptyPlan();
  plan.materializationStates.push(
    buildStateRow(tenantId, scope, asOf, materializedAt),
  );
  plan.dailyFinancialSummaries.push(
    ...buildDailyFinancialSummaries(
      source,
      tenantId,
      scope,
      asOf,
      materializedAt,
    ),
  );
  plan.cashierDailySummaries.push(
    ...buildCashierSummaries(source, tenantId, scope, materializedAt),
  );
  plan.customerSnapshots.push(
    ...buildCustomerSnapshots(
      source,
      tenantId,
      scope,
      asOf,
      materializedAt,
      dormantCustomerDays,
    ),
  );
  plan.liabilityBuckets.push(
    ...buildLiabilityBuckets(source, tenantId, scope, asOf, materializedAt),
  );
  plan.redemptionDailySummaries.push(
    ...buildRedemptionSummaries(source, tenantId, scope, asOf, materializedAt),
  );
  plan.smsDailySummaries.push(
    ...buildSmsSummaries(source, tenantId, scope, asOf, materializedAt),
  );

  return plan;
}

function buildStateRow(
  tenantId: string,
  scope: ScopeDefinition,
  asOf: Date,
  materializedAt: Date,
) {
  return {
    tenantId,
    scope: scope.scope,
    scopeKey: scope.scopeKey,
    branchId: scope.branchId,
    asOf,
    status: 'COMPLETED',
    lastError: null,
    materializedAt,
  };
}

function buildDailyFinancialSummaries(
  source: SourceData,
  tenantId: string,
  scope: ScopeDefinition,
  asOf: Date,
  materializedAt: Date,
) {
  const redemptions = filterRedemptionsForScope(source.redemptions, scope);
  const customers = filterCustomersForScope(source.customers, scope);
  const lots = filterLotsForScope(source.creditLots, source, scope);
  const ledgerEntries = filterLedgerEntriesForScope(
    source.ledgerEntries,
    source,
    scope,
  );
  const reportDates = new Set<string>([toReportDate(asOf, scope.timezone)]);
  for (const expiry of source.creditExpiries) {
    if (expiry.expiredAt <= asOf) {
      reportDates.add(toReportDate(expiry.expiredAt, scope.timezone));
    }
  }
  const activeCustomerByDate = new Map<string, Set<string>>();
  const purchaseByDate = new Map<string, bigint>();
  const creditIssuedByDate = new Map<string, bigint>();
  const creditRedeemedByDate = new Map<string, bigint>();
  const transactionCountByDate = new Map<string, number>();
  const receiptsById = new Map(
    source.receipts.map((receipt) => [receipt.id, receipt]),
  );
  const reversedEntryIds = new Set(
    ledgerEntries
      .map((entry) => entry.reversesEntryId)
      .filter((reversesEntryId): reversesEntryId is string =>
        Boolean(reversesEntryId),
      ),
  );
  for (const entry of ledgerEntries) {
    if (
      entry.type !== 'EARN' ||
      entry.direction !== 'CREDIT' ||
      reversedEntryIds.has(entry.id)
    ) {
      continue;
    }

    const reportDate = toReportDate(entry.effectiveAt, scope.timezone);
    const receiptAmountKobo =
      receiptsById.get(entry.receiptId ?? '')?.purchaseAmountKobo ??
      entry.amountKobo;
    reportDates.add(reportDate);
    addBigInt(purchaseByDate, reportDate, receiptAmountKobo);
    addNumber(transactionCountByDate, reportDate, 1);
    addToSet(activeCustomerByDate, reportDate, entry.customerId);
  }

  for (const entry of ledgerEntries) {
    if (
      entry.type !== 'EARN' ||
      entry.direction !== 'CREDIT' ||
      reversedEntryIds.has(entry.id)
    ) {
      continue;
    }

    const reportDate = toReportDate(entry.effectiveAt, scope.timezone);
    reportDates.add(reportDate);
    addBigInt(creditIssuedByDate, reportDate, entry.amountKobo);
  }

  for (const redemption of redemptions) {
    const snapshotStatus = redemptionStatusAt(redemption, asOf);
    const reportDate = toReportDate(redemption.requestedAt, scope.timezone);
    reportDates.add(reportDate);
    if (snapshotStatus === 'CONFIRMED') {
      addBigInt(
        creditRedeemedByDate,
        reportDate,
        redemption.confirmedAmountKobo ?? redemption.requestedAmountKobo,
      );
      addNumber(transactionCountByDate, reportDate, 1);
      addToSet(activeCustomerByDate, reportDate, redemption.customerId);
    }
  }

  return Array.from(reportDates)
    .sort()
    .map((reportDate) => {
      const reportAsOf = endOfReportDate(reportDate, scope.timezone, asOf);
      const reportLotBalances = buildLotBalances(source, reportAsOf);
      const outstandingLiabilityKobo = sumLots(
        lots.filter((lot) => lot.expiresAt > reportAsOf),
        reportLotBalances,
      );
      const creditExpiredKobo = sumExpiredOnReportDate(
        lots,
        source.creditExpiries,
        reportDate,
        scope.timezone,
      );

      return {
        tenantId,
        scope: scope.scope,
        scopeKey: scope.scopeKey,
        branchId: scope.branchId,
        reportDate: toDate(reportDate),
        registeredCustomers: customers.filter(
          (customer) =>
            toReportDate(customer.createdAt, scope.timezone) <= reportDate,
        ).length,
        activeCustomers: activeCustomerByDate.get(reportDate)?.size ?? 0,
        transactionCount: transactionCountByDate.get(reportDate) ?? 0,
        loyaltyPurchaseValueKobo: purchaseByDate.get(reportDate) ?? 0n,
        creditIssuedKobo: creditIssuedByDate.get(reportDate) ?? 0n,
        creditRedeemedKobo: creditRedeemedByDate.get(reportDate) ?? 0n,
        creditExpiredKobo,
        outstandingLiabilityKobo,
        materializedAt,
      };
    });
}

function buildCashierSummaries(
  source: SourceData,
  tenantId: string,
  scope: ScopeDefinition,
  materializedAt: Date,
) {
  const receipts = filterReceiptsForScope(source.receipts, scope);
  const ledgerEntries = filterLedgerEntriesForScope(
    source.ledgerEntries,
    source,
    scope,
  );
  const approvals = filterApprovalsForScope(source.approvals, source, scope);
  const duplicateAttempts = new Map<string, number>();
  const transactionCount = new Map<string, number>();
  const redemptionCount = new Map<string, number>();
  const redemptionValue = new Map<string, bigint>();
  const purchaseValue = new Map<string, bigint>();
  const creditIssued = new Map<string, bigint>();
  const reversalCount = new Map<string, number>();
  const approvalRequests = new Map<string, number>();
  const fraudFlagCount = new Map<string, number>();
  const receiptsById = new Map(
    source.receipts.map((receipt) => [receipt.id, receipt]),
  );
  const reversedEntryIds = new Set(
    ledgerEntries
      .map((entry) => entry.reversesEntryId)
      .filter((reversesEntryId): reversesEntryId is string =>
        Boolean(reversesEntryId),
      ),
  );

  for (const entry of ledgerEntries) {
    const reportDate = toReportDate(entry.effectiveAt, scope.timezone);
    const key = cashierKey(reportDate, entry.createdBy);
    if (
      entry.type === 'EARN' &&
      entry.direction === 'CREDIT' &&
      !reversedEntryIds.has(entry.id)
    ) {
      addNumber(transactionCount, key, 1);
      addBigInt(
        purchaseValue,
        key,
        receiptsById.get(entry.receiptId ?? '')?.purchaseAmountKobo ??
          entry.amountKobo,
      );
      addBigInt(creditIssued, key, entry.amountKobo);
    }
    if (
      entry.type === 'REDEEM' &&
      entry.direction === 'DEBIT' &&
      !reversedEntryIds.has(entry.id)
    ) {
      addNumber(transactionCount, key, 1);
      addNumber(redemptionCount, key, 1);
      addBigInt(redemptionValue, key, entry.amountKobo);
    }
    if (entry.reversesEntryId) {
      addNumber(reversalCount, key, 1);
    }
  }

  for (const log of source.auditLogs) {
    const metadata =
      (log.metadata as Record<string, unknown> | null | undefined) ?? null;
    if (scope.scope === 'BRANCH') {
      const branchId =
        typeof metadata?.branchId === 'string' ? metadata.branchId : null;
      if (branchId !== scope.branchId) {
        continue;
      }
    }

    const reportDate = toReportDate(log.createdAt, scope.timezone);
    const cashierId =
      typeof metadata?.cashierId === 'string'
        ? metadata.cashierId
        : (log.actorId ?? 'unknown');
    const key = cashierKey(reportDate, cashierId);
    addNumber(duplicateAttempts, key, 1);
  }

  for (const flag of source.fraudFlags) {
    if (!flag.cashierId) continue;
    if (scope.scope === 'BRANCH' && flag.branchId !== scope.branchId) {
      continue;
    }
    const reportDate = toReportDate(flag.firstDetectedAt, scope.timezone);
    addNumber(fraudFlagCount, cashierKey(reportDate, flag.cashierId), 1);
  }

  for (const approval of approvals) {
    const reportDate = toReportDate(approval.requestedAt, scope.timezone);
    const key = cashierKey(reportDate, approval.requestedBy);
    addNumber(approvalRequests, key, 1);
  }

  const keys = new Set([
    ...transactionCount.keys(),
    ...redemptionCount.keys(),
    ...redemptionValue.keys(),
    ...purchaseValue.keys(),
    ...creditIssued.keys(),
    ...duplicateAttempts.keys(),
    ...reversalCount.keys(),
    ...approvalRequests.keys(),
    ...fraudFlagCount.keys(),
  ]);

  return Array.from(keys)
    .sort()
    .map((key) => {
      const { reportDate, cashierId } = parseCashierKey(key);
      const branchId = resolveBranchIdForCashier(cashierId, receipts);
      return {
        tenantId,
        scope: scope.scope,
        scopeKey: scope.scopeKey,
        branchId,
        cashierId,
        reportDate: toDate(reportDate),
        transactionCount: transactionCount.get(key) ?? 0,
        purchaseValueKobo: purchaseValue.get(key) ?? 0n,
        creditIssuedKobo: creditIssued.get(key) ?? 0n,
        redemptionCount: redemptionCount.get(key) ?? 0,
        redemptionValueKobo: redemptionValue.get(key) ?? 0n,
        duplicateAttempts: duplicateAttempts.get(key) ?? 0,
        reversalCount: reversalCount.get(key) ?? 0,
        approvalRequests: approvalRequests.get(key) ?? 0,
        fraudFlagCount: fraudFlagCount.get(key) ?? 0,
        materializedAt,
      };
    });
}

function buildCustomerSnapshots(
  source: SourceData,
  tenantId: string,
  scope: ScopeDefinition,
  asOf: Date,
  materializedAt: Date,
  dormantCustomerDays: number,
) {
  const customers = filterCustomersForScope(source.customers, scope);
  const lots = filterLotsForScope(source.creditLots, source, scope);
  const ledgerEntries = filterLedgerEntriesForScope(
    source.ledgerEntries,
    source,
    scope,
  );

  const receiptsById = new Map(
    source.receipts.map((receipt) => [receipt.id, receipt]),
  );
  const reversedEntryIds = new Set(
    ledgerEntries
      .map((entry) => entry.reversesEntryId)
      .filter((reversesEntryId): reversesEntryId is string =>
        Boolean(reversesEntryId),
      ),
  );
  const lotBalances = buildLotBalances(source, asOf);

  return customers
    .map((customer) => {
      const customerConfirmedEntries = ledgerEntries.filter(
        (entry) =>
          entry.customerId === customer.id &&
          entry.status === 'CONFIRMED' &&
          !reversedEntryIds.has(entry.id) &&
          ((entry.type === 'EARN' && entry.direction === 'CREDIT') ||
            (entry.type === 'REDEEM' && entry.direction === 'DEBIT')),
      );
      const customerLots = lots.filter(
        (lot) => lot.customerId === customer.id && lot.expiresAt > asOf,
      );

      const purchaseValueKobo = customerConfirmedEntries
        .filter(
          (entry) => entry.type === 'EARN' && entry.direction === 'CREDIT',
        )
        .reduce(
          (sum, entry) =>
            sum +
            (receiptsById.get(entry.receiptId ?? '')?.purchaseAmountKobo ??
              entry.amountKobo),
          0n,
        );
      const currentBalanceKobo = customerLots.reduce(
        (sum, lot) => sum + (lotBalances.get(lot.id) ?? 0n),
        0n,
      );
      const visitCount = customerConfirmedEntries.length;
      const lastActivityAt = latestDate(
        customerConfirmedEntries.map((entry) => entry.effectiveAt),
      );
      const dormant =
        lastActivityAt !== null &&
        (asOf.getTime() - lastActivityAt.getTime()) / 86400000 >
          dormantCustomerDays;

      return {
        tenantId,
        scope: scope.scope,
        scopeKey: scope.scopeKey,
        branchId: customer.branchId,
        customerId: customer.id,
        reportDate: asOf,
        purchaseValueKobo,
        currentBalanceKobo,
        visitCount,
        lastActivityAt,
        dormant,
        materializedAt,
      };
    })
    .sort((left, right) => left.customerId.localeCompare(right.customerId));
}

function buildLiabilityBuckets(
  source: SourceData,
  tenantId: string,
  scope: ScopeDefinition,
  asOf: Date,
  materializedAt: Date,
) {
  const lots = filterLotsForScope(source.creditLots, source, scope).filter(
    (lot) => lot.expiresAt > asOf,
  );
  const lotBalances = buildLotBalances(source, asOf);

  const buckets = new Map<
    string,
    {
      branchId: string | null;
      expiryMonth: string;
      ageBucket: string;
      customerIds: Set<string>;
      lotCount: number;
      outstandingKobo: bigint;
    }
  >();

  for (const lot of lots) {
    const ageBucket = resolveAgeBucket(lot.expiresAt, asOf);
    const expiryMonth = toReportMonth(lot.expiresAt, scope.timezone);
    const key = [expiryMonth, ageBucket].join('|');
    const entry = buckets.get(key) ?? {
      branchId: scope.branchId,
      expiryMonth,
      ageBucket,
      customerIds: new Set<string>(),
      lotCount: 0,
      outstandingKobo: 0n,
    };
    const balance = lotBalances.get(lot.id) ?? 0n;
    if (balance <= 0n) {
      continue;
    }

    entry.customerIds.add(lot.customerId);
    entry.lotCount += 1;
    entry.outstandingKobo += balance;
    buckets.set(key, entry);
  }

  return Array.from(buckets.values())
    .sort((left, right) =>
      `${left.expiryMonth}:${left.ageBucket}`.localeCompare(
        `${right.expiryMonth}:${right.ageBucket}`,
      ),
    )
    .map((bucket) => ({
      tenantId,
      scope: scope.scope,
      scopeKey: scope.scopeKey,
      branchId: bucket.branchId,
      reportDate: asOf,
      expiryMonth: bucket.expiryMonth,
      ageBucket: bucket.ageBucket,
      customerCount: bucket.customerIds.size,
      lotCount: bucket.lotCount,
      outstandingKobo: bucket.outstandingKobo,
      materializedAt,
    }));
}

function buildRedemptionSummaries(
  source: SourceData,
  tenantId: string,
  scope: ScopeDefinition,
  asOf: Date,
  materializedAt: Date,
) {
  const redemptions = filterRedemptionsForScope(source.redemptions, scope);
  const lots = filterLotsForScope(source.creditLots, source, scope);
  const grouped = new Map<
    string,
    {
      branchId: string | null;
      redemptionCount: number;
      requestedKobo: bigint;
      confirmedKobo: bigint;
      reversedKobo: bigint;
      basketKobo: bigint;
      lotsConsumed: Set<string>;
      allocationCount: number;
      pendingApprovalCount: number;
      approvedCount: number;
      rejectedCount: number;
      expiredApprovalCount: number;
    }
  >();

  for (const redemption of redemptions) {
    const snapshotStatus = redemptionStatusAt(redemption, asOf);
    const reportDate = toReportDate(redemption.requestedAt, scope.timezone);
    const key = reportDate;
    const entry = grouped.get(key) ?? {
      branchId: scope.branchId,
      redemptionCount: 0,
      requestedKobo: 0n,
      confirmedKobo: 0n,
      reversedKobo: 0n,
      basketKobo: 0n,
      lotsConsumed: new Set<string>(),
      allocationCount: 0,
      pendingApprovalCount: 0,
      approvedCount: 0,
      rejectedCount: 0,
      expiredApprovalCount: 0,
    };
    entry.redemptionCount += 1;
    entry.requestedKobo += redemption.requestedAmountKobo;
    if (snapshotStatus === 'CONFIRMED' || snapshotStatus === 'REVERSED') {
      entry.basketKobo +=
        redemption.basketAmountKobo ?? redemption.requestedAmountKobo;
      for (const allocation of source.redemptionAllocations) {
        if (allocation.redemptionId === redemption.id) {
          entry.lotsConsumed.add(allocation.creditLotId);
          entry.allocationCount += 1;
        }
      }
    }
    if (snapshotStatus === 'CONFIRMED') {
      entry.confirmedKobo +=
        redemption.confirmedAmountKobo ?? redemption.requestedAmountKobo;
    }
    if (snapshotStatus === 'REVERSED') {
      entry.reversedKobo +=
        redemption.confirmedAmountKobo ?? redemption.requestedAmountKobo;
    }
    if (snapshotStatus === 'PENDING_APPROVAL') {
      entry.pendingApprovalCount += 1;
    }
    for (const approval of source.approvals) {
      if (approval.redemptionId !== redemption.id) continue;
      if (approval.decidedAt && approval.decidedAt > asOf) continue;
      if (approval.status === 'APPROVED') entry.approvedCount += 1;
      if (approval.status === 'REJECTED') entry.rejectedCount += 1;
      if (approval.status === 'EXPIRED') entry.expiredApprovalCount += 1;
    }
    grouped.set(key, entry);
  }

  return Array.from(grouped.entries())
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([reportDate, entry]) => {
      const dayStart = toDate(reportDate);
      const dayEnd = endOfReportDate(reportDate, scope.timezone, asOf);
      const balances = buildLotBalances(source, dayEnd);
      const endingBalanceKobo = lots
        .filter((lot) => lot.expiresAt > dayEnd)
        .reduce((sum, lot) => sum + (balances.get(lot.id) ?? 0n), 0n);

      return {
        tenantId,
        scope: scope.scope,
        scopeKey: scope.scopeKey,
        branchId: entry.branchId,
        reportDate: dayStart,
        redemptionCount: entry.redemptionCount,
        requestedKobo: entry.requestedKobo,
        confirmedKobo: entry.confirmedKobo,
        reversedKobo: entry.reversedKobo,
        pendingApprovalCount: entry.pendingApprovalCount,
        basketRatioBps:
          entry.basketKobo > 0n
            ? Number((entry.confirmedKobo * 10_000n) / entry.basketKobo)
            : 0,
        lotsConsumed: entry.lotsConsumed.size,
        allocationCount: entry.allocationCount,
        endingBalanceKobo,
        approvedCount: entry.approvedCount,
        rejectedCount: entry.rejectedCount,
        expiredApprovalCount: entry.expiredApprovalCount,
        materializedAt,
      };
    });
}

function buildSmsSummaries(
  source: SourceData,
  tenantId: string,
  scope: ScopeDefinition,
  asOf: Date,
  materializedAt: Date,
) {
  const smsMessages = filterSmsForScope(source.smsMessages, source, scope);
  const grouped = new Map<
    string,
    {
      branchId: string | null;
      totalCount: number;
      queuedCount: number;
      sentCount: number;
      deliveredCount: number;
      failedCount: number;
      suppressedCount: number;
      retryCount: number;
      deadLetterCount: number;
    }
  >();

  for (const sms of smsMessages) {
    const snapshotStatus = smsStatusAt(sms, asOf);
    const reportDate = toReportDate(sms.queuedAt, scope.timezone);
    const key = reportDate;
    const entry = grouped.get(key) ?? {
      branchId: scope.branchId,
      totalCount: 0,
      queuedCount: 0,
      sentCount: 0,
      deliveredCount: 0,
      failedCount: 0,
      suppressedCount: 0,
      retryCount: 0,
      deadLetterCount: 0,
    };
    entry.totalCount += 1;
    if (snapshotStatus === 'QUEUED') {
      entry.queuedCount += 1;
    }
    if (sms.attempts > 1) {
      entry.retryCount += sms.attempts - 1;
    }
    if (sms.deadLetteredAt && sms.deadLetteredAt <= asOf) {
      entry.deadLetterCount += 1;
    }
    if (snapshotStatus === 'SENT') {
      entry.sentCount += 1;
    }
    if (snapshotStatus === 'DELIVERED') {
      entry.deliveredCount += 1;
    }
    if (snapshotStatus === 'FAILED') {
      entry.failedCount += 1;
    }
    if (snapshotStatus === 'SUPPRESSED') {
      entry.suppressedCount += 1;
    }
    grouped.set(key, entry);
  }

  return Array.from(grouped.entries())
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([reportDate, entry]) => ({
      tenantId,
      scope: scope.scope,
      scopeKey: scope.scopeKey,
      branchId: entry.branchId,
      reportDate: toDate(reportDate),
      totalCount: entry.totalCount,
      queuedCount: entry.queuedCount,
      sentCount: entry.sentCount,
      deliveredCount: entry.deliveredCount,
      failedCount: entry.failedCount,
      suppressedCount: entry.suppressedCount,
      retryCount: entry.retryCount,
      deadLetterCount: entry.deadLetterCount,
      costStatus: 'UNAVAILABLE',
      materializedAt,
    }));
}

async function acquireMaterializationLock(
  tx: Prisma.TransactionClient,
  tenantId: string,
): Promise<void> {
  const lockKey = materializationLockKey(tenantId);
  await tx.$executeRaw`
    SELECT pg_advisory_xact_lock(${lockKey})
  `;
}

class ReportMaterializationSnapshotConflictError extends Error {
  constructor() {
    super('F7 report snapshot changed before acknowledgement.');
    this.name = 'ReportMaterializationSnapshotConflictError';
  }
}

function isReportSnapshotConflict(error: unknown): boolean {
  if (error instanceof ReportMaterializationSnapshotConflictError) return true;
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2034') return true;
    if (error.code === 'P2010') {
      const databaseCode = (error.meta as { code?: unknown } | undefined)?.code;
      return databaseCode === '40001' || databaseCode === '40P01';
    }
  }
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    ((error as { code?: unknown }).code === '40001' ||
      (error as { code?: unknown }).code === '40P01')
  );
}

function nextReportReconciliationAt(now: Date, timeZones: string[]): Date {
  let nextAt = new Date(now.getTime() + MAX_RECONCILIATION_INTERVAL_MS);
  for (const timeZone of new Set(timeZones)) {
    const candidate = nextLocalDateBoundary(now, timeZone);
    if (candidate < nextAt) nextAt = candidate;
  }
  return nextAt;
}

function nextLocalDateBoundary(now: Date, timeZone: string): Date {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const dateKey = (value: Date) => formatter.format(value);
  const currentDate = dateKey(now);
  let low = now.getTime();
  let high = low + 6 * 60 * 60 * 1000;
  const maximum = low + 36 * 60 * 60 * 1000;

  while (high <= maximum && dateKey(new Date(high)) === currentDate) {
    high += 6 * 60 * 60 * 1000;
  }
  if (high > maximum)
    return new Date(now.getTime() + MAX_RECONCILIATION_INTERVAL_MS);

  while (high - low > 1_000) {
    const middle = Math.floor((low + high) / 2);
    if (dateKey(new Date(middle)) === currentDate) low = middle;
    else high = middle;
  }
  return new Date(high);
}

function materializationLockKey(tenantId: string): bigint {
  const hash = createHash('sha256').update(tenantId).digest();
  const combined =
    (BigInt(hash.readUInt32BE(0)) << 32n) | BigInt(hash.readUInt32BE(4));

  return BigInt.asIntN(64, combined);
}

async function deleteTenantRows(
  tx: Prisma.TransactionClient,
  tenantId: string,
): Promise<void> {
  await tx.reportDailyFinancialSummary.deleteMany({ where: { tenantId } });
  await tx.reportCashierDailySummary.deleteMany({ where: { tenantId } });
  await tx.reportCustomerSnapshot.deleteMany({ where: { tenantId } });
  await tx.reportLiabilityBucket.deleteMany({ where: { tenantId } });
  await tx.reportRedemptionDailySummary.deleteMany({ where: { tenantId } });
  await tx.reportSmsDailySummary.deleteMany({ where: { tenantId } });
  await tx.reportMaterializationState.deleteMany({ where: { tenantId } });
}

async function deleteBranchRows(
  tx: Prisma.TransactionClient,
  tenantId: string,
  branchId: string,
): Promise<void> {
  await tx.reportDailyFinancialSummary.deleteMany({
    where: { tenantId, scope: 'BRANCH', scopeKey: branchId },
  });
  await tx.reportCashierDailySummary.deleteMany({
    where: { tenantId, scope: 'BRANCH', scopeKey: branchId },
  });
  await tx.reportCustomerSnapshot.deleteMany({
    where: { tenantId, scope: 'BRANCH', scopeKey: branchId },
  });
  await tx.reportLiabilityBucket.deleteMany({
    where: { tenantId, scope: 'BRANCH', scopeKey: branchId },
  });
  await tx.reportRedemptionDailySummary.deleteMany({
    where: { tenantId, scope: 'BRANCH', scopeKey: branchId },
  });
  await tx.reportSmsDailySummary.deleteMany({
    where: { tenantId, scope: 'BRANCH', scopeKey: branchId },
  });
  await tx.reportMaterializationState.deleteMany({
    where: { tenantId, scope: 'BRANCH', scopeKey: branchId },
  });
}

async function insertRows(
  tx: Prisma.TransactionClient,
  plan: PlanRows,
): Promise<void> {
  await Promise.all([
    createManyIfAny(
      tx.reportDailyFinancialSummary,
      plan.dailyFinancialSummaries,
    ),
    createManyIfAny(tx.reportCashierDailySummary, plan.cashierDailySummaries),
    createManyIfAny(tx.reportCustomerSnapshot, plan.customerSnapshots),
    createManyIfAny(tx.reportLiabilityBucket, plan.liabilityBuckets),
    createManyIfAny(
      tx.reportRedemptionDailySummary,
      plan.redemptionDailySummaries,
    ),
    createManyIfAny(tx.reportSmsDailySummary, plan.smsDailySummaries),
  ]);
}

async function upsertStates(
  tx: Prisma.TransactionClient,
  tenantId: string,
  states: PlanRows['materializationStates'],
): Promise<void> {
  for (const state of states) {
    await tx.reportMaterializationState.upsert({
      where: {
        tenantId_scope_scopeKey: {
          tenantId,
          scope: String(state.scope),
          scopeKey: String(state.scopeKey),
        },
      },
      create: state,
      update: {
        branchId: state.branchId,
        asOf: state.asOf,
        status: state.status,
        lastError: state.lastError,
        materializedAt: state.materializedAt,
      },
    });
  }
}

function createManyIfAny<T extends Record<string, unknown>>(
  delegate: {
    createMany: (args: { data: T[] }) => Promise<unknown>;
  },
  data: T[],
): Promise<unknown> {
  if (data.length === 0) {
    return Promise.resolve();
  }

  return delegate.createMany({ data });
}

function emptyPlan(): PlanRows {
  return {
    materializationStates: [],
    dailyFinancialSummaries: [],
    cashierDailySummaries: [],
    customerSnapshots: [],
    liabilityBuckets: [],
    redemptionDailySummaries: [],
    smsDailySummaries: [],
  };
}

interface ScopeDefinition {
  scope: ReportScope;
  scopeKey: string;
  branchId: string | null;
  timezone: string;
}

function filterReceiptsForScope(
  receipts: ReceiptRecord[],
  scope: ScopeDefinition,
): ReceiptRecord[] {
  return scope.scope === 'TENANT'
    ? receipts
    : receipts.filter((receipt) => receipt.branchId === scope.branchId);
}

function filterCustomersForScope(
  customers: CustomerRecord[],
  scope: ScopeDefinition,
): CustomerRecord[] {
  return scope.scope === 'TENANT'
    ? customers
    : customers.filter((customer) => customer.branchId === scope.branchId);
}

function filterRedemptionsForScope(
  redemptions: RedemptionRecord[],
  scope: ScopeDefinition,
): RedemptionRecord[] {
  return scope.scope === 'TENANT'
    ? redemptions
    : redemptions.filter(
        (redemption) => redemption.branchId === scope.branchId,
      );
}

function filterLotsForScope(
  lots: CreditLotRecord[],
  source: SourceData,
  scope: ScopeDefinition,
): CreditLotRecord[] {
  if (scope.scope === 'TENANT') {
    return lots;
  }

  const customerBranchIds = new Map(
    source.customers.map((customer) => [customer.id, customer.branchId]),
  );
  const receiptBranchIds = new Map(
    source.receipts.map((receipt) => [receipt.id, receipt.branchId]),
  );
  const lotReceiptIds = new Map(
    source.ledgerEntries.map((entry) => [entry.id, entry.receiptId]),
  );

  return lots.filter((lot) => {
    const receiptId = lotReceiptIds.get(lot.earnLedgerEntryId);
    const branchId =
      (receiptId ? receiptBranchIds.get(receiptId) : null) ??
      customerBranchIds.get(lot.customerId) ??
      null;
    return branchId === scope.branchId;
  });
}

function filterLedgerEntriesForScope(
  entries: LedgerEntryRecord[],
  source: SourceData,
  scope: ScopeDefinition,
): LedgerEntryRecord[] {
  if (scope.scope === 'TENANT') {
    return entries;
  }

  const receiptBranchIds = new Map(
    source.receipts.map((receipt) => [receipt.id, receipt.branchId]),
  );
  const customerBranchIds = new Map(
    source.customers.map((customer) => [customer.id, customer.branchId]),
  );

  return entries.filter((entry) => {
    const branchId =
      (entry.receiptId ? receiptBranchIds.get(entry.receiptId) : null) ??
      customerBranchIds.get(entry.customerId) ??
      null;
    return branchId === scope.branchId;
  });
}

function filterApprovalsForScope(
  approvals: ApprovalRecord[],
  source: SourceData,
  scope: ScopeDefinition,
): ApprovalRecord[] {
  if (scope.scope === 'TENANT') {
    return approvals;
  }

  const receiptBranchIds = new Map(
    source.receipts.map((receipt) => [receipt.id, receipt.branchId]),
  );
  const redemptionBranchIds = new Map(
    source.redemptions.map((redemption) => [
      redemption.id,
      redemption.branchId,
    ]),
  );

  return approvals.filter((approval) => {
    const branchId =
      (approval.receiptId ? receiptBranchIds.get(approval.receiptId) : null) ??
      (approval.redemptionId
        ? redemptionBranchIds.get(approval.redemptionId)
        : null) ??
      null;
    return branchId === scope.branchId;
  });
}

function filterSmsForScope(
  smsMessages: SmsMessageRecord[],
  source: SourceData,
  scope: ScopeDefinition,
): SmsMessageRecord[] {
  if (scope.scope === 'TENANT') {
    return smsMessages;
  }

  const receiptBranchIds = new Map(
    source.receipts.map((receipt) => [receipt.id, receipt.branchId]),
  );

  return smsMessages.filter((sms) => {
    const branchId =
      (sms.receiptId ? (receiptBranchIds.get(sms.receiptId) ?? null) : null) ??
      sms.cardBranchId;
    return branchId === scope.branchId;
  });
}

function resolveBranchIdForCashier(
  cashierId: string,
  receipts: ReceiptRecord[],
): string | null {
  const receipt = receipts.find((item) => item.capturedBy === cashierId);
  if (receipt) {
    return receipt.branchId;
  }

  return null;
}

function toReportDate(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = Number(parts.find((part) => part.type === 'year')?.value);
  const month = Number(parts.find((part) => part.type === 'month')?.value);
  const day = Number(parts.find((part) => part.type === 'day')?.value);

  return `${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
}

function toReportMonth(date: Date, timeZone: string): string {
  return toReportDate(date, timeZone).slice(0, 7);
}

function toDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function resolveAgeBucket(expiresAt: Date, asOf: Date): string {
  const days = Math.max(
    0,
    Math.floor((expiresAt.getTime() - asOf.getTime()) / 86400000),
  );
  if (days <= 30) {
    return '0-30';
  }
  if (days <= 60) {
    return '31-60';
  }
  if (days <= 90) {
    return '61-90';
  }
  return '90+';
}

function buildLotBalances(source: SourceData, asOf: Date): Map<string, bigint> {
  const balances = new Map<string, bigint>();

  for (const lot of source.creditLots) {
    if (lot.earnedAt > asOf) {
      continue;
    }

    balances.set(lot.id, lot.originalAmountKobo);
  }

  const allocationLotById = new Map(
    source.redemptionAllocations.map((allocation) => [
      allocation.id,
      allocation.creditLotId,
    ]),
  );

  for (const allocation of source.redemptionAllocations) {
    if (allocation.createdAt > asOf) {
      continue;
    }

    balances.set(
      allocation.creditLotId,
      (balances.get(allocation.creditLotId) ?? 0n) - allocation.amountKobo,
    );
  }

  for (const restoration of source.allocationRestorations) {
    if (restoration.createdAt > asOf) {
      continue;
    }

    const creditLotId = allocationLotById.get(restoration.allocationId);
    if (!creditLotId) {
      continue;
    }

    balances.set(
      creditLotId,
      (balances.get(creditLotId) ?? 0n) + restoration.amountKobo,
    );
  }

  for (const expiry of source.creditExpiries) {
    if (expiry.expiredAt > asOf) {
      continue;
    }

    balances.set(
      expiry.creditLotId,
      (balances.get(expiry.creditLotId) ?? 0n) - expiry.amountKobo,
    );
  }

  for (const [lotId, balance] of balances.entries()) {
    balances.set(lotId, balance < 0n ? 0n : balance);
  }

  return balances;
}

function sumLots(
  lots: CreditLotRecord[],
  balances: Map<string, bigint>,
): bigint {
  return lots.reduce((sum, lot) => sum + (balances.get(lot.id) ?? 0n), 0n);
}

function endOfReportDate(
  reportDate: string,
  timeZone: string,
  asOf: Date,
): Date {
  const [year, month, day] = reportDate.split('-').map(Number);
  const nextDayUtcGuess = Date.UTC(year, month - 1, day + 1);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(nextDayUtcGuess));
  const value = (type: string): number =>
    Number(parts.find((part) => part.type === type)?.value);
  const localAsUtc = Date.UTC(
    value('year'),
    value('month') - 1,
    value('day'),
    value('hour'),
    value('minute'),
    value('second'),
  );
  const nextDayMidnight = new Date(
    nextDayUtcGuess - (localAsUtc - nextDayUtcGuess),
  );
  const end = new Date(nextDayMidnight.getTime() - 1);
  return end < asOf ? end : asOf;
}

function sumExpiredOnReportDate(
  lots: CreditLotRecord[],
  expiries: CreditExpiryRecord[],
  reportDate: string,
  timeZone: string,
): bigint {
  const lotIds = new Set(lots.map((lot) => lot.id));
  return expiries.reduce((sum, expiry) => {
    if (
      !lotIds.has(expiry.creditLotId) ||
      toReportDate(expiry.expiredAt, timeZone) !== reportDate
    ) {
      return sum;
    }
    return sum + expiry.amountKobo;
  }, 0n);
}

function addBigInt(map: Map<string, bigint>, key: string, value: bigint): void {
  map.set(key, (map.get(key) ?? 0n) + value);
}

function addNumber(map: Map<string, number>, key: string, value: number): void {
  map.set(key, (map.get(key) ?? 0) + value);
}

function addToSet(
  map: Map<string, Set<string>>,
  key: string,
  value: string,
): void {
  const set = map.get(key) ?? new Set<string>();
  set.add(value);
  map.set(key, set);
}

function cashierKey(reportDate: string, cashierId: string): string {
  return `${reportDate}|${cashierId}`;
}

function parseCashierKey(key: string): {
  reportDate: string;
  cashierId: string;
} {
  const [reportDate, cashierId] = key.split('|');
  return {
    reportDate: reportDate ?? '',
    cashierId: cashierId ?? '',
  };
}

function latestDate(values: Date[]): Date | null {
  if (values.length === 0) {
    return null;
  }

  return new Date(Math.max(...values.map((value) => value.getTime())));
}
