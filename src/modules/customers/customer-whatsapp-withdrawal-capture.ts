import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { AuthContext } from '../../common/auth/session.types';

export const CUSTOMER_WHATSAPP_WITHDRAWAL_EVIDENCE_CAPTURE =
  'CUSTOMER_WHATSAPP_WITHDRAWAL_EVIDENCE_CAPTURE';

export interface CustomerWhatsAppWithdrawalEvidenceCaptureRequest {
  authContext: AuthContext;
  customerId: string;
  expectedCurrentEventId: string;
}

/**
 * Server-owned boundary for capturing evidence that the customer requested
 * WhatsApp withdrawal. The client never supplies the evidence reference.
 * Real-customer capture remains unavailable until an approved evidence
 * process is implemented. The only runtime exception is a separately gated
 * synthetic Preview adapter for one exact test tenant. An implementation may
 * report ready only when its reference can be verified by the P4-A verifier.
 */
export interface CustomerWhatsAppWithdrawalEvidenceCapture {
  isReady(tenantId?: string): boolean;
  capture(
    request: CustomerWhatsAppWithdrawalEvidenceCaptureRequest,
  ): Promise<string>;
}

@Injectable()
export class RejectUnconfiguredCustomerWhatsAppWithdrawalEvidenceCapture implements CustomerWhatsAppWithdrawalEvidenceCapture {
  isReady(): boolean {
    return false;
  }

  capture(): Promise<string> {
    return Promise.reject(
      new ServiceUnavailableException(
        'WhatsApp withdrawal evidence capture is unavailable',
      ),
    );
  }
}
