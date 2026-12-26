import type { NotificationSubmissionOutcome } from '../common/notifications/notification-submission.service';
import {
  getWhatsAppTemplateContentHash,
  getWhatsAppTemplateContract,
} from './whatsapp.templates';
import type { WhatsAppTenantConfigurationResolver } from './whatsapp.configuration';
import {
  normalizeWhatsAppRecipient,
  WhatsAppCloudApiProvider,
  WHATSAPP_GRAPH_API_VERSION,
  type WhatsAppAccessTokenResolver,
  type WhatsAppProviderDependencies,
  type WhatsAppProviderInput,
} from './whatsapp.provider';
import {
  createWhatsAppProvider,
  isWhatsAppPreviewDeployment,
} from './whatsapp.provider.factory';

const tenantId = '10000000-0000-4000-8000-000000000001';
const integrationId = '20000000-0000-4000-8000-000000000002';
const statusVerifiedAt = new Date('2026-12-21T12:49:00.000Z');
const now = new Date('2026-12-21T12:50:00.000Z');
const templateInput: WhatsAppProviderInput = {
  tenantId,
  integrationId,
  to: '+1 (202) 555-0101',
  template: {
    notificationType: 'earn-confirmed',
    variables: { receiptId: 'RCPT-TEST-01', creditKobo: '15000' },
  },
};

function configuration(overrides: Record<string, unknown> = {}) {
  const contract = getWhatsAppTemplateContract('earn-confirmed');
  return {
    integration: {
      id: integrationId,
      tenantId,
      wabaId: '100000000000001',
      phoneNumberId: '100000000000002',
      enabled: true,
      accessTokenSecretReference: 'test-secret-ref/whatsapp/access-token',
    },
    dispatchControlEnabled: true,
    templateBindings: [
      {
        id: '30000000-0000-4000-8000-000000000003',
        tenantId,
        integrationId,
        notificationType: 'earn-confirmed',
        templateId: '100000000000003',
        templateName: 'shopcity_earn_confirmed_v1',
        language: 'en_US',
        category: 'UTILITY',
        version: contract.version,
        status: 'APPROVED' as const,
        enabled: true,
        approvedAt: new Date('2026-12-01T00:00:00.000Z'),
        statusVerifiedAt,
        parameterFormat: contract.parameterFormat,
        expectedParameters: [...contract.expectedParameters],
        approvedContentHash: getWhatsAppTemplateContentHash('earn-confirmed'),
      },
    ],
    ...overrides,
  };
}

