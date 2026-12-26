import {
  VercelPreviewWhatsAppSecretResolver,
  WHATSAPP_SECRET_REFERENCE_ALLOWLIST_ENV,
  type WhatsAppSecretResolutionRequest,
  type WhatsAppSecretPurpose,
} from './whatsapp-preview-secret-resolver';

const tenantId = 'tenant-1';
const integrationId = 'integration-1';

const bindings = [
  {
    reference: 'secret://shopcity/tenant-1/integration-1/access-token/v1',
    tenantId,
    integrationId,
    purpose: 'ACCESS_TOKEN',
    envName: 'WHATSAPP_SECRET_00000000000000000000000000000001',
  },
  {
    reference: 'secret://shopcity/tenant-1/integration-1/app-secret/v1',
    tenantId,
    integrationId,
    purpose: 'APP_SECRET',
    envName: 'WHATSAPP_SECRET_00000000000000000000000000000002',
  },
  {
    reference: 'secret://shopcity/tenant-1/integration-1/verify-token/v1',
    tenantId,
    integrationId,
    purpose: 'VERIFICATION_TOKEN',
    envName: 'WHATSAPP_SECRET_00000000000000000000000000000003',
  },
] as const;

const validEnvironment = (): Record<string, string | undefined> => ({
  VERCEL_ENV: 'preview',
  SHOPCITY_DEPLOYMENT_ENV: 'preview',
  [WHATSAPP_SECRET_REFERENCE_ALLOWLIST_ENV]: JSON.stringify(bindings),
  [bindings[0].envName]: 'synthetic-access-token-value-never-real',
  [bindings[1].envName]: 'synthetic-app-secret-value-never-real',
  [bindings[2].envName]: 'synthetic-verification-value-never-real',
});

function request(
  bindingIndex: number,
  overrides: Partial<WhatsAppSecretResolutionRequest> = {},
): WhatsAppSecretResolutionRequest {
  const binding = bindings[bindingIndex];
  return {
    reference: binding.reference,
    tenantId: binding.tenantId,
    integrationId: binding.integrationId,
    purpose: binding.purpose as WhatsAppSecretPurpose,
    ...overrides,
  };
}

describe('VercelPreviewWhatsAppSecretResolver', () => {
  it('resolves distinct secret purposes only for the exact tenant and integration', async () => {
    const resolver = new VercelPreviewWhatsAppSecretResolver(
      validEnvironment(),
    );

    await expect(resolver.resolveSecret(request(0))).resolves.toBe(
      'synthetic-access-token-value-never-real',
    );
    await expect(resolver.resolveSecret(request(1))).resolves.toBe(
      'synthetic-app-secret-value-never-real',
    );
    await expect(resolver.resolveSecret(request(2))).resolves.toBe(
      'synthetic-verification-value-never-real',
    );
  });

  it.each([
    ['wrong tenant', { tenantId: 'tenant-2' }],
    ['wrong integration', { integrationId: 'integration-2' }],
    ['wrong purpose', { purpose: 'APP_SECRET' as const }],
    ['unknown reference', { reference: 'secret://not-allowlisted' }],
  ])('fails closed for %s', async (_label, overrides) => {
    const resolver = new VercelPreviewWhatsAppSecretResolver(
      validEnvironment(),
    );

    await expect(
      resolver.resolveSecret(request(0, overrides)),
    ).resolves.toBeNull();
  });

  it.each([
    ['production Vercel environment', { VERCEL_ENV: 'production' }],
    [
      'non-Preview application environment',
      { SHOPCITY_DEPLOYMENT_ENV: 'local' },
    ],
    ['missing Vercel environment', { VERCEL_ENV: undefined }],
    ['missing application environment', { SHOPCITY_DEPLOYMENT_ENV: undefined }],
  ])('fails closed outside Preview with %s', async (_label, override) => {
    const resolver = new VercelPreviewWhatsAppSecretResolver({
      ...validEnvironment(),
      ...override,
    });

    await expect(resolver.resolveSecret(request(0))).resolves.toBeNull();
  });

  it.each([
    ['missing allowlist', undefined],
    ['malformed JSON', '{not-json'],
    ['non-array allowlist', JSON.stringify({ reference: 'x' })],
    ['empty allowlist', '[]'],
    ['oversized allowlist', ' '.repeat(64 * 1024 + 1)],
  ])('fails closed for %s without logging', async (_label, raw) => {
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const consoleWarn = jest
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    const consoleLog = jest
      .spyOn(console, 'log')
      .mockImplementation(() => undefined);
    try {
      const environment = validEnvironment();
      environment[WHATSAPP_SECRET_REFERENCE_ALLOWLIST_ENV] = raw;
      const resolver = new VercelPreviewWhatsAppSecretResolver(environment);

      await expect(resolver.resolveSecret(request(0))).resolves.toBeNull();
      expect(consoleError).not.toHaveBeenCalled();
      expect(consoleWarn).not.toHaveBeenCalled();
      expect(consoleLog).not.toHaveBeenCalled();
    } finally {
      consoleError.mockRestore();
      consoleWarn.mockRestore();
      consoleLog.mockRestore();
    }
  });

  it.each([
    [
      'duplicate reference',
      [bindings[0], { ...bindings[0], envName: bindings[1].envName }],
    ],
    [
      'duplicate environment name',
      [bindings[0], { ...bindings[1], envName: bindings[0].envName }],
    ],
    [
      'duplicate tenant/integration/purpose',
      [
        bindings[0],
        {
          ...bindings[0],
          reference: 'secret://alternate/access-token/v1',
          envName: 'WHATSAPP_SECRET_00000000000000000000000000000004',
        },
      ],
    ],
    ['invalid environment name', [{ ...bindings[0], envName: 'DATABASE_URL' }]],
    [
      'unknown allowlist property',
      [{ ...bindings[0], secret: 'must-not-be-accepted' }],
    ],
  ])('rejects %s in the allowlist', async (_label, invalidBindings) => {
    const environment = validEnvironment();
    environment[WHATSAPP_SECRET_REFERENCE_ALLOWLIST_ENV] =
      JSON.stringify(invalidBindings);
    const resolver = new VercelPreviewWhatsAppSecretResolver(environment);

    await expect(resolver.resolveSecret(request(0))).resolves.toBeNull();
  });

  it.each([
    ['missing value', undefined],
    ['empty value', ''],
    ['too-short value', 'short'],
    ['whitespace-containing value', 'synthetic value with whitespace'],
    ['oversized value', 'x'.repeat(4_097)],
  ])('fails closed when the bound secret is %s', async (_label, value) => {
    const environment = validEnvironment();
    environment[bindings[0].envName] = value;
    const resolver = new VercelPreviewWhatsAppSecretResolver(environment);

    await expect(resolver.resolveSecret(request(0))).resolves.toBeNull();
  });

  it('returns no secret rather than throwing when environment access fails', async () => {
    const environment = new Proxy(validEnvironment(), {
      get(target, property) {
        if (property === bindings[0].envName) throw new Error('redacted');
        return Reflect.get(target, property);
      },
    });
    const resolver = new VercelPreviewWhatsAppSecretResolver(environment);

    await expect(resolver.resolveSecret(request(0))).resolves.toBeNull();
  });
});
