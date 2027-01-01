import { UserRole } from '@prisma/client';
import { ROLES_KEY } from '../../common/auth/auth.constants';
import type { AuthContext } from '../../common/auth/session.types';
import { PlaceWhatsAppEvidenceHoldDto } from './whatsapp-evidence.dto';
import { WhatsAppEvidenceController } from './whatsapp-evidence.controller';

const context = {
  session: {} as AuthContext['session'],
  user: {
    id: 'operator-a',
    tenantId: 'tenant-a',
    role: UserRole.ADMIN,
  } as AuthContext['user'],
} satisfies AuthContext;

describe('WhatsAppEvidenceController', () => {
  it.each(['exportEvidence', 'retentionDryRun', 'placeLegalHold'] as const)(
    'restricts %s to the admin role',
    (method) => {
      const descriptor = Object.getOwnPropertyDescriptor(
        WhatsAppEvidenceController.prototype,
        method,
      );
      if (!descriptor) throw new Error(`Missing ${method} route handler`);
      const handler: unknown = descriptor.value;
      if (typeof handler !== 'function') {
        throw new Error(`Missing ${method} route handler`);
      }
      const roles: unknown = Reflect.getMetadata(ROLES_KEY, handler);
      expect(roles).toEqual([UserRole.ADMIN]);
    },
  );

  it('delegates export, dry-run and hold placement to the lifecycle service', async () => {
    const evidence = {
      exportEvidence: jest.fn().mockResolvedValue({ requestId: 'export' }),
      runRetentionDryRun: jest.fn().mockResolvedValue({ requestId: 'dry-run' }),
      placeLegalHold: jest.fn().mockResolvedValue({ holdId: 'hold' }),
    };
    const controller = new WhatsAppEvidenceController(evidence as never);
    const input = new PlaceWhatsAppEvidenceHoldDto();
    input.webhookInboxId = '00000000-0000-4000-8000-000000000101';
    input.sourceReference = 'synthetic:hold-record-1';

    await expect(controller.exportEvidence(context)).resolves.toEqual({
      requestId: 'export',
    });
    await expect(controller.retentionDryRun(context)).resolves.toEqual({
      requestId: 'dry-run',
    });
    await expect(controller.placeLegalHold(context, input)).resolves.toEqual({
      holdId: 'hold',
    });
    expect(evidence.exportEvidence).toHaveBeenCalledWith(context);
    expect(evidence.runRetentionDryRun).toHaveBeenCalledWith(context);
    expect(evidence.placeLegalHold).toHaveBeenCalledWith(context, input);
  });
});
