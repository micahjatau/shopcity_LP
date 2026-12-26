import { Module } from '@nestjs/common';
import { RequestThrottleService } from '../../common/throttle/request-throttle.service';
import { PrismaModule } from '../../database/prisma.module';
import { RedisModule } from '../../common/redis/redis.module';
import {
  parseWhatsAppWebhookLimits,
  WHATSAPP_WEBHOOK_LIMITS,
  WHATSAPP_WEBHOOK_SECRET_RESOLVER,
} from './whatsapp-webhook.service';
import { VercelPreviewWhatsAppSecretResolver } from '../../common/notifications/whatsapp-preview-secret-resolver';
import {
  WhatsAppWebhookIngressGate,
  WhatsAppWebhookRoutes,
} from './whatsapp-webhook.routes';
import { WhatsAppWebhookService } from './whatsapp-webhook.service';
import { WhatsAppOperationsSignalsModule } from './whatsapp-operations.signals';
import { WhatsAppPolicyModule } from './whatsapp-policy.module';
import { WhatsAppCapacityAlertsModule } from './whatsapp-capacity-alerts';

@Module({
  imports: [
    PrismaModule,
    RedisModule,
    WhatsAppOperationsSignalsModule,
    WhatsAppPolicyModule,
    WhatsAppCapacityAlertsModule,
  ],
  providers: [
    RequestThrottleService,
    WhatsAppWebhookService,
    WhatsAppWebhookIngressGate,
    WhatsAppWebhookRoutes,
    {
      provide: WHATSAPP_WEBHOOK_SECRET_RESOLVER,
      useFactory: () => new VercelPreviewWhatsAppSecretResolver(),
    },
    {
      provide: WHATSAPP_WEBHOOK_LIMITS,
      useFactory: () => parseWhatsAppWebhookLimits(process.env),
    },
  ],
  exports: [WhatsAppWebhookService],
})
export class WhatsAppWebhooksModule {}
