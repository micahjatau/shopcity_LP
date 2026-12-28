import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { AuthContext } from '../../common/auth/session.types';
import type {
  CustomerNotificationChoice,
  WhatsAppAuthorizationEvidenceReferences,
} from '../../common/notifications/customer-notification-preference.service';

export const CUSTOMER_NOTIFICATION_PREFERENCE_CAPTURE =
  'CUSTOMER_NOTIFICATION_PREFERENCE_CAPTURE';

export interface CustomerNotificationPreferenceCaptureRequest {
  authContext: AuthContext;
  customerId: string;
  choice: CustomerNotificationChoice;
  /** Intent only; the verifier must establish customer-attributable evidence. */
  requiresWhatsAppConsentCapture: boolean;
  expectedCurrentPreferenceEventId: string | null;
}

export interface CapturedNotificationPreferenceEvidence {
  preferenceEvidenceReference: string;
  whatsappConsentEvidenceReference?: string;
}

export interface CustomerWhatsAppReenrollmentCaptureRequest {
  authContext: AuthContext;
  customerId: string;
  expectedCurrentConsentEventId: string;
}

/**
 * Server-owned P4-D evidence boundary. Callers supply only selection intent and
 * current pointers; they cannot supply evidence references or trust claims.
 * Real-customer capture stays reject-by-default until the evidence process is approved. A separately gated synthetic Preview adapter is permitted only for one exact disposable test tenant.
 */
export interface CustomerNotificationPreferenceEvidenceCapture {
  isReady(tenantId?: string): boolean;
  isWhatsAppReenrollmentReady?(tenantId?: string): boolean;
  capturePreferenceEvidence(
    request: CustomerNotificationPreferenceCaptureRequest,
  ): Promise<CapturedNotificationPreferenceEvidence>;
  captureWhatsAppReenrollmentEvidence(
    request: CustomerWhatsAppReenrollmentCaptureRequest,
  ): Promise<WhatsAppAuthorizationEvidenceReferences>;
}

@Injectable()
export class RejectUnconfiguredCustomerNotificationPreferenceEvidenceCapture implements CustomerNotificationPreferenceEvidenceCapture {
  isReady(): boolean {
    return false;
  }

  isWhatsAppReenrollmentReady(): boolean {
    return false;
  }

  capturePreferenceEvidence(): Promise<CapturedNotificationPreferenceEvidence> {
    return Promise.reject(
      new ServiceUnavailableException(
        'Customer preference evidence capture is unavailable',
      ),
    );
  }

  captureWhatsAppReenrollmentEvidence(): Promise<WhatsAppAuthorizationEvidenceReferences> {
    return Promise.reject(
      new ServiceUnavailableException(
        'WhatsApp re-enrollment evidence capture is unavailable',
      ),
    );
  }
}
