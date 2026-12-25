import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApprovalStatus,
  ApprovalTargetType,
  BranchStatus,
  CardStatus,
  CustomerStatus,
  DeviceStatus,
  LedgerEntryDirection,
  LedgerEntryStatus,
  LedgerEntryType,
  Prisma,
  ReceiptCaptureStatus,
  ReceiptReviewStatus,
  RedemptionStatus,
  SmsMessageStatus,
  UserRole,
} from '@prisma/client';
import { createHash } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../../database/prisma.service';
import { AuthContext } from '../../common/auth/session.types';
import { DomainHttpException } from '../../common/errors/domain.exception';
import {
  CursorPageRequest,
  decodeCursor,
  encodeCursor,
  pageMeta,
  parseCursorPageRequest,
} from '../../common/pagination/cursor-pagination';
import { ActiveBalanceService } from '../../common/balance/active-balance.service';
import {
  addUtcMonthsClamped,
  buildSettlementPolicyVersion,
  calculateEarnAmountKobo,
  getEarnApprovalPolicyVersion,
  isSettlementPolicyVersion,
  resolveEarnCaptureStatus,
  resolveEarnRateBps,
  type EarnPolicyValues,
} from '../../common/balance/earn-policy';
import { executeRedemptionSettlement } from '../../common/balance/redemption-settlement';
import { LotAllocationService } from '../../common/balance/lot-allocation.service';
import { normalizeCardSerial } from '../../common/card-identity';
import {
  ApprovalExpiryRecord,
  expireApproval,
} from '../../common/approval-expiry';
import { RedemptionPolicyService } from '../../common/redemption-policy.service';
import {
  categoryForApprovalReasonCode,
  LATE_RECEIPT_APPROVAL_REASON_CODE,
  reasonCodesForApprovalCategory,
  type ApprovalCategory,
} from './approval-category';
import { EarnTransactionDto } from './loyalty.dto';
import { buildEarnConfirmedSmsPayload } from '../../jobs/sms.templates';
import { TransactionalProducerRoutingService } from '../../common/notifications/transactional-producer-routing.service';

const EARN_ENDPOINT = 'POST /api/v1/transactions/earn';
const APPROVAL_ENDPOINT = 'POST /api/v1/approvals/:id/decision';
const APPROVAL_REASON_CODE = 'PURCHASE_ABOVE_APPROVAL_THRESHOLD';
const LATE_RECEIPT_CLAIM_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_POS_FUTURE_SKEW_MS = 5 * 60 * 1000;
const MAX_POS_PAST_SKEW_MS = 12 * 60 * 60 * 1000;
const IDP_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;
const APPROVAL_EXPIRY_MS = 24 * 60 * 60 * 1000;
const LEGACY_APPROVAL_POLICY_VERSION = 'legacy';
const EARN_SERIALIZATION_RETRY_ATTEMPTS = 3;
const EARN_SERIALIZATION_RETRY_JITTER_MS = 25;

export interface EarnTransactionResponse {
  id: string;
  transactionId: string | null;
  state: 'CONFIRMED' | 'PENDING_APPROVAL';
  receiptId: string;
  approvalId?: string | null;
  ledgerEntryId?: string | null;
  tenantId: string;
  branchId: string;
  deviceId: string;
  customerId: string;
  cardSerialNumber: string;
  posReceiptNumber: string;
  purchaseAmountKobo: number;
  creditKobo: number | null;
  captureStatus: 'CAPTURED' | 'FLAGGED' | 'PENDING_APPROVAL';
  availableBalanceKobo: number | null;
  expiresAt: string | null;
  smsStatus: 'QUEUED' | 'SENT' | 'DELIVERED' | 'FAILED' | 'SUPPRESSED' | null;
  occurredAt: string;
  capturedAt: string;
  reviewStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  reasonCode?: string | null;
}

export interface ApprovalDecisionResponse {
  id: string;
  status: ApprovalStatus;
  receiptId: string;
  redemptionId?: string | null;
  ledgerEntryId?: string | null;
  creditKobo?: number | null;
  redeemedAmountKobo?: number | null;
  netPaidAmountKobo?: number | null;
  earnedKobo?: number | null;
  earnTransactionId?: string | null;
  remainingBalanceKobo?: number | null;
  reason?: string | null;
  decidedAt: string;
  executedAt?: string | null;
}

export interface TransactionLedgerItem {
  id: string;
  receiptId: string | null;
  type: LedgerEntryType;
  direction: LedgerEntryDirection;
  amountKobo: number;
  status: LedgerEntryStatus;
  effectiveAt: string;
  creditLot?: {
    id: string;
    originalAmountKobo: number;
    remainingAmountKobo: number;
    earnedAt: string;
    expiresAt: string;
  } | null;
  allocations?: TransactionAllocationItem[];
  restorations?: Array<{
    id: string;
    allocationId: string;
    creditLotId: string;
    amountKobo: number;
    reversalLedgerEntryId: string;
  }>;
}

export interface TransactionAllocationItem {
  id?: string;
  creditLotId: string;
  amountKobo: number;
  allocationOrder: number;
  expiresAt: string;
  restorations?: Array<{
    id: string;
    amountKobo: number;
    reversalLedgerEntryId: string;
  }>;
}

export type SupervisorTransactionOutcome = 'CONFIRMED' | 'REVERSED';

export interface SupervisorTransactionSearchFilters {
  status?: string;
  staffId?: string;
  minReceiptAmountKobo?: string;
}

export interface SupervisorTransactionSearchStaffOption {
  id: string;
  label: string;
}

export interface SupervisorTransactionSearchItem {
  transactionId: string;
  receiptNumber: string;
  operation: 'EARN' | 'REDEEM';
  amountKobo: number;
  creditKobo: number | null;
  customerName: string | null;
  purchaseAmountKobo: number | null;
  status: SupervisorTransactionOutcome;
  occurredAt: string;
}

export interface SupervisorTransactionSearchResponse {
  items: SupervisorTransactionSearchItem[];
  staffOptions: SupervisorTransactionSearchStaffOption[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface TransactionResponse {
  id: string;
  transactionId: string;
  type: LedgerEntryType;
  direction: LedgerEntryDirection;
  tenantId: string;
  branchId: string;
  customerId: string;
  deviceId: string | null;
  cardSerialNumber: string | null;
  posReceiptNumber: string | null;
  purchaseAmountKobo: number | null;
  occurredAt: string;
  capturedAt: string;
  state: 'CONFIRMED' | 'PENDING_APPROVAL' | 'REJECTED' | 'INVALID';
  captureStatus: 'CAPTURED' | 'FLAGGED' | 'PENDING_APPROVAL' | null;
  reviewStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | null;
  approvalId: string | null;
  approvalStatus: ApprovalStatus | null;
  ledgerEntryId: string | null;
  creditKobo: number;
  redeemedAmountKobo: number | null;
  netPaidAmountKobo: number | null;
  redemptionId: string | null;
  availableBalanceKobo: number | null;
  expiresAt: string | null;
  smsStatus: 'QUEUED' | 'SENT' | 'DELIVERED' | 'FAILED' | 'SUPPRESSED' | null;
  ledger: TransactionLedgerItem | null;
  settlementEffects: Array<{
    transactionId: string;
    type: LedgerEntryType;
    direction: LedgerEntryDirection;
    amountKobo: number;
    status: LedgerEntryStatus;
  }>;
  adjustment: {
    id: string;
    kind: string;
    reason: string;
    createdBy: string;
  } | null;
  reversal: {
    originalTransactionId: string | null;
    reason: string | null;
    createdBy: string | null;
    restorations: Array<{
      id: string;
      allocationId: string;
      creditLotId: string;
      amountKobo: number;
      reversalLedgerEntryId: string;
    }>;
  } | null;
}

export interface ApprovalListItem {
  id: string;
  receiptId: string | null;
  redemptionId: string | null;
  targetType: ApprovalTargetType;
  category: ApprovalCategory | null;
  status: ApprovalStatus;
  reasonCode: string | null;
  requestedAmountKobo: number | null;
  requestedAt: string;
  expiresAt: string;
  decidedAt: string | null;
  executedAt: string | null;
  customer: {
    id: string;
    branchId: string | null;
  };
  receipt: {
    id: string;
    posReceiptNumber: string;
    purchaseAmountKobo: number;
    captureStatus: string;
    reviewStatus: string;
  } | null;
}

function requireBranchScope(actor: AuthContext): string | undefined {
  if (actor.user.role === UserRole.ADMIN) {
    return undefined;
  }

  if (!actor.user.branchId) {
    throw new DomainHttpException(
      403,
      'BRANCH_SCOPE_REQUIRED',
      'Branch scope is required',
    );
  }

  return actor.user.branchId;
}

function buildApprovalScopeWhere(
  tenantId: string,
  approvalId: string,
  actor: AuthContext,
) {
  const branchId = requireBranchScope(actor);

  return {
    tenantId,
    id: approvalId,
    ...(branchId
      ? {
          OR: [
            { receipt: { is: { branchId } } },
            { redemption: { is: { receipt: { is: { branchId } } } } },
          ],
        }
      : {}),
  };
}

function parseApprovalAmountSearch(value: string): bigint | null {
  const normalized = value
    .trim()
    .replace(/^(?:NGN|₦)\s*/i, '')
    .replace(/\s*(?:NGN|₦)$/i, '')
    .replaceAll(',', '')
    .trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;

  const [naira, fraction = ''] = normalized.split('.');
  const amountKobo =
    BigInt(naira) * 100n + BigInt((fraction + '00').slice(0, 2));
  return amountKobo <= 9_223_372_036_854_775_807n ? amountKobo : null;
}

function buildApprovalSearchWhere(search: string): Prisma.ApprovalWhereInput {
  const contains = { contains: search, mode: 'insensitive' as const };
  const or: Prisma.ApprovalWhereInput[] = [
    { reasonCode: contains },
    ...(search.includes(' ')
      ? [
          {
            reasonCode: {
              contains: search.replaceAll(' ', '_'),
              mode: 'insensitive' as const,
            },
          },
        ]
      : []),
    { requestedByUser: { is: { username: contains } } },
    { receipt: { is: { posReceiptNumber: contains } } },
    { receipt: { is: { customer: { is: { fullName: contains } } } } },
    {
      redemption: {
        is: { receipt: { is: { posReceiptNumber: contains } } },
      },
    },
    { redemption: { is: { customer: { is: { fullName: contains } } } } },
  ];

  const normalizedTypeQuery = search.toLocaleUpperCase();
  const matchingTypes = Object.values(ApprovalTargetType).filter(
    (targetType) => {
      const displayType =
        targetType === ApprovalTargetType.EARN ? 'PURCHASE' : 'REDEMPTION';
      return (
        targetType.includes(normalizedTypeQuery) ||
        displayType.includes(normalizedTypeQuery)
      );
    },
  );
  if (matchingTypes.length > 0) {
    or.push({ targetType: { in: matchingTypes } });
  }

  const amountKobo = parseApprovalAmountSearch(search);
  if (amountKobo !== null) {
    or.push(
      { receipt: { is: { purchaseAmountKobo: amountKobo } } },
      { redemption: { is: { requestedAmountKobo: amountKobo } } },
    );
  }

  if (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      search,
    )
  ) {
    or.push({ id: search }, { receiptId: search }, { redemptionId: search });
  }

  return { OR: or };
}

function buildApprovalListWhere(
  tenantId: string,
  actor: AuthContext,
  statuses?: ApprovalStatus[],
  search?: string,
  category?: ApprovalCategory,
): Prisma.ApprovalWhereInput {
  const branchId = requireBranchScope(actor);
  const branchScope = branchId
    ? {
        OR: [
          { receipt: { is: { branchId } } },
          { redemption: { is: { receipt: { is: { branchId } } } } },
        ],
      }
    : undefined;
  const baseWhere = {
    tenantId,
    ...(statuses ? { status: { in: statuses } } : {}),
  };
  const searchWhere = search?.trim()
    ? buildApprovalSearchWhere(search.trim())
    : undefined;
  const categoryWhere = category
    ? { reasonCode: { in: [...reasonCodesForApprovalCategory(category)] } }
    : undefined;

  if (!searchWhere && !categoryWhere) {
    return { ...baseWhere, ...(branchScope ?? {}) };
  }
  if (!branchScope && searchWhere && !categoryWhere) {
    return { ...baseWhere, ...searchWhere };
  }

  return {
    ...baseWhere,
    AND: [branchScope, searchWhere, categoryWhere].filter(
      (condition): condition is Prisma.ApprovalWhereInput =>
        condition !== undefined,
    ),
  };
}

function buildCustomerLedgerWhere(
  tenantId: string,
  actor: AuthContext,
  customerId: string,
) {
  const branchId = requireBranchScope(actor);

  return {
    tenantId,
    customerId,
    ...(branchId ? { customer: { is: { branchId } } } : {}),
  };
}

type DuplicateReceiptAttemptInput = {
  tenantId: string;
  receiptId: string;
  originalReceiptId: string;
  branchId: string;
  cashierId: string;
  customerId: string;
  deviceId: string;
  normalizedPosReceiptNumber: string;
  receiptWeekStart: Date;
  occurredAt: Date;
};

function toApprovalExpiryRecord(approval: {
  id: string;
  tenantId: string;
  targetType: ApprovalTargetType;
  receiptId: string | null;
  redemptionId: string | null;
  redemption?: { receiptId: string | null } | null;
}): ApprovalExpiryRecord {
  return {
    id: approval.id,
    tenantId: approval.tenantId,
    targetType: approval.targetType,
    receiptId: approval.receiptId,
    redemptionId: approval.redemptionId,
    redemptionReceiptId: approval.redemption?.receiptId ?? null,
  };
}

@Injectable()
export class LoyaltyService {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly auditService: AuditService,
    private readonly configService: ConfigService,
    private readonly activeBalanceService: ActiveBalanceService = new ActiveBalanceService(
      prismaService,
    ),
    private readonly lotAllocationService: LotAllocationService = new LotAllocationService(),
    @Optional()
    private readonly producerRoutingService?: TransactionalProducerRoutingService,
  ) {}

