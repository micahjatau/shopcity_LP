import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate, type ValidationError } from 'class-validator';
import { CardStatus, UserRole } from '@prisma/client';
import type { AuthContext } from '../../common/auth/session.types';
import { DomainHttpException } from '../../common/errors/domain.exception';
import type {
  CustomerNotificationPreferenceService,
  InitialNotificationRegistration,
  PreferenceOperationResult,
} from '../../common/notifications/customer-notification-preference.service';
import { CreateCustomerDto } from './customers.dto';
import type {
  CustomerRegistrationNotificationEvidenceCapture,
  CustomerRegistrationNotificationIntent,
} from './customer-registration-notification-capture';
import { CustomersService } from './customers.service';

function constraintNames(errors: ValidationError[]): string[] {
  return errors.flatMap((error) => [
    ...Object.keys(error.constraints ?? {}),
    ...constraintNames(error.children ?? []),
  ]);
}

const registrationResult: PreferenceOperationResult = {
  status: 'APPLIED',
  preferenceChannel: 'WHATSAPP',
  consentStatus: 'ACTIVE',
  reconciliationRequiredCount: 0,
};

function actor(): AuthContext {
  return {
    user: {
      id: 'synthetic-staff',
      tenantId: 'tenant-synthetic',
      branchId: 'branch-synthetic',
      role: UserRole.SUPERVISOR,
      status: 'ACTIVE',
      tenant: { id: 'tenant-synthetic', status: 'ACTIVE' },
    },
    session: {
      id: 'synthetic-session',
      userId: 'synthetic-staff',
      tenantId: 'tenant-synthetic',
      status: 'ACTIVE',
      purpose: 'USER',
      expiresAt: new Date(Date.now() + 60_000),
    },
  } as unknown as AuthContext;
}

type SyntheticCustomer = {
  id: string;
  tenantId: string;
  branchId: string;
  fullName: string;
  phoneE164: string;
};

type SyntheticCard = {
  id: string;
  barcodeValue: string;
  status: CardStatus;
};

type IdempotencyCreateArgs = { data: { requestHash: string } };
type IdempotencyUpdateArgs = {
  where: unknown;
  data: { responseJson: unknown };
};
type TransactionHarness = {
  idempotencyRecord: {
    create: jest.Mock<Promise<void>, [IdempotencyCreateArgs]>;
    update: jest.Mock<Promise<void>, [IdempotencyUpdateArgs]>;
  };
  customer: {
    create: jest.Mock<Promise<SyntheticCustomer>, [{ data: unknown }]>;
  };
  customerConsent: {
    create: jest.Mock<Promise<void>, [{ data: unknown }]>;
  };
  card: {
    create: jest.Mock<
      Promise<SyntheticCard>,
      [{ data: unknown; select: unknown }]
    >;
  };
};

type PrismaHarness = {
  idempotencyRecord: {
    deleteMany: jest.Mock<Promise<void>, [unknown?]>;
    findUnique: jest.Mock<
      Promise<{ requestHash: string; responseJson: unknown } | null>,
      [unknown?]
    >;
  };
  branch: {
    findFirst: jest.Mock<Promise<{ id: string } | null>, [unknown?]>;
  };
  customer: {
    findMany: jest.Mock<
      Promise<Array<{ phoneE164: string; email: string | null }>>,
      [unknown?]
    >;
  };
  card: { findFirst: jest.Mock<Promise<null>, [unknown?]> };
  $transaction: jest.Mock<
    Promise<unknown>,
    [(client: TransactionHarness) => Promise<unknown>]
  >;
};

