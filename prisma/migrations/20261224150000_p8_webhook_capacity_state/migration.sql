CREATE TYPE "WhatsAppCapacityAlertLevel" AS ENUM (
  'NORMAL',
  'WARNING',
  'CRITICAL',
  'SATURATED'
);

CREATE TABLE "WhatsAppCapacityAlertState" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "integrationId" TEXT NOT NULL,
  "policyVersion" TEXT NOT NULL,
  "state" "WhatsAppCapacityAlertLevel" NOT NULL DEFAULT 'NORMAL',
  "generation" INTEGER NOT NULL DEFAULT 0,
  "pendingCount" INTEGER NOT NULL DEFAULT 0,
  "retainedCount" INTEGER NOT NULL DEFAULT 0,
  "pendingLimit" INTEGER NOT NULL,
  "retainedLimit" INTEGER NOT NULL,
  "lastTransitionAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WhatsAppCapacityAlertState_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WhatsAppCapacityAlertState_generation_check" CHECK ("generation" >= 0),
  CONSTRAINT "WhatsAppCapacityAlertState_counts_check" CHECK ("pendingCount" >= 0 AND "retainedCount" >= 0),
  CONSTRAINT "WhatsAppCapacityAlertState_limits_check" CHECK ("pendingLimit" > 0 AND "retainedLimit" > 0),
  CONSTRAINT "WhatsAppCapacityAlertState_policyVersion_check" CHECK (length(btrim("policyVersion")) > 0)
);

CREATE UNIQUE INDEX "WhatsAppCapacityAlertState_tenantId_integrationId_key"
  ON "WhatsAppCapacityAlertState"("tenantId", "integrationId");
CREATE UNIQUE INDEX "WhatsAppCapacityAlertState_tenantId_id_key"
  ON "WhatsAppCapacityAlertState"("tenantId", "id");
CREATE INDEX "WhatsAppCapacityAlertState_tenantId_state_idx"
  ON "WhatsAppCapacityAlertState"("tenantId", "state");

ALTER TABLE "WhatsAppCapacityAlertState"
  ADD CONSTRAINT "WhatsAppCapacityAlertState_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WhatsAppCapacityAlertState"
  ADD CONSTRAINT "WhatsAppCapacityAlertState_integration_scope_fkey"
  FOREIGN KEY ("tenantId", "integrationId")
  REFERENCES "WhatsAppTenantIntegration"("tenantId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