  private async recordDuplicateReceiptAttempt(
    input: DuplicateReceiptAttemptInput,
  ): Promise<void> {
    await this.prismaService.$transaction(async (tx) => {
      await this.auditService.recordWithClient(tx, {
        tenantId: input.tenantId,
        actorId: input.cashierId,
        action: 'RECEIPT_DUPLICATE_ATTEMPT_RECORDED',
        entityType: 'RECEIPT',
        entityId: input.originalReceiptId,
        metadata: {
          originalReceiptId: input.originalReceiptId,
          duplicateReceiptId: input.receiptId,
          branchId: input.branchId,
          cashierId: input.cashierId,
          customerId: input.customerId,
          deviceId: input.deviceId,
          normalizedPosReceiptNumber: input.normalizedPosReceiptNumber,
          receiptWeekStart: input.receiptWeekStart.toISOString(),
          occurredAt: input.occurredAt.toISOString(),
        },
      });

      await tx.outboxEvent.create({
        data: {
          tenantId: input.tenantId,
          aggregateType: 'receipt',
          aggregateId: input.originalReceiptId,
          eventType: 'fraud.evaluate',
          payload: {
            ruleCode: 'FR-DUP-001',
            originalReceiptId: input.originalReceiptId,
            duplicateReceiptId: input.receiptId,
            branchId: input.branchId,
            cashierId: input.cashierId,
            customerId: input.customerId,
            deviceId: input.deviceId,
            normalizedPosReceiptNumber: input.normalizedPosReceiptNumber,
            receiptWeekStart: input.receiptWeekStart.toISOString(),
            occurredAt: input.occurredAt.toISOString(),
          },
        },
      });
    });
  }

