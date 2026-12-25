-- P3-A adds an optional link from SMS delivery records to the channel-neutral
-- notification identity. Existing SMS rows stay unlinked; no backfill occurs.
ALTER TABLE "SmsMessage"
ADD COLUMN "routingDecisionCustomerId" TEXT,
ADD COLUMN "routingDecisionId" TEXT;

-- Composite nullable FK fields must be both absent or both populated. Without
-- this CHECK, PostgreSQL's default MATCH SIMPLE skips the FK for partial NULLs.
ALTER TABLE "SmsMessage"
ADD CONSTRAINT "SmsMessage_routingDecision_pair_check"
CHECK (
  ("routingDecisionCustomerId" IS NULL AND "routingDecisionId" IS NULL)
  OR
  ("routingDecisionCustomerId" IS NOT NULL AND "routingDecisionId" IS NOT NULL)
) NOT VALID;
ALTER TABLE "SmsMessage"
VALIDATE CONSTRAINT "SmsMessage_routingDecision_pair_check";

-- Non-unique by design: multiple SMS delivery/reconciliation records may refer
-- to the same intent. P3-B owns atomic reservations and submission protection.
CREATE INDEX "SmsMessage_routingDecision_scope_idx"
ON "SmsMessage"("tenantId", "routingDecisionCustomerId", "routingDecisionId");

ALTER TABLE "SmsMessage"
ADD CONSTRAINT "SmsMessage_routingDecision_fkey"
FOREIGN KEY ("tenantId", "routingDecisionCustomerId", "routingDecisionId")
REFERENCES "NotificationRoutingDecision"("tenantId", "customerId", "id")
ON DELETE RESTRICT ON UPDATE RESTRICT NOT VALID;
ALTER TABLE "SmsMessage"
VALIDATE CONSTRAINT "SmsMessage_routingDecision_fkey";
