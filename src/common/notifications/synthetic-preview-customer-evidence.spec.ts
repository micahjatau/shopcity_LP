import { ConfigService } from '@nestjs/config';
import {
  PREVIEW_DATABASE_PROJECT_REF,
  SyntheticPreviewCustomerEvidenceService,
  SYNTHETIC_PREVIEW_EVIDENCE_TTL_MS,
  parseSupabaseDatabaseProjectRef,
} from './synthetic-preview-customer-evidence';

const tenantId = '00000000-0000-4000-8000-000000000001';
const legacyTenantId = '00000000-0000-0000-0000-000000000001';
const customerId = '00000000-0000-4000-8000-000000000002';
const phone = '+2348012345678';
const commitSha = 'a'.repeat(40);

function previewEnvironment(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    SHOPCITY_PREVIEW_SYNTHETIC_EVIDENCE_ENABLED: true,
    SHOPCITY_PREVIEW_SYNTHETIC_TENANT_ID: tenantId,
    SHOPCITY_PREVIEW_SYNTHETIC_ALLOWED_GIT_REF: 'authorized-preview-branch',
    SHOPCITY_PREVIEW_SYNTHETIC_ALLOWED_GIT_SHA: commitSha,
    NODE_ENV: 'production',
    VERCEL_ENV: 'preview',
    VERCEL_TARGET_ENV: 'preview',
    SHOPCITY_DEPLOYMENT_ENV: 'preview',
    VERCEL_GIT_COMMIT_REF: 'authorized-preview-branch',
    VERCEL_GIT_COMMIT_SHA: commitSha,
    DATABASE_URL: `postgresql://postgres.${PREVIEW_DATABASE_PROJECT_REF}:not-a-real-secret@aws-0-us-east-1.pooler.supabase.com:6543/postgres`,
    SESSION_SECRET: 'synthetic-preview-session-secret-'.repeat(2),
    ...overrides,
  };
}

function serviceFor(environment: Record<string, unknown>) {
  const config = {
    get: (name: string) => environment[name],
  } as unknown as ConfigService;
  return new SyntheticPreviewCustomerEvidenceService(config);
}