  async earn(
    tenantId: string,
    actor: AuthContext,
    idempotencyKey: string | undefined,
    data: EarnTransactionDto,
  ): Promise<EarnTransactionResponse> {
    const normalizedKey = normalizeIdempotencyKey(idempotencyKey);
    const posReceiptNumber = normalizeReceiptNumber(data.posReceiptNumber);
    const normalizedPosReceiptNumber =
      normalizeReceiptIdentity(posReceiptNumber);
    const occurredAt = parseDate(data.occurredAt, 'occurredAt');
    const overrideReason = data.overrideReason?.trim();
    const sessionDeviceId = actor.session.deviceId;
    const requestHash = hashRequest({
      tenantId,
      actorId: actor.user.id,
      cardSerialNumber: normalizeCardSerial(data.cardSerialNumber),
      posReceiptNumber: normalizedPosReceiptNumber,
      purchaseAmountKobo: data.purchaseAmountKobo,
      occurredAt: occurredAt.toISOString(),
      deviceId: sessionDeviceId,
      overrideReason,
    });

    await cleanupExpiredIdempotencyRecords(
      this.prismaService,
      tenantId,
      actor.user.id,
      normalizedKey,
    );

    const existingIdempotency =
      await this.prismaService.idempotencyRecord.findUnique({
        where: {
          tenantId_actorId_endpoint_idempotencyKey: {
            tenantId,
            actorId: actor.user.id,
            endpoint: EARN_ENDPOINT,
            idempotencyKey: normalizedKey,
          },
        },
      });

    if (
      existingIdempotency &&
      existingIdempotency.requestHash !== requestHash
    ) {
      throw new DomainHttpException(
        409,
        'IDEMPOTENCY_CONFLICT',
        'Idempotency key reused with different payload',
      );
    }

    if (
      existingIdempotency?.requestHash === requestHash &&
      existingIdempotency.responseJson
    ) {
      return existingIdempotency.responseJson as unknown as EarnTransactionResponse;
    }

    if (existingIdempotency) {
      throw new ConflictException('Idempotency key is still being processed');
    }

    if (!sessionDeviceId) {
      throw new DomainHttpException(
        400,
        'SESSION_DEVICE_REQUIRED',
        'Session device is required',
      );
    }

    const configuredPolicy =
      actor.user.branchId && this.prismaService.policyConfiguration
        ? await this.prismaService.policyConfiguration.findUnique({
            where: {
              tenantId_branchId: {
                tenantId,
                branchId: actor.user.branchId,
              },
            },
            select: {
              version: true,
              defaultEarnRateBps: true,
              purchaseFlagThresholdKobo: true,
              purchaseApprovalThresholdKobo: true,
              purchaseAmountCeilingKobo: true,
            },
          })
        : null;

    assertPurchaseAmountAllowed(
      data.purchaseAmountKobo,
      this.configService,
      configuredPolicy ?? undefined,
    );

    const requestReceivedAt = new Date(Date.now());
    const isLateReceiptClaim =
      requestReceivedAt.getTime() - occurredAt.getTime() >
      LATE_RECEIPT_CLAIM_AGE_MS;
    const overrideApplied = assertReceiptTimestampAllowed(
      actor.user.role,
      occurredAt,
      overrideReason,
      isLateReceiptClaim,
    );

    let transactionBranchId: string | undefined;
    let transactionReceiptWeekStart: Date | undefined;
    let transactionCustomerId: string | undefined;
    let transactionDeviceId: string | undefined;
    let duplicateReceiptAttempt: DuplicateReceiptAttemptInput | undefined;

    for (
      let attempt = 1;
      attempt <= EARN_SERIALIZATION_RETRY_ATTEMPTS;
      attempt++
    ) {
      try {
        return await this.prismaService.$transaction(
          async (prisma) => {
            const [transactionDevice, transactionCard] = await Promise.all([
              prisma.device.findFirst({
                where: { id: sessionDeviceId, tenantId },
                include: { branch: true },
              }),
              prisma.card.findFirst({
                where: {
                  tenantId,
                  barcodeValue: {
                    equals: normalizeCardSerial(data.cardSerialNumber),
                    mode: 'insensitive',
                  },
                },
                include: { customer: true },
              }),
            ]);

            if (
              !transactionDevice ||
              transactionDevice.status !== DeviceStatus.ACTIVE ||
              transactionDevice.branch.status !== BranchStatus.ACTIVE
            ) {
              throw new DomainHttpException(
                400,
                'DEVICE_NOT_ACTIVE',
                'Device is not active',
              );
            }

            if (
              actor.user.branchId &&
              actor.user.branchId !== transactionDevice.branchId
            ) {
              throw new DomainHttpException(
                400,
                'DEVICE_BRANCH_MISMATCH',
                'Device does not belong to cashier branch',
              );
            }

            if (
              !transactionCard ||
              transactionCard.status !== CardStatus.ACTIVE ||
              transactionCard.customer.status !== CustomerStatus.ACTIVE ||
              transactionCard.customer.isStaff
            ) {
              throw new DomainHttpException(
                404,
                'CARD_NOT_FOUND',
                'Card not found',
              );
            }

            const branchId = actor.user.branchId ?? transactionDevice.branchId;
            if (!branchId) {
              throw new DomainHttpException(
                400,
                'BRANCH_CONTEXT_REQUIRED',
                'Branch context is required',
              );
            }

            const receiptWeekStart = deriveReceiptWeekStart(
              occurredAt,
              transactionDevice.branch.timezone,
              transactionDevice.branch.receiptWeekStartDay,
            );

            transactionBranchId = branchId;
            transactionReceiptWeekStart = receiptWeekStart;
            transactionCustomerId = transactionCard.customerId;
            transactionDeviceId = transactionDevice.id;

            const duplicateReceipt = await prisma.receipt.findFirst({
              where: {
                tenantId,
                branchId,
                receiptWeekStart,
                normalizedPosReceiptNumber,
              },
            });

            if (duplicateReceipt) {
              duplicateReceiptAttempt = {
                tenantId,
                receiptId: data.posReceiptNumber,
                originalReceiptId: duplicateReceipt.id,
                branchId,
                cashierId: actor.user.id,
                customerId: transactionCard.customerId,
                deviceId: transactionDevice.id,
                normalizedPosReceiptNumber,
                receiptWeekStart,
                occurredAt,
              };

              throw new DomainHttpException(
                409,
                'RECEIPT_ALREADY_USED',
                'Physical receipt already captured',
              );
            }

            const amountCaptureStatus = resolveCaptureStatus(
              data.purchaseAmountKobo,
              this.configService,
              configuredPolicy ?? undefined,
            );
            const captureStatus = isLateReceiptClaim
              ? ReceiptCaptureStatus.PENDING_APPROVAL
              : amountCaptureStatus;
            const approvalReasonCode = isLateReceiptClaim
              ? LATE_RECEIPT_APPROVAL_REASON_CODE
              : amountCaptureStatus === ReceiptCaptureStatus.PENDING_APPROVAL
                ? APPROVAL_REASON_CODE
                : null;
            const now = new Date();
            const reviewStatus: ReceiptReviewStatus =
              captureStatus === 'PENDING_APPROVAL'
                ? ReceiptReviewStatus.PENDING
                : ReceiptReviewStatus.APPROVED;

            const receipt = await prisma.receipt.create({
              data: {
                tenantId,
                branchId,
                customerId: transactionCard.customerId,
                cardId: transactionCard.id,
                deviceId: transactionDevice.id,
                posReceiptNumber,
                normalizedPosReceiptNumber,
                receiptWeekStart,
                purchaseAmountKobo: BigInt(data.purchaseAmountKobo),
                occurredAt,
                capturedByTenantId: actor.user.tenantId,
                capturedBy: actor.user.id,
                capturedAt: now,
                captureStatus,
                reviewStatus,
                reviewedAt:
                  reviewStatus === ReceiptReviewStatus.PENDING ? null : now,
                reviewedByTenantId:
                  reviewStatus === ReceiptReviewStatus.PENDING
                    ? null
                    : actor.user.tenantId,
                reviewedBy:
                  reviewStatus === ReceiptReviewStatus.PENDING
                    ? null
                    : actor.user.id,
                approvedByTenantId:
                  reviewStatus === ReceiptReviewStatus.PENDING
                    ? null
                    : actor.user.tenantId,
                approvedBy:
                  reviewStatus === ReceiptReviewStatus.PENDING
                    ? null
                    : actor.user.id,
                approvedAt:
                  reviewStatus === ReceiptReviewStatus.PENDING ? null : now,
                approvalReasonCode,
              },
            });

            if (captureStatus === 'PENDING_APPROVAL') {
              const approval = await prisma.approval.create({
                data: {
                  tenantId,
                  receiptId: receipt.id,
                  targetType: 'EARN',
                  status: ApprovalStatus.PENDING,
                  requestedByTenantId: actor.user.tenantId,
                  requestedBy: actor.user.id,
                  reasonCode: approvalReasonCode,
                  policyVersion: getApprovalPolicyVersion(
                    this.configService,
                    configuredPolicy ?? undefined,
                  ),
                  expiresAt: new Date(now.getTime() + APPROVAL_EXPIRY_MS),
                },
              });

              await prisma.outboxEvent.create({
                data: {
                  tenantId,
                  aggregateType: 'receipt',
                  aggregateId: receipt.id,
                  eventType: 'fraud.evaluate',
                  payload: {
                    receiptId: receipt.id,
                    approvalId: approval.id,
                    tenantId,
                    branchId,
                    cashierId: actor.user.id,
                    customerId: transactionCard.customerId,
                    occurredAt: now.toISOString(),
                    reasonCode: approvalReasonCode,
                  },
                  status: 'PENDING',
                  nextAttemptAt: now,
                },
              });

              const response = {
                id: receipt.id,
                transactionId: null,
                state: 'PENDING_APPROVAL' as const,
                receiptId: receipt.id,
                approvalId: approval.id,
                tenantId,
                branchId,
                deviceId: transactionDevice.id,
                customerId: transactionCard.customerId,
                cardSerialNumber: transactionCard.barcodeValue,
                posReceiptNumber: receipt.posReceiptNumber,
                purchaseAmountKobo: data.purchaseAmountKobo,
                creditKobo: null,
                captureStatus,
                availableBalanceKobo: null,
                expiresAt: null,
                smsStatus: null,
                occurredAt: occurredAt.toISOString(),
                capturedAt: now.toISOString(),
                reviewStatus: 'PENDING' as const,
                reasonCode: approvalReasonCode,
              } satisfies EarnTransactionResponse;

              await prisma.idempotencyRecord.create({
                data: {
                  tenantId,
                  actorId: actor.user.id,
                  endpoint: EARN_ENDPOINT,
                  idempotencyKey: normalizedKey,
                  requestHash,
                  status: 'COMPLETED',
                  expiresAt: new Date(now.getTime() + IDP_EXPIRY_MS),
                  responseJson: response,
                },
              });

              await this.auditService.recordWithClient(prisma, {
                tenantId,
                actorId: actor.user.id,
                action: 'earn.request.approval_required',
                entityType: 'receipt',
                entityId: receipt.id,
                metadata: response,
              });

              return response;
            }

            const creditKobo = calculateCreditKobo(
              data.purchaseAmountKobo,
              this.configService,
              configuredPolicy ?? undefined,
            );

            const ledgerEntry = await prisma.loyaltyLedgerEntry.create({
              data: {
                tenantId,
                customerId: transactionCard.customerId,
                receiptId: receipt.id,
                type: LedgerEntryType.EARN,
                direction: LedgerEntryDirection.CREDIT,
                amountKobo: creditKobo,
                status: LedgerEntryStatus.CONFIRMED,
                correlationId: requestHash,
                createdByTenantId: actor.user.tenantId,
                createdBy: actor.user.id,
                effectiveAt: occurredAt,
              },
            });

            const creditLot = await prisma.creditLot.create({
              data: {
                tenantId,
                customerId: transactionCard.customerId,
                earnLedgerEntryId: ledgerEntry.id,
                originalAmountKobo: creditKobo,
                remainingAmountKobo: creditKobo,
                earnedAt: occurredAt,
                expiresAt: addMonths(occurredAt, 12),
              },
            });

            let smsStatus: SmsMessageStatus | null = null;
            if (this.producerRoutingService?.enabled) {
              await this.producerRoutingService.routeInTransaction(prisma, {
                tenantId,
                customerId: transactionCard.customerId,
                notificationType: 'earn-confirmed',
                occurrenceId: ledgerEntry.id,
                now,
              });
            } else {
              const outboxPayload = buildEarnConfirmedSmsPayload({
                receiptId: receipt.id,
                transactionId: ledgerEntry.id,
                customerId: transactionCard.customerId,
                phoneE164: transactionCard.customer.phoneE164,
                creditKobo,
              });
              const outboxEvent = await prisma.outboxEvent.create({
                data: {
                  tenantId,
                  aggregateType: 'receipt',
                  aggregateId: receipt.id,
                  eventType: 'sms.send',
                  payload: outboxPayload,
                  status: 'PENDING',
                  nextAttemptAt: now,
                },
              });
              const smsMessage = await prisma.smsMessage.create({
                data: {
                  tenantId,
                  receiptId: receipt.id,
                  outboxEventId: outboxEvent.id,
                  phoneE164: transactionCard.customer.phoneE164,
                  template: 'earn-confirmed',
                  payload: outboxPayload,
                  status: SmsMessageStatus.QUEUED,
                  queuedAt: now,
                },
              });
              smsStatus = smsMessage.status;
            }

            await prisma.outboxEvent.create({
              data: {
                tenantId,
                aggregateType: 'receipt',
                aggregateId: receipt.id,
                eventType: 'fraud.evaluate',
                payload: {
                  receiptId: receipt.id,
                },
                status: 'PENDING',
                nextAttemptAt: now,
              },
            });

            const response = {
              id: receipt.id,
              transactionId: ledgerEntry.id,
              state: 'CONFIRMED' as const,
              receiptId: receipt.id,
              ledgerEntryId: ledgerEntry.id,
              tenantId,
              branchId,
              deviceId: transactionDevice.id,
              customerId: transactionCard.customerId,
              cardSerialNumber: transactionCard.barcodeValue,
              posReceiptNumber: receipt.posReceiptNumber,
              purchaseAmountKobo: data.purchaseAmountKobo,
              creditKobo: Number(creditKobo),
              captureStatus,
              availableBalanceKobo: Number(
                await this.activeBalanceService.getActiveBalanceKobo(
                  tenantId,
                  transactionCard.customerId,
                  now,
                  prisma,
                ),
              ),
              expiresAt: creditLot.expiresAt.toISOString(),
              smsStatus,
              occurredAt: occurredAt.toISOString(),
              capturedAt: now.toISOString(),
              reviewStatus: 'APPROVED' as const,
            } satisfies EarnTransactionResponse;

            await prisma.idempotencyRecord.create({
              data: {
                tenantId,
                actorId: actor.user.id,
                endpoint: EARN_ENDPOINT,
                idempotencyKey: normalizedKey,
                requestHash,
                status: 'COMPLETED',
                expiresAt: new Date(now.getTime() + IDP_EXPIRY_MS),
                responseJson: response,
              },
            });

            await this.auditService.recordWithClient(prisma, {
              tenantId,
              actorId: actor.user.id,
              action: 'earn.confirmed',
              entityType: 'receipt',
              entityId: receipt.id,
              metadata: {
                ...response,
                creditLotId: creditLot.id,
              },
            });

            if (overrideApplied) {
              await this.auditService.recordWithClient(prisma, {
                tenantId,
                actorId: actor.user.id,
                action: 'earn.timestamp_override',
                entityType: 'receipt',
                entityId: receipt.id,
                metadata: {
                  overrideReason,
                  occurredAt: occurredAt.toISOString(),
                },
              });
            }

            return response;
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
      } catch (error) {
        if (duplicateReceiptAttempt) {
          await this.recordDuplicateReceiptAttempt(duplicateReceiptAttempt);
          throw error;
        }

        if (isUniqueIdempotencyConflict(error)) {
          const replay = await findCompletedEarnReplay(
            this.prismaService,
            tenantId,
            actor.user.id,
            normalizedKey,
            requestHash,
          );

          if (replay) {
            return replay;
          }

          throw new DomainHttpException(
            409,
            'IDEMPOTENCY_CONFLICT',
            'Idempotency key reused with different payload',
          );
        }

        if (isUniqueReceiptConflict(error)) {
          const replay = await findCompletedEarnReplay(
            this.prismaService,
            tenantId,
            actor.user.id,
            normalizedKey,
            requestHash,
          );

          if (replay) {
            return replay;
          }

          if (
            transactionBranchId &&
            transactionReceiptWeekStart &&
            transactionCustomerId &&
            transactionDeviceId
          ) {
            const duplicateReceipt = await this.prismaService.receipt.findFirst(
              {
                where: {
                  tenantId,
                  branchId: transactionBranchId,
                  receiptWeekStart: transactionReceiptWeekStart,
                  normalizedPosReceiptNumber,
                },
              },
            );

            if (duplicateReceipt) {
              await this.recordDuplicateReceiptAttempt({
                tenantId,
                receiptId: posReceiptNumber,
                originalReceiptId: duplicateReceipt.id,
                branchId: transactionBranchId,
                cashierId: actor.user.id,
                customerId: transactionCustomerId,
                deviceId: transactionDeviceId,
                normalizedPosReceiptNumber,
                receiptWeekStart: transactionReceiptWeekStart,
                occurredAt,
              });
            }
          }

          throw new DomainHttpException(
            409,
            'RECEIPT_ALREADY_USED',
            'Physical receipt already captured',
          );
        }

        if (isTransactionConflict(error)) {
          const replay = await findCompletedEarnReplay(
            this.prismaService,
            tenantId,
            actor.user.id,
            normalizedKey,
            requestHash,
          );

          if (replay) {
            return replay;
          }

          if (attempt < EARN_SERIALIZATION_RETRY_ATTEMPTS) {
            await waitForSerializationRetryJitter();
            continue;
          }

          throw new DomainHttpException(
            503,
            'EARN_TRANSACTION_CONFLICT',
            'Earn transaction conflicted; retry the request',
          );
        }

        throw error;
      }
    }

    throw new DomainHttpException(
      503,
      'EARN_TRANSACTION_CONFLICT',
      'Earn transaction conflicted; retry the request',
    );
  }

  async searchTransactionsByReceipt(
    tenantId: string,
    actor: AuthContext,
    receiptNumber: string | undefined,
    limitValue?: string,
    cursor?: string,
    filters: SupervisorTransactionSearchFilters = {},
  ): Promise<SupervisorTransactionSearchResponse> {
    if (actor.user.role !== UserRole.SUPERVISOR) {
      throw new ForbiddenException(
        'Supervisor transaction search is restricted',
      );
    }

    const branchId = actor.user.branchId;
    if (!branchId) {
      throw new ForbiddenException(
        'Supervisor transaction search requires a branch scope',
      );
    }

    const normalizedReceiptNumber = receiptNumber?.trim()
      ? normalizeReceiptIdentity(normalizeReceiptNumber(receiptNumber))
      : undefined;
    const { limit } = parseCursorPageRequest(limitValue, cursor, 10, 50);
    const cursorPosition = cursor ? decodeCursor(cursor) : null;
    const cursorTimestamp = cursorPosition
      ? parseDate(cursorPosition.timestamp, 'cursor timestamp')
      : null;
    const normalizedStatus = filters.status?.trim().toUpperCase();
    if (
      normalizedStatus &&
      normalizedStatus !== 'CONFIRMED' &&
      normalizedStatus !== 'REVERSED'
    ) {
      throw new BadRequestException('Unsupported transaction status filter');
    }
    const staffId = filters.staffId?.trim() || undefined;
    const rawMinimum = filters.minReceiptAmountKobo?.trim();
    let minimumReceiptAmountKobo: bigint | undefined;
    if (rawMinimum) {
      if (!/^\d{1,19}$/.test(rawMinimum)) {
        throw new BadRequestException(
          'Minimum receipt amount must be integer kobo',
        );
      }
      minimumReceiptAmountKobo = BigInt(rawMinimum);
      if (minimumReceiptAmountKobo > 9223372036854775807n) {
        throw new BadRequestException('Minimum receipt amount is out of range');
      }
    }
    const where: Prisma.LoyaltyLedgerEntryWhereInput = {
      tenantId,
      type: { in: [LedgerEntryType.EARN, LedgerEntryType.REDEEM] },
      receipt: {
        is: {
          tenantId,
          branchId,
          ...(normalizedReceiptNumber
            ? { normalizedPosReceiptNumber: normalizedReceiptNumber }
            : {}),
          ...(staffId ? { capturedBy: staffId } : {}),
          ...(minimumReceiptAmountKobo !== undefined
            ? { purchaseAmountKobo: { gte: minimumReceiptAmountKobo } }
            : {}),
        },
      },
      ...(normalizedStatus === 'REVERSED'
        ? { reversedByEntries: { some: { tenantId } } }
        : normalizedStatus === 'CONFIRMED'
          ? { reversedByEntries: { none: { tenantId } } }
          : {}),
      ...(cursorPosition && cursorTimestamp
        ? {
            OR: [
              { effectiveAt: { lt: cursorTimestamp } },
              {
                effectiveAt: cursorTimestamp,
                id: { lt: cursorPosition.id },
              },
            ],
          }
        : {}),
    };
    const [entries, branchStaff] = await Promise.all([
      this.prismaService.loyaltyLedgerEntry.findMany({
        where,
        orderBy: [{ effectiveAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        select: {
          id: true,
          type: true,
          amountKobo: true,
          status: true,
          effectiveAt: true,
          reversedByEntries: { select: { id: true }, take: 1 },
          receipt: {
            select: {
              posReceiptNumber: true,
              purchaseAmountKobo: true,
              customer: { select: { fullName: true } },
            },
          },
        },
      }),
      this.prismaService.user.findMany({
        where: {
          tenantId,
          receiptsCaptured: {
            some: {
              tenantId,
              branchId,
              ...(normalizedReceiptNumber
                ? { normalizedPosReceiptNumber: normalizedReceiptNumber }
                : {}),
            },
          },
        },
        select: { id: true, username: true },
        orderBy: [{ username: 'asc' }, { id: 'asc' }],
        take: 50,
      }),
    ]);
    const hasMore = entries.length > limit;
    const pageItems = entries.slice(0, limit);
    const lastItem = pageItems.at(-1);

    return {
      items: pageItems.map((entry) => ({
        transactionId: entry.id,
        receiptNumber:
          entry.receipt?.posReceiptNumber ??
          normalizedReceiptNumber ??
          'Not provided',
        operation: entry.type === LedgerEntryType.EARN ? 'EARN' : 'REDEEM',
        amountKobo: Number(entry.amountKobo),
        creditKobo:
          entry.type === LedgerEntryType.EARN ? Number(entry.amountKobo) : null,
        customerName: entry.receipt?.customer?.fullName ?? null,
        purchaseAmountKobo:
          entry.receipt?.purchaseAmountKobo == null
            ? null
            : Number(entry.receipt.purchaseAmountKobo),
        status: entry.reversedByEntries?.length ? 'REVERSED' : 'CONFIRMED',
        occurredAt: entry.effectiveAt.toISOString(),
      })),
      staffOptions: branchStaff.map((staff) => ({
        id: staff.id,
        label: staff.username,
      })),
      nextCursor:
        hasMore && lastItem
          ? encodeCursor(lastItem.id, lastItem.effectiveAt)
          : null,
      hasMore,
    };
  }

  async getTransaction(
    tenantId: string,
    actor: AuthContext,
    transactionId: string,
  ): Promise<TransactionResponse> {
    const ledgerEntry = await this.prismaService.loyaltyLedgerEntry.findFirst({
      where: { tenantId, id: transactionId },
      include: {
        creditLot: true,
        adjustment: true,
        redemption: {
          include: {
            approval: true,
            receipt: {
              include: {
                card: true,
                customer: true,
                device: true,
                approvals: true,
                redemption: {
                  select: {
                    id: true,
                    confirmedAmountKobo: true,
                    requestedAmountKobo: true,
                    status: true,
                  },
                },
              },
            },
          },
        },
        redemptionAllocations: {
          include: {
            creditLot: { select: { expiresAt: true } },
            restorations: true,
          },
          orderBy: { allocationOrder: 'asc' },
        },
        allocationRestorations: {
          include: {
            allocation: {
              select: {
                id: true,
                creditLotId: true,
                amountKobo: true,
                allocationOrder: true,
                creditLot: { select: { expiresAt: true } },
              },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
        customer: true,
        receipt: {
          include: {
            card: true,
            customer: true,
            device: true,
            approvals: true,
            redemption: {
              select: {
                id: true,
                confirmedAmountKobo: true,
                requestedAmountKobo: true,
                status: true,
              },
            },
          },
        },
      },
    });

    if (!ledgerEntry) {
      throw new DomainHttpException(
        404,
        'TRANSACTION_NOT_FOUND',
        'Transaction not found',
      );
    }

    const receipt = ledgerEntry.receipt;
    const transactionBranchId =
      receipt?.branchId ?? ledgerEntry.customer.branchId;

    if (!isTransactionWithinReadScope(actor, transactionBranchId)) {
      throw new DomainHttpException(
        404,
        'TRANSACTION_NOT_FOUND',
        'Transaction not found',
      );
    }

    const originalReceipt = receipt ?? ledgerEntry.redemption?.receipt ?? null;
    const settlementEffects =
      originalReceipt &&
      typeof this.prismaService.loyaltyLedgerEntry.findMany === 'function'
        ? await this.prismaService.loyaltyLedgerEntry.findMany({
            where: {
              tenantId,
              receiptId: originalReceipt.id,
              type: { in: [LedgerEntryType.EARN, LedgerEntryType.REDEEM] },
            },
            orderBy: [{ type: 'asc' }, { effectiveAt: 'asc' }],
            take: 2,
            select: {
              id: true,
              type: true,
              direction: true,
              amountKobo: true,
              status: true,
            },
          })
        : [];
    const receiptRedemption =
      originalReceipt?.redemption ?? ledgerEntry.redemption ?? null;
    const redeemedAmountKobo =
      receiptRedemption?.confirmedAmountKobo ??
      (ledgerEntry.direction === LedgerEntryDirection.DEBIT
        ? ledgerEntry.amountKobo
        : null);
    const netPaidAmountKobo =
      originalReceipt && redeemedAmountKobo !== null
        ? originalReceipt.purchaseAmountKobo - redeemedAmountKobo
        : null;
    const approval =
      ledgerEntry.redemption?.approval ??
      originalReceipt?.approvals?.[0] ??
      null;
    const smsMessage = await findTransactionSmsMessage(this.prismaService, {
      tenantId,
      ledgerEntryId: ledgerEntry.id,
      redemptionId: ledgerEntry.redemption?.id ?? null,
      receiptId: originalReceipt?.id ?? null,
    });
    const availableBalanceKobo =
      await this.activeBalanceService.getActiveBalanceKobo(
        tenantId,
        ledgerEntry.customerId,
      );
    const responseId = originalReceipt?.id ?? ledgerEntry.id;
    const cardSerialNumber = originalReceipt?.card?.barcodeValue ?? null;
    const posReceiptNumber = originalReceipt?.posReceiptNumber ?? null;
    const purchaseAmountKobo = originalReceipt
      ? Number(originalReceipt.purchaseAmountKobo)
      : null;
    const occurredAt =
      originalReceipt?.occurredAt?.toISOString() ??
      ledgerEntry.effectiveAt.toISOString();
    const capturedAt =
      originalReceipt?.capturedAt?.toISOString() ??
      ledgerEntry.createdAt.toISOString();
    const captureStatus = originalReceipt?.captureStatus ?? null;
    const reviewStatus = originalReceipt?.reviewStatus ?? null;
    const adjustment = ledgerEntry.adjustment
      ? {
          id: ledgerEntry.adjustment.id,
          kind: ledgerEntry.adjustment.kind,
          reason: ledgerEntry.adjustment.reason,
          createdBy: ledgerEntry.adjustment.createdBy,
        }
      : null;
    const reversal = ledgerEntry.reversesEntryId
      ? {
          originalTransactionId: ledgerEntry.reversesEntryId,
          reason: ledgerEntry.adjustment?.reason ?? null,
          createdBy: ledgerEntry.adjustment?.createdBy ?? null,
          restorations: ledgerEntry.allocationRestorations.map(
            (restoration) => ({
              id: restoration.id,
              allocationId: restoration.allocationId,
              creditLotId: restoration.allocation.creditLotId,
              amountKobo: Number(restoration.amountKobo),
              reversalLedgerEntryId: restoration.reversalLedgerEntryId,
            }),
          ),
        }
      : null;

    return {
      id: responseId,
      transactionId: ledgerEntry.id,
      type: ledgerEntry.type,
      direction: ledgerEntry.direction,
      tenantId,
      branchId: originalReceipt?.branchId ?? ledgerEntry.customer.branchId,
      customerId: ledgerEntry.customerId,
      deviceId: originalReceipt?.deviceId ?? null,
      cardSerialNumber,
      posReceiptNumber,
      purchaseAmountKobo,
      occurredAt,
      capturedAt,
      state:
        ledgerEntry.status === LedgerEntryStatus.CONFIRMED
          ? 'CONFIRMED'
          : 'INVALID',
      captureStatus,
      reviewStatus,
      approvalId: approval?.id ?? null,
      approvalStatus: approval?.status ?? null,
      ledgerEntryId: ledgerEntry.id,
      creditKobo:
        ledgerEntry.direction === LedgerEntryDirection.CREDIT
          ? Number(ledgerEntry.amountKobo)
          : 0,
      redeemedAmountKobo:
        redeemedAmountKobo === null ? null : Number(redeemedAmountKobo),
      netPaidAmountKobo:
        netPaidAmountKobo === null ? null : Number(netPaidAmountKobo),
      redemptionId: receiptRedemption?.id ?? null,
      availableBalanceKobo: Number(availableBalanceKobo),
      expiresAt: ledgerEntry.creditLot?.expiresAt.toISOString() ?? null,
      smsStatus: smsMessage?.status ?? null,
      settlementEffects: settlementEffects.map((effect) => ({
        transactionId: effect.id,
        type: effect.type,
        direction: effect.direction,
        amountKobo: Number(effect.amountKobo),
        status: effect.status,
      })),
      ledger: {
        id: ledgerEntry.id,
        receiptId: ledgerEntry.receiptId,
        type: ledgerEntry.type,
        direction: ledgerEntry.direction,
        amountKobo: Number(ledgerEntry.amountKobo),
        status: ledgerEntry.status,
        effectiveAt: ledgerEntry.effectiveAt.toISOString(),
        allocations: ledgerEntry.redemptionAllocations.map((allocation) => ({
          id: allocation.id,
          creditLotId: allocation.creditLotId,
          amountKobo: Number(allocation.amountKobo),
          allocationOrder: allocation.allocationOrder,
          expiresAt: allocation.creditLot.expiresAt.toISOString(),
          restorations: allocation.restorations.map((restoration) => ({
            id: restoration.id,
            amountKobo: Number(restoration.amountKobo),
            reversalLedgerEntryId: restoration.reversalLedgerEntryId,
          })),
        })),
        restorations: ledgerEntry.allocationRestorations.map((restoration) => ({
          id: restoration.id,
          allocationId: restoration.allocationId,
          creditLotId: restoration.allocation.creditLotId,
          amountKobo: Number(restoration.amountKobo),
          reversalLedgerEntryId: restoration.reversalLedgerEntryId,
        })),
        creditLot: ledgerEntry.creditLot
          ? {
              id: ledgerEntry.creditLot.id,
              originalAmountKobo: Number(
                ledgerEntry.creditLot.originalAmountKobo,
              ),
              remainingAmountKobo: Number(
                ledgerEntry.creditLot.remainingAmountKobo,
              ),
              earnedAt: ledgerEntry.creditLot.earnedAt.toISOString(),
              expiresAt: ledgerEntry.creditLot.expiresAt.toISOString(),
            }
          : null,
      },
      adjustment,
      reversal,
    };
  }

  async listCustomerLedger(
    tenantId: string,
    actor: AuthContext,
    customerId: string,
    page?: CursorPageRequest,
  ) {
    const decodedCursor = page?.cursor ? decodeCursor(page.cursor) : undefined;
    const entries = await this.prismaService.loyaltyLedgerEntry.findMany({
      where: {
        ...buildCustomerLedgerWhere(tenantId, actor, customerId),
      },
      orderBy: [{ effectiveAt: 'desc' }, { id: 'desc' }],
      include: {
        creditLot: true,
        receipt: { select: { posReceiptNumber: true } },
        createdByUser: { select: { username: true } },
        redemption: {
          include: {
            receipt: { select: { posReceiptNumber: true } },
          },
        },
        allocationRestorations: {
          include: {
            allocation: {
              select: {
                id: true,
                creditLotId: true,
                amountKobo: true,
                allocationOrder: true,
                creditLot: { select: { expiresAt: true } },
              },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
        redemptionAllocations: {
          include: {
            creditLot: { select: { expiresAt: true } },
            restorations: true,
          },
          orderBy: { allocationOrder: 'asc' },
        },
      },
      ...(page
        ? {
            take: page.limit + 1,
            ...(decodedCursor
              ? { cursor: { id: decodedCursor.id }, skip: 1 }
              : {}),
          }
        : {}),
    });
    const { pageItems, hasMore } = pageMeta(
      entries,
      page?.limit ?? entries.length,
    );

    const items = await Promise.all(
      pageItems.map(async (entry) => {
        const smsMessage = await findTransactionSmsMessage(this.prismaService, {
          tenantId,
          ledgerEntryId: entry.id,
          redemptionId: entry.redemption?.id ?? null,
          receiptId: entry.receiptId,
        });

        return {
          id: entry.id,
          receiptId: entry.receiptId,
          source:
            entry.receipt?.posReceiptNumber ??
            entry.redemption?.receipt?.posReceiptNumber ??
            null,
          staffUsername: entry.createdByUser?.username ?? null,
          type: entry.type,
          direction: entry.direction,
          amountKobo: Number(entry.amountKobo),
          status: entry.status,
          effectiveAt: entry.effectiveAt.toISOString(),
          redemptionId: entry.redemption?.id ?? null,
          smsStatus: smsMessage?.status ?? null,
          allocations: entry.redemptionAllocations.map((allocation) => ({
            id: allocation.id,
            creditLotId: allocation.creditLotId,
            amountKobo: Number(allocation.amountKobo),
            allocationOrder: allocation.allocationOrder,
            expiresAt: allocation.creditLot.expiresAt.toISOString(),
            restorations: allocation.restorations.map((restoration) => ({
              id: restoration.id,
              amountKobo: Number(restoration.amountKobo),
              reversalLedgerEntryId: restoration.reversalLedgerEntryId,
            })),
          })),
          restorations: entry.allocationRestorations.map((restoration) => ({
            id: restoration.id,
            allocationId: restoration.allocationId,
            creditLotId: restoration.allocation.creditLotId,
            amountKobo: Number(restoration.amountKobo),
            reversalLedgerEntryId: restoration.reversalLedgerEntryId,
          })),
          creditLot: entry.creditLot
            ? {
                id: entry.creditLot.id,
                originalAmountKobo: Number(entry.creditLot.originalAmountKobo),
                remainingAmountKobo: Number(
                  entry.creditLot.remainingAmountKobo,
                ),
                earnedAt: entry.creditLot.earnedAt.toISOString(),
                expiresAt: entry.creditLot.expiresAt.toISOString(),
              }
            : null,
        };
      }),
    );

    return {
      customerId,
      items,
      nextCursor: hasMore
        ? encodeCursor(pageItems.at(-1)!.id, pageItems.at(-1)!.effectiveAt)
        : null,
      hasMore,
    };
  }

  async listApprovals(
    tenantId: string,
    actor: AuthContext,
    page?: CursorPageRequest,
    statuses?: ApprovalStatus[],
    includeTotalCount = false,
    search?: string,
    category?: ApprovalCategory,
  ) {
    const decodedCursor = page?.cursor ? decodeCursor(page.cursor) : undefined;
    const normalizedSearch = search?.trim() || undefined;
    const where = buildApprovalListWhere(
      tenantId,
      actor,
      statuses,
      normalizedSearch,
      category,
    );
    const scopeWhere = normalizedSearch
      ? buildApprovalListWhere(tenantId, actor, statuses, undefined, category)
      : where;
    const categoryCountsWhere = buildApprovalListWhere(
      tenantId,
      actor,
      statuses,
      normalizedSearch,
    );
    const approvalsQuery = this.prismaService.approval.findMany({
      where,
      orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
      include: {
        receipt: {
          select: {
            id: true,
            customerId: true,
            posReceiptNumber: true,
            purchaseAmountKobo: true,
            occurredAt: true,
            captureStatus: true,
            reviewStatus: true,
            branchId: true,
            customer: { select: { fullName: true } },
          },
        },
        redemption: {
          select: {
            id: true,
            receiptId: true,
            requestedAmountKobo: true,
            customerId: true,
            customer: { select: { fullName: true } },
            receipt: {
              select: {
                id: true,
                customerId: true,
                posReceiptNumber: true,
                purchaseAmountKobo: true,
                occurredAt: true,
                captureStatus: true,
                reviewStatus: true,
                branchId: true,
              },
            },
          },
        },
        requestedByUser: { select: { username: true, role: true } },
      },
      ...(page
        ? {
            take: page.limit + 1,
            ...(decodedCursor
              ? { cursor: { id: decodedCursor.id }, skip: 1 }
              : {}),
          }
        : {}),
    });
    const totalCountQuery = includeTotalCount
      ? this.prismaService.approval.count({ where })
      : Promise.resolve(undefined);
    const scopeTotalCountQuery =
      includeTotalCount && normalizedSearch
        ? this.prismaService.approval.count({ where: scopeWhere })
        : totalCountQuery;
    const categoryCountsQuery = includeTotalCount
      ? this.prismaService.approval.groupBy({
          by: ['reasonCode'],
          where: categoryCountsWhere,
          _count: { _all: true },
        })
      : Promise.resolve(undefined);
    const [approvals, totalCount, scopeTotalCount, groupedCategoryCounts] =
      await Promise.all([
        approvalsQuery,
        totalCountQuery,
        scopeTotalCountQuery,
        categoryCountsQuery,
      ]);
    const { pageItems, hasMore } = pageMeta(
      approvals,
      page?.limit ?? approvals.length,
    );

    return {
      items: pageItems.flatMap((approval) => {
        const receipt =
          approval.receipt ?? approval.redemption?.receipt ?? null;
        const receiptId =
          approval.receiptId ?? approval.redemption?.receiptId ?? null;
        const serializedReceipt = receipt
          ? {
              id: receipt.id,
              customerId: receipt.customerId,
              posReceiptNumber: receipt.posReceiptNumber,
              purchaseAmountKobo: Number(receipt.purchaseAmountKobo),
              occurredAt: receipt.occurredAt.toISOString(),
              captureStatus: receipt.captureStatus,
              reviewStatus: receipt.reviewStatus,
              branchId: receipt.branchId,
            }
          : null;

        return [
          {
            id: approval.id,
            receiptId,
            redemptionId: approval.redemptionId,
            targetType: approval.targetType,
            category: categoryForApprovalReasonCode(approval.reasonCode),
            status: approval.status,
            reasonCode: approval.reasonCode,
            requestedAmountKobo:
              approval.redemption?.requestedAmountKobo != null
                ? Number(approval.redemption.requestedAmountKobo)
                : receipt
                  ? Number(receipt.purchaseAmountKobo)
                  : null,
            requestedAt: approval.requestedAt.toISOString(),
            expiresAt: approval.expiresAt.toISOString(),
            decidedAt: approval.decidedAt?.toISOString() ?? null,
            executedAt: approval.executedAt?.toISOString() ?? null,
            customer: {
              id:
                approval.redemption?.customerId ??
                approval.receipt?.customerId ??
                receipt?.customerId ??
                approval.id,
              branchId:
                approval.redemption?.receipt?.branchId ??
                approval.receipt?.branchId ??
                receipt?.branchId ??
                null,
              fullName:
                approval.redemption?.customer?.fullName ??
                approval.receipt?.customer?.fullName ??
                null,
            },
            requester: approval.requestedByUser
              ? {
                  username: approval.requestedByUser.username,
                  role: approval.requestedByUser.role,
                }
              : null,
            receipt: serializedReceipt,
          },
        ];
      }),
      nextCursor: hasMore
        ? encodeCursor(pageItems.at(-1)!.id, pageItems.at(-1)!.requestedAt)
        : null,
      hasMore,
      ...(includeTotalCount
        ? {
            totalCount: totalCount ?? 0,
            scopeTotalCount: scopeTotalCount ?? 0,
            categoryCounts: (groupedCategoryCounts ?? []).reduce(
              (counts, group) => {
                const category = categoryForApprovalReasonCode(
                  group.reasonCode,
                );
                if (category) counts[category] += group._count._all;
                return counts;
              },
              {
                HIGH_VALUE_TRANSACTION: 0,
                LATE_RECEIPT_CLAIM: 0,
              } satisfies Record<ApprovalCategory, number>,
            ),
          }
        : {}),
    };
  }

  async findApprovalByReceiptId(tenantId: string, receiptId: string) {
    return this.prismaService.approval.findFirst({
      where: { tenantId, receiptId },
    });
  }

  async decideApproval(
    tenantId: string,
    actor: AuthContext,
    approvalId: string,
    decision: 'APPROVED' | 'REJECTED',
    reason: string,
    idempotencyKey: string | undefined,
  ): Promise<ApprovalDecisionResponse> {
    const normalizedReason = reason.trim();
    const normalizedKey = normalizeIdempotencyKey(idempotencyKey);
    const requestHash = hashRequest({
      tenantId,
      actorId: actor.user.id,
      approvalId,
      decision,
      reason: normalizedReason,
    });
    const existing = await findApprovalIdempotency(
      this.prismaService,
      tenantId,
      actor.user.id,
      normalizedKey,
      requestHash,
    );
    if (existing?.responseJson) {
      return existing.responseJson as unknown as ApprovalDecisionResponse;
    }
    if (existing) {
      throw new DomainHttpException(
        409,
        'IDEMPOTENCY_CONFLICT',
        'Idempotency key reused with different payload',
      );
    }
    if (!normalizedReason) {
      throw new BadRequestException('Decision reason is required');
    }

    try {
      const decisionResult = await this.prismaService.$transaction(
        async (prisma) => {
          if (prisma.idempotencyRecord) {
            await prisma.idempotencyRecord.create({
              data: {
                tenantId,
                actorId: actor.user.id,
                endpoint: APPROVAL_ENDPOINT,
                idempotencyKey: normalizedKey,
                requestHash,
                status: 'PENDING',
                expiresAt: new Date(Date.now() + IDP_EXPIRY_MS),
              },
            });
          }

          const approval = await prisma.approval.findFirst({
            where: buildApprovalScopeWhere(tenantId, approvalId, actor),
            select: {
              id: true,
              tenantId: true,
              receiptId: true,
              redemptionId: true,
              targetType: true,
              status: true,
              requestedByTenantId: true,
              requestedBy: true,
              expiresAt: true,
              policyVersion: true,
              receipt: {
                select: {
                  id: true,
                  tenantId: true,
                  customerId: true,
                  cardId: true,
                  deviceId: true,
                },
              },
              redemption: {
                select: {
                  id: true,
                  tenantId: true,
                  customerId: true,
                  cardId: true,
                  deviceId: true,
                  receiptId: true,
                },
              },
            },
          });

          if (!approval) {
            throw new DomainHttpException(
              404,
              'APPROVAL_NOT_FOUND',
              'Approval not found',
            );
          }

          if (
            approval.requestedByTenantId === actor.user.tenantId &&
            approval.requestedBy === actor.user.id
          ) {
            throw new DomainHttpException(
              400,
              'APPROVAL_SELF_DECISION_FORBIDDEN',
              'Requester cannot decide own approval',
            );
          }

          if (approval.status !== ApprovalStatus.PENDING) {
            throw new DomainHttpException(
              409,
              'APPROVAL_ALREADY_DECIDED',
              'Approval has already been decided',
            );
          }

          await lockApprovalExecutionRows(prisma, approval);

          const freshApproval = await prisma.approval.findFirst({
            where: { tenantId, id: approval.id },
            include: {
              receipt: {
                include: {
                  branch: true,
                  card: { include: { customer: true } },
                  customer: true,
                  device: true,
                },
              },
              redemption: {
                include: {
                  receipt: {
                    include: {
                      branch: true,
                      card: { include: { customer: true } },
                      customer: true,
                      device: true,
                    },
                  },
                },
              },
            },
          });

          if (!freshApproval) {
            throw new DomainHttpException(
              404,
              'APPROVAL_NOT_FOUND',
              'Approval not found',
            );
          }

          if (freshApproval.status !== ApprovalStatus.PENDING) {
            throw new DomainHttpException(
              409,
              'APPROVAL_ALREADY_DECIDED',
              'Approval has already been decided',
            );
          }

          if (freshApproval.targetType === ApprovalTargetType.REDEEM) {
            return this.decideRedemptionApproval(
              prisma,
              tenantId,
              actor,
              freshApproval,
              decision,
              normalizedReason,
            );
          }

          const receipt = freshApproval.receipt;
          if (
            freshApproval.targetType !== 'EARN' ||
            !receipt ||
            !freshApproval.receiptId
          ) {
            throw new DomainHttpException(
              422,
              'UNSUPPORTED_APPROVAL_TARGET',
              'This approval target is not available through the earn approval workflow yet',
            );
          }

          const now = new Date();

          if (freshApproval.expiresAt <= now) {
            await expireApproval(
              prisma,
              this.auditService,
              toApprovalExpiryRecord(freshApproval),
              now,
              null,
              {
                tenantId: actor.user.tenantId,
                id: actor.user.id,
              },
            );

            return { expired: true } as const;
          }

          if (decision === 'REJECTED') {
            const updated = await prisma.approval.updateMany({
              where: {
                tenantId,
                id: approvalId,
                status: ApprovalStatus.PENDING,
              },
              data: {
                status: ApprovalStatus.REJECTED,
                decidedAt: now,
                decisionByTenantId: actor.user.tenantId,
                decisionBy: actor.user.id,
                decisionReason: normalizedReason,
              },
            });

            if (updated.count !== 1) {
              throw new DomainHttpException(
                409,
                'APPROVAL_ALREADY_DECIDED',
                'Approval has already been decided',
              );
            }

            await prisma.receipt.update({
              where: { tenantId_id: { tenantId, id: freshApproval.receiptId } },
              data: {
                reviewStatus: ReceiptReviewStatus.REJECTED,
                reviewedAt: now,
                reviewedByTenantId: actor.user.tenantId,
                reviewedBy: actor.user.id,
                approvedAt: null,
                approvedByTenantId: null,
                approvedBy: null,
              },
            });

            await this.auditService.recordWithClient(prisma, {
              tenantId,
              actorId: actor.user.id,
              action: 'approval.reject',
              entityType: 'approval',
              entityId: approvalId,
              metadata: { decision, reason: normalizedReason, decidedAt: now },
            });

            return {
              id: approvalId,
              status: ApprovalStatus.REJECTED,
              receiptId: freshApproval.receiptId,
              reason: normalizedReason,
              decidedAt: now.toISOString(),
              executedAt: null,
            };
          }

          if (
            receipt.captureStatus !== 'PENDING_APPROVAL' ||
            receipt.reviewStatus !== ReceiptReviewStatus.PENDING
          ) {
            throw new DomainHttpException(
              400,
              'RECEIPT_NOT_ELIGIBLE',
              'Receipt does not require review',
            );
          }

          if (
            receipt.capturedByTenantId === actor.user.tenantId &&
            receipt.capturedBy === actor.user.id
          ) {
            throw new DomainHttpException(
              400,
              'REVIEW_SELF_DECISION_FORBIDDEN',
              'Capturing cashier cannot review the same receipt',
            );
          }

          if (
            receipt.branch.status !== BranchStatus.ACTIVE ||
            receipt.device?.status !== DeviceStatus.ACTIVE ||
            receipt.card.status !== CardStatus.ACTIVE ||
            receipt.customer.status !== CustomerStatus.ACTIVE ||
            receipt.customer.isStaff
          ) {
            throw new DomainHttpException(
              422,
              'RECEIPT_NO_LONGER_ELIGIBLE',
              'Receipt is no longer eligible',
            );
          }

          assertApprovalPolicyStillPermitsExecution(
            Number(receipt.purchaseAmountKobo),
            this.configService,
            freshApproval.policyVersion,
            freshApproval.reasonCode,
          );

          const approved = await prisma.approval.updateMany({
            where: { tenantId, id: approvalId, status: ApprovalStatus.PENDING },
            data: {
              status: ApprovalStatus.APPROVED,
              decidedAt: now,
              decisionByTenantId: actor.user.tenantId,
              decisionBy: actor.user.id,
              decisionReason: normalizedReason,
            },
          });

          if (approved.count !== 1) {
            throw new DomainHttpException(
              409,
              'APPROVAL_ALREADY_DECIDED',
              'Approval has already been decided',
            );
          }

          const creditKobo = calculateCreditKobo(
            Number(receipt.purchaseAmountKobo),
            this.configService,
          );

          const existingLedger = await prisma.loyaltyLedgerEntry.findFirst({
            where: {
              tenantId,
              receiptId: freshApproval.receiptId,
              type: LedgerEntryType.EARN,
            },
          });

          if (existingLedger) {
            throw new DomainHttpException(
              409,
              'LEDGER_ENTRY_ALREADY_EXISTS',
              'Ledger entry already exists',
            );
          }

          const ledgerEntry = await prisma.loyaltyLedgerEntry.create({
            data: {
              tenantId,
              customerId: receipt.customerId,
              receiptId: receipt.id,
              type: LedgerEntryType.EARN,
              direction: LedgerEntryDirection.CREDIT,
              amountKobo: creditKobo,
              status: LedgerEntryStatus.CONFIRMED,
              correlationId: `approval:${freshApproval.id}`,
              createdByTenantId: actor.user.tenantId,
              createdBy: actor.user.id,
              effectiveAt: receipt.occurredAt,
            },
          });

          await prisma.creditLot.create({
            data: {
              tenantId,
              customerId: receipt.customerId,
              earnLedgerEntryId: ledgerEntry.id,
              originalAmountKobo: creditKobo,
              remainingAmountKobo: creditKobo,
              earnedAt: receipt.occurredAt,
              expiresAt: addMonths(receipt.occurredAt, 12),
            },
          });

          if (this.producerRoutingService?.enabled) {
            await this.producerRoutingService.routeInTransaction(prisma, {
              tenantId,
              customerId: receipt.customerId,
              notificationType: 'earn-confirmed',
              occurrenceId: ledgerEntry.id,
              now,
            });
          } else {
            const outboxEvent = await prisma.outboxEvent.create({
              data: {
                tenantId,
                aggregateType: 'receipt',
                aggregateId: receipt.id,
                eventType: 'sms.send',
                payload: {
                  version: 1,
                  receiptId: receipt.id,
                  transactionId: ledgerEntry.id,
                  customerId: receipt.customerId,
                  phoneE164: receipt.customer.phoneE164,
                  template: 'earn-confirmed',
                  creditKobo: creditKobo.toString(),
                },
                status: 'PENDING',
                nextAttemptAt: now,
              },
            });
            await prisma.smsMessage.create({
              data: {
                tenantId,
                receiptId: receipt.id,
                outboxEventId: outboxEvent.id,
                phoneE164: receipt.customer.phoneE164,
                template: 'earn-confirmed',
                payload: {
                  version: 1,
                  receiptId: receipt.id,
                  transactionId: ledgerEntry.id,
                  customerId: receipt.customerId,
                  phoneE164: receipt.customer.phoneE164,
                  template: 'earn-confirmed',
                  creditKobo: creditKobo.toString(),
                },
                status: SmsMessageStatus.QUEUED,
                queuedAt: now,
              },
            });
          }

          await prisma.receipt.update({
            where: { tenantId_id: { tenantId, id: receipt.id } },
            data: {
              reviewStatus: ReceiptReviewStatus.APPROVED,
              reviewedAt: now,
              reviewedByTenantId: actor.user.tenantId,
              reviewedBy: actor.user.id,
              approvedAt: now,
              approvedByTenantId: actor.user.tenantId,
              approvedBy: actor.user.id,
            },
          });

          const executed = await prisma.approval.updateMany({
            where: {
              tenantId,
              id: approvalId,
              status: ApprovalStatus.APPROVED,
            },
            data: {
              status: ApprovalStatus.EXECUTED,
              executedAt: now,
            },
          });

          if (executed.count !== 1) {
            throw new DomainHttpException(
              409,
              'APPROVAL_EXECUTION_FAILED',
              'Approval execution did not complete',
            );
          }

          await this.auditService.recordWithClient(prisma, {
            tenantId,
            actorId: actor.user.id,
            action: 'approval.execute',
            entityType: 'approval',
            entityId: approvalId,
            metadata: {
              decision,
              reason: normalizedReason,
              executedAt: now,
              ledgerEntryId: ledgerEntry.id,
            },
          });

          return {
            id: approvalId,
            status: ApprovalStatus.EXECUTED,
            receiptId: receipt.id,
            ledgerEntryId: ledgerEntry.id,
            creditKobo: Number(creditKobo),
            reason: normalizedReason,
            decidedAt: now.toISOString(),
            executedAt: now.toISOString(),
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );

      if ('expired' in decisionResult) {
        throw new DomainHttpException(
          422,
          'APPROVAL_EXPIRED',
          'Approval has expired',
        );
      }

      if (this.prismaService.idempotencyRecord?.update) {
        await this.prismaService.idempotencyRecord.update({
          where: {
            tenantId_actorId_endpoint_idempotencyKey: {
              tenantId,
              actorId: actor.user.id,
              endpoint: APPROVAL_ENDPOINT,
              idempotencyKey: normalizedKey,
            },
          },
          data: {
            status: 'COMPLETED',
            responseJson: JSON.parse(
              JSON.stringify(decisionResult),
            ) as Prisma.InputJsonValue,
          },
        });
      }

      return decisionResult;
    } catch (error) {
      if (isUniqueIdempotencyConflict(error)) {
        const replay = await findApprovalIdempotency(
          this.prismaService,
          tenantId,
          actor.user.id,
          normalizedKey,
          requestHash,
        );
        if (replay?.responseJson) {
          return replay.responseJson as unknown as ApprovalDecisionResponse;
        }
        throw new DomainHttpException(
          409,
          'IDEMPOTENCY_CONFLICT',
          'Idempotency key reused with different payload',
        );
      }

      if (isTransactionConflict(error)) {
        throw new DomainHttpException(
          409,
          'APPROVAL_ALREADY_DECIDED',
          'Approval has already been decided',
        );
      }

      throw error;
    }
  }

  private async decideRedemptionApproval(
    prisma: Prisma.TransactionClient,
    tenantId: string,
    actor: AuthContext,
    approval: {
      id: string;
      redemptionId: string | null;
      receiptId: string | null;
      status: ApprovalStatus;
      expiresAt: Date;
      policyVersion: string;
      reasonCode: string | null;
      requestedByTenantId: string;
      requestedBy: string;
      redemption: {
        id: string;
        tenantId: string;
        branchId: string;
        customerId: string;
        cardId: string;
        deviceId: string;
        receiptId: string;
        requestedAmountKobo: bigint;
        basketAmountKobo: bigint;
        maximumAllowedKobo: bigint;
        status: RedemptionStatus;
        ledgerEntryId: string | null;
        policyVersion: string;
        receipt: {
          id: string;
          tenantId: string;
          branchId: string;
          customerId: string;
          cardId: string;
          deviceId: string | null;
          posReceiptNumber: string;
          purchaseAmountKobo: bigint;
          occurredAt: Date;
          capturedByTenantId: string;
          capturedBy: string;
          captureStatus: string;
          reviewStatus: ReceiptReviewStatus;
          branch: { status: BranchStatus };
          card: { status: CardStatus; customer: { phoneE164: string } };
          customer: {
            status: CustomerStatus;
            isStaff: boolean;
            phoneE164: string;
          };
          device: { status: DeviceStatus } | null;
        };
      } | null;
    },
    decision: 'APPROVED' | 'REJECTED',
    normalizedReason: string,
  ): Promise<ApprovalDecisionResponse> {
    const redemption = approval.redemption;
    if (!redemption || !approval.redemptionId || approval.receiptId) {
      throw new DomainHttpException(
        422,
        'UNSUPPORTED_APPROVAL_TARGET',
        'Redemption approval target is invalid',
      );
    }

    const receipt = redemption.receipt;
    const now = new Date();

    if (approval.expiresAt <= now) {
      await expireApproval(
        prisma,
        this.auditService,
        toApprovalExpiryRecord({
          id: approval.id,
          tenantId,
          targetType: ApprovalTargetType.REDEEM,
          receiptId: approval.receiptId,
          redemptionId: approval.redemptionId,
          redemption: approval.redemption
            ? { receiptId: approval.redemption.receiptId }
            : null,
        }),
        now,
        null,
        {
          tenantId: actor.user.tenantId,
          id: actor.user.id,
        },
      );

      return { expired: true } as never;
    }

    if (decision === 'REJECTED') {
      const updated = await prisma.approval.updateMany({
        where: { tenantId, id: approval.id, status: ApprovalStatus.PENDING },
        data: {
          status: ApprovalStatus.REJECTED,
          decidedAt: now,
          decisionByTenantId: actor.user.tenantId,
          decisionBy: actor.user.id,
          decisionReason: normalizedReason,
        },
      });

      if (updated.count !== 1) {
        throw new DomainHttpException(
          409,
          'APPROVAL_ALREADY_DECIDED',
          'Approval has already been decided',
        );
      }

      await prisma.redemption.update({
        where: { tenantId_id: { tenantId, id: redemption.id } },
        data: { status: RedemptionStatus.REJECTED, rejectedAt: now },
      });
      await prisma.receipt.update({
        where: { tenantId_id: { tenantId, id: receipt.id } },
        data: {
          reviewStatus: ReceiptReviewStatus.REJECTED,
          reviewedAt: now,
          reviewedByTenantId: actor.user.tenantId,
          reviewedBy: actor.user.id,
          approvedAt: null,
          approvedByTenantId: null,
          approvedBy: null,
        },
      });

      await this.auditService.recordWithClient(prisma, {
        tenantId,
        actorId: actor.user.id,
        action: 'redemption.rejected',
        entityType: 'redemption',
        entityId: redemption.id,
        metadata: { decision, reason: normalizedReason, decidedAt: now },
      });

      await this.auditService.recordWithClient(prisma, {
        tenantId,
        actorId: actor.user.id,
        action: 'redemption.approval.reject',
        entityType: 'approval',
        entityId: approval.id,
        metadata: { decision, reason: normalizedReason, decidedAt: now },
      });

      return {
        id: approval.id,
        status: ApprovalStatus.REJECTED,
        receiptId: receipt.id,
        redemptionId: redemption.id,
        reason: normalizedReason,
        decidedAt: now.toISOString(),
        executedAt: null,
      };
    }

    if (
      redemption.status !== RedemptionStatus.PENDING_APPROVAL ||
      receipt.captureStatus !== 'PENDING_APPROVAL' ||
      receipt.reviewStatus !== ReceiptReviewStatus.PENDING
    ) {
      throw new DomainHttpException(
        409,
        'APPROVAL_ALREADY_DECIDED',
        'Approval has already been decided',
      );
    }

    if (
      receipt.branch.status !== BranchStatus.ACTIVE ||
      receipt.device?.status !== DeviceStatus.ACTIVE ||
      receipt.card.status !== CardStatus.ACTIVE ||
      receipt.customer.status !== CustomerStatus.ACTIVE ||
      receipt.customer.isStaff
    ) {
      throw new DomainHttpException(
        422,
        'REDEMPTION_NO_LONGER_ELIGIBLE',
        'Redemption is no longer eligible',
      );
    }

    const configuredPolicy = prisma.policyConfiguration
      ? await prisma.policyConfiguration.findUnique({
          where: {
            tenantId_branchId: { tenantId, branchId: redemption.branchId },
          },
          select: {
            version: true,
            minRedemptionKobo: true,
            maxRedemptionBasketPercent: true,
            redemptionApprovalThresholdKobo: true,
            defaultEarnRateBps: true,
            purchaseFlagThresholdKobo: true,
            purchaseApprovalThresholdKobo: true,
            purchaseAmountCeilingKobo: true,
          },
        })
      : null;
    const earnPolicy: EarnPolicyValues | undefined = configuredPolicy
      ? {
          version: configuredPolicy.version,
          defaultEarnRateBps: configuredPolicy.defaultEarnRateBps,
          purchaseFlagThresholdKobo: configuredPolicy.purchaseFlagThresholdKobo,
          purchaseApprovalThresholdKobo:
            configuredPolicy.purchaseApprovalThresholdKobo,
          purchaseAmountCeilingKobo: configuredPolicy.purchaseAmountCeilingKobo,
        }
      : undefined;
    const redemptionPolicy = new RedemptionPolicyService(this.configService);
    const activeBalanceKobo =
      await this.activeBalanceService.getActiveBalanceKobo(
        tenantId,
        redemption.customerId,
        now,
        prisma,
      );
    const currentRedemptionPolicy = redemptionPolicy.evaluate(
      {
        requestedAmountKobo: redemption.requestedAmountKobo,
        basketAmountKobo: redemption.basketAmountKobo,
        activeBalanceKobo,
      },
      configuredPolicy
        ? {
            version: configuredPolicy.version,
            minRedemptionKobo: configuredPolicy.minRedemptionKobo,
            maxRedemptionBasketPercent:
              configuredPolicy.maxRedemptionBasketPercent,
            redemptionApprovalThresholdKobo:
              configuredPolicy.redemptionApprovalThresholdKobo,
          }
        : undefined,
    );
    const currentSettlementPolicyVersion = buildSettlementPolicyVersion(
      currentRedemptionPolicy.policyVersion,
      getApprovalPolicyVersion(this.configService, earnPolicy),
    );
    const expectedApprovalPolicyVersion = isSettlementPolicyVersion(
      approval.policyVersion,
    )
      ? currentSettlementPolicyVersion
      : currentRedemptionPolicy.policyVersion;
    if (approval.policyVersion !== expectedApprovalPolicyVersion) {
      throw new DomainHttpException(
        422,
        'APPROVAL_POLICY_CHANGED',
        'Approval policy changed after the request was captured',
      );
    }

    const purchaseAmountCeilingKobo =
      earnPolicy?.purchaseAmountCeilingKobo ??
      BigInt(
        this.configService.get<number>('PURCHASE_AMOUNT_CEILING_KOBO') ??
          100_000_000,
      );
    if (redemption.basketAmountKobo > purchaseAmountCeilingKobo) {
      throw new DomainHttpException(
        422,
        'APPROVAL_POLICY_CHANGED',
        'Approval can no longer be executed under the current policy ceiling',
      );
    }
    if (
      approval.reasonCode === APPROVAL_REASON_CODE &&
      resolveEarnCaptureStatus(
        Number(redemption.basketAmountKobo),
        this.configService,
        earnPolicy,
      ) !== 'PENDING_APPROVAL'
    ) {
      throw new DomainHttpException(
        422,
        'APPROVAL_POLICY_CHANGED',
        'Approval is no longer required under the current Earn policy',
      );
    }

    assertRedemptionApprovalPolicyStillPermitsExecution(
      {
        requestedAmountKobo: redemption.requestedAmountKobo,
        basketAmountKobo: redemption.basketAmountKobo,
        activeBalanceKobo,
        expectedPolicyVersion: redemption.policyVersion,
      },
      redemptionPolicy,
    );

    const approved = await prisma.approval.updateMany({
      where: { tenantId, id: approval.id, status: ApprovalStatus.PENDING },
      data: {
        status: ApprovalStatus.APPROVED,
        decidedAt: now,
        decisionByTenantId: actor.user.tenantId,
        decisionBy: actor.user.id,
        decisionReason: normalizedReason,
      },
    });

    if (approved.count !== 1) {
      throw new DomainHttpException(
        409,
        'APPROVAL_ALREADY_DECIDED',
        'Approval has already been decided',
      );
    }

    const settlement = await executeRedemptionSettlement(
      prisma,
      {
        activeBalanceService: this.activeBalanceService,
        lotAllocationService: this.lotAllocationService,
        producerRoutingService: this.producerRoutingService,
      },
      {
        tenantId,
        customerId: redemption.customerId,
        receiptId: receipt.id,
        redemptionId: redemption.id,
        basketAmountKobo: redemption.basketAmountKobo,
        redeemedAmountKobo: redemption.requestedAmountKobo,
        occurredAt: receipt.occurredAt,
        now,
        actorTenantId: actor.user.tenantId,
        actorId: actor.user.id,
        correlationId: `redemption-approval:${approval.id}`,
        phoneE164: receipt.customer.phoneE164,
        earnRateBps: resolveEarnRateBps(this.configService, earnPolicy),
      },
    );

    await prisma.receipt.update({
      where: { tenantId_id: { tenantId, id: receipt.id } },
      data: {
        reviewStatus: ReceiptReviewStatus.APPROVED,
        reviewedAt: now,
        reviewedByTenantId: actor.user.tenantId,
        reviewedBy: actor.user.id,
        approvedAt: now,
        approvedByTenantId: actor.user.tenantId,
        approvedBy: actor.user.id,
      },
    });

    const executed = await prisma.approval.updateMany({
      where: { tenantId, id: approval.id, status: ApprovalStatus.APPROVED },
      data: { status: ApprovalStatus.EXECUTED, executedAt: now },
    });

    if (executed.count !== 1) {
      throw new DomainHttpException(
        409,
        'APPROVAL_EXECUTION_FAILED',
        'Approval execution did not complete',
      );
    }

    await this.auditService.recordWithClient(prisma, {
      tenantId,
      actorId: actor.user.id,
      action: 'redemption.approval.execute',
      entityType: 'approval',
      entityId: approval.id,
      metadata: {
        decision,
        reason: normalizedReason,
        executedAt: now,
        ledgerEntryId: settlement.redemptionLedgerEntryId,
        earnLedgerEntryId: settlement.earnLedgerEntryId,
        redeemedAmountKobo: Number(redemption.requestedAmountKobo),
        netPaidAmountKobo: Number(settlement.netPaidAmountKobo),
        earnedKobo: Number(settlement.earnedKobo),
        remainingBalanceKobo: Number(settlement.remainingBalanceKobo),
      },
    });

    return {
      id: approval.id,
      status: ApprovalStatus.EXECUTED,
      receiptId: receipt.id,
      redemptionId: redemption.id,
      ledgerEntryId: settlement.redemptionLedgerEntryId,
      redeemedAmountKobo: Number(redemption.requestedAmountKobo),
      netPaidAmountKobo: Number(settlement.netPaidAmountKobo),
      earnedKobo: Number(settlement.earnedKobo),
      earnTransactionId: settlement.earnLedgerEntryId,
      remainingBalanceKobo: Number(settlement.remainingBalanceKobo),
      reason: normalizedReason,
      decidedAt: now.toISOString(),
      executedAt: now.toISOString(),
    };
  }
}

function normalizeIdempotencyKey(key: string | undefined): string {
  const normalized = key?.trim();
  if (!normalized) {
    throw new BadRequestException('Idempotency-Key header is required');
  }

  return normalized;
}

function normalizeReceiptNumber(value: string): string {
  const normalized = value.trim();
  if (!normalized) {
    throw new BadRequestException('posReceiptNumber is required');
  }

  return normalized;
}

function normalizeReceiptIdentity(value: string): string {
  return value.trim().toUpperCase();
}

function parseDate(value: string, fieldName: string): Date {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException(`${fieldName} must be a valid date-time`);
  }

  return date;
}

function assertPurchaseAmountAllowed(
  purchaseAmountKobo: number,
  configService: ConfigService,
  configuredPolicy?: Pick<EarnPolicyValues, 'purchaseAmountCeilingKobo'>,
): void {
  if (!Number.isSafeInteger(purchaseAmountKobo)) {
    throw new BadRequestException('purchaseAmountKobo must be a safe integer');
  }

  const purchaseAmountCeilingKobo = configuredPolicy
    ? Number(configuredPolicy.purchaseAmountCeilingKobo)
    : (configService.get<number>('PURCHASE_AMOUNT_CEILING_KOBO') ??
      100_000_000);

  if (purchaseAmountKobo > purchaseAmountCeilingKobo) {
    throw new BadRequestException(
      'purchaseAmountKobo exceeds the allowed maximum',
    );
  }
}

function resolveCaptureStatus(
  purchaseAmountKobo: number,
  configService: ConfigService,
  configuredPolicy?: Pick<
    EarnPolicyValues,
    'purchaseFlagThresholdKobo' | 'purchaseApprovalThresholdKobo'
  >,
): 'CAPTURED' | 'FLAGGED' | 'PENDING_APPROVAL' {
  return resolveEarnCaptureStatus(
    purchaseAmountKobo,
    configService,
    configuredPolicy,
  );
}

function hashRequest(payload: Record<string, unknown>): string {
  return createHash('sha256').update(stableStringify(payload)).digest('hex');
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }

  const entries = Object.entries(value as Record<string, unknown>).sort(
    ([left], [right]) => left.localeCompare(right),
  );
  return `{${entries
    .map(
      ([key, entryValue]) =>
        `${JSON.stringify(key)}:${stableStringify(entryValue)}`,
    )
    .join(',')}}`;
}

function deriveReceiptWeekStart(
  occurredAt: Date,
  timeZone: string,
  receiptWeekStartDay: number,
): Date {
  if (receiptWeekStartDay < 0 || receiptWeekStartDay > 6) {
    throw new BadRequestException('Branch receipt week start day is invalid');
  }

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(occurredAt);

  const year = Number(parts.find((part) => part.type === 'year')?.value);
  const month = Number(parts.find((part) => part.type === 'month')?.value);
  const day = Number(parts.find((part) => part.type === 'day')?.value);

  if ([year, month, day].some((part) => Number.isNaN(part))) {
    throw new BadRequestException('Unable to derive receipt week start');
  }

  const localDate = new Date(Date.UTC(year, month - 1, day));
  const localWeekday = localDate.getUTCDay();
  const weekStartZeroBased = receiptWeekStartDay;
  const deltaDays = (7 + localWeekday - weekStartZeroBased) % 7;

  return new Date(Date.UTC(year, month - 1, day - deltaDays));
}

function assertReceiptTimestampAllowed(
  role: UserRole,
  occurredAt: Date,
  overrideReason?: string,
  isLateReceiptClaim = false,
): boolean {
  const skewMs = occurredAt.getTime() - Date.now();
  if (skewMs > MAX_POS_FUTURE_SKEW_MS) {
    return assertOverrideAllowed(role, overrideReason, 'future');
  }

  if (
    skewMs < -MAX_POS_PAST_SKEW_MS &&
    !(isLateReceiptClaim && role === UserRole.CASHIER)
  ) {
    return assertOverrideAllowed(role, overrideReason, 'stale');
  }

  return false;
}

function assertOverrideAllowed(
  role: UserRole,
  overrideReason: string | undefined,
  kind: 'future' | 'stale',
): boolean {
  if (role === UserRole.CASHIER) {
    throw new BadRequestException(
      `occurredAt cannot be ${kind === 'future' ? 'in the future' : 'too old'}`,
    );
  }

  if (!overrideReason) {
    throw new BadRequestException(
      'overrideReason is required for timestamp overrides',
    );
  }

  return true;
}

function calculateCreditKobo(
  purchaseAmountKobo: number,
  configService: ConfigService,
  configuredPolicy?: Pick<EarnPolicyValues, 'defaultEarnRateBps'>,
): bigint {
  const earnRateBps = BigInt(
    configuredPolicy?.defaultEarnRateBps ??
      configService.get<number>('DEFAULT_EARN_RATE_BPS') ??
      200,
  );

  return calculateEarnAmountKobo(BigInt(purchaseAmountKobo), earnRateBps);
}

function getApprovalPolicyVersion(
  configService: ConfigService,
  configuredPolicy?: EarnPolicyValues,
): string {
  return getEarnApprovalPolicyVersion(configService, configuredPolicy);
}

function assertApprovalPolicyStillPermitsExecution(
  purchaseAmountKobo: number,
  configService: ConfigService,
  expectedPolicyVersion: string,
  reasonCode?: string | null,
): void {
  const purchaseAmountCeilingKobo =
    configService.get<number>('PURCHASE_AMOUNT_CEILING_KOBO') ?? 100_000_000;
  const currentPolicyVersion = getApprovalPolicyVersion(configService);

  if (purchaseAmountKobo > purchaseAmountCeilingKobo) {
    throw new DomainHttpException(
      422,
      'APPROVAL_POLICY_CHANGED',
      'Approval can no longer be executed under the current policy ceiling',
    );
  }

  if (
    expectedPolicyVersion !== LEGACY_APPROVAL_POLICY_VERSION &&
    expectedPolicyVersion !== currentPolicyVersion
  ) {
    throw new DomainHttpException(
      422,
      'APPROVAL_POLICY_CHANGED',
      'Approval policy changed after the request was captured',
    );
  }

  if (
    reasonCode !== LATE_RECEIPT_APPROVAL_REASON_CODE &&
    resolveCaptureStatus(purchaseAmountKobo, configService) !==
      'PENDING_APPROVAL'
  ) {
    throw new DomainHttpException(
      422,
      'APPROVAL_POLICY_CHANGED',
      'Approval is no longer required under the current policy',
    );
  }
}

function assertRedemptionApprovalPolicyStillPermitsExecution(
  input: {
    requestedAmountKobo: bigint;
    basketAmountKobo: bigint;
    activeBalanceKobo: bigint;
    expectedPolicyVersion: string;
  },
  redemptionPolicyService: RedemptionPolicyService,
): void {
  const currentPolicy = redemptionPolicyService.evaluate({
    requestedAmountKobo: input.requestedAmountKobo,
    basketAmountKobo: input.basketAmountKobo,
    activeBalanceKobo: input.activeBalanceKobo,
  });

  if (input.expectedPolicyVersion !== currentPolicy.policyVersion) {
    throw new DomainHttpException(
      422,
      'APPROVAL_POLICY_CHANGED',
      'Approval policy changed after the request was captured',
    );
  }

  if (input.requestedAmountKobo < currentPolicy.minimumRedemptionKobo) {
    throw new DomainHttpException(
      422,
      'MINIMUM_REDEMPTION_NOT_MET',
      'Requested redemption is below the minimum amount',
    );
  }

  if (input.requestedAmountKobo > currentPolicy.maximumAllowedKobo) {
    throw new DomainHttpException(
      422,
      'INSUFFICIENT_BALANCE',
      'Active balance is lower than requested redemption amount',
    );
  }

  if (input.requestedAmountKobo <= currentPolicy.approvalThresholdKobo) {
    throw new DomainHttpException(
      422,
      'APPROVAL_POLICY_CHANGED',
      'Approval is no longer required under the current redemption policy',
    );
  }
}

async function findTransactionSmsMessage(
  prismaService: PrismaService,
  input: {
    tenantId: string;
    ledgerEntryId: string;
    redemptionId: string | null;
    receiptId: string | null;
  },
) {
  const byLedgerEntry = await prismaService.smsMessage.findFirst({
    where: {
      tenantId: input.tenantId,
      ledgerEntryId: input.ledgerEntryId,
    },
    orderBy: { createdAt: 'desc' },
  });

  if (byLedgerEntry) {
    return byLedgerEntry;
  }

  if (input.redemptionId) {
    const byRedemption = await prismaService.smsMessage.findFirst({
      where: {
        tenantId: input.tenantId,
        redemptionId: input.redemptionId,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (byRedemption) {
      return byRedemption;
    }
  }

  if (input.receiptId) {
    return prismaService.smsMessage.findFirst({
      where: {
        tenantId: input.tenantId,
        receiptId: input.receiptId,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  return null;
}

async function lockApprovalExecutionRows(
  prisma: Prisma.TransactionClient,
  approval: {
    id: string;
    tenantId: string;
    receiptId: string | null;
    redemptionId: string | null;
    targetType: ApprovalTargetType;
    receipt?: {
      id: string;
      tenantId: string;
      customerId: string;
      cardId: string;
      deviceId: string | null;
    } | null;
    redemption?: {
      id: string;
      tenantId: string;
      customerId: string;
      cardId: string;
      deviceId: string;
      receiptId: string;
    } | null;
  },
): Promise<void> {
  await lockSingleRow(prisma, 'Approval', approval.tenantId, approval.id);

  const receiptIds = new Set<string>();
  const customerIds = new Set<string>();
  const cardIds = new Set<string>();
  const deviceIds = new Set<string>();

  if (approval.receiptId) {
    receiptIds.add(approval.receiptId);
  }

  if (approval.receipt) {
    customerIds.add(approval.receipt.customerId);
    cardIds.add(approval.receipt.cardId);
    if (approval.receipt.deviceId) {
      deviceIds.add(approval.receipt.deviceId);
    }
  }

  if (
    approval.targetType === ApprovalTargetType.REDEEM &&
    approval.redemptionId
  ) {
    await lockSingleRow(
      prisma,
      'Redemption',
      approval.tenantId,
      approval.redemptionId,
    );

    if (approval.redemption) {
      receiptIds.add(approval.redemption.receiptId);
      customerIds.add(approval.redemption.customerId);
      cardIds.add(approval.redemption.cardId);
      deviceIds.add(approval.redemption.deviceId);

      await lockEligibleCreditLots(
        prisma,
        approval.tenantId,
        approval.redemption.customerId,
      );
      await lockRedemptionAllocations(
        prisma,
        approval.tenantId,
        approval.redemption.id,
      );
    }
  }

  await lockRowsByIds(prisma, 'Receipt', approval.tenantId, receiptIds);
  await lockRowsByIds(prisma, 'Customer', approval.tenantId, customerIds);
  await lockRowsByIds(prisma, 'Card', approval.tenantId, cardIds);
  await lockRowsByIds(prisma, 'Device', approval.tenantId, deviceIds);
}

async function lockRowsByIds(
  prisma: Prisma.TransactionClient,
  table: 'Receipt' | 'Customer' | 'Card' | 'Device',
  tenantId: string,
  ids: Set<string>,
): Promise<void> {
  const orderedIds = [...ids].sort();

  if (orderedIds.length === 0) {
    return;
  }

  switch (table) {
    case 'Receipt':
      await prisma.$queryRaw(Prisma.sql`
        SELECT 1
        FROM "Receipt"
        WHERE "tenantId" = ${tenantId}
          AND "id" IN (${Prisma.join(orderedIds)})
        ORDER BY "id" ASC
        FOR UPDATE
      `);
      return;
    case 'Customer':
      await prisma.$queryRaw(Prisma.sql`
        SELECT 1
        FROM "Customer"
        WHERE "tenantId" = ${tenantId}
          AND "id" IN (${Prisma.join(orderedIds)})
        ORDER BY "id" ASC
        FOR UPDATE
      `);
      return;
    case 'Card':
      await prisma.$queryRaw(Prisma.sql`
        SELECT 1
        FROM "Card"
        WHERE "tenantId" = ${tenantId}
          AND "id" IN (${Prisma.join(orderedIds)})
        ORDER BY "id" ASC
        FOR UPDATE
      `);
      return;
    case 'Device':
      await prisma.$queryRaw(Prisma.sql`
        SELECT 1
        FROM "Device"
        WHERE "tenantId" = ${tenantId}
          AND "id" IN (${Prisma.join(orderedIds)})
        ORDER BY "id" ASC
        FOR UPDATE
      `);
      return;
  }
}

async function lockSingleRow(
  prisma: Prisma.TransactionClient,
  table: 'Approval' | 'Redemption',
  tenantId: string,
  id: string,
): Promise<void> {
  await prisma.$queryRaw(Prisma.sql`
    SELECT 1
    FROM ${Prisma.raw(`"${table}"`)}
    WHERE "tenantId" = ${tenantId}
      AND "id" = ${id}
    FOR UPDATE
  `);
}

async function lockEligibleCreditLots(
  prisma: Prisma.TransactionClient,
  tenantId: string,
  customerId: string,
): Promise<void> {
  await prisma.$queryRaw(Prisma.sql`
    SELECT 1
    FROM "CreditLot"
    WHERE "tenantId" = ${tenantId}
      AND "customerId" = ${customerId}
      AND "remainingAmountKobo" > 0
      AND "expiresAt" > NOW()
    ORDER BY "expiresAt" ASC, "earnedAt" ASC, "id" ASC
    FOR UPDATE
  `);
}

async function lockRedemptionAllocations(
  prisma: Prisma.TransactionClient,
  tenantId: string,
  redemptionId: string,
): Promise<void> {
  await prisma.$queryRaw(Prisma.sql`
    SELECT 1
    FROM "RedemptionAllocation"
    WHERE "tenantId" = ${tenantId}
      AND "redemptionId" = ${redemptionId}
    ORDER BY "allocationOrder" ASC, "id" ASC
    FOR UPDATE
  `);
}

function addMonths(date: Date, months: number): Date {
  return addUtcMonthsClamped(date, months);
}

async function cleanupExpiredIdempotencyRecords(
  prismaService: PrismaService,
  tenantId: string,
  actorId: string,
  normalizedKey: string,
): Promise<void> {
  await prismaService.idempotencyRecord.deleteMany({
    where: {
      tenantId,
      actorId,
      endpoint: EARN_ENDPOINT,
      idempotencyKey: normalizedKey,
      expiresAt: { lte: new Date() },
    },
  });
}

async function findApprovalIdempotency(
  prismaService: PrismaService,
  tenantId: string,
  actorId: string,
  normalizedKey: string,
  requestHash: string,
) {
  if (
    !prismaService.idempotencyRecord?.deleteMany ||
    !prismaService.idempotencyRecord?.findUnique
  ) {
    return null;
  }

  await prismaService.idempotencyRecord.deleteMany({
    where: {
      tenantId,
      actorId,
      endpoint: APPROVAL_ENDPOINT,
      idempotencyKey: normalizedKey,
      expiresAt: { lte: new Date() },
    },
  });

  const existing = await prismaService.idempotencyRecord.findUnique({
    where: {
      tenantId_actorId_endpoint_idempotencyKey: {
        tenantId,
        actorId,
        endpoint: APPROVAL_ENDPOINT,
        idempotencyKey: normalizedKey,
      },
    },
  });

  if (existing && existing.requestHash !== requestHash) {
    return { ...existing, responseJson: null };
  }

  return existing;
}

async function findCompletedEarnReplay(
  prismaService: PrismaService,
  tenantId: string,
  actorId: string,
  normalizedKey: string,
  requestHash: string,
): Promise<EarnTransactionResponse | null> {
  const replay = await prismaService.idempotencyRecord.findUnique({
    where: {
      tenantId_actorId_endpoint_idempotencyKey: {
        tenantId,
        actorId,
        endpoint: EARN_ENDPOINT,
        idempotencyKey: normalizedKey,
      },
    },
  });

  if (replay?.requestHash === requestHash && replay.responseJson) {
    return replay.responseJson as unknown as EarnTransactionResponse;
  }

  return null;
}

async function waitForSerializationRetryJitter(): Promise<void> {
  const delayMs = Math.floor(
    Math.random() * (EARN_SERIALIZATION_RETRY_JITTER_MS + 1),
  );

  await new Promise((resolve) => setTimeout(resolve, delayMs));
}

function isUniqueIdempotencyConflict(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    return false;
  }

  if (error.code !== 'P2002') {
    return false;
  }

  const target = Array.isArray(error.meta?.target)
    ? error.meta.target.join(', ')
    : typeof error.meta?.target === 'string'
      ? error.meta.target
      : '';

  return (
    target.includes('actorId') &&
    target.includes('endpoint') &&
    target.includes('idempotencyKey')
  );
}

function isUniqueReceiptConflict(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    return false;
  }

  if (error.code !== 'P2002') {
    return false;
  }

  const target = Array.isArray(error.meta?.target)
    ? error.meta.target.join(', ')
    : typeof error.meta?.target === 'string'
      ? error.meta.target
      : '';

  return (
    target.includes('tenantId') &&
    target.includes('branchId') &&
    target.includes('receiptWeekStart') &&
    target.includes('normalizedPosReceiptNumber')
  );
}

function isTransactionWithinReadScope(
  actor: AuthContext,
  branchId: string,
): boolean {
  if (actor.user.role === UserRole.ADMIN) {
    return true;
  }

  return Boolean(actor.user.branchId && actor.user.branchId === branchId);
}

function isTransactionConflict(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return (
      error.code === 'P2034' ||
      error.message.includes(
        'could not serialize access due to concurrent update',
      ) ||
      error.message.includes(
        'could not serialize access due to read/write dependencies among transactions',
      )
    );
  }

  if (error instanceof Error) {
    return (
      error.message.includes(
        'could not serialize access due to concurrent update',
      ) ||
      error.message.includes(
        'could not serialize access due to read/write dependencies among transactions',
      )
    );
  }

  return false;
}
