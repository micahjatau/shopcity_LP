import type { AuthContext } from '../../common/auth/session.types';
import type { SyntheticPreviewCustomerEvidenceService } from '../../common/notifications/synthetic-preview-customer-evidence';
import type { PrismaService } from '../../database/prisma.service';
import { PreviewSyntheticCustomerEvidenceCapture } from './preview-synthetic-customer-evidence.capture';

const tenantId = '00000000-0000-4000-8000-000000000001';
const customerId = '00000000-0000-4000-8000-000000000002';
const otherTenantId = '00000000-0000-4000-8000-000000000003';
const phone = '+2348012345678';
const evidenceOne = '00000000-0000-4000-8000-000000000011';
const evidenceTwo = '00000000-0000-4000-8000-000000000012';
const eventId = '00000000-0000-4000-8000-000000000013';

function staffContext(): AuthContext {
  const expiresAt = new Date(Date.now() + 60_000);
  return {
    session: {
      id: 'session-id',
      userId: 'synthetic-staff',
      tenantId,
      status: 'ACTIVE',
      purpose: 'USER',
      expiresAt,
    } as unknown as AuthContext['session'],
    user: {
      id: 'synthetic-staff',
      tenantId,
      status: 'ACTIVE',
      role: 'CASHIER',
      tenant: { id: tenantId, status: 'ACTIVE' },
    } as AuthContext['user'],
  };
}

function setup(ready = true) {
  const evidenceMock = {
    isReady: jest.fn().mockReturnValue(ready),
    issue: jest
      .fn()
      .mockReturnValueOnce(evidenceOne)
      .mockReturnValueOnce(evidenceTwo)
      .mockReturnValue(evidenceOne),
  };
  const evidence =
    evidenceMock as unknown as SyntheticPreviewCustomerEvidenceService;
  const customerFindFirst = jest.fn().mockResolvedValue({ phoneE164: phone });
  const prisma = {
    customer: { findFirst: customerFindFirst },
  } as unknown as PrismaService;
  return {
    capture: new PreviewSyntheticCustomerEvidenceCapture(evidence, prisma),
    evidence: evidenceMock,
    customerFindFirst,
  };
}

