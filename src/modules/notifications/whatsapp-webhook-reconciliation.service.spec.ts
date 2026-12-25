import {
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import type { AuthContext } from '../../common/auth/session.types';
import { WhatsAppOperationsSignals } from './whatsapp-operations.signals';
import { WhatsAppWebhookRequestError } from './whatsapp-webhook.service';
import { WhatsAppWebhookReconciliationService } from './whatsapp-webhook-reconciliation.service';

const TENANT_ID = 'tenant-a';
const OPERATOR_ID = 'operator-a';
const INTEGRATION_ID = 'integration-a';

function context(tenantId = TENANT_ID): AuthContext {
  return {
    session: {} as AuthContext['session'],
    user: {
      id: OPERATOR_ID,
      tenantId,
      role: UserRole.ADMIN,
    } as AuthContext['user'],
  };
}

function setup(
  options: { integrationFound?: boolean; workerError?: Error } = {},
) {
  const transaction = {
    whatsAppTenantIntegration: {
      findFirst: jest
        .fn()
        .mockResolvedValue(
          options.integrationFound === false ? null : { id: INTEGRATION_ID },
        ),
    },
  };
  const prisma = {
    $transaction: jest.fn(async (callback: (tx: unknown) => Promise<unknown>) =>
      callback(transaction),
    ),
  };
  const audit = {
    recordWithClient: jest.fn().mockResolvedValue(undefined),
    record: jest.fn().mockResolvedValue(undefined),
  };
  const policies = {
    assertOperatorInTransaction: jest.fn().mockResolvedValue(undefined),
  };
  const webhooks = {
    processPendingBatch: jest.fn().mockResolvedValue({
      processed: 1,
      unresolved: 0,
      conflicts: 0,
    }),
    reconcileUnmatchedBatch: jest.fn().mockResolvedValue({
      processed: 0,
      unresolved: 1,
      conflicts: 1,
    }),
  };
  if (options.workerError) {
    webhooks.processPendingBatch.mockRejectedValue(options.workerError);
  }
  const signals = new WhatsAppOperationsSignals();
  const service = new WhatsAppWebhookReconciliationService(
    prisma as never,
    audit as never,
    policies as never,
    signals,
    webhooks as never,
  );
  return { service, transaction, audit, policies, webhooks, signals };
}

describe('WhatsAppWebhookReconciliationService', () => {
  it('uses the session tenant and invokes exactly one configured worker phase', async () => {
    const { service, transaction, audit, policies, webhooks, signals } =
      setup();

    const result = await service.runManualBatch(
      context(),
      INTEGRATION_ID,
      'UNMATCHED',
    );

    expect(policies.assertOperatorInTransaction).toHaveBeenCalledWith(
      transaction,
      context(),
    );
    expect(
      transaction.whatsAppTenantIntegration.findFirst,
    ).toHaveBeenCalledWith({
      where: { id: INTEGRATION_ID, tenantId: TENANT_ID },
      select: { id: true },
    });
    expect(webhooks.processPendingBatch).not.toHaveBeenCalled();
    expect(webhooks.reconcileUnmatchedBatch).toHaveBeenCalledWith({
      tenantId: TENANT_ID,
      integrationId: INTEGRATION_ID,
    });
    expect(result).toMatchObject({
      phase: 'UNMATCHED',
      processed: 0,
      unresolved: 1,
      conflicts: 1,
    });
    expect(result.requestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(audit.recordWithClient).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({
        action: 'notification.whatsapp.webhook_reconciliation.started',
        tenantId: TENANT_ID,
        actorId: OPERATOR_ID,
        entityId: INTEGRATION_ID,
        metadata: { phase: 'UNMATCHED' },
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'notification.whatsapp.webhook_reconciliation.completed',
        metadata: {
          phase: 'UNMATCHED',
          processed: 0,
          unresolved: 1,
          conflicts: 1,
        },
      }),
    );
    expect(signals.snapshot().counters['webhook.worker_invoked']).toBe(1);
  });

  it('fails closed and audits a policy denial without invoking the worker', async () => {
    const { service, audit, policies, webhooks, signals } = setup();
    policies.assertOperatorInTransaction.mockRejectedValue(
      new ForbiddenException('denied'),
    );

    await expect(
      service.runManualBatch(context(), INTEGRATION_ID, 'PENDING'),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(webhooks.processPendingBatch).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'notification.whatsapp.webhook_reconciliation.denied',
        metadata: {
          phase: 'PENDING',
          failureCategory: 'OPERATOR_NOT_AUTHORIZED',
        },
      }),
    );
    expect(signals.snapshot().counters['webhook.worker_invoked']).toBe(0);
  });

  it('rejects an integration outside the authenticated tenant scope', async () => {
    const { service, audit, webhooks, transaction } = setup({
      integrationFound: false,
    });

    await expect(
      service.runManualBatch(context(), INTEGRATION_ID, 'PENDING'),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(
      transaction.whatsAppTenantIntegration.findFirst,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: INTEGRATION_ID, tenantId: TENANT_ID },
      }),
    );
    expect(webhooks.processPendingBatch).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'notification.whatsapp.webhook_reconciliation.denied',
        metadata: {
          phase: 'PENDING',
          failureCategory: 'INTEGRATION_OUT_OF_SCOPE',
        },
      }),
    );
  });

  it('records a bounded worker failure category and preserves the worker error', async () => {
    const workerError = new WhatsAppWebhookRequestError(503);
    const { service, audit, signals } = setup({ workerError });

    await expect(
      service.runManualBatch(context(), INTEGRATION_ID, 'PENDING'),
    ).rejects.toBe(workerError);

    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'notification.whatsapp.webhook_reconciliation.failed',
        metadata: {
          phase: 'PENDING',
          failureCategory: 'WORKER_UNAVAILABLE',
        },
      }),
    );
    expect(
      signals.snapshot().counters['webhook.worker_invocation_failed'],
    ).toBe(1);
  });

  it('reports an audit-confirmation failure after an idempotent worker result', async () => {
    const { service, audit, webhooks, signals } = setup();
    audit.record.mockRejectedValueOnce(new Error('synthetic audit outage'));

    await expect(
      service.runManualBatch(context(), INTEGRATION_ID, 'PENDING'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    expect(webhooks.processPendingBatch).toHaveBeenCalledTimes(1);
    expect(signals.snapshot().counters['webhook.worker_audit_failed']).toBe(1);
  });
});