function harness({
  enabled = false,
  ready = true,
  capturedEvidence,
  registerResult = registrationResult,
  registerError,
}: {
  enabled?: boolean;
  ready?: boolean;
  capturedEvidence?: InitialNotificationRegistration;
  registerResult?: PreferenceOperationResult;
  registerError?: Error;
} = {}) {
  const customer: SyntheticCustomer = {
    id: 'customer-synthetic',
    tenantId: 'tenant-synthetic',
    branchId: 'branch-synthetic',
    fullName: 'Synthetic Customer',
    phoneE164: '+2348012345678',
  };
  const card: SyntheticCard = {
    id: 'card-synthetic',
    barcodeValue: 'CARD-SYNTHETIC',
    status: CardStatus.ACTIVE,
  };
  const tx: TransactionHarness = {
    idempotencyRecord: {
      create: jest
        .fn<Promise<void>, [IdempotencyCreateArgs]>()
        .mockResolvedValue(undefined),
      update: jest
        .fn<Promise<void>, [IdempotencyUpdateArgs]>()
        .mockResolvedValue(undefined),
    },
    customer: {
      create: jest
        .fn<Promise<SyntheticCustomer>, [{ data: unknown }]>()
        .mockResolvedValue(customer),
    },
    customerConsent: {
      create: jest
        .fn<Promise<void>, [{ data: unknown }]>()
        .mockResolvedValue(undefined),
    },
    card: {
      create: jest
        .fn<Promise<SyntheticCard>, [{ data: unknown; select: unknown }]>()
        .mockResolvedValue(card),
    },
  };
  const prismaMock: PrismaHarness = {
    idempotencyRecord: {
      deleteMany: jest
        .fn<Promise<void>, [unknown?]>()
        .mockResolvedValue(undefined),
      findUnique: jest
        .fn<
          Promise<{ requestHash: string; responseJson: unknown } | null>,
          [unknown?]
        >()
        .mockResolvedValue(null),
    },
    branch: {
      findFirst: jest
        .fn<Promise<{ id: string } | null>, [unknown?]>()
        .mockResolvedValue({ id: 'branch-synthetic' }),
    },
    customer: {
      findMany: jest
        .fn<
          Promise<Array<{ phoneE164: string; email: string | null }>>,
          [unknown?]
        >()
        .mockResolvedValue([]),
    },
    card: {
      findFirst: jest.fn<Promise<null>, [unknown?]>().mockResolvedValue(null),
    },
    $transaction: jest
      .fn<
        Promise<unknown>,
        [(client: TransactionHarness) => Promise<unknown>]
      >()
      .mockImplementation((callback) => callback(tx)),
  };
  const capture = {
    isReady: jest.fn().mockReturnValue(ready),
    capture: jest.fn().mockImplementation(() => {
      if (registerError) return Promise.reject(registerError);
      if (!capturedEvidence) {
        return Promise.reject(new Error('synthetic capture result missing'));
      }
      return Promise.resolve(capturedEvidence);
    }),
  } satisfies CustomerRegistrationNotificationEvidenceCapture;
  const registerInitialPreferences = jest
    .fn<
      Promise<PreferenceOperationResult>,
      [unknown, AuthContext, string, InitialNotificationRegistration]
    >()
    .mockImplementation(() =>
      registerError
        ? Promise.reject(registerError)
        : Promise.resolve(registerResult),
    );
  const preferenceServiceMock = {
    registerInitialNotificationPreferencesInTransaction:
      registerInitialPreferences,
  };
  const preferenceService =
    preferenceServiceMock as unknown as CustomerNotificationPreferenceService;
  const audit = {
    recordWithClient: jest
      .fn<Promise<void>, [unknown, unknown]>()
      .mockResolvedValue(undefined),
  };
  const config = {
    get: jest.fn().mockReturnValue(enabled),
  };
  const prisma =
    prismaMock as unknown as import('../../database/prisma.service').PrismaService;
  const service = new CustomersService(
    prisma,
    audit as never,
    {
      getActiveBalanceKobo: jest.fn(),
      getActiveBalancesKobo: jest.fn(),
    } as never,
    preferenceService,
    config as never,
    capture,
  );
  return {
    service,
    prisma: prismaMock,
    tx,
    capture,
    preferenceServiceMock,
    audit,
    customer,
  };
}

const input = {
  fullName: 'Synthetic Customer',
  phone: '+234 801 234 5678',
  cardSerialNumber: 'CARD-SYNTHETIC',
  loyaltyConsent: true,
  marketingOptIn: false,
};

const whatsappIntent: CustomerRegistrationNotificationIntent = {
  choice: 'WHATSAPP',
  whatsappConsent: true,
  smsFallbackNotificationTypes: ['earn-confirmed'],
};

const whatsappEvidence: InitialNotificationRegistration = {
  choice: 'WHATSAPP',
  preferenceEvidenceReference: 'synthetic-preference-reference',
  whatsappConsentEvidenceReference: 'synthetic-consent-reference',
  smsFallbackEvidence: {
    'earn-confirmed': 'synthetic-fallback-reference',
  },
};

