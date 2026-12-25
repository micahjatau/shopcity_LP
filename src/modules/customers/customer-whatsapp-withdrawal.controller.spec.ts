import 'reflect-metadata';
import { UserRole } from '@prisma/client';
import { ROLES_KEY } from '../../common/auth/auth.constants';
import type { AuthenticatedRequest } from '../../common/auth/session.types';
import { CustomersController } from './customers.controller';
import type { CustomersService } from './customers.service';

describe('P4-C customer notification preference controller', () => {
  it('limits preference read, enrollment, update and consent endpoints to supervisor/admin', () => {
    const readHandler: object = Object.getOwnPropertyDescriptor(
      CustomersController.prototype,
      'getCustomerNotificationPreferences',
    )?.value as object;
    const withdrawalHandler: object = Object.getOwnPropertyDescriptor(
      CustomersController.prototype,
      'withdrawWhatsAppConsent',
    )?.value as object;

    expect(Reflect.getMetadata(ROLES_KEY, readHandler)).toEqual([
      UserRole.SUPERVISOR,
      UserRole.ADMIN,
    ]);
    expect(Reflect.getMetadata(ROLES_KEY, withdrawalHandler)).toEqual([
      UserRole.SUPERVISOR,
      UserRole.ADMIN,
    ]);
    for (const method of [
      'enrollExistingCustomerNotificationPreference',
      'updateCustomerNotificationPreference',
      'reenrollCustomerWhatsAppConsent',
    ]) {
      const handler = Object.getOwnPropertyDescriptor(
        CustomersController.prototype,
        method,
      )?.value as object;
      expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([
        UserRole.SUPERVISOR,
        UserRole.ADMIN,
      ]);
    }
  });

  it('derives actors from authenticated context and forwards only choice/current pointers', async () => {
    const authContext = { user: { id: 'staff-1', tenantId: 'tenant-1' } };
    const getCustomerNotificationPreferences = jest
      .fn()
      .mockResolvedValue({ whatsappWithdrawalAvailable: false });
    const withdrawWhatsAppConsent = jest.fn().mockResolvedValue({
      status: 'APPLIED',
      consentStatus: 'WITHDRAWN',
    });
    const enrollExistingCustomerNotificationPreference = jest
      .fn()
      .mockResolvedValue({ status: 'APPLIED' });
    const updateCustomerNotificationPreference = jest
      .fn()
      .mockResolvedValue({ status: 'APPLIED' });
    const reenrollCustomerWhatsAppConsent = jest
      .fn()
      .mockResolvedValue({ status: 'APPLIED' });
    const customersService = {
      getCustomerNotificationPreferences,
      withdrawWhatsAppConsent,
      enrollExistingCustomerNotificationPreference,
      updateCustomerNotificationPreference,
      reenrollCustomerWhatsAppConsent,
    };
    const controller = new CustomersController(
      customersService as unknown as CustomersService,
    );
    const request = { authContext } as unknown as AuthenticatedRequest;

    await controller.getCustomerNotificationPreferences(request, 'customer-1');
    await controller.withdrawWhatsAppConsent(request, 'customer-1', {
      expectedCurrentEventId: 'event-1',
    });
    await controller.enrollExistingCustomerNotificationPreference(
      request,
      'customer-1',
      { choice: 'EMAIL' },
    );
    await controller.updateCustomerNotificationPreference(
      request,
      'customer-1',
      { choice: 'NONE', expectedCurrentEventId: 'preference-event-1' },
    );
    await controller.reenrollCustomerWhatsAppConsent(request, 'customer-1', {
      expectedCurrentEventId: 'withdrawn-event-1',
    });

    expect(getCustomerNotificationPreferences).toHaveBeenCalledWith(
      authContext,
      'customer-1',
    );
    expect(withdrawWhatsAppConsent).toHaveBeenCalledWith(
      authContext,
      'customer-1',
      'event-1',
    );
    expect(withdrawWhatsAppConsent.mock.calls[0]).toHaveLength(3);
    expect(enrollExistingCustomerNotificationPreference).toHaveBeenCalledWith(
      authContext,
      'customer-1',
      'EMAIL',
    );
    expect(updateCustomerNotificationPreference).toHaveBeenCalledWith(
      authContext,
      'customer-1',
      'preference-event-1',
      'NONE',
    );
    expect(reenrollCustomerWhatsAppConsent).toHaveBeenCalledWith(
      authContext,
      'customer-1',
      'withdrawn-event-1',
    );
  });
});
