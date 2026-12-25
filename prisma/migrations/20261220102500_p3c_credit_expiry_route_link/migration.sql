-- P3-C: permit one credit-expiry reminder to link atomically to a routing
-- decision instead of a legacy outbox event. Existing rows are not backfilled.
ALTER TABLE "CreditExpiryReminder"
  ALTER COLUMN "outboxEventId" DROP NOT NULL,
  ADD COLUMN "routingDecisionId" TEXT;

CREATE UNIQUE INDEX "CreditExpiryReminder_tenantId_customerId_routingDecisionId_key"
  ON "CreditExpiryReminder"("tenantId", "customerId", "routingDecisionId");

ALTER TABLE "CreditExpiryReminder"
  ADD CONSTRAINT "CreditExpiryReminder_tenantId_customerId_routingDecisionId_fkey"
    FOREIGN KEY ("tenantId", "customerId", "routingDecisionId")
    REFERENCES "NotificationRoutingDecision"("tenantId", "customerId", "id")
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT "CreditExpiryReminder_exactly_one_delivery_link_check"
    CHECK (
      ("outboxEventId" IS NOT NULL AND "routingDecisionId" IS NULL)
      OR ("outboxEventId" IS NULL AND "routingDecisionId" IS NOT NULL)
    ) NOT VALID;
