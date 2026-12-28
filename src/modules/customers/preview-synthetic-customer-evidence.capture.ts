import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  assertStaffNotificationActor,
  type CustomerNotificationChoice,
  type InitialNotificationRegistration,
} from '../../common/notifications/customer-notification-preference.service';
import {
  SyntheticPreviewCustomerEvidenceService,
  type SyntheticPreviewEvidenceClaims,
} from '../../common/notifications/synthetic-preview-customer-evidence';
import { PrismaService } from '../../database/prisma.service';
import type {
  CustomerRegistrationNotificationEvidenceCapture,
  CustomerRegistrationEvidenceCaptureRequest,
  CustomerRegistrationNotificationIntent,
} from './customer-registration-notification-capture';
import type {
  CustomerNotificationPreferenceEvidenceCapture,
  CustomerNotificationPreferenceCaptureRequest,
  CustomerWhatsAppReenrollmentCaptureRequest,
} from './customer-notification-preference-capture';
import type {
  CustomerWhatsAppWithdrawalEvidenceCapture,
  CustomerWhatsAppWithdrawalEvidenceCaptureRequest,
} from './customer-whatsapp-withdrawal-capture';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const E164_PATTERN = /^\+[1-9]\d{7,14}$/;
const PURPOSE = 'TRANSACTIONAL_NOTIFICATIONS' as const;

