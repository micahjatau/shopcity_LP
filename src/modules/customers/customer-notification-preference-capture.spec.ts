import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UserRole } from '@prisma/client';
import type { AuthContext } from '../../common/auth/session.types';
import type {
  CustomerNotificationPreferenceService,
  InitialNotificationRegistration,
  PreferenceOperationResult,
  WhatsAppAuthorizationEvidenceReferences,
} from '../../common/notifications/customer-notification-preference.service';
import {
  CustomerNotificationPreferenceChoiceDto,
  ReenrollWhatsAppConsentDto,
  UpdateCustomerNotificationPreferenceDto,
} from './customers.dto';
import { CustomersService } from './customers.service';
import {
  RejectUnconfiguredCustomerNotificationPreferenceEvidenceCapture,
  type CustomerNotificationPreferenceEvidenceCapture,
} from './customer-notification-preference-capture';

const result: PreferenceOperationResult = {
  status: 'APPLIED',
  preferenceChannel: 'NONE',
  consentStatus: 'ABSENT',
  reconciliationRequiredCount: 0,
};

type PreferenceSnapshot = Awaited<
  ReturnType<
    CustomerNotificationPreferenceService['getNotificationPreferences']
  >
>;

const currentPreferences: PreferenceSnapshot = {
  preference: {
    channel: 'SMS',
    version: 1,
    source: 'P4_TEST',
    currentEventId: 'preference-event-id',
  },
  whatsappConsent: {
    status: 'ACTIVE',
    authorized: true,
    currentEventId: 'consent-event-id',
  },
  smsFallbacks: [],
};

function actor(): AuthContext {
  return {
    user: {
      id: 'synthetic-staff',
      tenantId: 'synthetic-tenant',
      branchId: 'synthetic-branch',
      role: UserRole.SUPERVISOR,
      status: 'ACTIVE',
      tenant: { id: 'synthetic-tenant', status: 'ACTIVE' },
    },
    session: {
      id: 'synthetic-session',
      userId: 'synthetic-staff',
      tenantId: 'synthetic-tenant',
      status: 'ACTIVE',
      purpose: 'USER',
      expiresAt: new Date(Date.now() + 60_000),
    },
  } as unknown as AuthContext;
}

function setup({
  enabled = true,
  ready = true,
  preferences = currentPreferences,
}: {
  enabled?: boolean;
  ready?: boolean;
  preferences?: PreferenceSnapshot;
} = {}) {
  const preferenceService = {
    getNotificationPreferences: jest
      .fn<
        ReturnType<
          CustomerNotificationPreferenceService['getNotificationPreferences']
        >,
        Parameters<
          CustomerNotificationPreferenceService['getNotificationPreferences']
        >
      >()
      .mockResolvedValue(preferences),
    enrollExistingCustomerOnce: jest
      .fn<
        ReturnType<
          CustomerNotificationPreferenceService['enrollExistingCustomerOnce']
        >,
        Parameters<
          CustomerNotificationPreferenceService['enrollExistingCustomerOnce']
        >
      >()
      .mockResolvedValue(result),
    updateNotificationPreference: jest
      .fn<
        ReturnType<
          CustomerNotificationPreferenceService['updateNotificationPreference']
        >,
        Parameters<
          CustomerNotificationPreferenceService['updateNotificationPreference']
        >
      >()
      .mockResolvedValue(result),
    reenrollWhatsAppConsent: jest
      .fn<
        ReturnType<
          CustomerNotificationPreferenceService['reenrollWhatsAppConsent']
        >,
        Parameters<
          CustomerNotificationPreferenceService['reenrollWhatsAppConsent']
        >
      >()
      .mockResolvedValue({
        ...result,
        preferenceChannel: 'WHATSAPP',
        consentStatus: 'ACTIVE',
        consentEventId: 'new-consent-event',
      }),
  };
  const capture: jest.Mocked<CustomerNotificationPreferenceEvidenceCapture> = {
    isReady: jest.fn().mockReturnValue(ready),
    capturePreferenceEvidence: jest.fn().mockResolvedValue({
      preferenceEvidenceReference: 'server-preference-evidence',
      whatsappConsentEvidenceReference: 'server-whatsapp-evidence',
    }),
    captureWhatsAppReenrollmentEvidence: jest.fn().mockResolvedValue({
      preferenceEvidenceReference: 'server-reenrollment-preference-evidence',
      consentEvidenceReference: 'server-reenrollment-consent-evidence',
    }),
  };
  const config = {
    get: jest.fn((key: string) =>
      key === 'P4D_STAFF_CUSTOMER_PREFERENCE_CAPTURE_ENABLED' ? enabled : false,
    ),
  };
  const service = new CustomersService(
    {} as never,
    {} as never,
    undefined,
    preferenceService as unknown as CustomerNotificationPreferenceService,
    config as never,
    undefined,
    undefined,
    capture,
  );
  return { service, preferenceService, capture };
}

