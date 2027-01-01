-- AlterEnum
ALTER TYPE "WhatsAppPolicyType" ADD VALUE 'EVIDENCE_EXPORT';

-- CreateTable
CREATE TABLE "WhatsAppEvidenceLegalHold" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "webhookInboxId" TEXT NOT NULL,
    "sourceReference" TEXT NOT NULL,
    "placedByUserId" TEXT NOT NULL,
    "placedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "requestId" TEXT NOT NULL,

    CONSTRAINT "WhatsAppEvidenceLegalHold_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppEvidenceLegalHold_requestId_key" ON "WhatsAppEvidenceLegalHold"("requestId");

-- CreateIndex
CREATE INDEX "WhatsAppEvidenceLegalHold_tenantId_placedAt_idx" ON "WhatsAppEvidenceLegalHold"("tenantId", "placedAt");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppEvidenceLegalHold_tenantId_id_key" ON "WhatsAppEvidenceLegalHold"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppEvidenceLegalHold_tenantId_webhookInboxId_key" ON "WhatsAppEvidenceLegalHold"("tenantId", "webhookInboxId");

-- AddForeignKey
ALTER TABLE "WhatsAppEvidenceLegalHold" ADD CONSTRAINT "WhatsAppEvidenceLegalHold_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppEvidenceLegalHold" ADD CONSTRAINT "WhatsAppEvidenceLegalHold_tenantId_webhookInboxId_fkey" FOREIGN KEY ("tenantId", "webhookInboxId") REFERENCES "WhatsAppWebhookInbox"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppEvidenceLegalHold" ADD CONSTRAINT "WhatsAppEvidenceLegalHold_tenantId_placedByUserId_fkey" FOREIGN KEY ("tenantId", "placedByUserId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Keep the opaque source reference bounded and non-free-form at the database boundary.
ALTER TABLE "WhatsAppEvidenceLegalHold"
  ADD CONSTRAINT "WhatsAppEvidenceLegalHold_sourceReference_safe"
  CHECK ("sourceReference" ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$');

-- Holds are append-only. A later release requires a separately approved event-based workflow.
CREATE TRIGGER "WhatsAppEvidenceLegalHold_immutable_row"
  BEFORE UPDATE OR DELETE ON "WhatsAppEvidenceLegalHold"
  FOR EACH ROW EXECUTE FUNCTION "prevent_whatsapp_p8_mutation"();
CREATE TRIGGER "WhatsAppEvidenceLegalHold_immutable_truncate"
  BEFORE TRUNCATE ON "WhatsAppEvidenceLegalHold"
  FOR EACH STATEMENT EXECUTE FUNCTION "prevent_whatsapp_p8_mutation"();
