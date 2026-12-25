import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AuthContext } from '../../common/auth/session.types';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { WhatsAppOperationsSignals } from './whatsapp-operations.signals';
import { WhatsAppPolicyService } from './whatsapp-policy.service';
import {
  WhatsAppWebhookRequestError,
  WhatsAppWebhookService,
} from './whatsapp-webhook.service';

export type WhatsAppWebhookReconciliationPhase = 'PENDING' | 'UNMATCHED';

type ReconciliationResult = Readonly<{
  processed: number;
  unresolved: number;
  conflicts: number;
}>;

@Injectable()
export class WhatsAppWebhookReconciliationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly policies: WhatsAppPolicyService,
    private readonly signals: WhatsAppOperationsSignals,
    private readonly webhooks: WhatsAppWebhookService,
  ) {}

  async runManualBatch(
    context: AuthContext,
    integrationId: string,
    phase: WhatsAppWebhookReconciliationPhase,
  ): Promise<
    ReconciliationResult & {
      requestId: string;
      phase: WhatsAppWebhookReconciliationPhase;
    }
  > {
    const tenantId = context.user.tenantId;
    const actorId = context.user.id;
    const requestId = randomUUID();

    if (!tenantId || !actorId) {
      throw new ForbiddenException('Authenticated tenant operator required');
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        await this.policies.assertOperatorInTransaction(tx, context);
        const integration = await tx.whatsAppTenantIntegration.findFirst({
          where: { id: integrationId, tenantId },
          select: { id: true },
        });
        if (!integration) {
          throw new NotFoundException('WhatsApp integration not found');
        }
        await this.audit.recordWithClient(tx, {
          tenantId,
          actorId,
          action: 'notification.whatsapp.webhook_reconciliation.started',
          entityType: 'WhatsAppTenantIntegration',
          entityId: integration.id,
          requestId,
          metadata: { phase },
        });
      });
    } catch (error) {
      if (
        error instanceof ForbiddenException ||
        error instanceof NotFoundException
      ) {
        await this.recordDenied(
          tenantId,
          actorId,
          integrationId,
          requestId,
          phase,
          error instanceof NotFoundException
            ? 'INTEGRATION_OUT_OF_SCOPE'
            : 'OPERATOR_NOT_AUTHORIZED',
        );
      }
      throw error;
    }

    this.signals.increment('webhook.worker_invoked');
    let result: ReconciliationResult;
    try {
      result =
        phase === 'PENDING'
          ? await this.webhooks.processPendingBatch({ tenantId, integrationId })
          : await this.webhooks.reconcileUnmatchedBatch({
              tenantId,
              integrationId,
            });
    } catch (error) {
      this.signals.increment('webhook.worker_invocation_failed');
      await this.recordFailure(
        tenantId,
        actorId,
        integrationId,
        requestId,
        phase,
        failureCategory(error),
      );
      throw error;
    }

    try {
      await this.audit.record({
        tenantId,
        actorId,
        action: 'notification.whatsapp.webhook_reconciliation.completed',
        entityType: 'WhatsAppTenantIntegration',
        entityId: integrationId,
        requestId,
        metadata: { phase, ...result },
      });
    } catch {
      this.signals.increment('webhook.worker_audit_failed');
      throw new ServiceUnavailableException(
        'Webhook reconciliation audit confirmation is unavailable',
      );
    }

    return { requestId, phase, ...result };
  }

  private async recordDenied(
    tenantId: string,
    actorId: string,
    integrationId: string,
    requestId: string,
    phase: WhatsAppWebhookReconciliationPhase,
    failureCategory: 'INTEGRATION_OUT_OF_SCOPE' | 'OPERATOR_NOT_AUTHORIZED',
  ): Promise<void> {
    try {
      await this.audit.record({
        tenantId,
        actorId,
        action: 'notification.whatsapp.webhook_reconciliation.denied',
        entityType: 'WhatsAppTenantIntegration',
        entityId: integrationId,
        requestId,
        metadata: { phase, failureCategory },
      });
    } catch {
      this.signals.increment('webhook.worker_audit_failed');
    }
  }

  private async recordFailure(
    tenantId: string,
    actorId: string,
    integrationId: string,
    requestId: string,
    phase: WhatsAppWebhookReconciliationPhase,
    failureCategory: 'WORKER_UNAVAILABLE' | 'WORKER_FAILED',
  ): Promise<void> {
    try {
      await this.audit.record({
        tenantId,
        actorId,
        action: 'notification.whatsapp.webhook_reconciliation.failed',
        entityType: 'WhatsAppTenantIntegration',
        entityId: integrationId,
        requestId,
        metadata: { phase, failureCategory },
      });
    } catch {
      this.signals.increment('webhook.worker_audit_failed');
    }
  }
}

function failureCategory(
  error: unknown,
): 'WORKER_UNAVAILABLE' | 'WORKER_FAILED' {
  return error instanceof WhatsAppWebhookRequestError &&
    error.statusCode === 503
    ? 'WORKER_UNAVAILABLE'
    : 'WORKER_FAILED';
}