describe('SyntheticPreviewCustomerEvidenceService', () => {
  it('only reports ready for the exact attested Preview tenant and database', () => {
    const service = serviceFor(previewEnvironment());

    expect(service.isReady(tenantId)).toBe(true);
    expect(service.isReady('00000000-0000-4000-8000-000000000003')).toBe(false);
    expect(service.isReady()).toBe(false);
  });

  it('allows only the exact legacy Preview tenant under the full attestation', async () => {
    const environment = previewEnvironment({
      SHOPCITY_PREVIEW_SYNTHETIC_TENANT_ID: legacyTenantId,
    });
    const service = serviceFor(environment);

    expect(service.isReady(legacyTenantId)).toBe(true);
    expect(service.isReady(tenantId)).toBe(false);
    expect(service.isReady('00000000-0000-0000-0000-000000000002')).toBe(false);
    expect(
      serviceFor({
        ...environment,
        VERCEL_GIT_COMMIT_REF: 'other-branch',
      }).isReady(legacyTenantId),
    ).toBe(false);
    expect(
      serviceFor({
        ...environment,
        VERCEL_GIT_COMMIT_SHA: 'b'.repeat(40),
      }).isReady(legacyTenantId),
    ).toBe(false);
    expect(
      serviceFor({
        ...environment,
        DATABASE_URL: 'postgresql://postgres:pw@127.0.0.1:5432/postgres',
      }).isReady(legacyTenantId),
    ).toBe(false);

    const claims = {
      action: 'SELECT_SMS' as const,
      decision: 'AFFIRM' as const,
      tenantId: legacyTenantId,
      customerId,
      purpose: 'TRANSACTIONAL_NOTIFICATIONS' as const,
      recipientPhoneE164: phone,
    };
    const reference = service.issue(claims);
    await expect(
      service.verify({ ...claims, reference }),
    ).resolves.toMatchObject({
      evidenceMode: 'SYNTHETIC_PREVIEW',
      directCustomerEvidence: false,
      tenantId: legacyTenantId,
    });
  });

  it.each([
    [
      'explicit enable gate',
      { SHOPCITY_PREVIEW_SYNTHETIC_EVIDENCE_ENABLED: false },
    ],
    ['Node runtime', { NODE_ENV: 'development' }],
    ['Vercel environment', { VERCEL_ENV: 'production' }],
    ['Vercel target', { VERCEL_TARGET_ENV: undefined }],
    ['Vercel target', { VERCEL_TARGET_ENV: 'production' }],
    ['application environment', { SHOPCITY_DEPLOYMENT_ENV: 'local' }],
    ['commit ref', { VERCEL_GIT_COMMIT_REF: 'other-branch' }],
    ['commit SHA', { VERCEL_GIT_COMMIT_SHA: 'b'.repeat(40) }],
    [
      'database project',
      { DATABASE_URL: 'postgresql://postgres:pw@127.0.0.1:5432/postgres' },
    ],
    ['session secret', { SESSION_SECRET: 'short' }],
  ])(
    'fails closed when the %s attestation is missing or mismatched',
    (_label, override) => {
      const service = serviceFor(previewEnvironment(override));
      expect(service.isReady(tenantId)).toBe(false);
    },
  );

  it('issues a short-lived opaque reference bound to exact operation claims', async () => {
    const service = serviceFor(previewEnvironment());
    const claims = {
      action: 'SELECT_SMS' as const,
      decision: 'AFFIRM' as const,
      tenantId,
      customerId,
      purpose: 'TRANSACTIONAL_NOTIFICATIONS' as const,
      recipientPhoneE164: phone,
    };
    const reference = service.issue(claims);

    expect(reference).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    const verified = await service.verify({ ...claims, reference });
    expect(verified).toMatchObject({
      reference,
      action: 'SELECT_SMS',
      decision: 'AFFIRM',
      tenantId,
      customerId,
      purpose: 'TRANSACTIONAL_NOTIFICATIONS',
      captureMethod: 'SYSTEM',
      directCustomerEvidence: false,
      evidenceMode: 'SYNTHETIC_PREVIEW',
      recipientPhoneE164: phone,
      eligibilityStatus: 'ELIGIBLE',
    });
    expect(verified?.eligibilityValidUntil?.getTime()).toBeGreaterThan(
      Date.now(),
    );
  });

  it.each([
    ['SELECT_WHATSAPP', 'SELECT_WHATSAPP' as const],
    ['GRANT_WHATSAPP', 'GRANT_WHATSAPP' as const],
    ['WITHDRAW_WHATSAPP', 'WITHDRAW_WHATSAPP' as const],
    ['REENROLL_WHATSAPP', 'REENROLL_WHATSAPP' as const],
    ['GRANT_SMS_FALLBACK', 'GRANT_SMS_FALLBACK' as const],
    ['WITHDRAW_SMS_FALLBACK', 'WITHDRAW_SMS_FALLBACK' as const],
  ])('never issues synthetic %s evidence', (_label, action) => {
    const service = serviceFor(previewEnvironment());
    expect(() =>
      service.issue({
        action,
        decision: 'AFFIRM',
        tenantId,
        customerId,
        purpose: 'TRANSACTIONAL_NOTIFICATIONS',
        recipientPhoneE164: phone,
        notificationType: 'earn-confirmed',
      }),
    ).toThrow('Synthetic Preview evidence capture is unavailable');
  });

  it.each([
    ['action', { action: 'WITHDRAW_WHATSAPP' as const }],
    ['decision', { decision: 'REFUSE' as const }],
    ['tenant', { tenantId: '00000000-0000-4000-8000-000000000003' }],
    ['customer', { customerId: '00000000-0000-4000-8000-000000000004' }],
    ['recipient', { recipientPhoneE164: '+2348099999999' }],
    ['notification type', { notificationType: 'earn-confirmed' }],
  ])(
    'rejects a reference presented with different %s claims',
    async (_label, override) => {
      const service = serviceFor(previewEnvironment());
      const claims = {
        action: 'SELECT_SMS' as const,
        decision: 'AFFIRM' as const,
        tenantId,
        customerId,
        purpose: 'TRANSACTIONAL_NOTIFICATIONS' as const,
        recipientPhoneE164: phone,
      };
      const reference = service.issue(claims);

      await expect(
        service.verify({ ...claims, ...override, reference }),
      ).resolves.toBeNull();
    },
  );

  it('rejects a reference presented with a different purpose', async () => {
    const service = serviceFor(previewEnvironment());
    const claims = {
      action: 'SELECT_SMS' as const,
      decision: 'AFFIRM' as const,
      tenantId,
      customerId,
      purpose: 'TRANSACTIONAL_NOTIFICATIONS' as const,
      recipientPhoneE164: phone,
    };
    const reference = service.issue(claims);
    const request = {
      ...claims,
      reference,
      purpose: 'MARKETING',
    } as unknown as Parameters<typeof service.verify>[0];

    await expect(service.verify(request)).resolves.toBeNull();
  });

  it('rejects expired evidence', async () => {
    const service = serviceFor(previewEnvironment());
    const claims = {
      action: 'SELECT_SMS' as const,
      decision: 'AFFIRM' as const,
      tenantId,
      customerId,
      purpose: 'TRANSACTIONAL_NOTIFICATIONS' as const,
      recipientPhoneE164: phone,
    };
    const clock = jest.spyOn(Date, 'now');
    try {
      const issuedAt = Date.now();
      clock.mockReturnValue(issuedAt);
      const reference = service.issue(claims);
      clock.mockReturnValue(issuedAt + SYNTHETIC_PREVIEW_EVIDENCE_TTL_MS + 1);
      await expect(
        service.verify({ ...claims, reference }),
      ).resolves.toBeNull();
    } finally {
      clock.mockRestore();
    }
  });

  it('rejects references issued beyond the permitted future clock skew', async () => {
    const service = serviceFor(previewEnvironment());
    const claims = {
      action: 'SELECT_SMS' as const,
      decision: 'AFFIRM' as const,
      tenantId,
      customerId,
      purpose: 'TRANSACTIONAL_NOTIFICATIONS' as const,
      recipientPhoneE164: phone,
    };
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now + 5_001);
    try {
      const reference = service.issue(claims);
      clock.mockReturnValue(now);
      await expect(
        service.verify({ ...claims, reference }),
      ).resolves.toBeNull();
    } finally {
      clock.mockRestore();
    }
  });

  it('extracts only an unambiguous Supabase project reference from the connection URL', () => {
    expect(
      parseSupabaseDatabaseProjectRef(
        `postgresql://postgres.${PREVIEW_DATABASE_PROJECT_REF}:pw@aws-0-us-east-1.pooler.supabase.com:6543/postgres`,
      ),
    ).toBe(PREVIEW_DATABASE_PROJECT_REF);
    expect(
      parseSupabaseDatabaseProjectRef(
        `postgresql://postgres:pw@db.${PREVIEW_DATABASE_PROJECT_REF}.supabase.co:5432/postgres`,
      ),
    ).toBe(PREVIEW_DATABASE_PROJECT_REF);
    expect(
      parseSupabaseDatabaseProjectRef(
        `postgresql://postgres.${PREVIEW_DATABASE_PROJECT_REF}:pw@db.00000000000000000000.supabase.co:5432/postgres`,
      ),
    ).toBeNull();
    expect(
      parseSupabaseDatabaseProjectRef(
        'postgresql://postgres:pw@127.0.0.1:5432/postgres',
      ),
    ).toBeNull();
  });
});