function response(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeFetcher(result: Response | Error) {
  return jest.fn(() =>
    result instanceof Error ? Promise.reject(result) : Promise.resolve(result),
  ) as unknown as typeof globalThis.fetch;
}

function makeDependencies(options?: {
  configuration?: ReturnType<typeof configuration> | null;
  fetcher?: typeof globalThis.fetch;
  accessToken?: string | null;
}) {
  const resolvedConfiguration =
    options && Object.prototype.hasOwnProperty.call(options, 'configuration')
      ? options.configuration
      : configuration();
  const resolveTenantConfiguration = jest
    .fn()
    .mockResolvedValue(resolvedConfiguration);
  const resolveAccessToken = jest
    .fn()
    .mockResolvedValue(
      options && Object.prototype.hasOwnProperty.call(options, 'accessToken')
        ? options.accessToken
        : 'test-token-not-a-real-secret',
    );
  const tenantConfigurationResolver = {
    resolve: resolveTenantConfiguration,
  } as unknown as WhatsAppTenantConfigurationResolver;
  const accessTokenResolver = {
    resolveAccessToken,
  } as unknown as WhatsAppAccessTokenResolver;
  const dependencies: WhatsAppProviderDependencies = {
    tenantConfigurationResolver,
    accessTokenResolver,
    fetcher:
      options?.fetcher ??
      makeFetcher(response(200, { messages: [{ id: 'wamid.HBgLMOCKTEST' }] })),
    now: () => now,
  };
  return {
    dependencies,
    tenantConfigurationResolver,
    accessTokenResolver,
    resolveTenantConfiguration,
    resolveAccessToken,
  };
}

function enabledRuntime(overrides: Record<string, unknown> = {}) {
  return {
    enabled: true,
    previewDeployment: false,
    timeoutMs: 5000,
    templateStatusMaxAgeMs: 60000,
    ...overrides,
  };
}

function submissionOutcome(
  outcome: Awaited<
    ReturnType<ReturnType<typeof createWhatsAppProvider>['sendTemplate']>
  >,
): NotificationSubmissionOutcome {
  return outcome;
}

describe('WhatsApp Cloud API provider', () => {
  it('does not construct or call the network provider while the global gate is off', async () => {
    const fetcher = makeFetcher(
      response(200, { messages: [{ id: 'wamid.HBgLMOCKTEST' }] }),
    );
    const { dependencies, resolveTenantConfiguration, resolveAccessToken } =
      makeDependencies({ fetcher });
    const provider = createWhatsAppProvider(
      { enabled: false, previewDeployment: false, timeoutMs: 10000 },
      dependencies,
    );

    const outcome = await provider.sendTemplate(templateInput);
    expect(outcome).toMatchObject({
      kind: 'confirmed-non-submission',
      proof: 'LOCAL_PRE_SEND',
      safeFailureCategory: 'whatsapp.disabled',
    });
    expect(
      outcome.kind === 'confirmed-non-submission' && outcome.proofReference,
    ).toMatch(/^[0-9a-f-]{36}$/i);
    expect(resolveTenantConfiguration).not.toHaveBeenCalled();
    expect(resolveAccessToken).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('recognizes either exact Preview deployment marker as a dispatch denial', () => {
    expect(isWhatsAppPreviewDeployment('preview', 'production')).toBe(true);
    expect(isWhatsAppPreviewDeployment('production', 'preview')).toBe(true);
    expect(isWhatsAppPreviewDeployment('production', 'production')).toBe(false);
    expect(isWhatsAppPreviewDeployment(undefined, undefined)).toBe(false);
  });

  it('denies Preview outbound dispatch before tenant or credential resolution even when enabled', async () => {
    const fetcher = makeFetcher(
      response(200, { messages: [{ id: 'wamid.HBgLMOCKTEST' }] }),
    );
    const { dependencies, resolveTenantConfiguration, resolveAccessToken } =
      makeDependencies({ fetcher });
    const provider = createWhatsAppProvider(
      enabledRuntime({ previewDeployment: true }),
      dependencies,
    );

    const outcome = await provider.sendTemplate(templateInput);
    expect(outcome).toMatchObject({
      kind: 'confirmed-non-submission',
      proof: 'LOCAL_PRE_SEND',
      safeFailureCategory: 'whatsapp.preview_dispatch_disabled',
    });
    expect(resolveTenantConfiguration).not.toHaveBeenCalled();
    expect(resolveAccessToken).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('keeps the Cloud API provider Preview guard when constructed directly', async () => {
    const fetcher = makeFetcher(
      response(200, { messages: [{ id: 'wamid.HBgLMOCKTEST' }] }),
    );
    const { dependencies, resolveTenantConfiguration, resolveAccessToken } =
      makeDependencies({ fetcher });
    const provider = new WhatsAppCloudApiProvider(
      enabledRuntime({ previewDeployment: true }),
      dependencies,
    );

    const outcome = await provider.sendTemplate(templateInput);
    expect(outcome).toMatchObject({
      kind: 'confirmed-non-submission',
      proof: 'LOCAL_PRE_SEND',
      safeFailureCategory: 'whatsapp.preview_dispatch_disabled',
    });
    expect(resolveTenantConfiguration).not.toHaveBeenCalled();
    expect(resolveAccessToken).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('fails closed on malformed enabled runtime configuration before tenant lookup or HTTP', async () => {
    const fetcher = makeFetcher(
      response(200, { messages: [{ id: 'wamid.HBgLMOCKTEST' }] }),
    );
    const { dependencies, resolveTenantConfiguration, resolveAccessToken } =
      makeDependencies({ fetcher });
    const provider = createWhatsAppProvider(
      enabledRuntime({ timeoutMs: 999, templateStatusMaxAgeMs: undefined }),
      dependencies,
    );

    const outcome = await provider.sendTemplate(templateInput);
    expect(outcome).toMatchObject({
      kind: 'confirmed-non-submission',
      safeFailureCategory: 'whatsapp.provider_configuration_invalid',
    });
    expect(resolveTenantConfiguration).not.toHaveBeenCalled();
    expect(resolveAccessToken).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('normalizes permitted separators but requires an E.164 country code', () => {
    expect(normalizeWhatsAppRecipient(' +1 (202) 555-0101 ')).toBe(
      '+12025550101',
    );
    for (const invalid of [
      '2025550101',
      '+1 202 555 0101 ext 2',
      '+012345678',
    ]) {
      expect(() => normalizeWhatsAppRecipient(invalid)).toThrow();
    }
  });

  it('sends one pinned template request and reports only the accepted wamid', async () => {
    const fetcher = makeFetcher(
      response(200, {
        contacts: [{ input: '+12025550101', wa_id: '12025550101' }],
        messages: [
          {
            id: 'wamid.HBgLMOCKTEST',
            message_status: 'held_for_quality_assessment',
          },
        ],
      }),
    );
    const { dependencies, resolveTenantConfiguration, resolveAccessToken } =
      makeDependencies({ fetcher });
    const provider = createWhatsAppProvider(enabledRuntime(), dependencies);

    const outcome = await provider.sendTemplate(templateInput);
    expect(outcome).toEqual({
      kind: 'provider-accepted',
      providerMessageId: 'wamid.HBgLMOCKTEST',
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(resolveTenantConfiguration).toHaveBeenCalledWith({
      tenantId,
      integrationId,
      notificationType: 'earn-confirmed',
    });
    expect(resolveAccessToken).toHaveBeenCalledWith({
      secretReference: 'test-secret-ref/whatsapp/access-token',
      tenantId,
      integrationId,
    });

    const [url, init] = (fetcher as jest.Mock).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(url).toBe(
      `https://graph.facebook.com/${WHATSAPP_GRAPH_API_VERSION}/100000000000002/messages`,
    );
    expect(init.method).toBe('POST');
    expect(init.redirect).toBe('error');
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer test-token-not-a-real-secret',
      'Content-Type': 'application/json',
    });
    if (typeof init.body !== 'string') {
      throw new Error('Expected serialized JSON request body');
    }
    const payload: unknown = JSON.parse(init.body);
    expect(payload).toMatchObject({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '+12025550101',
      type: 'template',
      template: {
        name: 'shopcity_earn_confirmed_v1',
        language: { code: 'en_US' },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: 'RCPT-TEST-01' },
              { type: 'text', text: 'NGN 150.00' },
            ],
          },
        ],
      },
    });
    expect(JSON.stringify(outcome)).not.toContain('12025550101');
    expect(JSON.stringify(outcome)).not.toContain('test-token');
  });

  it('keeps tenant integration, dispatch, template status, freshness and contract checks before HTTP', async () => {
    const cases: Array<{
      name: string;
      config: ReturnType<typeof configuration> | null;
      category: string;
    }> = [
      {
        name: 'missing tenant mapping',
        config: null,
        category: 'whatsapp.tenant_configuration_missing',
      },
      {
        name: 'integration disabled',
        config: configuration({
          integration: { ...configuration().integration, enabled: false },
        }),
        category: 'whatsapp.integration_disabled',
      },
      {
        name: 'tenant dispatch control disabled',
        config: configuration({ dispatchControlEnabled: false }),
        category: 'whatsapp.dispatch_control_disabled',
      },
      {
        name: 'unapproved template',
        config: configuration({
          templateBindings: [
            { ...configuration().templateBindings[0], status: 'UNKNOWN' },
          ],
        }),
        category: 'whatsapp.template_not_approved',
      },
      {
        name: 'stale approval status',
        config: configuration({
          templateBindings: [
            {
              ...configuration().templateBindings[0],
              statusVerifiedAt: new Date('2026-12-21T12:00:00.000Z'),
            },
          ],
        }),
        category: 'whatsapp.template_status_stale',
      },
      {
        name: 'parameter mismatch',
        config: configuration({
          templateBindings: [
            {
              ...configuration().templateBindings[0],
              expectedParameters: ['wrongParameter'],
            },
          ],
        }),
        category: 'whatsapp.template_parameters_mismatch',
      },
      {
        name: 'content hash mismatch',
        config: configuration({
          templateBindings: [
            {
              ...configuration().templateBindings[0],
              approvedContentHash: 'a'.repeat(64),
            },
          ],
        }),
        category: 'whatsapp.template_content_mismatch',
      },
    ];

    for (const testCase of cases) {
      const fetcher = makeFetcher(
        response(200, { messages: [{ id: 'wamid.HBgLMOCKTEST' }] }),
      );
      const { dependencies } = makeDependencies({
        configuration: testCase.config,
        fetcher,
      });
      const outcome = await createWhatsAppProvider(
        enabledRuntime(),
        dependencies,
      ).sendTemplate(templateInput);
      expect(outcome).toMatchObject({
        kind: 'confirmed-non-submission',
        safeFailureCategory: testCase.category,
      });
      expect(fetcher).not.toHaveBeenCalled();
    }
  });

  it('fails closed when the tenant-scoped Preview resolver returns no token', async () => {
    const fetcher = makeFetcher(
      response(200, { messages: [{ id: 'wamid.HBgLMOCKTEST' }] }),
    );
    const { dependencies, resolveAccessToken } = makeDependencies({
      accessToken: null,
      fetcher,
    });

    const outcome = await createWhatsAppProvider(
      enabledRuntime(),
      dependencies,
    ).sendTemplate(templateInput);

    expect(outcome).toMatchObject({
      kind: 'confirmed-non-submission',
      safeFailureCategory: 'whatsapp.credential_unavailable',
    });
    expect(resolveAccessToken).toHaveBeenCalledWith({
      secretReference: 'test-secret-ref/whatsapp/access-token',
      tenantId,
      integrationId,
    });
    expect(fetcher).not.toHaveBeenCalled();
    expect(JSON.stringify(outcome)).not.toContain(
      'test-token-not-a-real-secret',
    );
  });

  it('classifies explicit Graph API rejections without returning raw provider details', async () => {
    const rejectionCases = [
      { status: 400, code: 190, category: 'whatsapp.authentication_rejected' },
      { status: 403, code: 10, category: 'whatsapp.permission_rejected' },
      { status: 429, code: 4, category: 'whatsapp.rate_limited' },
      { status: 400, code: 100, category: 'whatsapp.provider_rejected' },
    ] as const;

    for (const testCase of rejectionCases) {
      const fetcher = makeFetcher(
        response(testCase.status, {
          error: {
            code: testCase.code,
            message: 'SECRET_AND_RECIPIENT_MUST_NOT_ESCAPE',
            fbtrace_id: 'synthetic-trace-id',
          },
        }),
      );
      const { dependencies } = makeDependencies({ fetcher });
      const outcome = await createWhatsAppProvider(
        enabledRuntime(),
        dependencies,
      ).sendTemplate(templateInput);
      expect(outcome).toMatchObject({
        kind: 'confirmed-non-submission',
        proof: 'DOCUMENTED_PROVIDER_REJECTION',
        safeFailureCategory: testCase.category,
      });
      expect(JSON.stringify(outcome)).not.toContain(
        'SECRET_AND_RECIPIENT_MUST_NOT_ESCAPE',
      );
      expect(JSON.stringify(outcome)).not.toContain('synthetic-trace-id');
      expect(fetcher).toHaveBeenCalledTimes(1);
    }
  });

  it('keeps 5xx, network and malformed acceptance outcomes ambiguous and never retries', async () => {
    const cases = [
      {
        fetcher: makeFetcher(response(500, { error: { code: 2 } })),
        category: 'whatsapp.server_error_ambiguous',
      },
      {
        fetcher: makeFetcher(
          new Error('synthetic timeout with secret and recipient'),
        ),
        category: 'whatsapp.network_error_ambiguous',
      },
      {
        fetcher: makeFetcher(
          response(200, { messages: [{ id: 'not-a-wamid' }] }),
        ),
        category: 'whatsapp.acceptance_id_missing',
      },
      {
        fetcher: makeFetcher(
          response(400, { error: { message: 'missing code' } }),
        ),
        category: 'whatsapp.provider_error_unclassified',
      },
    ];
    for (const testCase of cases) {
      const { dependencies } = makeDependencies({ fetcher: testCase.fetcher });
      const outcome = await createWhatsAppProvider(
        enabledRuntime(),
        dependencies,
      ).sendTemplate(templateInput);
      expect(outcome).toEqual({
        kind: 'outcome-unknown',
        safeFailureCategory: testCase.category,
      });
      expect(testCase.fetcher).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(outcome)).not.toContain('secret and recipient');
    }
  });

  it('marks an aborted request ambiguous and makes exactly one HTTP attempt', async () => {
    const fetcher = jest.fn(
      (_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('synthetic abort', 'AbortError'));
          });
        }),
    ) as unknown as typeof globalThis.fetch;
    const { dependencies } = makeDependencies({ fetcher });
    const outcome = await createWhatsAppProvider(
      enabledRuntime({ timeoutMs: 1000 }),
      dependencies,
    ).sendTemplate(templateInput);

    expect(outcome).toEqual({
      kind: 'outcome-unknown',
      safeFailureCategory: 'whatsapp.request_timeout_ambiguous',
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('is structurally compatible with P3-B outcome recording without importing persistence at runtime', async () => {
    const fetcher = makeFetcher(
      response(400, { error: { code: 100, message: 'synthetic rejection' } }),
    );
    const { dependencies } = makeDependencies({ fetcher });
    const outcome = await createWhatsAppProvider(
      enabledRuntime(),
      dependencies,
    ).sendTemplate(templateInput);
    const p3bOutcome = submissionOutcome(outcome);
    expect(p3bOutcome.kind).toBe('confirmed-non-submission');
    if (p3bOutcome.kind === 'confirmed-non-submission') {
      expect(p3bOutcome.proofReference).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
    }
  });
});