describe('P4-B staff-assisted registration preference boundary', () => {
  it('defaults the feature off and rejects intent before registration writes', async () => {
    const setup = harness({ capturedEvidence: whatsappEvidence });
    expect(
      setup.service.registrationNotificationCaptureStatus()
        .registrationNotificationCaptureAvailable,
    ).toBe(false);

    await expect(
      setup.service.createCustomer(
        'tenant-synthetic',
        actor(),
        { ...input, notificationRegistration: whatsappIntent },
        'p4b-default-off',
      ),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(setup.prisma.$transaction).not.toHaveBeenCalled();
    expect(setup.tx.customer.create).not.toHaveBeenCalled();
  });

  it('fails closed when the server gate is on but evidence capture is not ready', async () => {
    const setup = harness({
      enabled: true,
      ready: false,
      capturedEvidence: whatsappEvidence,
    });
    expect(
      setup.service.registrationNotificationCaptureStatus()
        .registrationNotificationCaptureAvailable,
    ).toBe(false);
    await expect(
      setup.service.createCustomer(
        'tenant-synthetic',
        actor(),
        { ...input, notificationRegistration: whatsappIntent },
        'p4b-provider-unready',
      ),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(setup.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('requires explicit WhatsApp consent intent and never treats staff choice as proof', async () => {
    const setup = harness({
      enabled: true,
      capturedEvidence: whatsappEvidence,
    });
    await expect(
      setup.service.createCustomer(
        'tenant-synthetic',
        actor(),
        {
          ...input,
          notificationRegistration: { choice: 'WHATSAPP' },
        },
        'p4b-wa-without-consent',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(setup.prisma.$transaction).not.toHaveBeenCalled();
    expect(setup.capture.capture).not.toHaveBeenCalled();
  });

  it('passes server-derived tenant, recipient and actor through the caller transaction', async () => {
    const setup = harness({
      enabled: true,
      capturedEvidence: whatsappEvidence,
    });
    const staff = actor();
    const result = await setup.service.createCustomer(
      'tenant-synthetic',
      staff,
      { ...input, notificationRegistration: whatsappIntent },
      'p4b-verified-intent',
    );

    expect(setup.capture.capture).toHaveBeenCalledWith({
      authContext: staff,
      tenantId: 'tenant-synthetic',
      customerId: 'customer-synthetic',
      recipientPhoneE164: '+2348012345678',
      intent: whatsappIntent,
    });
    expect(
      setup.preferenceServiceMock
        .registerInitialNotificationPreferencesInTransaction,
    ).toHaveBeenCalledWith(
      setup.tx,
      staff,
      'customer-synthetic',
      whatsappEvidence,
    );
    expect(setup.prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(setup.tx.idempotencyRecord.update).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      notificationRegistration: registrationResult,
    });
  });

  it('replays the same registration intent without duplicating preference capture', async () => {
    const setup = harness({
      enabled: true,
      capturedEvidence: whatsappEvidence,
    });
    const request = {
      ...input,
      notificationRegistration: whatsappIntent,
    };
    await setup.service.createCustomer(
      'tenant-synthetic',
      actor(),
      request,
      'p4b-idempotent',
    );
    const requestHash =
      setup.tx.idempotencyRecord.create.mock.calls[0][0].data.requestHash;
    const responseJson =
      setup.tx.idempotencyRecord.update.mock.calls[0][0].data.responseJson;
    setup.prisma.idempotencyRecord.findUnique.mockResolvedValue({
      requestHash,
      responseJson,
    });
    await expect(
      setup.service.createCustomer(
        'tenant-synthetic',
        actor(),
        request,
        'p4b-idempotent',
      ),
    ).resolves.toEqual(responseJson);
    expect(setup.capture.capture).toHaveBeenCalledTimes(1);

    const conflictingRequest = await setup.service
      .createCustomer(
        'tenant-synthetic',
        actor(),
        {
          ...input,
          notificationRegistration: { choice: 'NOT_SELECTED' },
        },
        'p4b-idempotent',
      )
      .catch((error: unknown) => error);
    expect(conflictingRequest).toBeInstanceOf(DomainHttpException);
    expect((conflictingRequest as DomainHttpException).getStatus()).toBe(409);
  });

  it('records an explicit notification refusal without blocking ordinary registration', async () => {
    const refusalResult: PreferenceOperationResult = {
      status: 'APPLIED',
      preferenceChannel: 'NONE',
      consentStatus: 'ABSENT',
      reconciliationRequiredCount: 0,
    };
    const refusalEvidence: InitialNotificationRegistration = {
      choice: 'NOT_SELECTED',
      preferenceEvidenceReference: 'synthetic-refusal-reference',
    };
    const setup = harness({
      enabled: true,
      capturedEvidence: refusalEvidence,
      registerResult: refusalResult,
    });
    const result = await setup.service.createCustomer(
      'tenant-synthetic',
      actor(),
      {
        ...input,
        marketingOptIn: true,
        notificationRegistration: { choice: 'NOT_SELECTED' },
      },
      'p4b-refusal',
    );
    expect(result).toMatchObject({
      id: 'customer-synthetic',
      notificationRegistration: refusalResult,
    });
    expect(
      setup.tx.customerConsent.create.mock.calls[0]?.[0].data,
    ).toMatchObject({ marketingOptIn: true });
  });

  it('captures Email preference during registration without consent or delivery intent', async () => {
    const emailEvidence: InitialNotificationRegistration = {
      choice: 'EMAIL',
      preferenceEvidenceReference: 'synthetic-email-reference',
    };
    const emailResult: PreferenceOperationResult = {
      status: 'APPLIED',
      preferenceChannel: 'EMAIL',
      consentStatus: 'ABSENT',
      reconciliationRequiredCount: 0,
    };
    const setup = harness({
      enabled: true,
      capturedEvidence: emailEvidence,
      registerResult: emailResult,
    });

    const result = await setup.service.createCustomer(
      'tenant-synthetic',
      actor(),
      {
        ...input,
        marketingOptIn: true,
        notificationRegistration: { choice: 'EMAIL' },
      },
      'p4d-email-registration',
    );

    expect(result).toMatchObject({ notificationRegistration: emailResult });
    expect(
      setup.preferenceServiceMock
        .registerInitialNotificationPreferencesInTransaction,
    ).toHaveBeenCalledWith(
      setup.tx,
      expect.any(Object),
      'customer-synthetic',
      emailEvidence,
    );
    expect(
      setup.tx.customerConsent.create.mock.calls[0]?.[0].data,
    ).toMatchObject({ marketingOptIn: true });
  });

  it('rejects fallback intent unless WhatsApp is selected and consent intent is affirmative', async () => {
    const setup = harness({
      enabled: true,
      capturedEvidence: whatsappEvidence,
    });
    await expect(
      setup.service.createCustomer(
        'tenant-synthetic',
        actor(),
        {
          ...input,
          notificationRegistration: {
            choice: 'SMS',
            smsFallbackNotificationTypes: ['earn-confirmed'],
          },
        },
        'p4b-invalid-fallback',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(setup.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects capture evidence that omits an explicitly requested fallback type', async () => {
    const setup = harness({
      enabled: true,
      capturedEvidence: {
        choice: 'WHATSAPP',
        preferenceEvidenceReference: 'synthetic-preference-reference',
        whatsappConsentEvidenceReference: 'synthetic-consent-reference',
      },
    });
    await expect(
      setup.service.createCustomer(
        'tenant-synthetic',
        actor(),
        { ...input, notificationRegistration: whatsappIntent },
        'p4b-missing-fallback-evidence',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(
      setup.preferenceServiceMock
        .registerInitialNotificationPreferencesInTransaction,
    ).not.toHaveBeenCalled();
    expect(setup.tx.idempotencyRecord.update).not.toHaveBeenCalled();
  });

  it('does not complete idempotency or audit registration if verified capture fails', async () => {
    const setup = harness({
      enabled: true,
      capturedEvidence: whatsappEvidence,
      registerError: new Error('synthetic evidence verifier rejected'),
    });
    await expect(
      setup.service.createCustomer(
        'tenant-synthetic',
        actor(),
        { ...input, notificationRegistration: whatsappIntent },
        'p4b-verifier-rejects',
      ),
    ).rejects.toThrow('synthetic evidence verifier rejected');
    expect(setup.tx.idempotencyRecord.update).not.toHaveBeenCalled();
    expect(setup.audit.recordWithClient).not.toHaveBeenCalled();
  });

  it('keeps ordinary registration independent from optional notification capture', async () => {
    const setup = harness({
      enabled: true,
      capturedEvidence: whatsappEvidence,
    });
    const result = await setup.service.createCustomer(
      'tenant-synthetic',
      actor(),
      input,
      'p4b-no-choice',
    );
    expect(result).not.toHaveProperty('notificationRegistration');
    expect(setup.capture.capture).not.toHaveBeenCalled();
    expect(
      setup.preferenceServiceMock
        .registerInitialNotificationPreferencesInTransaction,
    ).not.toHaveBeenCalled();
  });

  it('rejects client-provided evidence references and staff identity fields in the request DTO', async () => {
    const dto = plainToInstance(CreateCustomerDto, {
      ...input,
      notificationRegistration: {
        choice: 'WHATSAPP',
        whatsappConsent: true,
        preferenceEvidenceReference: 'client-forged-reference',
        tenantId: 'client-selected-tenant',
        capturedBy: 'client-selected-staff',
      },
    });
    const errors = await validate(dto, {
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    expect(errors).not.toHaveLength(0);
    expect(constraintNames(errors)).toContain('whitelistValidation');
  });
});
