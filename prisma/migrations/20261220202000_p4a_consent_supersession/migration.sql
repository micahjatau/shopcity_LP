-- P4-A: append-only consent supersession provenance. Additive only.
ALTER TABLE "WhatsAppConsentEvent"
  ADD COLUMN "supersedesEventId" TEXT;

CREATE INDEX "WhatsAppConsentEvent_tenantId_customerId_purpose_supersedes_idx"
  ON "WhatsAppConsentEvent"("tenantId", "customerId", "purpose", "supersedesEventId");

ALTER TABLE "WhatsAppConsentEvent"
  ADD CONSTRAINT "WhatsAppConsentEvent_tenantId_customerId_purpose_supersede_fkey"
    FOREIGN KEY ("tenantId", "customerId", "purpose", "supersedesEventId")
    REFERENCES "WhatsAppConsentEvent"("tenantId", "customerId", "purpose", "id")
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT "WhatsAppConsentEvent_p4_system_evidence_check"
    CHECK ("captureMethod"::text <> 'SYSTEM' OR ("action" = 'SUPERSEDE' AND NOT "authorized" AND NOT "directCustomerEvidence"));

ALTER TABLE "WhatsAppConsentState"
  ADD CONSTRAINT "WhatsAppConsentState_p4_system_evidence_check"
    CHECK ("captureMethod"::text <> 'SYSTEM' OR ("status" = 'SUPERSEDED' AND NOT "authorized" AND NOT "directCustomerEvidence"));

ALTER TABLE "SmsFallbackAuthorization"
  ADD CONSTRAINT "SmsFallbackAuthorization_p4_system_evidence_check"
    CHECK ("captureMethod"::text <> 'SYSTEM' OR (NOT "authorized" AND NOT "directCustomerEvidence"));

ALTER TABLE "SmsFallbackAuthorizationEvent"
  ADD CONSTRAINT "SmsFallbackAuthorizationEvent_p4_system_evidence_check"
    CHECK ("captureMethod"::text <> 'SYSTEM' OR (NOT "authorized" AND NOT "directCustomerEvidence"));

-- Keep enum extension last: PostgreSQL requires its new value to be committed before use.
-- The preceding constraints compare the enum as text and do not consume the uncommitted value.
ALTER TYPE "EvidenceCaptureMethod" ADD VALUE 'SYSTEM';
