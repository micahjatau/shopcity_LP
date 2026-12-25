import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module';
import { ActiveBalanceModule } from '../../common/balance/active-balance.module';
import { NotificationDomainModule } from '../../common/notifications/notification-domain.module';
import { AuditModule } from '../audit/audit.module';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';
import {
  CUSTOMER_REGISTRATION_NOTIFICATION_CAPTURE,
  RejectUnconfiguredCustomerRegistrationEvidenceCapture,
} from './customer-registration-notification-capture';
import {
  CUSTOMER_WHATSAPP_WITHDRAWAL_EVIDENCE_CAPTURE,
  RejectUnconfiguredCustomerWhatsAppWithdrawalEvidenceCapture,
} from './customer-whatsapp-withdrawal-capture';
import {
  CUSTOMER_NOTIFICATION_PREFERENCE_CAPTURE,
  RejectUnconfiguredCustomerNotificationPreferenceEvidenceCapture,
} from './customer-notification-preference-capture';

@Module({
  imports: [
    PrismaModule,
    AuditModule,
    ActiveBalanceModule,
    NotificationDomainModule,
  ],
  controllers: [CustomersController],
  providers: [
    CustomersService,
    RejectUnconfiguredCustomerRegistrationEvidenceCapture,
    RejectUnconfiguredCustomerWhatsAppWithdrawalEvidenceCapture,
    RejectUnconfiguredCustomerNotificationPreferenceEvidenceCapture,
    {
      provide: CUSTOMER_REGISTRATION_NOTIFICATION_CAPTURE,
      useExisting: RejectUnconfiguredCustomerRegistrationEvidenceCapture,
    },
    {
      provide: CUSTOMER_WHATSAPP_WITHDRAWAL_EVIDENCE_CAPTURE,
      useExisting: RejectUnconfiguredCustomerWhatsAppWithdrawalEvidenceCapture,
    },
    {
      provide: CUSTOMER_NOTIFICATION_PREFERENCE_CAPTURE,
      useExisting:
        RejectUnconfiguredCustomerNotificationPreferenceEvidenceCapture,
    },
  ],
  exports: [CustomersService],
})
export class CustomersModule {}
