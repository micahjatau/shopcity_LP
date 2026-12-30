import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  CURRENT_NOTIFICATION_NOTICE_VERSION,
  type CustomerAuthorizationEvidenceRequest,
  type CustomerAuthorizationEvidenceVerifier,
  type CustomerEvidenceAction,
  type CustomerEvidenceDecision,
  type VerifiedCustomerAuthorizationEvidence,
} from './customer-notification-preference.service';
import { isAllowedSyntheticPreviewTenantId } from './synthetic-preview-tenant-id';

export const PREVIEW_DATABASE_PROJECT_REF = 'nmuedccamqacgszvosvm';
export const SYNTHETIC_PREVIEW_EVIDENCE_TTL_MS = 60_000;
const MAX_FUTURE_SKEW_MS = 5_000;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UUID_V7_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SYNTHETIC_PREVIEW_ALLOWED_ACTIONS = new Set<CustomerEvidenceAction>([
  'SELECT_SMS',
  'SELECT_EMAIL',
  'DECLINE_NOTIFICATIONS',
]);

export interface SyntheticPreviewEvidenceClaims {
  action: CustomerEvidenceAction;
  decision: CustomerEvidenceDecision;
  tenantId: string;
  customerId: string;
  purpose: 'TRANSACTIONAL_NOTIFICATIONS';
  recipientPhoneE164: string;
  notificationType?: string;
}

@Injectable()
export class SyntheticPreviewCustomerEvidenceService implements CustomerAuthorizationEvidenceVerifier {
  constructor(private readonly config: ConfigService) {}

  isSyntheticPreviewEnabledForTenant(tenantId: string): boolean {
    return this.isReady(tenantId);
  }

  isReady(tenantId?: string): boolean {
    try {
      if (
        this.config.get<boolean>(
          'SHOPCITY_PREVIEW_SYNTHETIC_EVIDENCE_ENABLED',
        ) !== true ||
        this.config.get<string>('NODE_ENV') !== 'production' ||
        this.config.get<string>('VERCEL_ENV') !== 'preview' ||
        this.config.get<string>('VERCEL_TARGET_ENV') !== 'preview' ||
        this.config.get<string>('SHOPCITY_DEPLOYMENT_ENV') !== 'preview'
      ) {
        return false;
      }

      const configuredTenantId = this.config
        .get<string>('SHOPCITY_PREVIEW_SYNTHETIC_TENANT_ID')
        ?.trim();
      const commitRef = this.config
        .get<string>('VERCEL_GIT_COMMIT_REF')
        ?.trim();
      const allowedCommitRef = this.config
        .get<string>('SHOPCITY_PREVIEW_SYNTHETIC_ALLOWED_GIT_REF')
        ?.trim();
      const commitSha = this.config
        .get<string>('VERCEL_GIT_COMMIT_SHA')
        ?.trim();
      const allowedCommitSha = this.config
        .get<string>('SHOPCITY_PREVIEW_SYNTHETIC_ALLOWED_GIT_SHA')
        ?.trim();
      const databaseUrl = this.config.get<string>('DATABASE_URL');
      const sessionSecret = this.config.get<string>('SESSION_SECRET');

      return (
        typeof tenantId === 'string' &&
        isAllowedSyntheticPreviewTenantId(tenantId) &&
        configuredTenantId === tenantId &&
        typeof commitRef === 'string' &&
        commitRef.length > 0 &&
        commitRef === allowedCommitRef &&
        typeof commitSha === 'string' &&
        /^[a-f0-9]{40,64}$/i.test(commitSha) &&
        commitSha.toLowerCase() === allowedCommitSha?.toLowerCase() &&
        parseSupabaseDatabaseProjectRef(databaseUrl) ===
          PREVIEW_DATABASE_PROJECT_REF &&
        typeof sessionSecret === 'string' &&
        Buffer.byteLength(sessionSecret, 'utf8') >= 32
      );
    } catch {
      return false;
    }
  }

  issue(claims: SyntheticPreviewEvidenceClaims): string {
    if (!SYNTHETIC_PREVIEW_ALLOWED_ACTIONS.has(claims.action)) {
      throw new ServiceUnavailableException(
        'Synthetic Preview evidence capture is unavailable',
      );
    }
    if (!this.isReady(claims.tenantId)) {
      throw new ServiceUnavailableException(
        'Synthetic Preview evidence capture is unavailable',
      );
    }
    const issuedAt = Date.now();
    return this.createReference('evidence', claims, issuedAt);
  }

