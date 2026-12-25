-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('SMS', 'WHATSAPP');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('earn-confirmed', 'redemption-confirmed', 'transaction-reversed', 'balance-adjusted', 'card-replaced', 'credit-expiry-reminder-v1');

-- CreateEnum
CREATE TYPE "NotificationPurpose" AS ENUM ('TRANSACTIONAL_NOTIFICATIONS');

-- CreateEnum
CREATE TYPE "ConsentStateStatus" AS ENUM ('ACTIVE', 'WITHDRAWN', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "ReservationState" AS ENUM ('NONE', 'ACTIVE', 'CONFLICT', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "WhatsAppDeliveryStatus" AS ENUM ('QUEUED', 'ACCEPTED', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'SUPPRESSED');

-- CreateEnum
CREATE TYPE "WhatsAppReconciliationState" AS ENUM ('NONE', 'REQUIRED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "ConsentEventAction" AS ENUM ('GRANT', 'WITHDRAW', 'SUPERSEDE');

-- CreateEnum
CREATE TYPE "EvidenceCaptureMethod" AS ENUM ('CUSTOMER_DIRECT', 'STAFF_ASSISTED');

-- CreateEnum
CREATE TYPE "NotificationSubmissionState" AS ENUM ('NEVER_SUBMITTED', 'RESERVED_INCONCLUSIVE', 'IN_FLIGHT', 'PROVIDER_ACCEPTED', 'OUTCOME_UNKNOWN', 'CONFIRMED_NON_SUBMISSION');

-- CreateEnum
CREATE TYPE "WhatsAppTemplateStatus" AS ENUM ('UNKNOWN', 'UNAPPROVED', 'APPROVED', 'PAUSED', 'REJECTED', 'DISABLED');

-- CreateTable
CREATE TABLE "CustomerNotificationPreference" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "channel" "NotificationChannel",
    "source" TEXT NOT NULL,
    "actorReference" TEXT,
    "changedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL,
    "evidenceReference" TEXT,
    "currentEventId" TEXT,

    CONSTRAINT "CustomerNotificationPreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerNotificationPreferenceEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "preferenceId" TEXT NOT NULL,
    "channel" "NotificationChannel",
    "source" TEXT NOT NULL,
    "actorReference" TEXT,
    "changedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL,
    "evidenceReference" TEXT,

    CONSTRAINT "CustomerNotificationPreferenceEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppConsentState" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL DEFAULT 'WHATSAPP',
    "purpose" "NotificationPurpose" NOT NULL DEFAULT 'TRANSACTIONAL_NOTIFICATIONS',
    "status" "ConsentStateStatus" NOT NULL,
    "authorized" BOOLEAN NOT NULL,
    "notificationTypes" "NotificationType"[],
    "noticeVersion" INTEGER NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validUntil" TIMESTAMP(3),
    "captureMethod" "EvidenceCaptureMethod" NOT NULL,
    "directCustomerEvidence" BOOLEAN NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL,
    "actorReference" TEXT,
    "evidenceReference" TEXT,
    "currentEventId" TEXT NOT NULL,

    CONSTRAINT "WhatsAppConsentState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppConsentEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL DEFAULT 'WHATSAPP',
    "purpose" "NotificationPurpose" NOT NULL DEFAULT 'TRANSACTIONAL_NOTIFICATIONS',
    "action" "ConsentEventAction" NOT NULL,
    "authorized" BOOLEAN NOT NULL,
    "notificationTypes" "NotificationType"[],
    "noticeVersion" INTEGER NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validUntil" TIMESTAMP(3),
    "captureMethod" "EvidenceCaptureMethod" NOT NULL,
    "directCustomerEvidence" BOOLEAN NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL,
    "actorReference" TEXT,
    "evidenceReference" TEXT,

    CONSTRAINT "WhatsAppConsentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SmsFallbackAuthorization" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "notificationType" "NotificationType" NOT NULL,
    "channel" "NotificationChannel" NOT NULL DEFAULT 'SMS',
    "purpose" "NotificationPurpose" NOT NULL DEFAULT 'TRANSACTIONAL_NOTIFICATIONS',
    "authorized" BOOLEAN NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validUntil" TIMESTAMP(3),
    "captureMethod" "EvidenceCaptureMethod" NOT NULL,
    "directCustomerEvidence" BOOLEAN NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL,
    "actorReference" TEXT,
    "evidenceReference" TEXT,
    "currentEventId" TEXT,

    CONSTRAINT "SmsFallbackAuthorization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SmsFallbackAuthorizationEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "authorizationId" TEXT NOT NULL,
    "notificationType" "NotificationType" NOT NULL,
    "channel" "NotificationChannel" NOT NULL DEFAULT 'SMS',
    "purpose" "NotificationPurpose" NOT NULL DEFAULT 'TRANSACTIONAL_NOTIFICATIONS',
    "authorized" BOOLEAN NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validUntil" TIMESTAMP(3),
    "captureMethod" "EvidenceCaptureMethod" NOT NULL,
    "directCustomerEvidence" BOOLEAN NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL,
    "actorReference" TEXT,
    "evidenceReference" TEXT,

    CONSTRAINT "SmsFallbackAuthorizationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppTenantIntegration" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "wabaId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "phoneNumberId" TEXT NOT NULL,
    "accessTokenSecretReference" TEXT,
    "appSecretReference" TEXT,
    "verificationTokenReference" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppTenantIntegration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppTemplateBinding" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "notificationType" "NotificationType" NOT NULL,
    "templateName" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "category" TEXT,
    "version" INTEGER NOT NULL,
    "status" "WhatsAppTemplateStatus" NOT NULL DEFAULT 'UNKNOWN',
    "approvedAt" TIMESTAMP(3),

    CONSTRAINT "WhatsAppTemplateBinding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppDispatchControl" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorReference" TEXT,
    "reason" TEXT,

    CONSTRAINT "WhatsAppDispatchControl_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppDispatchControlEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "controlId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL,
    "actorReference" TEXT,
    "reason" TEXT,

    CONSTRAINT "WhatsAppDispatchControlEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationRoutingDecision" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "notificationType" "NotificationType" NOT NULL,
    "occurrenceId" TEXT NOT NULL,
    "purpose" "NotificationPurpose" NOT NULL DEFAULT 'TRANSACTIONAL_NOTIFICATIONS',
    "channel" "NotificationChannel",
    "decision" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "preferenceEvidenceId" TEXT,
    "consentEvidenceId" TEXT,
    "fallbackEvidenceId" TEXT,
    "submissionState" "NotificationSubmissionState" NOT NULL DEFAULT 'NEVER_SUBMITTED',
    "reservationState" "ReservationState" NOT NULL DEFAULT 'NONE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationRoutingDecision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationRouteRevision" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "notificationType" "NotificationType" NOT NULL,
    "purpose" "NotificationPurpose" NOT NULL DEFAULT 'TRANSACTIONAL_NOTIFICATIONS',
    "decisionId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "channel" "NotificationChannel",
    "decision" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "preferenceEvidenceId" TEXT,
    "consentEvidenceId" TEXT,
    "fallbackEvidenceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationRouteRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppMessage" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "routingDecisionId" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "outboxEventId" TEXT,
    "templateBindingId" TEXT,
    "templateNameSnapshot" TEXT,
    "templateLanguageSnapshot" TEXT,
    "submissionState" "NotificationSubmissionState" NOT NULL DEFAULT 'NEVER_SUBMITTED',
    "reservationState" "ReservationState" NOT NULL DEFAULT 'NONE',
    "deliveryStatus" "WhatsAppDeliveryStatus" NOT NULL DEFAULT 'QUEUED',
    "reconciliationState" "WhatsAppReconciliationState" NOT NULL DEFAULT 'NONE',
    "providerMessageId" TEXT,
    "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "nextAttemptAt" TIMESTAMP(3),
    "acceptedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "failureCategory" TEXT,
    "reconciliationRequired" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "WhatsAppMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppSubmissionAttempt" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "state" "NotificationSubmissionState" NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "attemptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "providerMessageId" TEXT,
    "safeFailureCategory" TEXT,

    CONSTRAINT "WhatsAppSubmissionAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppWebhookInbox" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "messageId" TEXT,
    "deduplicationKey" TEXT NOT NULL,
    "providerMessageId" TEXT,
    "normalizedStatus" TEXT NOT NULL,
    "providerEventAt" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "authenticated" BOOLEAN NOT NULL,
    "processingState" TEXT NOT NULL DEFAULT 'PENDING',
    "processedAt" TIMESTAMP(3),
    "safeProcessingErrorCategory" TEXT,

    CONSTRAINT "WhatsAppWebhookInbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CustomerNotificationPreference_tenantId_channel_idx" ON "CustomerNotificationPreference"("tenantId", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerNotificationPreference_tenantId_customerId_key" ON "CustomerNotificationPreference"("tenantId", "customerId");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerNotificationPreference_tenantId_id_key" ON "CustomerNotificationPreference"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerNotificationPreference_tenantId_customerId_id_key" ON "CustomerNotificationPreference"("tenantId", "customerId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerNotificationPreference_tenantId_customerId_currentE_key" ON "CustomerNotificationPreference"("tenantId", "customerId", "currentEventId");

-- CreateIndex
CREATE INDEX "CustomerNotificationPreferenceEvent_tenantId_customerId_cha_idx" ON "CustomerNotificationPreferenceEvent"("tenantId", "customerId", "changedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerNotificationPreferenceEvent_tenantId_id_key" ON "CustomerNotificationPreferenceEvent"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerNotificationPreferenceEvent_tenantId_customerId_id_key" ON "CustomerNotificationPreferenceEvent"("tenantId", "customerId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerNotificationPreferenceEvent_tenantId_customerId_ver_key" ON "CustomerNotificationPreferenceEvent"("tenantId", "customerId", "version");

-- CreateIndex
CREATE INDEX "WhatsAppConsentState_tenantId_customerId_purpose_status_val_idx" ON "WhatsAppConsentState"("tenantId", "customerId", "purpose", "status", "validUntil");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppConsentState_tenantId_customerId_purpose_key" ON "WhatsAppConsentState"("tenantId", "customerId", "purpose");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppConsentState_tenantId_customerId_purpose_id_key" ON "WhatsAppConsentState"("tenantId", "customerId", "purpose", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppConsentState_tenantId_customerId_purpose_currentEve_key" ON "WhatsAppConsentState"("tenantId", "customerId", "purpose", "currentEventId");

-- CreateIndex
CREATE INDEX "WhatsAppConsentEvent_tenantId_customerId_purpose_capturedAt_idx" ON "WhatsAppConsentEvent"("tenantId", "customerId", "purpose", "capturedAt");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppConsentEvent_tenantId_id_key" ON "WhatsAppConsentEvent"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppConsentEvent_tenantId_customerId_purpose_id_key" ON "WhatsAppConsentEvent"("tenantId", "customerId", "purpose", "id");

-- CreateIndex
CREATE INDEX "SmsFallbackAuthorization_tenantId_customerId_notificationTy_idx" ON "SmsFallbackAuthorization"("tenantId", "customerId", "notificationType", "authorized", "validUntil");

-- CreateIndex
CREATE UNIQUE INDEX "SmsFallbackAuthorization_scope_key" ON "SmsFallbackAuthorization"("tenantId", "customerId", "notificationType", "purpose");

-- CreateIndex
CREATE UNIQUE INDEX "SmsFallbackAuthorization_event_scope_key" ON "SmsFallbackAuthorization"("tenantId", "customerId", "notificationType", "purpose", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SmsFallbackAuthorization_tenantId_customerId_notificationTy_key" ON "SmsFallbackAuthorization"("tenantId", "customerId", "notificationType", "purpose", "currentEventId");

-- CreateIndex
CREATE UNIQUE INDEX "SmsFallbackAuthorization_tenantId_id_key" ON "SmsFallbackAuthorization"("tenantId", "id");

-- CreateIndex
CREATE INDEX "SmsFallbackAuthorizationEvent_tenantId_customerId_notificat_idx" ON "SmsFallbackAuthorizationEvent"("tenantId", "customerId", "notificationType", "capturedAt");

-- CreateIndex
CREATE UNIQUE INDEX "SmsFallbackAuthorizationEvent_tenantId_id_key" ON "SmsFallbackAuthorizationEvent"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SmsFallbackAuthorizationEvent_tenantId_customerId_notificat_key" ON "SmsFallbackAuthorizationEvent"("tenantId", "customerId", "notificationType", "purpose", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppTenantIntegration_phoneNumberId_key" ON "WhatsAppTenantIntegration"("phoneNumberId");

-- CreateIndex
CREATE INDEX "WhatsAppTenantIntegration_tenantId_wabaId_idx" ON "WhatsAppTenantIntegration"("tenantId", "wabaId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppTenantIntegration_tenantId_id_key" ON "WhatsAppTenantIntegration"("tenantId", "id");

-- CreateIndex
CREATE INDEX "WhatsAppTemplateBinding_tenantId_integrationId_notification_idx" ON "WhatsAppTemplateBinding"("tenantId", "integrationId", "notificationType", "status");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppTemplateBinding_tenantId_integrationId_notification_key" ON "WhatsAppTemplateBinding"("tenantId", "integrationId", "notificationType", "version");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppTemplateBinding_tenantId_integrationId_id_key" ON "WhatsAppTemplateBinding"("tenantId", "integrationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppTemplateBinding_tenantId_id_key" ON "WhatsAppTemplateBinding"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppDispatchControl_tenantId_integrationId_key" ON "WhatsAppDispatchControl"("tenantId", "integrationId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppDispatchControl_tenantId_id_key" ON "WhatsAppDispatchControl"("tenantId", "id");

-- CreateIndex
CREATE INDEX "WhatsAppDispatchControlEvent_tenantId_controlId_changedAt_idx" ON "WhatsAppDispatchControlEvent"("tenantId", "controlId", "changedAt");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppDispatchControlEvent_tenantId_id_key" ON "WhatsAppDispatchControlEvent"("tenantId", "id");

-- CreateIndex
CREATE INDEX "NotificationRoutingDecision_tenantId_customerId_createdAt_idx" ON "NotificationRoutingDecision"("tenantId", "customerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationRoutingDecision_identity_key" ON "NotificationRoutingDecision"("tenantId", "customerId", "notificationType", "occurrenceId");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationRoutingDecision_tenantId_customerId_id_key" ON "NotificationRoutingDecision"("tenantId", "customerId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationRoutingDecision_scope_id_key" ON "NotificationRoutingDecision"("tenantId", "customerId", "notificationType", "id");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationRoutingDecision_tenantId_id_key" ON "NotificationRoutingDecision"("tenantId", "id");

-- CreateIndex
CREATE INDEX "NotificationRouteRevision_tenantId_decisionId_createdAt_idx" ON "NotificationRouteRevision"("tenantId", "decisionId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationRouteRevision_tenantId_decisionId_revision_key" ON "NotificationRouteRevision"("tenantId", "decisionId", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationRouteRevision_tenantId_customerId_notificationT_key" ON "NotificationRouteRevision"("tenantId", "customerId", "notificationType", "id");

-- CreateIndex
CREATE INDEX "WhatsAppMessage_tenantId_deliveryStatus_nextAttemptAt_queue_idx" ON "WhatsAppMessage"("tenantId", "deliveryStatus", "nextAttemptAt", "queuedAt");

-- CreateIndex
CREATE INDEX "WhatsAppMessage_tenantId_providerMessageId_idx" ON "WhatsAppMessage"("tenantId", "providerMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppMessage_tenantId_routingDecisionId_key" ON "WhatsAppMessage"("tenantId", "routingDecisionId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppMessage_tenantId_customerId_routingDecisionId_key" ON "WhatsAppMessage"("tenantId", "customerId", "routingDecisionId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppMessage_tenantId_outboxEventId_key" ON "WhatsAppMessage"("tenantId", "outboxEventId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppMessage_tenantId_id_key" ON "WhatsAppMessage"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppMessage_tenantId_integrationId_id_key" ON "WhatsAppMessage"("tenantId", "integrationId", "id");

-- CreateIndex
CREATE INDEX "WhatsAppSubmissionAttempt_tenantId_messageId_attemptedAt_idx" ON "WhatsAppSubmissionAttempt"("tenantId", "messageId", "attemptedAt");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppSubmissionAttempt_tenantId_id_key" ON "WhatsAppSubmissionAttempt"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppSubmissionAttempt_tenantId_messageId_attemptNumber_key" ON "WhatsAppSubmissionAttempt"("tenantId", "messageId", "attemptNumber");

-- CreateIndex
CREATE INDEX "WhatsAppWebhookInbox_tenantId_processingState_receivedAt_idx" ON "WhatsAppWebhookInbox"("tenantId", "processingState", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppWebhookInbox_tenantId_deduplicationKey_key" ON "WhatsAppWebhookInbox"("tenantId", "deduplicationKey");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppWebhookInbox_tenantId_id_key" ON "WhatsAppWebhookInbox"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "CustomerNotificationPreference" ADD CONSTRAINT "CustomerNotificationPreference_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerNotificationPreference" ADD CONSTRAINT "CustomerNotificationPreference_tenantId_customerId_fkey" FOREIGN KEY ("tenantId", "customerId") REFERENCES "Customer"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerNotificationPreference" ADD CONSTRAINT "CustomerNotificationPreference_tenantId_customerId_current_fkey" FOREIGN KEY ("tenantId", "customerId", "currentEventId") REFERENCES "CustomerNotificationPreferenceEvent"("tenantId", "customerId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerNotificationPreferenceEvent" ADD CONSTRAINT "CustomerNotificationPreferenceEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerNotificationPreferenceEvent" ADD CONSTRAINT "CustomerNotificationPreferenceEvent_tenantId_customerId_fkey" FOREIGN KEY ("tenantId", "customerId") REFERENCES "Customer"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerNotificationPreferenceEvent" ADD CONSTRAINT "CustomerNotificationPreferenceEvent_tenantId_customerId_pr_fkey" FOREIGN KEY ("tenantId", "customerId", "preferenceId") REFERENCES "CustomerNotificationPreference"("tenantId", "customerId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppConsentState" ADD CONSTRAINT "WhatsAppConsentState_tenantId_customerId_purpose_currentEv_fkey" FOREIGN KEY ("tenantId", "customerId", "purpose", "currentEventId") REFERENCES "WhatsAppConsentEvent"("tenantId", "customerId", "purpose", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppConsentState" ADD CONSTRAINT "WhatsAppConsentState_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppConsentState" ADD CONSTRAINT "WhatsAppConsentState_tenantId_customerId_fkey" FOREIGN KEY ("tenantId", "customerId") REFERENCES "Customer"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppConsentEvent" ADD CONSTRAINT "WhatsAppConsentEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppConsentEvent" ADD CONSTRAINT "WhatsAppConsentEvent_tenantId_customerId_fkey" FOREIGN KEY ("tenantId", "customerId") REFERENCES "Customer"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmsFallbackAuthorization" ADD CONSTRAINT "SmsFallbackAuthorization_tenantId_customerId_notificationT_fkey" FOREIGN KEY ("tenantId", "customerId", "notificationType", "purpose", "currentEventId") REFERENCES "SmsFallbackAuthorizationEvent"("tenantId", "customerId", "notificationType", "purpose", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmsFallbackAuthorization" ADD CONSTRAINT "SmsFallbackAuthorization_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmsFallbackAuthorization" ADD CONSTRAINT "SmsFallbackAuthorization_tenantId_customerId_fkey" FOREIGN KEY ("tenantId", "customerId") REFERENCES "Customer"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmsFallbackAuthorizationEvent" ADD CONSTRAINT "SmsFallbackAuthorizationEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmsFallbackAuthorizationEvent" ADD CONSTRAINT "SmsFallbackAuthorizationEvent_tenantId_customerId_fkey" FOREIGN KEY ("tenantId", "customerId") REFERENCES "Customer"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmsFallbackAuthorizationEvent" ADD CONSTRAINT "SmsFallbackAuthorizationEvent_tenantId_customerId_notifica_fkey" FOREIGN KEY ("tenantId", "customerId", "notificationType", "purpose", "authorizationId") REFERENCES "SmsFallbackAuthorization"("tenantId", "customerId", "notificationType", "purpose", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppTenantIntegration" ADD CONSTRAINT "WhatsAppTenantIntegration_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppTemplateBinding" ADD CONSTRAINT "WhatsAppTemplateBinding_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppTemplateBinding" ADD CONSTRAINT "WhatsAppTemplateBinding_tenantId_integrationId_fkey" FOREIGN KEY ("tenantId", "integrationId") REFERENCES "WhatsAppTenantIntegration"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppDispatchControl" ADD CONSTRAINT "WhatsAppDispatchControl_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppDispatchControl" ADD CONSTRAINT "WhatsAppDispatchControl_tenantId_integrationId_fkey" FOREIGN KEY ("tenantId", "integrationId") REFERENCES "WhatsAppTenantIntegration"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppDispatchControlEvent" ADD CONSTRAINT "WhatsAppDispatchControlEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppDispatchControlEvent" ADD CONSTRAINT "WhatsAppDispatchControlEvent_tenantId_controlId_fkey" FOREIGN KEY ("tenantId", "controlId") REFERENCES "WhatsAppDispatchControl"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationRoutingDecision" ADD CONSTRAINT "NotificationRoutingDecision_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationRoutingDecision" ADD CONSTRAINT "NotificationRoutingDecision_tenantId_customerId_fkey" FOREIGN KEY ("tenantId", "customerId") REFERENCES "Customer"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationRoutingDecision" ADD CONSTRAINT "NotificationRoutingDecision_tenantId_customerId_preference_fkey" FOREIGN KEY ("tenantId", "customerId", "preferenceEvidenceId") REFERENCES "CustomerNotificationPreferenceEvent"("tenantId", "customerId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationRoutingDecision" ADD CONSTRAINT "NotificationRoutingDecision_tenantId_customerId_purpose_co_fkey" FOREIGN KEY ("tenantId", "customerId", "purpose", "consentEvidenceId") REFERENCES "WhatsAppConsentEvent"("tenantId", "customerId", "purpose", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationRoutingDecision" ADD CONSTRAINT "NotificationRoutingDecision_tenantId_customerId_notificati_fkey" FOREIGN KEY ("tenantId", "customerId", "notificationType", "purpose", "fallbackEvidenceId") REFERENCES "SmsFallbackAuthorizationEvent"("tenantId", "customerId", "notificationType", "purpose", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationRouteRevision" ADD CONSTRAINT "NotificationRouteRevision_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationRouteRevision" ADD CONSTRAINT "NotificationRouteRevision_tenantId_customerId_notification_fkey" FOREIGN KEY ("tenantId", "customerId", "notificationType", "decisionId") REFERENCES "NotificationRoutingDecision"("tenantId", "customerId", "notificationType", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationRouteRevision" ADD CONSTRAINT "RouteRevision_preferenceEvidence_fkey" FOREIGN KEY ("tenantId", "customerId", "preferenceEvidenceId") REFERENCES "CustomerNotificationPreferenceEvent"("tenantId", "customerId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationRouteRevision" ADD CONSTRAINT "RouteRevision_consentEvidence_fkey" FOREIGN KEY ("tenantId", "customerId", "purpose", "consentEvidenceId") REFERENCES "WhatsAppConsentEvent"("tenantId", "customerId", "purpose", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationRouteRevision" ADD CONSTRAINT "RouteRevision_fallbackEvidence_fkey" FOREIGN KEY ("tenantId", "customerId", "notificationType", "purpose", "fallbackEvidenceId") REFERENCES "SmsFallbackAuthorizationEvent"("tenantId", "customerId", "notificationType", "purpose", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_tenantId_customerId_fkey" FOREIGN KEY ("tenantId", "customerId") REFERENCES "Customer"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_tenantId_customerId_routingDecisionId_fkey" FOREIGN KEY ("tenantId", "customerId", "routingDecisionId") REFERENCES "NotificationRoutingDecision"("tenantId", "customerId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_tenantId_integrationId_templateBindingId_fkey" FOREIGN KEY ("tenantId", "integrationId", "templateBindingId") REFERENCES "WhatsAppTemplateBinding"("tenantId", "integrationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_tenantId_integrationId_fkey" FOREIGN KEY ("tenantId", "integrationId") REFERENCES "WhatsAppTenantIntegration"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_tenantId_outboxEventId_fkey" FOREIGN KEY ("tenantId", "outboxEventId") REFERENCES "OutboxEvent"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppSubmissionAttempt" ADD CONSTRAINT "WhatsAppSubmissionAttempt_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppSubmissionAttempt" ADD CONSTRAINT "WhatsAppSubmissionAttempt_tenantId_messageId_fkey" FOREIGN KEY ("tenantId", "messageId") REFERENCES "WhatsAppMessage"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppWebhookInbox" ADD CONSTRAINT "WhatsAppWebhookInbox_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppWebhookInbox" ADD CONSTRAINT "WhatsAppWebhookInbox_tenantId_integrationId_fkey" FOREIGN KEY ("tenantId", "integrationId") REFERENCES "WhatsAppTenantIntegration"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppWebhookInbox" ADD CONSTRAINT "WhatsAppWebhookInbox_tenantId_integrationId_messageId_fkey" FOREIGN KEY ("tenantId", "integrationId", "messageId") REFERENCES "WhatsAppMessage"("tenantId", "integrationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Enforce semantic channel/purpose/attribution constraints at the durable boundary.
ALTER TABLE "WhatsAppConsentState" ADD CONSTRAINT "WhatsAppConsentState_channel_purpose_check"
  CHECK ("channel" = 'WHATSAPP' AND "purpose" = 'TRANSACTIONAL_NOTIFICATIONS');
ALTER TABLE "WhatsAppConsentEvent" ADD CONSTRAINT "WhatsAppConsentEvent_channel_purpose_check"
  CHECK ("channel" = 'WHATSAPP' AND "purpose" = 'TRANSACTIONAL_NOTIFICATIONS');
ALTER TABLE "WhatsAppConsentState" ADD CONSTRAINT "WhatsAppConsentState_status_authorized_check"
  CHECK (("status" = 'ACTIVE' AND "authorized") OR ("status" IN ('WITHDRAWN', 'SUPERSEDED') AND NOT "authorized"));
ALTER TABLE "WhatsAppConsentState" ADD CONSTRAINT "WhatsAppConsentState_validity_check"
  CHECK ("validUntil" IS NULL OR "validUntil" > "validFrom");
ALTER TABLE "WhatsAppConsentEvent" ADD CONSTRAINT "WhatsAppConsentEvent_validity_check"
  CHECK ("validUntil" IS NULL OR "validUntil" > "validFrom");
ALTER TABLE "WhatsAppConsentEvent" ADD CONSTRAINT "WhatsAppConsentEvent_attribution_check"
  CHECK ("captureMethod" <> 'STAFF_ASSISTED' OR "directCustomerEvidence");
ALTER TABLE "SmsFallbackAuthorization" ADD CONSTRAINT "SmsFallbackAuthorization_channel_purpose_check"
  CHECK ("channel" = 'SMS' AND "purpose" = 'TRANSACTIONAL_NOTIFICATIONS');
ALTER TABLE "SmsFallbackAuthorizationEvent" ADD CONSTRAINT "SmsFallbackAuthorizationEvent_channel_purpose_check"
  CHECK ("channel" = 'SMS' AND "purpose" = 'TRANSACTIONAL_NOTIFICATIONS');
ALTER TABLE "SmsFallbackAuthorization" ADD CONSTRAINT "SmsFallbackAuthorization_validity_check"
  CHECK ("validUntil" IS NULL OR "validUntil" > "validFrom");
ALTER TABLE "SmsFallbackAuthorizationEvent" ADD CONSTRAINT "SmsFallbackAuthorizationEvent_validity_check"
  CHECK ("validUntil" IS NULL OR "validUntil" > "validFrom");
ALTER TABLE "SmsFallbackAuthorization" ADD CONSTRAINT "SmsFallbackAuthorization_attribution_check"
  CHECK ("captureMethod" <> 'STAFF_ASSISTED' OR "directCustomerEvidence");
ALTER TABLE "SmsFallbackAuthorizationEvent" ADD CONSTRAINT "SmsFallbackAuthorizationEvent_attribution_check"
  CHECK ("captureMethod" <> 'STAFF_ASSISTED' OR "directCustomerEvidence");

CREATE FUNCTION prevent_p2_evidence_mutation() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION '% records are append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "CustomerNotificationPreferenceEvent_append_only" BEFORE UPDATE OR DELETE ON "CustomerNotificationPreferenceEvent" FOR EACH ROW EXECUTE FUNCTION prevent_p2_evidence_mutation();
CREATE TRIGGER "WhatsAppConsentEvent_append_only" BEFORE UPDATE OR DELETE ON "WhatsAppConsentEvent" FOR EACH ROW EXECUTE FUNCTION prevent_p2_evidence_mutation();
CREATE TRIGGER "SmsFallbackAuthorizationEvent_append_only" BEFORE UPDATE OR DELETE ON "SmsFallbackAuthorizationEvent" FOR EACH ROW EXECUTE FUNCTION prevent_p2_evidence_mutation();
CREATE TRIGGER "NotificationRouteRevision_append_only" BEFORE UPDATE OR DELETE ON "NotificationRouteRevision" FOR EACH ROW EXECUTE FUNCTION prevent_p2_evidence_mutation();
CREATE TRIGGER "WhatsAppSubmissionAttempt_append_only" BEFORE UPDATE OR DELETE ON "WhatsAppSubmissionAttempt" FOR EACH ROW EXECUTE FUNCTION prevent_p2_evidence_mutation();
CREATE TRIGGER "WhatsAppDispatchControlEvent_append_only" BEFORE UPDATE OR DELETE ON "WhatsAppDispatchControlEvent" FOR EACH ROW EXECUTE FUNCTION prevent_p2_evidence_mutation();

CREATE FUNCTION protect_whatsapp_webhook_event_fields() RETURNS trigger AS $$
BEGIN
    IF (NEW."tenantId", NEW."integrationId", NEW."messageId", NEW."deduplicationKey", NEW."providerMessageId", NEW."normalizedStatus", NEW."providerEventAt", NEW."receivedAt", NEW."authenticated")
       IS DISTINCT FROM
       (OLD."tenantId", OLD."integrationId", OLD."messageId", OLD."deduplicationKey", OLD."providerMessageId", OLD."normalizedStatus", OLD."providerEventAt", OLD."receivedAt", OLD."authenticated") THEN
        RAISE EXCEPTION 'WhatsApp webhook normalized event fields are immutable';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "WhatsAppWebhookInbox_event_fields_immutable" BEFORE UPDATE ON "WhatsAppWebhookInbox" FOR EACH ROW EXECUTE FUNCTION protect_whatsapp_webhook_event_fields();
CREATE TRIGGER "WhatsAppWebhookInbox_no_delete" BEFORE DELETE ON "WhatsAppWebhookInbox" FOR EACH ROW EXECUTE FUNCTION prevent_p2_evidence_mutation();
