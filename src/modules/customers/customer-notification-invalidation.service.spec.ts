import { CustomersService } from './customers.service';
import { AuthContext } from '../../common/auth/session.types';

describe('CustomersService recipient-binding invalidation', () => {
  it('invalidates notification evidence in the same transaction when a phone number changes', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ phoneE164: '+2348010000000' }]),
      idempotencyRecord: {
        create: jest.fn(),
        update: jest.fn(),
      },
      customer: {
        update: jest
          .fn()
          .mockResolvedValue({ id: 'customer-1', phoneE164: '+2348020000001' }),
      },
    };
    const prisma = {
      idempotencyRecord: {
        deleteMany: jest.fn(),
        findUnique: jest.fn().mockResolvedValue(null),
      },
      customer: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({
            id: 'customer-1',
            tenantId: 'tenant-1',
            branchId: 'branch-1',
            phoneE164: '+2348010000000',
          })
          .mockResolvedValueOnce(null),
      },
      branch: { findFirst: jest.fn().mockResolvedValue({ id: 'branch-1' }) },
      $transaction: jest.fn((work: (client: typeof tx) => Promise<unknown>) =>
        work(tx),
      ),
    };
    const auditService = {
      recordWithClient: jest.fn().mockResolvedValue(undefined),
    };
    const invalidationService = {
      invalidateRecipientBindingInTransaction: jest.fn().mockResolvedValue({
        invalidatedConsent: true,
        revokedFallbackCount: 1,
        reconciliationRequiredCount: 0,
      }),
    };
    const service = new CustomersService(
      prisma as never,
      auditService as never,
      {} as never,
      invalidationService as never,
    );
    const actor = {
      user: { id: 'staff-1' },
      session: { id: 'session-1' },
    } as AuthContext;

    await service.updateCustomer(
      'tenant-1',
      actor,
      'customer-1',
      { phone: '+2348020000001' },
      'idempotency-key-1',
    );

    expect(
      invalidationService.invalidateRecipientBindingInTransaction,
    ).toHaveBeenCalledWith(tx, actor, 'customer-1');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });
});