  verify(
    request: CustomerAuthorizationEvidenceRequest,
  ): Promise<VerifiedCustomerAuthorizationEvidence | null> {
    try {
      if (
        !SYNTHETIC_PREVIEW_ALLOWED_ACTIONS.has(request.action) ||
        !this.isReady(request.tenantId) ||
        !UUID_V7_PATTERN.test(request.reference)
      ) {
        return Promise.resolve(null);
      }
      const issuedAt = readUuidV7Timestamp(request.reference);
      const now = Date.now();
      if (
        !Number.isSafeInteger(issuedAt) ||
        issuedAt > now + MAX_FUTURE_SKEW_MS ||
        now - issuedAt > SYNTHETIC_PREVIEW_EVIDENCE_TTL_MS
      ) {
        return Promise.resolve(null);
      }

      const claims: SyntheticPreviewEvidenceClaims = {
        action: request.action,
        decision: request.decision,
        tenantId: request.tenantId,
        customerId: request.customerId,
        purpose: request.purpose,
        recipientPhoneE164: request.recipientPhoneE164,
        ...(request.notificationType
          ? { notificationType: request.notificationType }
          : {}),
      };
      const expected = this.createReference('evidence', claims, issuedAt);
      const expectedBytes = uuidBytes(expected);
      const suppliedBytes = uuidBytes(request.reference);
      if (
        !expectedBytes ||
        !suppliedBytes ||
        !timingSafeEqual(expectedBytes, suppliedBytes)
      ) {
        return Promise.resolve(null);
      }
      return Promise.resolve({
        reference: request.reference,
        action: request.action,
        decision: request.decision,
        tenantId: request.tenantId,
        customerId: request.customerId,
        purpose: request.purpose,
        ...(request.notificationType
          ? { notificationType: request.notificationType }
          : {}),
        captureMethod: 'SYSTEM',
        directCustomerEvidence: false,
        evidenceMode: 'SYNTHETIC_PREVIEW',
        noticeVersion: CURRENT_NOTIFICATION_NOTICE_VERSION,
        recipientPhoneE164: request.recipientPhoneE164,
        recipientBindingReference: this.createReference(
          'recipient-binding',
          claims,
          issuedAt,
        ),
        eligibilityStatus: 'ELIGIBLE',
        eligibilityEvidenceReference: this.createReference(
          'eligibility',
          claims,
          issuedAt,
        ),
        eligibilityCheckedAt: new Date(issuedAt),
        eligibilityValidUntil: new Date(
          issuedAt + SYNTHETIC_PREVIEW_EVIDENCE_TTL_MS,
        ),
      });
    } catch {
      return Promise.resolve(null);
    }
  }

  private createReference(
    kind: 'evidence' | 'recipient-binding' | 'eligibility',
    claims: SyntheticPreviewEvidenceClaims,
    issuedAt: number,
  ): string {
    const secret = this.config.get<string>('SESSION_SECRET');
    if (typeof secret !== 'string' || Buffer.byteLength(secret, 'utf8') < 32) {
      throw new ServiceUnavailableException(
        'Synthetic Preview evidence capture is unavailable',
      );
    }
    const key = createHmac('sha256', secret)
      .update('shopcity.synthetic-preview.customer-evidence.v1', 'utf8')
      .digest();
    const serializedClaims = JSON.stringify([
      kind,
      claims.action,
      claims.decision,
      claims.tenantId,
      claims.customerId,
      claims.purpose,
      claims.notificationType ?? '',
      claims.recipientPhoneE164,
      CURRENT_NOTIFICATION_NOTICE_VERSION,
      issuedAt,
    ]);
    const digest = createHmac('sha256', key)
      .update(serializedClaims, 'utf8')
      .digest();
    return encodeUuidV7(issuedAt, digest);
  }
}

export function parseSupabaseDatabaseProjectRef(
  databaseUrl: string | undefined,
): string | null {
  if (!databaseUrl) return null;
  try {
    const parsed = new URL(databaseUrl);
    const refs = new Set<string>();
    const username = decodeURIComponent(parsed.username);
    const userMatch = /^postgres\.([a-z0-9]{20})$/i.exec(username);
    const hostMatch = /^(?:db|pooler)\.([a-z0-9]{20})\.supabase\.co$/i.exec(
      parsed.hostname,
    );
    if (userMatch?.[1]) refs.add(userMatch[1].toLowerCase());
    if (hostMatch?.[1]) refs.add(hostMatch[1].toLowerCase());
    return refs.size === 1 ? [...refs][0] : null;
  } catch {
    return null;
  }
}

function encodeUuidV7(issuedAt: number, digest: Buffer): string {
  if (!Number.isSafeInteger(issuedAt) || issuedAt < 0 || issuedAt >= 2 ** 48) {
    throw new ServiceUnavailableException(
      'Synthetic Preview evidence capture is unavailable',
    );
  }
  const bytes = Buffer.alloc(16);
  let timestamp = BigInt(issuedAt);
  for (let index = 5; index >= 0; index -= 1) {
    bytes[index] = Number(timestamp & 0xffn);
    timestamp >>= 8n;
  }
  bytes[6] = 0x70 | (digest[0] & 0x0f);
  bytes[7] = digest[1];
  bytes[8] = 0x80 | (digest[2] & 0x3f);
  digest.copy(bytes, 9, 3, 10);
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function readUuidV7Timestamp(reference: string): number {
  const bytes = uuidBytes(reference);
  if (!bytes) return Number.NaN;
  let timestamp = 0n;
  for (let index = 0; index < 6; index += 1) {
    timestamp = (timestamp << 8n) | BigInt(bytes[index]);
  }
  const asNumber = Number(timestamp);
  return Number.isSafeInteger(asNumber) ? asNumber : Number.NaN;
}

function uuidBytes(reference: string): Buffer | null {
  if (!UUID_PATTERN.test(reference)) return null;
  const bytes = Buffer.from(reference.replaceAll('-', ''), 'hex');
  return bytes.length === 16 ? bytes : null;
}