describe('PreviewSyntheticCustomerEvidenceCapture', () => {
  it('refuses synthetic WhatsApp registration before issuing evidence', async () => {
    const { capture, evidence } = setup();

    await expect(
      capture.capture({
        authContext: staffContext(),
        tenantId,
        customerId,
        recipientPhoneE164: phone,
        intent: {
          choice: 'WHATSAPP',
          whatsappConsent: true,
          smsFallbackNotificationTypes: [],
        },
      }),
    ).rejects.toThrow('Synthetic Preview evidence capture is unavailable');
    expect(evidence.issue).not.toHaveBeenCalled();
  });

  it.each([
    ['SMS', 'SELECT_SMS', 'AFFIRM'],
    ['EMAIL', 'SELECT_EMAIL', 'AFFIRM'],
    ['NOT_SELECTED', 'DECLINE_NOTIFICATIONS', 'REFUSE'],
  ] as const)(
    'captures the %s registration choice without WhatsApp or fallback evidence',
    async (choice, action, decision) => {
      const { capture, evidence } = setup();
      const result = await capture.capture({
        authContext: staffContext(),
        tenantId,
        customerId,
        recipientPhoneE164: phone,
        intent: { choice },
      });

      expect(result).toEqual({
        choice,
        preferenceEvidenceReference: evidenceOne,
      });
      expect(evidence.issue).toHaveBeenCalledTimes(1);
      expect(evidence.issue).toHaveBeenCalledWith(
        expect.objectContaining({ action, decision }),
      );
    },
  );

  it('fails closed for mismatched tenant or an unavailable Preview gate', async () => {
    const { capture, evidence } = setup(false);
    await expect(
      capture.capture({
        authContext: staffContext(),
        tenantId: otherTenantId,
        customerId,
        recipientPhoneE164: phone,
        intent: { choice: 'SMS' },
      }),
    ).rejects.toThrow('Synthetic Preview evidence capture is unavailable');
    expect(evidence.issue).not.toHaveBeenCalled();

    await expect(
      capture.capture({
        authContext: staffContext(),
        tenantId,
        customerId,
        recipientPhoneE164: phone,
        intent: { choice: 'SMS' },
      }),
    ).rejects.toThrow('Synthetic Preview evidence capture is unavailable');
    expect(evidence.issue).not.toHaveBeenCalled();
  });

  it('refuses SMS fallback and WhatsApp selection without explicit synthetic intent', async () => {
    const { capture, evidence } = setup();
    await expect(
      capture.capture({
        authContext: staffContext(),
        tenantId,
        customerId,
        recipientPhoneE164: phone,
        intent: {
          choice: 'WHATSAPP',
          whatsappConsent: true,
          smsFallbackNotificationTypes: ['earn-confirmed'],
        },
      }),
    ).rejects.toThrow(
      'Synthetic Preview evidence cannot authorize SMS fallback',
    );
    await expect(
      capture.capture({
        authContext: staffContext(),
        tenantId,
        customerId,
        recipientPhoneE164: phone,
        intent: { choice: 'WHATSAPP' },
      }),
    ).rejects.toThrow(
      'Synthetic WhatsApp selection requires explicit test intent',
    );
    expect(evidence.issue).not.toHaveBeenCalled();
  });

  it('binds existing-customer preference evidence to the database phone and choice', async () => {
    const { capture, evidence, customerFindFirst } = setup();
    const result = await capture.capturePreferenceEvidence({
      authContext: staffContext(),
      customerId,
      choice: 'EMAIL',
      requiresWhatsAppConsentCapture: false,
      expectedCurrentPreferenceEventId: null,
    });

    expect(result).toEqual({ preferenceEvidenceReference: evidenceOne });
    expect(customerFindFirst).toHaveBeenCalledWith({
      where: { id: customerId, tenantId },
      select: { phoneE164: true },
    });
    expect(evidence.issue).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'SELECT_EMAIL',
        decision: 'AFFIRM',
        tenantId,
        customerId,
        recipientPhoneE164: phone,
      }),
    );
  });

  it('refuses synthetic existing-customer WhatsApp selection before recipient lookup', async () => {
    const { capture, evidence, customerFindFirst } = setup();

    await expect(
      capture.capturePreferenceEvidence({
        authContext: staffContext(),
        customerId,
        choice: 'WHATSAPP',
        requiresWhatsAppConsentCapture: true,
        expectedCurrentPreferenceEventId: null,
      }),
    ).rejects.toThrow('Synthetic Preview evidence capture is unavailable');
    expect(customerFindFirst).not.toHaveBeenCalled();
    expect(evidence.issue).not.toHaveBeenCalled();
  });

  it('refuses synthetic WhatsApp re-enrollment before recipient lookup', async () => {
    const { capture, evidence, customerFindFirst } = setup();

    await expect(
      capture.captureWhatsAppReenrollmentEvidence({
        authContext: staffContext(),
        customerId,
        expectedCurrentConsentEventId: eventId,
      }),
    ).rejects.toThrow('Synthetic Preview evidence capture is unavailable');
    expect(customerFindFirst).not.toHaveBeenCalled();
    expect(evidence.issue).not.toHaveBeenCalled();
  });

  it('refuses synthetic WhatsApp withdrawal before recipient lookup', async () => {
    const { capture, evidence, customerFindFirst } = setup();

    await expect(
      capture.capture({
        authContext: staffContext(),
        customerId,
        expectedCurrentEventId: eventId,
      }),
    ).rejects.toThrow('Synthetic Preview evidence capture is unavailable');
    expect(customerFindFirst).not.toHaveBeenCalled();
    expect(evidence.issue).not.toHaveBeenCalled();
  });
});
