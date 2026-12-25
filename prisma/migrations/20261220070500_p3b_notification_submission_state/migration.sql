-- P3-B: durable, tenant-scoped notification submission reservations and history.
-- Additive only. Existing SMS rows and producers are not changed; there is no backfill.

CREATE TYPE "NotificationIntentDisposition" AS ENUM ('OPEN', 'SUPPRESSED', 'COMPLETED');

CREATE TYPE "NotificationSubmissionTransition" AS ENUM (
  'RESERVATION_ACQUIRED',
  'RESERVATION_REASSIGNED',
  'RESERVATION_RELEASED',
  'SUBMISSION_STARTED',
  'CONFIRMED_NON_SUBMISSION',
  'PROVIDER_ACCEPTED',
  'OUTCOME_UNKNOWN',
  'RECONCILIATION_REQUIRED',
  'SUPPRESSED',
  'FALLBACK_ROUTE_SELECTED'
);

CREATE TYPE "NotificationNonSubmissionProof" AS ENUM (
  'LOCAL_PRE_SEND',
  'DOCUMENTED_PROVIDER_REJECTION'
);

ALTER TABLE "NotificationRoutingDecision"
  ADD COLUMN "intentDisposition" "NotificationIntentDisposition" NOT NULL DEFAULT 'OPEN',
  ADD COLUMN "reservationOwnerId" TEXT,
  ADD COLUMN "reservationTokenHash" TEXT,
  ADD COLUMN "reservationFence" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "reservationExpiresAt" TIMESTAMP(3),
  ADD COLUMN "transitionVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "reconciliationRequired" BOOLEAN NOT NULL DEFAULT FALSE;

-- NOT VALID avoids a blocking historical scan at add time while checking every new/updated row.
-- Legacy P2 active reservations without an owner remain representable and must reconcile before reuse.
ALTER TABLE "NotificationRoutingDecision"
  ADD CONSTRAINT "NotificationRoutingDecision_p3b_nonnegative_check"
    CHECK ("reservationFence" >= 0 AND "transitionVersion" >= 0) NOT VALID,
  ADD CONSTRAINT "NotificationRoutingDecision_p3b_reservation_tuple_check"
    CHECK (
      ("reservationOwnerId" IS NULL AND "reservationTokenHash" IS NULL AND "reservationExpiresAt" IS NULL)
      OR
      ("reservationOwnerId" IS NOT NULL AND btrim("reservationOwnerId") <> '' AND "reservationTokenHash" IS NOT NULL AND "reservationTokenHash" ~ '^[0-9a-f]{64}$' AND "reservationExpiresAt" IS NOT NULL)
    ) NOT VALID;

CREATE TABLE "NotificationSubmissionStateEvent" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "notificationType" "NotificationType" NOT NULL,
  "purpose" "NotificationPurpose" NOT NULL DEFAULT 'TRANSACTIONAL_NOTIFICATIONS',
  "routingDecisionId" TEXT NOT NULL,
  "transitionVersion" INTEGER NOT NULL,
  "channel" "NotificationChannel" NOT NULL,
  "transition" "NotificationSubmissionTransition" NOT NULL,
  "fromSubmissionState" "NotificationSubmissionState" NOT NULL,
  "toSubmissionState" "NotificationSubmissionState" NOT NULL,
  "fromReservationState" "ReservationState" NOT NULL,
  "toReservationState" "ReservationState" NOT NULL,
  "intentDisposition" "NotificationIntentDisposition" NOT NULL,
  "reservationFence" INTEGER NOT NULL,
  "reservationOwnerId" TEXT,
  "preferenceEvidenceId" TEXT,
  "consentEvidenceId" TEXT,
  "fallbackEvidenceId" TEXT,
  "providerMessageId" TEXT,
  "nonSubmissionProof" "NotificationNonSubmissionProof",
  "proofReference" TEXT,
  "safeFailureCategory" TEXT,
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "NotificationSubmissionStateEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "NotificationSubmissionStateEvent_version_check"
    CHECK ("transitionVersion" > 0 AND "reservationFence" >= 0),
  CONSTRAINT "NotificationSubmissionStateEvent_failure_category_check"
    CHECK ("safeFailureCategory" IS NULL OR "safeFailureCategory" ~ '^[a-z0-9][a-z0-9._-]{0,79}$'),
  CONSTRAINT "NotificationSubmissionStateEvent_provider_id_check"
    CHECK (
      ("transition" = 'PROVIDER_ACCEPTED' AND "providerMessageId" IS NOT NULL AND btrim("providerMessageId") <> '' AND length("providerMessageId") <= 256)
      OR
      ("transition" <> 'PROVIDER_ACCEPTED' AND "providerMessageId" IS NULL)
    ),
  CONSTRAINT "NotificationSubmissionStateEvent_non_submission_proof_check"
    CHECK (
      ("transition" = 'CONFIRMED_NON_SUBMISSION' AND "nonSubmissionProof" IS NOT NULL AND "proofReference" IS NOT NULL AND "proofReference" ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
      OR
      ("transition" <> 'CONFIRMED_NON_SUBMISSION' AND "nonSubmissionProof" IS NULL AND "proofReference" IS NULL)
    )
);

CREATE UNIQUE INDEX "NotificationSubmissionStateEvent_tenantId_id_key"
  ON "NotificationSubmissionStateEvent"("tenantId", "id");
CREATE UNIQUE INDEX "NotificationSubmissionStateEvent_identity_version_key"
  ON "NotificationSubmissionStateEvent"("tenantId", "routingDecisionId", "transitionVersion");
CREATE INDEX "NotificationSubmissionStateEvent_route_time_idx"
  ON "NotificationSubmissionStateEvent"("tenantId", "routingDecisionId", "occurredAt");

ALTER TABLE "NotificationSubmissionStateEvent"
  ADD CONSTRAINT "NotificationSubmissionStateEvent_tenant_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "NotificationSubmissionStateEvent_customer_fkey"
    FOREIGN KEY ("tenantId", "customerId") REFERENCES "Customer"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "NotificationSubmissionStateEvent_route_fkey"
    FOREIGN KEY ("tenantId", "customerId", "notificationType", "routingDecisionId")
    REFERENCES "NotificationRoutingDecision"("tenantId", "customerId", "notificationType", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "NotificationSubmissionStateEvent_preferenceEvidence_fkey"
    FOREIGN KEY ("tenantId", "customerId", "preferenceEvidenceId")
    REFERENCES "CustomerNotificationPreferenceEvent"("tenantId", "customerId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "NotificationSubmissionStateEvent_consentEvidence_fkey"
    FOREIGN KEY ("tenantId", "customerId", "purpose", "consentEvidenceId")
    REFERENCES "WhatsAppConsentEvent"("tenantId", "customerId", "purpose", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "NotificationSubmissionStateEvent_fallbackEvidence_fkey"
    FOREIGN KEY ("tenantId", "customerId", "notificationType", "purpose", "fallbackEvidenceId")
    REFERENCES "SmsFallbackAuthorizationEvent"("tenantId", "customerId", "notificationType", "purpose", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TRIGGER "NotificationSubmissionStateEvent_append_only"
  BEFORE UPDATE OR DELETE ON "NotificationSubmissionStateEvent"
  FOR EACH ROW EXECUTE FUNCTION prevent_p2_evidence_mutation();
