import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import type { AuthContext } from '../../common/auth/session.types';
import type {
  CustomerNotificationPreferenceService,
  PreferenceOperationResult,
} from '../../common/notifications/customer-notification-preference.service';
import { CustomersService } from './customers.service';
import {
  RejectUnconfiguredCustomerWhatsAppWithdrawalEvidenceCapture,
  type CustomerWhatsAppWithdrawalEvidenceCapture,
} from './customer-whatsapp-withdrawal-capture';

const activeEventId = 'c5b76351-e84f-4f37-96d2-8eb9e97bfc39';
const withdrawnEventId = '5160f53b-4c8f-465b-8d90-b4c11486cf44';
const evidenceReference = '7a3175a3-4f91-44e1-97b8-8552284b31df';
const customerId = 'd176a5d4-c31c-46c1-8f25-d822d69b34cb';
const actor = (() => {
  const expiresAt = new Date(Date.now() + 60_000);
  return {
    session: {
      id: 'session-id',
      userId: 'staff-1',
      tenantId: 'tenant-1',
      status: 'ACTIVE',
      purpose: 'USER',
      expiresAt,
    } as unknown as AuthContext['session'],
    user: {
      id: 'staff-1',
      tenantId: 'tenant-1',
      status: 'ACTIVE',
      role: 'CASHIER',
      tenant: { id: 'tenant-1', status: 'ACTIVE' },
    } as AuthContext['user'],
  };
})();

function preferences(
  status: 'ACTIVE' | 'WITHDRAWN' | 'SUPERSEDED' | 'ABSENT' = 'ACTIVE',
  currentEventId: string | null = activeEventId,
) {
  return {
    preference: { channel: 'WHATSAPP' as const, version: 1, source: 'P4_TEST' },
    whatsappConsent: {
      status,
      authorized: status === 'ACTIVE',
      currentEventId,
    },
    smsFallbacks: [],
  };
}

function createService(
  current = preferences(),
  ready = true,
  captureReference = evidenceReference,
) {
  const getNotificationPreferences = jest.fn().mockResolvedValue(current);
  const withdrawWhatsAppConsent = jest.fn().mockResolvedValue({
    status: 'APPLIED',
    preferenceChannel: 'WHATSAPP',
    consentStatus: 'WITHDRAWN',
    consentEventId: withdrawnEventId,
    reconciliationRequiredCount: 0,
  } satisfies PreferenceOperationResult);
  const notificationPreferenceService = {
    getNotificationPreferences,
    withdrawWhatsAppConsent,
  };
  const isReady = jest.fn(() => ready);
  const capture = jest.fn().mockResolvedValue(captureReference);
  const evidenceCapture: CustomerWhatsAppWithdrawalEvidenceCapture = {
    isReady,
    capture,
  };
  const service = new CustomersService(
    {} as never,
    {} as never,
    {} as never,
    notificationPreferenceService as unknown as CustomerNotificationPreferenceService,
    undefined,
    undefined,
    evidenceCapture,
  );
  return {
    service,
    notificationPreferenceService,
    evidenceCapture,
    isReady,
    capture,
    withdrawWhatsAppConsent,
  };
}

describe('P4-C staff-managed WhatsApp withdrawal', () => {
  it('keeps the production evidence capture reject-by-default', async () => {
    const capture =
      new RejectUnconfiguredCustomerWhatsAppWithdrawalEvidenceCapture();
    expect(capture.isReady()).toBe(false);
    await expect(capture.capture()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('returns current preference and consent with withdrawal unavailable by default', async () => {
    const { service, isReady } = createService(preferences(), false);

    await expect(
      service.getCustomerNotificationPreferences(actor, customerId),
    ).resolves.toEqual({
      preference: { channel: 'WHATSAPP', version: 1, source: 'P4_TEST' },
      whatsappConsent: {
        status: 'ACTIVE',
        authorized: true,
        currentEventId: activeEventId,
      },
      whatsappWithdrawalAvailable: false,
      customerPreferenceCaptureAvailable: false,
      existingCustomerEnrollmentAvailable: false,
      whatsappReenrollmentAvailable: false,
    });
    expect(isReady).toHaveBeenCalledTimes(1);
  });

  it('reports the action available only for active consent and ready evidence capture', async () => {
    const { service: activeService } = createService(preferences(), true);
    await expect(
      activeService.getCustomerNotificationPreferences(actor, customerId),
    ).resolves.toMatchObject({ whatsappWithdrawalAvailable: true });

    const { service: withdrawnService } = createService(
      preferences('WITHDRAWN', withdrawnEventId),
      true,
    );
    await expect(
      withdrawnService.getCustomerNotificationPreferences(actor, customerId),
    ).resolves.toMatchObject({ whatsappWithdrawalAvailable: false });
  });

  it('captures evidence server-side and delegates the atomic transition to P4-A', async () => {
    const { service, capture, withdrawWhatsAppConsent } = createService();

    await expect(
      service.withdrawWhatsAppConsent(actor, customerId, activeEventId),
    ).resolves.toMatchObject({
      status: 'APPLIED',
      consentStatus: 'WITHDRAWN',
      preferenceChannel: 'WHATSAPP',
    });
    expect(capture).toHaveBeenCalledWith({
      authContext: actor,
      customerId,
      expectedCurrentEventId: activeEventId,
    });
    expect(withdrawWhatsAppConsent).toHaveBeenCalledWith(
      actor,
      customerId,
      activeEventId,
      evidenceReference,
    );
  });

  it('rejects a stale pointer before evidence capture', async () => {
    const { service, withdrawWhatsAppConsent, capture } =
      createService(preferences());

    await expect(
      service.withdrawWhatsAppConsent(actor, customerId, withdrawnEventId),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(capture).not.toHaveBeenCalled();
    expect(withdrawWhatsAppConsent).not.toHaveBeenCalled();
  });

  it('fails closed without capture readiness and does not call the P4-A transition', async () => {
    const { service, withdrawWhatsAppConsent, capture } = createService(
      preferences(),
      false,
    );

    await expect(
      service.withdrawWhatsAppConsent(actor, customerId, activeEventId),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(capture).not.toHaveBeenCalled();
    expect(withdrawWhatsAppConsent).not.toHaveBeenCalled();
  });

  it('keeps a repeated withdrawal idempotent without requiring new evidence capture', async () => {
    const { service, withdrawWhatsAppConsent, capture } = createService(
      preferences('WITHDRAWN', withdrawnEventId),
      false,
    );

    await service.withdrawWhatsAppConsent(actor, customerId, activeEventId);

    expect(capture).not.toHaveBeenCalled();
    expect(withdrawWhatsAppConsent).toHaveBeenCalledWith(
      actor,
      customerId,
      activeEventId,
      withdrawnEventId,
    );
  });

  it('fails closed if a capture implementation returns no reference', async () => {
    const { service, withdrawWhatsAppConsent } = createService(
      preferences(),
      true,
      '   ',
    );

    await expect(
      service.withdrawWhatsAppConsent(actor, customerId, activeEventId),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(withdrawWhatsAppConsent).not.toHaveBeenCalled();
  });
});
