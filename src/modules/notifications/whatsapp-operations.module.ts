import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { PrismaModule } from '../../database/prisma.module';
import { WhatsAppOperationsController } from './whatsapp-operations.controller';
import { WhatsAppOperationsService } from './whatsapp-operations.service';
import { WhatsAppPolicyModule } from './whatsapp-policy.module';
import { WhatsAppOperationsSignalsModule } from './whatsapp-operations.signals';
import { WhatsAppWebhookReconciliationService } from './whatsapp-webhook-reconciliation.service';
import { WhatsAppWebhooksModule } from './whatsapp-webhooks.module';

@Module({
  imports: [
    PrismaModule,
    AuditModule,
    WhatsAppOperationsSignalsModule,
    WhatsAppPolicyModule,
    WhatsAppWebhooksModule,
  ],
  controllers: [WhatsAppOperationsController],
  providers: [WhatsAppOperationsService, WhatsAppWebhookReconciliationService],
})
export class WhatsAppOperationsModule {}
