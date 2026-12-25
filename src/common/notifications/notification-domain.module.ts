import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module';
import { NotificationSubmissionService } from './notification-submission.service';
import { TransactionalProducerRoutingService } from './transactional-producer-routing.service';
import {
  CUSTOMER_AUTHORIZATION_EVIDENCE_VERIFIER,
  CustomerNotificationPreferenceService,
  RejectUnconfiguredCustomerAuthorizationEvidenceVerifier,
} from './customer-notification-preference.service';

@Module({
  imports: [PrismaModule],
  providers: [
    NotificationSubmissionService,
    TransactionalProducerRoutingService,
    RejectUnconfiguredCustomerAuthorizationEvidenceVerifier,
    {
      provide: CUSTOMER_AUTHORIZATION_EVIDENCE_VERIFIER,
      useExisting: RejectUnconfiguredCustomerAuthorizationEvidenceVerifier,
    },
    CustomerNotificationPreferenceService,
  ],
  exports: [
    NotificationSubmissionService,
    TransactionalProducerRoutingService,
    CustomerNotificationPreferenceService,
  ],
})
export class NotificationDomainModule {}
