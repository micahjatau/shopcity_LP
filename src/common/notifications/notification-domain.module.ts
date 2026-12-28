import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../../database/prisma.module';
import { NotificationSubmissionService } from './notification-submission.service';
import { TransactionalProducerRoutingService } from './transactional-producer-routing.service';
import {
  CUSTOMER_AUTHORIZATION_EVIDENCE_VERIFIER,
  CustomerNotificationPreferenceService,
  RejectUnconfiguredCustomerAuthorizationEvidenceVerifier,
} from './customer-notification-preference.service';
import { SyntheticPreviewCustomerEvidenceService } from './synthetic-preview-customer-evidence';

@Module({
  imports: [ConfigModule, PrismaModule],
  providers: [
    NotificationSubmissionService,
    TransactionalProducerRoutingService,
    RejectUnconfiguredCustomerAuthorizationEvidenceVerifier,
    SyntheticPreviewCustomerEvidenceService,
    {
      provide: CUSTOMER_AUTHORIZATION_EVIDENCE_VERIFIER,
      useExisting: SyntheticPreviewCustomerEvidenceService,
    },
    CustomerNotificationPreferenceService,
  ],
  exports: [
    NotificationSubmissionService,
    TransactionalProducerRoutingService,
    CustomerNotificationPreferenceService,
    SyntheticPreviewCustomerEvidenceService,
  ],
})
export class NotificationDomainModule {}
