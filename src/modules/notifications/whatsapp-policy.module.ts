import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { PrismaModule } from '../../database/prisma.module';
import { WhatsAppPolicyService } from './whatsapp-policy.service';
import { PrismaWhatsAppSpendLedgerGuard } from './whatsapp-spending.guard';

@Module({
  imports: [PrismaModule, AuditModule],
  providers: [WhatsAppPolicyService, PrismaWhatsAppSpendLedgerGuard],
  exports: [WhatsAppPolicyService, PrismaWhatsAppSpendLedgerGuard],
})
export class WhatsAppPolicyModule {}
