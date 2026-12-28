import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { AuthContext } from '../../common/auth/session.types';
import type { InitialNotificationRegistration } from '../../common/notifications/customer-notification-preference.service';

export const CUSTOMER_REGISTRATION_NOTIFICATION_CAPTURE =
  'CUSTOMER_REGISTRATION_NOTIFICATION_CAPTURE';

export const CUSTOMER_REGISTRATION_NOTIFICATION_TYPES = [
  'earn-confirmed',
  'redemption-confirmed',
  'transaction-reversed',
  'balance-adjusted',
  'card-replaced',
  'credit-expiry-reminder-v1',
] as const;

export type CustomerRegistrationNotificationIntent = {
  choice: 'SMS' | 'WHATSAPP' | 'EMAIL' | 'NOT_SELECTED';
  /** Client intent only; this boolean is never accepted as evidence. */
  whatsappConsent?: boolean;
  /** Explicit fallback intent, independently evidenced per notification type. */
  smsFallbackNotificationTypes?: string[];
};

export interface CustomerRegistrationEvidenceCaptureRequest {
  authContext: AuthContext;
  tenantId: string;
  customerId: string;
  recipientPhoneE164: string;
  intent: CustomerRegistrationNotificationIntent;
}

/**
 * Server-side adapter boundary for a future approved customer-evidence process.
 * It must return opaque references for P4-A to verify; it is never driven by
 * client-supplied evidence IDs or trust assertions. Because this runs inside
 * the caller's database transaction, implementations must not make provider or
 * other external network calls here. Real-customer capture remains
 * reject-by-default; the only runtime exception is the separately gated
 * synthetic Preview adapter for one exact disposable test tenant.
 */
export interface CustomerRegistrationNotificationEvidenceCapture {
  isReady(tenantId?: string): boolean;
  capture(
    request: CustomerRegistrationEvidenceCaptureRequest,
  ): Promise<InitialNotificationRegistration>;
}

@Injectable()
export class RejectUnconfiguredCustomerRegistrationEvidenceCapture implements CustomerRegistrationNotificationEvidenceCapture {
  isReady(): boolean {
    return false;
  }

  capture(): Promise<InitialNotificationRegistration> {
    return Promise.reject(
      new ServiceUnavailableException(
        'Customer notification evidence capture is unavailable',
      ),
    );
  }
}