@Injectable()
export class PreviewSyntheticCustomerEvidenceCapture
  implements
    CustomerRegistrationNotificationEvidenceCapture,
    CustomerNotificationPreferenceEvidenceCapture,
    CustomerWhatsAppWithdrawalEvidenceCapture
{
  constructor(
    private readonly evidence: SyntheticPreviewCustomerEvidenceService,
    private readonly prisma: PrismaService,
  ) {}

  isReady(tenantId?: string): boolean {
    return this.evidence.isReady(tenantId);
  }

  isWhatsAppReenrollmentReady(): boolean {
    return false;
  }

  capture(
    request: CustomerRegistrationEvidenceCaptureRequest,
  ): Promise<InitialNotificationRegistration>;
  capture(
    request: CustomerWhatsAppWithdrawalEvidenceCaptureRequest,
  ): Promise<string>;
  async capture(
    request:
      | CustomerRegistrationEvidenceCaptureRequest
      | CustomerWhatsAppWithdrawalEvidenceCaptureRequest,
  ): Promise<InitialNotificationRegistration | string> {
    if ('intent' in request) return this.captureRegistrationEvidence(request);
    return this.captureWhatsAppWithdrawalEvidence(request);
  }

  async capturePreferenceEvidence(
    request: CustomerNotificationPreferenceCaptureRequest,
  ): Promise<{
    preferenceEvidenceReference: string;
    whatsappConsentEvidenceReference?: string;
  }> {
    const actor = assertStaffNotificationActor(request.authContext);
    this.requireReady(actor.tenantId);
    if (
      request.requiresWhatsAppConsentCapture !==
      (request.choice === 'WHATSAPP')
    ) {
      throw new BadRequestException(
        'Notification capture intent is inconsistent',
      );
    }
    if (
      request.expectedCurrentPreferenceEventId !== null &&
      !UUID_PATTERN.test(request.expectedCurrentPreferenceEventId)
    ) {
      throw new BadRequestException('Current preference pointer is invalid');
    }
    if (request.choice === 'WHATSAPP') {
      return this.rejectUnsupportedSyntheticConsentAction();
    }

    const recipientPhoneE164 = await this.getCustomerPhone(
      actor.tenantId,
      request.customerId,
    );
    const preferenceEvidenceReference = this.issue(
      actor.tenantId,
      request.customerId,
      recipientPhoneE164,
      this.preferenceAction(request.choice),
    );

    return { preferenceEvidenceReference };
  }

  captureWhatsAppReenrollmentEvidence(
    request: CustomerWhatsAppReenrollmentCaptureRequest,
  ): Promise<{
    preferenceEvidenceReference: string;
    consentEvidenceReference: string;
  }> {
    const actor = assertStaffNotificationActor(request.authContext);
    this.requireReady(actor.tenantId);
    if (!UUID_PATTERN.test(request.expectedCurrentConsentEventId)) {
      throw new BadRequestException('Current consent pointer is invalid');
    }
    return this.rejectUnsupportedSyntheticConsentAction();
  }

  private captureRegistrationEvidence(
    request: CustomerRegistrationEvidenceCaptureRequest,
  ): Promise<InitialNotificationRegistration> {
    const actor = assertStaffNotificationActor(request.authContext);
    this.requireTenant(actor.tenantId, request.tenantId);
    this.requireReady(actor.tenantId);
    if ((request.intent.smsFallbackNotificationTypes ?? []).length > 0) {
      throw new BadRequestException(
        'Synthetic Preview evidence cannot authorize SMS fallback',
      );
    }
    if (
      request.intent.choice === 'WHATSAPP' &&
      request.intent.whatsappConsent !== true
    ) {
      throw new BadRequestException(
        'Synthetic WhatsApp selection requires explicit test intent',
      );
    }
    const recipientPhoneE164 = this.requireE164(request.recipientPhoneE164);
    const choice = this.normalizeChoice(request.intent.choice);
    if (choice === 'WHATSAPP') {
      return this.rejectUnsupportedSyntheticConsentAction();
    }
    const preferenceEvidenceReference = this.issue(
      actor.tenantId,
      request.customerId,
      recipientPhoneE164,
      this.preferenceAction(choice),
    );
    return Promise.resolve({
      choice: request.intent.choice,
      preferenceEvidenceReference,
    });
  }

  private captureWhatsAppWithdrawalEvidence(
    request: CustomerWhatsAppWithdrawalEvidenceCaptureRequest,
  ): Promise<string> {
    const actor = assertStaffNotificationActor(request.authContext);
    this.requireReady(actor.tenantId);
    if (!UUID_PATTERN.test(request.expectedCurrentEventId)) {
      throw new BadRequestException('Current consent pointer is invalid');
    }
    return this.rejectUnsupportedSyntheticConsentAction();
  }

  private issue(
    tenantId: string,
    customerId: string,
    recipientPhoneE164: string,
    evidence: Pick<SyntheticPreviewEvidenceClaims, 'action' | 'decision'>,
    notificationType?: string,
  ): string {
    if (!UUID_PATTERN.test(customerId)) {
      throw new BadRequestException('Customer reference is invalid');
    }
    return this.evidence.issue({
      ...evidence,
      tenantId,
      customerId,
      purpose: PURPOSE,
      recipientPhoneE164,
      ...(notificationType ? { notificationType } : {}),
    });
  }

  private preferenceAction(choice: CustomerNotificationChoice) {
    if (choice === 'SMS') {
      return { action: 'SELECT_SMS', decision: 'AFFIRM' } as const;
    }
    if (choice === 'EMAIL') {
      return { action: 'SELECT_EMAIL', decision: 'AFFIRM' } as const;
    }
    if (choice === 'WHATSAPP') {
      return { action: 'SELECT_WHATSAPP', decision: 'AFFIRM' } as const;
    }
    return { action: 'DECLINE_NOTIFICATIONS', decision: 'REFUSE' } as const;
  }

  private normalizeChoice(
    choice:
      | CustomerRegistrationNotificationIntent['choice']
      | CustomerNotificationChoice,
  ): CustomerNotificationChoice {
    return choice === 'NOT_SELECTED' ? 'NOT_SELECTED' : choice;
  }

  private requireTenant(
    actorTenantId: string,
    requestedTenantId: string,
  ): void {
    if (actorTenantId !== requestedTenantId) {
      throw new ServiceUnavailableException(
        'Synthetic Preview evidence capture is unavailable',
      );
    }
  }

  private requireReady(tenantId: string): void {
    if (!this.isReady(tenantId)) {
      throw new ServiceUnavailableException(
        'Synthetic Preview evidence capture is unavailable',
      );
    }
  }

  private rejectUnsupportedSyntheticConsentAction(): Promise<never> {
    return Promise.reject(
      new ServiceUnavailableException(
        'Synthetic Preview evidence capture is unavailable',
      ),
    );
  }

  private requireE164(value: string): string {
    if (!E164_PATTERN.test(value)) {
      throw new BadRequestException('Recipient binding is invalid');
    }
    return value;
  }

  private async getCustomerPhone(
    tenantId: string,
    customerId: string,
  ): Promise<string> {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, tenantId },
      select: { phoneE164: true },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    return this.requireE164(customer.phoneE164);
  }
}
