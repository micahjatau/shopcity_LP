import { UserRole } from '@prisma/client';
import type { AuthContext } from '../../common/auth/session.types';
import { ROLES_KEY } from '../../common/auth/auth.constants';
import { RunWhatsAppWebhookReconciliationDto } from './whatsapp-operations.dto';
import { WhatsAppOperationsController } from './whatsapp-operations.controller';

const context = {
  session: {} as AuthContext['session'],
  user: {
    id: 'operator-a',
    tenantId: 'tenant-a',
    role: UserRole.ADMIN,
  } as AuthContext['user'],
} satisfies AuthContext;

describe('WhatsAppOperationsController webhook reconciliation', () => {
  it('restricts dispatch-control mutation to the admin role', () => {
    const descriptor = Object.getOwnPropertyDescriptor(
      WhatsAppOperationsController.prototype,
      'updateDispatchControl',
    );
    if (!descriptor || typeof descriptor.value !== 'function') {
      throw new Error('Missing dispatch-control route handler');
    }
    const handler = descriptor.value as (...args: unknown[]) => unknown;
    expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([UserRole.ADMIN]);
  });

  it('requires the existing admin role and delegates one selected phase', async () => {
    const runManualBatch = jest.fn().mockResolvedValue({
      requestId: '00000000-0000-4000-8000-000000000001',
      phase: 'PENDING',
      processed: 1,
      unresolved: 0,
      conflicts: 0,
    });
    const controller = new WhatsAppOperationsController(
      {} as never,
      {} as never,
      {} as never,
      { runManualBatch } as never,
    );
    const input = new RunWhatsAppWebhookReconciliationDto();
    input.phase = 'PENDING';

    await expect(
      controller.runWebhookReconciliation(context, 'integration-a', input),
    ).resolves.toMatchObject({ phase: 'PENDING', processed: 1 });
    expect(runManualBatch).toHaveBeenCalledWith(
      context,
      'integration-a',
      'PENDING',
    );
    const descriptor = Object.getOwnPropertyDescriptor(
      WhatsAppOperationsController.prototype,
      'runWebhookReconciliation',
    );
    if (!descriptor || typeof descriptor.value !== 'function') {
      throw new Error('Missing webhook reconciliation route handler');
    }
    const handler = descriptor.value as (...args: unknown[]) => unknown;
    expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([UserRole.ADMIN]);
  });
});