describe('P4-D staff notification preference evidence boundary', () => {
  it('accepts only choices and current pointers, never caller-supplied evidence references', async () => {
    const enrollment = plainToInstance(
      CustomerNotificationPreferenceChoiceDto,
      {
        choice: 'EMAIL',
      },
    );
    expect(await validate(enrollment, { whitelist: true })).toHaveLength(0);

    const forgedEnrollment = plainToInstance(
      CustomerNotificationPreferenceChoiceDto,
      { choice: 'NONE', preferenceEvidenceReference: 'client-forged' },
    );
    const enrollmentErrors = await validate(forgedEnrollment, {
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    expect(enrollmentErrors).not.toHaveLength(0);

    const update = plainToInstance(UpdateCustomerNotificationPreferenceDto, {
      choice: 'NONE',
      expectedCurrentEventId: null,
    });
    expect(await validate(update, { whitelist: true })).toHaveLength(0);

    const reenrollment = plainToInstance(ReenrollWhatsAppConsentDto, {
      expectedCurrentEventId: '11111111-1111-4111-8111-111111111111',
    });
    expect(await validate(reenrollment, { whitelist: true })).toHaveLength(0);
  });

  it('keeps production capture reject-by-default', async () => {
    const capture =
      new RejectUnconfiguredCustomerNotificationPreferenceEvidenceCapture();
    expect(capture.isReady()).toBe(false);
    await expect(capture.capturePreferenceEvidence()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(
      capture.captureWhatsAppReenrollmentEvidence(),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('fails closed before reading or capturing when the P4-D gate is off', async () => {
    const harness = setup({ enabled: false });
    await expect(
      harness.service.updateCustomerNotificationPreference(
        actor(),
        'synthetic-customer',
        'preference-event-id',
        'EMAIL',
      ),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(
      harness.preferenceService.getNotificationPreferences.mock.calls,
    ).toHaveLength(0);
    expect(harness.capture.capturePreferenceEvidence.mock.calls).toHaveLength(
      0,
    );
  });

  it('returns the current choice on repeated existing-customer enrollment without recapturing evidence', async () => {
    const harness = setup();
    await expect(
      harness.service.enrollExistingCustomerNotificationPreference(
        actor(),
        'synthetic-customer',
        'EMAIL',
      ),
    ).resolves.toMatchObject({
      status: 'ALREADY_APPLIED',
      preferenceChannel: 'SMS',
    });
    expect(harness.capture.capturePreferenceEvidence.mock.calls).toHaveLength(
      0,
    );
  });

  it('uses server-owned evidence references for one-time existing-customer enrollment', async () => {
    const harness = setup({
      preferences: {
        ...currentPreferences,
        preference: null,
      } as unknown as PreferenceSnapshot,
    });
    await harness.service.enrollExistingCustomerNotificationPreference(
      actor(),
      'synthetic-customer',
      'NONE',
    );

    const captureCall =
      harness.capture.capturePreferenceEvidence.mock.calls[0]?.[0];
    expect(captureCall).toMatchObject({
      customerId: 'synthetic-customer',
      choice: 'NONE',
      requiresWhatsAppConsentCapture: false,
      expectedCurrentPreferenceEventId: null,
    });
    expect(captureCall?.authContext.user.id).toBe('synthetic-staff');
    const enrollmentCall = harness.preferenceService.enrollExistingCustomerOnce
      .mock.calls[0] as unknown as
      [AuthContext, string, InitialNotificationRegistration] | undefined;
    expect(enrollmentCall?.[1]).toBe('synthetic-customer');
    expect(enrollmentCall?.[2]).toEqual({
      choice: 'NONE',
      preferenceEvidenceReference: 'server-preference-evidence',
    });
  });

  it('rejects stale preference pointers before capturing new evidence', async () => {
    const harness = setup();
    await expect(
      harness.service.updateCustomerNotificationPreference(
        actor(),
        'synthetic-customer',
        'stale-preference-event',
        'EMAIL',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(harness.capture.capturePreferenceEvidence.mock.calls).toHaveLength(
      0,
    );
  });

  it('uses a dedicated fresh-evidence operation for WhatsApp re-enrollment', async () => {
    const harness = setup({
      preferences: {
        ...currentPreferences,
        whatsappConsent: {
          status: 'WITHDRAWN',
          authorized: false,
          currentEventId: 'withdrawn-event-id',
        },
      },
    });
    await harness.service.reenrollCustomerWhatsAppConsent(
      actor(),
      'synthetic-customer',
      'withdrawn-event-id',
    );

    const reenrollmentCaptureCall =
      harness.capture.captureWhatsAppReenrollmentEvidence.mock.calls[0]?.[0];
    expect(reenrollmentCaptureCall).toMatchObject({
      customerId: 'synthetic-customer',
      expectedCurrentConsentEventId: 'withdrawn-event-id',
    });
    expect(reenrollmentCaptureCall?.authContext.user.id).toBe(
      'synthetic-staff',
    );
    const reenrollmentCall = harness.preferenceService.reenrollWhatsAppConsent
      .mock.calls[0] as unknown as
      | [AuthContext, string, string, WhatsAppAuthorizationEvidenceReferences]
      | undefined;
    expect(reenrollmentCall?.[1]).toBe('synthetic-customer');
    expect(reenrollmentCall?.[2]).toBe('withdrawn-event-id');
    expect(reenrollmentCall?.[3]).toEqual({
      preferenceEvidenceReference: 'server-reenrollment-preference-evidence',
      consentEvidenceReference: 'server-reenrollment-consent-evidence',
    });
    expect(
      harness.preferenceService.updateNotificationPreference.mock.calls,
    ).toHaveLength(0);
  });
});
