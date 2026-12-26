import { Module } from '@nestjs/common';
import { NotificationSubmissionService } from '../../common/notifications/notification-submission.service';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../database/prisma.service';
import { PrismaModule } from '../../database/prisma.module';
import { OutboxWorkerRuntime } from '../../jobs/outbox-worker.runtime';
import { FraudModule } from '../fraud/fraud.module';
import { FraudService } from '../fraud/fraud.service';
import { ReportsModule } from '../reports/reports.module';
import { ReportMaterializerService } from '../reports/report-materializer.service';
import { DeferredSmsProvider } from './deferred-sms.provider';
import { OutboxProcessingCronController } from './outbox-processing-cron.controller';
import { OutboxProcessingService } from './outbox-processing.service';
import { PrismaWhatsAppTenantConfigurationResolver } from '../../jobs/whatsapp.configuration';
import {
  createWhatsAppProvider,
  isWhatsAppPreviewDeployment,
  WHATSAPP_PROVIDER,
} from '../../jobs/whatsapp.provider.factory';
import type { WhatsAppProvider } from '../../jobs/whatsapp.provider';
import { VercelPreviewWhatsAppSecretResolver } from '../../common/notifications/whatsapp-preview-secret-resolver';
import { WhatsAppOutboxDispatchService } from './whatsapp-outbox-dispatch.service';
import { WhatsAppOperationsSignalsModule } from '../notifications/whatsapp-operations.signals';
import {
  PrismaWhatsAppSpendLedgerGuard,
  WHATSAPP_SPEND_GUARD,
} from '../notifications/whatsapp-spending.guard';
import { WhatsAppPolicyModule } from '../notifications/whatsapp-policy.module';

@Module({
  imports: [
    PrismaModule,
    FraudModule,
    ReportsModule,
    WhatsAppOperationsSignalsModule,
    WhatsAppPolicyModule,
  ],
  controllers: [OutboxProcessingCronController],
  providers: [
    {
      provide: OutboxWorkerRuntime,
      useFactory: (
        prisma: PrismaService,
        config: ConfigService,
        fraud: FraudService,
        reports: ReportMaterializerService,
      ) =>
        new OutboxWorkerRuntime(
          prisma,
          {
            redisUrl: '',
            publishBatchSize: 10,
            publishIntervalMs: 5_000,
            deliveryReportPollIntervalMs: 300_000,
            deliveryReportPollBatchSize: Math.max(
              1,
              Math.min(5, config.get<number>('SMS_DLR_POLL_BATCH_SIZE', 5)),
            ),
            retryDelayMs: config.get<number>('OUTBOX_RETRY_DELAY_MS', 30_000),
            recoveryThresholdMs: config.get<number>(
              'OUTBOX_RECOVERY_THRESHOLD_MS',
              60_000,
            ),
          },
          new DeferredSmsProvider(),
          undefined,
          reports,
          fraud,
        ),
      inject: [
        PrismaService,
        ConfigService,
        FraudService,
        ReportMaterializerService,
      ],
    },
    NotificationSubmissionService,
    {
      provide: WHATSAPP_PROVIDER,
      useFactory: (
        prisma: PrismaService,
        config: ConfigService,
      ): WhatsAppProvider => {
        const secretResolver = new VercelPreviewWhatsAppSecretResolver();
        return createWhatsAppProvider(
          {
            enabled: config.get<boolean>('WHATSAPP_ENABLED', false) === true,
            previewDeployment: isWhatsAppPreviewDeployment(
              config.get<string>('VERCEL_ENV'),
              config.get<string>('SHOPCITY_DEPLOYMENT_ENV'),
            ),
            timeoutMs: config.get<number>(
              'WHATSAPP_PROVIDER_TIMEOUT_MS',
              10_000,
            ),
            templateStatusMaxAgeMs: config.get<number>(
              'WHATSAPP_TEMPLATE_STATUS_MAX_AGE_MS',
            ),
          },
          {
            tenantConfigurationResolver:
              new PrismaWhatsAppTenantConfigurationResolver(prisma),
            accessTokenResolver: {
              resolveAccessToken: (request) =>
                secretResolver.resolveSecret({
                  reference: request.secretReference,
                  tenantId: request.tenantId,
                  integrationId: request.integrationId,
                  purpose: 'ACCESS_TOKEN',
                }),
            },
          },
        );
      },
      inject: [PrismaService, ConfigService],
    },
    WhatsAppOutboxDispatchService,
    {
      provide: WHATSAPP_SPEND_GUARD,
      useExisting: PrismaWhatsAppSpendLedgerGuard,
    },
    OutboxProcessingService,
  ],
  exports: [OutboxProcessingService],
})
export class OutboxProcessingModule {}
