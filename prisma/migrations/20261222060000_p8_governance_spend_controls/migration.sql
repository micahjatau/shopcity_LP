-- CreateEnum
CREATE TYPE "WhatsAppPolicyType" AS ENUM ('OPERATIONS_ACCESS', 'CAPACITY', 'RETENTION', 'SPEND');

-- CreateEnum
CREATE TYPE "WhatsAppPolicyScopeType" AS ENUM ('TENANT');

-- CreateEnum
CREATE TYPE "WhatsAppPolicyDecisionStatus" AS ENUM ('APPROVED', 'REVOKED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "WhatsAppPolicyApproverGrantEventType" AS ENUM ('REVOKED');

-- CreateEnum
CREATE TYPE "WhatsAppSpendReservationStatus" AS ENUM ('RESERVED', 'OUTCOME_UNKNOWN', 'AWAITING_ACTUAL', 'RELEASED_NON_SUBMISSION', 'ACTUAL_RECONCILED');

-- CreateEnum
CREATE TYPE "WhatsAppSpendLedgerEventType" AS ENUM ('RESERVED', 'CONFIRMED_NON_SUBMISSION_RELEASED', 'OUTCOME_UNKNOWN', 'AWAITING_ACTUAL', 'ACTUAL_CHARGE_RECONCILED');

-- CreateTable
CREATE TABLE "WhatsAppPolicyApproverGrant" (
    "id" TEXT NOT NULL,
    "approverTenantId" TEXT NOT NULL,
    "approverUserId" TEXT NOT NULL,
    "policyType" "WhatsAppPolicyType" NOT NULL,
    "scopeType" "WhatsAppPolicyScopeType" NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "scopeTenantId" TEXT NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validUntil" TIMESTAMP(3),
    "sourceReference" TEXT NOT NULL,
    "provisionedByReference" TEXT NOT NULL,
    "provisionedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppPolicyApproverGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppPolicyApproverGrantEvent" (
    "id" TEXT NOT NULL,
    "approverTenantId" TEXT NOT NULL,
    "grantId" TEXT NOT NULL,
    "actorTenantId" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "eventType" "WhatsAppPolicyApproverGrantEventType" NOT NULL,
    "reasonCode" TEXT NOT NULL,
    "sourceReference" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppPolicyApproverGrantEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppOperationalPolicy" (
    "id" TEXT NOT NULL,
    "policyType" "WhatsAppPolicyType" NOT NULL,
    "scopeType" "WhatsAppPolicyScopeType" NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "policyDocument" JSONB NOT NULL,
    "createdByTenantId" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppOperationalPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppPolicyApprovalEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "status" "WhatsAppPolicyDecisionStatus" NOT NULL,
    "approverTenantId" TEXT NOT NULL,
    "approverUserId" TEXT NOT NULL,
    "approverGrantId" TEXT NOT NULL,
    "sourceReference" TEXT NOT NULL,
    "reasonCode" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "effectiveFrom" TIMESTAMP(3),
    "effectiveUntil" TIMESTAMP(3),
    "supersededById" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppPolicyApprovalEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppSpendPeriod" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "policyVersion" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "currency" TEXT NOT NULL,
    "priceSourceVersion" TEXT NOT NULL,
    "unitPriceMinorUnits" BIGINT NOT NULL,
    "softLimitMinorUnits" BIGINT,
    "hardLimitMinorUnits" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppSpendPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppSpendReservation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "periodId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "policyVersion" TEXT NOT NULL,
    "priceSourceVersion" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "estimatedMinorUnits" BIGINT NOT NULL,
    "actualChargeMinorUnits" BIGINT,
    "actualSourceReference" TEXT,
    "actualSourceVersion" TEXT,
    "status" "WhatsAppSpendReservationStatus" NOT NULL DEFAULT 'RESERVED',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppSpendReservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppSpendLedgerEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "eventType" "WhatsAppSpendLedgerEventType" NOT NULL,
    "currency" TEXT NOT NULL,
    "estimatedMinorUnits" BIGINT,
    "actualChargeMinorUnits" BIGINT,
    "sourceEventReference" TEXT,
    "sourceVersion" TEXT,
    "deduplicationKey" TEXT,
    "reasonCode" TEXT,
    "actorTenantId" TEXT,
    "actorUserId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppSpendLedgerEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WhatsAppPolicyApproverGrant_approverTenantId_approverUserId_idx" ON "WhatsAppPolicyApproverGrant"("approverTenantId", "approverUserId", "policyType", "scopeKey", "validFrom");

-- CreateIndex
CREATE INDEX "WhatsAppPolicyApproverGrant_scopeTenantId_policyType_scopeK_idx" ON "WhatsAppPolicyApproverGrant"("scopeTenantId", "policyType", "scopeKey");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppPolicyApproverGrant_approverTenantId_id_key" ON "WhatsAppPolicyApproverGrant"("approverTenantId", "id");

-- CreateIndex
CREATE INDEX "WhatsAppPolicyApproverGrantEvent_approverTenantId_grantId_o_idx" ON "WhatsAppPolicyApproverGrantEvent"("approverTenantId", "grantId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppPolicyApproverGrantEvent_approverTenantId_id_key" ON "WhatsAppPolicyApproverGrantEvent"("approverTenantId", "id");

-- CreateIndex
CREATE INDEX "WhatsAppOperationalPolicy_tenantId_policyType_scopeKey_crea_idx" ON "WhatsAppOperationalPolicy"("tenantId", "policyType", "scopeKey", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppOperationalPolicy_policyType_scopeKey_version_key" ON "WhatsAppOperationalPolicy"("policyType", "scopeKey", "version");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppOperationalPolicy_tenantId_id_key" ON "WhatsAppOperationalPolicy"("tenantId", "id");

-- CreateIndex
CREATE INDEX "WhatsAppPolicyApprovalEvent_tenantId_policyId_occurredAt_idx" ON "WhatsAppPolicyApprovalEvent"("tenantId", "policyId", "occurredAt");

-- CreateIndex
CREATE INDEX "WhatsAppPolicyApprovalEvent_approverTenantId_approverUserId_idx" ON "WhatsAppPolicyApprovalEvent"("approverTenantId", "approverUserId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppPolicyApprovalEvent_policyId_revision_key" ON "WhatsAppPolicyApprovalEvent"("policyId", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppPolicyApprovalEvent_requestId_key" ON "WhatsAppPolicyApprovalEvent"("requestId");

-- CreateIndex
CREATE INDEX "WhatsAppSpendPeriod_tenantId_periodStart_periodEnd_idx" ON "WhatsAppSpendPeriod"("tenantId", "periodStart", "periodEnd");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppSpendPeriod_tenantId_policyId_key" ON "WhatsAppSpendPeriod"("tenantId", "policyId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppSpendPeriod_tenantId_id_key" ON "WhatsAppSpendPeriod"("tenantId", "id");

-- CreateIndex
CREATE INDEX "WhatsAppSpendReservation_tenantId_periodId_status_idx" ON "WhatsAppSpendReservation"("tenantId", "periodId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppSpendReservation_tenantId_messageId_key" ON "WhatsAppSpendReservation"("tenantId", "messageId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppSpendReservation_tenantId_id_key" ON "WhatsAppSpendReservation"("tenantId", "id");

-- CreateIndex
CREATE INDEX "WhatsAppSpendLedgerEvent_tenantId_reservationId_occurredAt_idx" ON "WhatsAppSpendLedgerEvent"("tenantId", "reservationId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppSpendLedgerEvent_tenantId_id_key" ON "WhatsAppSpendLedgerEvent"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppSpendLedgerEvent_tenantId_reservationId_revision_key" ON "WhatsAppSpendLedgerEvent"("tenantId", "reservationId", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppSpendLedgerEvent_tenantId_deduplicationKey_key" ON "WhatsAppSpendLedgerEvent"("tenantId", "deduplicationKey");

-- AddForeignKey
ALTER TABLE "WhatsAppPolicyApproverGrant" ADD CONSTRAINT "WhatsAppPolicyApproverGrant_approverTenantId_approverUserI_fkey" FOREIGN KEY ("approverTenantId", "approverUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppPolicyApproverGrant" ADD CONSTRAINT "WhatsAppPolicyApproverGrant_scopeTenantId_fkey" FOREIGN KEY ("scopeTenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppPolicyApproverGrantEvent" ADD CONSTRAINT "WhatsAppPolicyApproverGrantEvent_approverTenantId_grantId_fkey" FOREIGN KEY ("approverTenantId", "grantId") REFERENCES "WhatsAppPolicyApproverGrant"("approverTenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppPolicyApproverGrantEvent" ADD CONSTRAINT "WhatsAppPolicyApproverGrantEvent_actorTenantId_actorUserId_fkey" FOREIGN KEY ("actorTenantId", "actorUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppOperationalPolicy" ADD CONSTRAINT "WhatsAppOperationalPolicy_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppOperationalPolicy" ADD CONSTRAINT "WhatsAppOperationalPolicy_createdByTenantId_createdByUserI_fkey" FOREIGN KEY ("createdByTenantId", "createdByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppPolicyApprovalEvent" ADD CONSTRAINT "WhatsAppPolicyApprovalEvent_tenantId_policyId_fkey" FOREIGN KEY ("tenantId", "policyId") REFERENCES "WhatsAppOperationalPolicy"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppPolicyApprovalEvent" ADD CONSTRAINT "WhatsAppPolicyApprovalEvent_approverTenantId_approverUserI_fkey" FOREIGN KEY ("approverTenantId", "approverUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppPolicyApprovalEvent" ADD CONSTRAINT "WhatsAppPolicyApprovalEvent_approverTenantId_approverGrant_fkey" FOREIGN KEY ("approverTenantId", "approverGrantId") REFERENCES "WhatsAppPolicyApproverGrant"("approverTenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppSpendPeriod" ADD CONSTRAINT "WhatsAppSpendPeriod_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppSpendPeriod" ADD CONSTRAINT "WhatsAppSpendPeriod_tenantId_policyId_fkey" FOREIGN KEY ("tenantId", "policyId") REFERENCES "WhatsAppOperationalPolicy"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppSpendReservation" ADD CONSTRAINT "WhatsAppSpendReservation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppSpendReservation" ADD CONSTRAINT "WhatsAppSpendReservation_tenantId_periodId_fkey" FOREIGN KEY ("tenantId", "periodId") REFERENCES "WhatsAppSpendPeriod"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppSpendReservation" ADD CONSTRAINT "WhatsAppSpendReservation_tenantId_messageId_fkey" FOREIGN KEY ("tenantId", "messageId") REFERENCES "WhatsAppMessage"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppSpendLedgerEvent" ADD CONSTRAINT "WhatsAppSpendLedgerEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppSpendLedgerEvent" ADD CONSTRAINT "WhatsAppSpendLedgerEvent_tenantId_reservationId_fkey" FOREIGN KEY ("tenantId", "reservationId") REFERENCES "WhatsAppSpendReservation"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppSpendLedgerEvent" ADD CONSTRAINT "WhatsAppSpendLedgerEvent_actorTenantId_actorUserId_fkey" FOREIGN KEY ("actorTenantId", "actorUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Enforce exact tenant scope and interval/amount invariants independently of application code.
ALTER TABLE "WhatsAppPolicyApproverGrant"
  ADD CONSTRAINT "WhatsAppPolicyApproverGrant_scope_valid_check"
  CHECK (
    "scopeType" = 'TENANT'
    AND "scopeTenantId" = "approverTenantId"
    AND "scopeKey" = 'TENANT:' || "scopeTenantId"
    AND ("validUntil" IS NULL OR "validUntil" > "validFrom")
    AND length(btrim("sourceReference")) > 0
    AND length(btrim("provisionedByReference")) > 0
  );

ALTER TABLE "WhatsAppOperationalPolicy"
  ADD CONSTRAINT "WhatsAppOperationalPolicy_scope_valid_check"
  CHECK (
    "scopeType" = 'TENANT'
    AND "scopeKey" = 'TENANT:' || "tenantId"
    AND "createdByTenantId" = "tenantId"
    AND length(btrim("version")) > 0
  );

ALTER TABLE "WhatsAppPolicyApprovalEvent"
  ADD CONSTRAINT "WhatsAppPolicyApprovalEvent_provenance_valid_check"
  CHECK (
    "tenantId" = "approverTenantId"
    AND length(btrim("sourceReference")) > 0
    AND length(btrim("reasonCode")) > 0
    AND "revision" > 0
    AND ("effectiveUntil" IS NULL OR ("effectiveFrom" IS NOT NULL AND "effectiveUntil" > "effectiveFrom"))
    AND (("status" = 'SUPERSEDED' AND "supersededById" IS NOT NULL) OR ("status" <> 'SUPERSEDED' AND "supersededById" IS NULL))
    AND ("status" <> 'APPROVED' OR "effectiveFrom" IS NOT NULL)
  );

ALTER TABLE "WhatsAppSpendPeriod"
  ADD CONSTRAINT "WhatsAppSpendPeriod_policy_values_valid_check"
  CHECK (
    "periodStart" < "periodEnd"
    AND "currency" ~ '^[A-Z]{3}$'
    AND length(btrim("priceSourceVersion")) > 0
    AND "unitPriceMinorUnits" > 0
    AND "hardLimitMinorUnits" > 0
    AND ("softLimitMinorUnits" IS NULL OR ("softLimitMinorUnits" > 0 AND "softLimitMinorUnits" <= "hardLimitMinorUnits"))
  );

ALTER TABLE "WhatsAppSpendReservation"
  ADD CONSTRAINT "WhatsAppSpendReservation_values_valid_check"
  CHECK (
    "estimatedMinorUnits" > 0
    AND length(btrim("priceSourceVersion")) > 0
    AND "revision" > 0
    AND ("actualChargeMinorUnits" IS NULL OR "actualChargeMinorUnits" >= 0)
    AND (
      ("status" = 'ACTUAL_RECONCILED'
        AND "actualChargeMinorUnits" IS NOT NULL
        AND length(btrim(COALESCE("actualSourceReference", ''))) > 0
        AND length(btrim(COALESCE("actualSourceVersion", ''))) > 0)
      OR
      ("status" <> 'ACTUAL_RECONCILED'
        AND "actualChargeMinorUnits" IS NULL
        AND "actualSourceReference" IS NULL
        AND "actualSourceVersion" IS NULL)
    )
  );

ALTER TABLE "WhatsAppSpendLedgerEvent"
  ADD CONSTRAINT "WhatsAppSpendLedgerEvent_values_valid_check"
  CHECK (
    "revision" > 0
    AND ("estimatedMinorUnits" IS NULL OR "estimatedMinorUnits" > 0)
    AND ("actualChargeMinorUnits" IS NULL OR "actualChargeMinorUnits" >= 0)
    AND "currency" ~ '^[A-Z]{3}$'
    AND (
      ("eventType" = 'ACTUAL_CHARGE_RECONCILED'
        AND "actualChargeMinorUnits" IS NOT NULL
        AND length(btrim(COALESCE("sourceEventReference", ''))) > 0
        AND length(btrim(COALESCE("sourceVersion", ''))) > 0)
      OR
      ("eventType" <> 'ACTUAL_CHARGE_RECONCILED'
        AND "estimatedMinorUnits" IS NOT NULL
        AND "actualChargeMinorUnits" IS NULL)
    )
    AND (
      ("actorTenantId" IS NULL AND "actorUserId" IS NULL)
      OR ("actorTenantId" = "tenantId" AND "actorUserId" IS NOT NULL)
    )
  );

-- Immutable approval, policy, spend-period, ledger, and control-history records.
CREATE FUNCTION "prevent_whatsapp_p8_mutation"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only; operation % is forbidden', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER "WhatsAppPolicyApproverGrant_immutable_row"
  BEFORE UPDATE OR DELETE ON "WhatsAppPolicyApproverGrant"
  FOR EACH ROW EXECUTE FUNCTION "prevent_whatsapp_p8_mutation"();
CREATE TRIGGER "WhatsAppPolicyApproverGrant_immutable_truncate"
  BEFORE TRUNCATE ON "WhatsAppPolicyApproverGrant"
  FOR EACH STATEMENT EXECUTE FUNCTION "prevent_whatsapp_p8_mutation"();

CREATE TRIGGER "WhatsAppPolicyApproverGrantEvent_immutable_row"
  BEFORE UPDATE OR DELETE ON "WhatsAppPolicyApproverGrantEvent"
  FOR EACH ROW EXECUTE FUNCTION "prevent_whatsapp_p8_mutation"();
CREATE TRIGGER "WhatsAppPolicyApproverGrantEvent_immutable_truncate"
  BEFORE TRUNCATE ON "WhatsAppPolicyApproverGrantEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION "prevent_whatsapp_p8_mutation"();

CREATE TRIGGER "WhatsAppOperationalPolicy_immutable_row"
  BEFORE UPDATE OR DELETE ON "WhatsAppOperationalPolicy"
  FOR EACH ROW EXECUTE FUNCTION "prevent_whatsapp_p8_mutation"();
CREATE TRIGGER "WhatsAppOperationalPolicy_immutable_truncate"
  BEFORE TRUNCATE ON "WhatsAppOperationalPolicy"
  FOR EACH STATEMENT EXECUTE FUNCTION "prevent_whatsapp_p8_mutation"();

CREATE TRIGGER "WhatsAppPolicyApprovalEvent_immutable_row"
  BEFORE UPDATE OR DELETE ON "WhatsAppPolicyApprovalEvent"
  FOR EACH ROW EXECUTE FUNCTION "prevent_whatsapp_p8_mutation"();
CREATE TRIGGER "WhatsAppPolicyApprovalEvent_immutable_truncate"
  BEFORE TRUNCATE ON "WhatsAppPolicyApprovalEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION "prevent_whatsapp_p8_mutation"();

CREATE TRIGGER "WhatsAppSpendPeriod_immutable_row"
  BEFORE UPDATE OR DELETE ON "WhatsAppSpendPeriod"
  FOR EACH ROW EXECUTE FUNCTION "prevent_whatsapp_p8_mutation"();
CREATE TRIGGER "WhatsAppSpendPeriod_immutable_truncate"
  BEFORE TRUNCATE ON "WhatsAppSpendPeriod"
  FOR EACH STATEMENT EXECUTE FUNCTION "prevent_whatsapp_p8_mutation"();

CREATE TRIGGER "WhatsAppSpendLedgerEvent_immutable_row"
  BEFORE UPDATE OR DELETE ON "WhatsAppSpendLedgerEvent"
  FOR EACH ROW EXECUTE FUNCTION "prevent_whatsapp_p8_mutation"();
CREATE TRIGGER "WhatsAppSpendLedgerEvent_immutable_truncate"
  BEFORE TRUNCATE ON "WhatsAppSpendLedgerEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION "prevent_whatsapp_p8_mutation"();

CREATE TRIGGER "WhatsAppDispatchControlEvent_immutable_row"
  BEFORE UPDATE OR DELETE ON "WhatsAppDispatchControlEvent"
  FOR EACH ROW EXECUTE FUNCTION "prevent_whatsapp_p8_mutation"();
CREATE TRIGGER "WhatsAppDispatchControlEvent_immutable_truncate"
  BEFORE TRUNCATE ON "WhatsAppDispatchControlEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION "prevent_whatsapp_p8_mutation"();
