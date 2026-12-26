import { randomUUID } from 'node:crypto';
import type { NotificationType } from '../common/notifications/notification-routing.policy';
import {
  buildWhatsAppBodyParameters,
  getWhatsAppTemplateContentHash,
  getWhatsAppTemplateContract,
  matchesWhatsAppExpectedParameters,
  type WhatsAppTemplateInput,
} from './whatsapp.templates';
import type {
  WhatsAppTenantConfiguration,
  WhatsAppTenantConfigurationResolver,
  WhatsAppTemplateBindingConfiguration,
} from './whatsapp.configuration';

export const WHATSAPP_GRAPH_API_VERSION = 'v27.0' as const;
const GRAPH_API_BASE_URL = 'https://graph.facebook.com';
const SAFE_PROVIDER_MESSAGE_ID = /^wamid\.[A-Za-z0-9._:-]{1,250}$/;
const SAFE_PHONE_INPUT = /^\+[0-9\s()-]+$/;
const E164_PHONE = /^\+[1-9]\d{7,14}$/;
const TEMPLATE_NAME = /^[a-z0-9_]{1,512}$/;
const TEMPLATE_LANGUAGE = /^[a-z]{2}(?:_[A-Z]{2})?$/;
const TEMPLATE_ID = /^[A-Za-z0-9_-]{1,128}$/;
const TEMPLATE_CATEGORIES = new Set(['AUTHENTICATION', 'MARKETING', 'UTILITY']);
const SECRET_REFERENCE = /^[^\s]{1,512}$/;
const ACCESS_TOKEN = /^[\x21-\x7e]{1,4096}$/;

export type WhatsAppProviderInput = Readonly<{
  tenantId: string;
  integrationId: string;
  to: string;
  template: WhatsAppTemplateInput;
  expectedBinding?: Readonly<{
    id: string;
    name: string;
    language: string;
    phoneNumberId: string;
  }>;
}>;

export type WhatsAppProviderOutcome =
  | Readonly<{
      kind: 'provider-accepted';
      providerMessageId: string;
    }>
  | Readonly<{
      kind: 'confirmed-non-submission';
      proof: 'LOCAL_PRE_SEND' | 'DOCUMENTED_PROVIDER_REJECTION';
      proofReference: string;
      safeFailureCategory: string;
    }>
  | Readonly<{
      kind: 'outcome-unknown';
      safeFailureCategory: string;
    }>;

export interface WhatsAppProvider {
  sendTemplate(input: WhatsAppProviderInput): Promise<WhatsAppProviderOutcome>;
}

export interface WhatsAppAccessTokenResolver {
  resolveAccessToken(
    request: Readonly<{
      secretReference: string;
      tenantId: string;
      integrationId: string;
    }>,
  ): Promise<string | null>;
}

export type WhatsAppProviderRuntimeConfiguration = Readonly<{
  enabled: boolean;
  previewDeployment: boolean;
  timeoutMs: number;
  templateStatusMaxAgeMs?: number;
}>;

export type WhatsAppProviderDependencies = Readonly<{
  tenantConfigurationResolver: WhatsAppTenantConfigurationResolver;
  accessTokenResolver: WhatsAppAccessTokenResolver;
  fetcher?: typeof globalThis.fetch;
  now?: () => Date;
}>;

export class WhatsAppCloudApiProvider implements WhatsAppProvider {
  private readonly fetcher: typeof globalThis.fetch;
  private readonly now: () => Date;

  constructor(
    private readonly runtime: WhatsAppProviderRuntimeConfiguration,
    private readonly dependencies: WhatsAppProviderDependencies,
  ) {
    this.fetcher = dependencies.fetcher ?? globalThis.fetch;
    this.now = dependencies.now ?? (() => new Date());
  }

  async sendTemplate(
    input: WhatsAppProviderInput,
  ): Promise<WhatsAppProviderOutcome> {
    if (this.runtime.previewDeployment) {
      return confirmedNonSubmission('whatsapp.preview_dispatch_disabled');
    }
    if (!this.runtime.enabled) {
      return confirmedNonSubmission('whatsapp.disabled');
    }
    if (!isValidRuntimeConfiguration(this.runtime)) {
      return confirmedNonSubmission('whatsapp.provider_configuration_invalid');
    }

    let recipient: string;
    let bodyParameters: ReadonlyArray<{ type: 'text'; text: string }>;
    try {
      recipient = normalizeWhatsAppRecipient(input.to);
      bodyParameters = buildWhatsAppBodyParameters(input.template);
    } catch {
      return confirmedNonSubmission('whatsapp.local_payload_invalid');
    }

    const notificationType = input.template.notificationType;
    let configuration: WhatsAppTenantConfiguration | null;
    try {
      configuration =
        await this.dependencies.tenantConfigurationResolver.resolve({
          tenantId: input.tenantId,
          integrationId: input.integrationId,
          notificationType,
        });
    } catch {
      return confirmedNonSubmission(
        'whatsapp.tenant_configuration_unavailable',
      );
    }
    if (!configuration) {
      return confirmedNonSubmission('whatsapp.tenant_configuration_missing');
    }
    if (
      configuration.integration.tenantId !== input.tenantId ||
      configuration.integration.id !== input.integrationId
    ) {
      return confirmedNonSubmission('whatsapp.tenant_configuration_mismatch');
    }
    if (!configuration.integration.enabled) {
      return confirmedNonSubmission('whatsapp.integration_disabled');
    }
    if (!configuration.dispatchControlEnabled) {
      return confirmedNonSubmission('whatsapp.dispatch_control_disabled');
    }
    if (
      !/^\d{5,32}$/.test(configuration.integration.wabaId) ||
      !/^\d{5,32}$/.test(configuration.integration.phoneNumberId)
    ) {
      return confirmedNonSubmission('whatsapp.account_mapping_invalid');
    }

    const secretReference =
      configuration.integration.accessTokenSecretReference;
    if (
      !secretReference ||
      !SECRET_REFERENCE.test(secretReference) ||
      hasControlCharacters(secretReference)
    ) {
      return confirmedNonSubmission('whatsapp.credential_reference_missing');
    }

    const templateContract = getWhatsAppTemplateContract(notificationType);
    const enabledBindings = configuration.templateBindings.filter(
      (binding) => binding.enabled,
    );
    if (enabledBindings.length === 0) {
      return confirmedNonSubmission(
        'whatsapp.template_binding_disabled_or_missing',
      );
    }
    if (enabledBindings.length !== 1) {
      return confirmedNonSubmission('whatsapp.template_binding_ambiguous');
    }
    const templateBinding = enabledBindings[0];
    if (!templateBinding) {
      return confirmedNonSubmission(
        'whatsapp.template_binding_disabled_or_missing',
      );
    }
    const templateFailure = validateTemplateBinding(
      templateBinding,
      input.tenantId,
      input.integrationId,
      notificationType,
      templateContract,
      this.now(),
      this.runtime.templateStatusMaxAgeMs as number,
    );
    if (templateFailure) return confirmedNonSubmission(templateFailure);
    if (
      input.expectedBinding &&
      (templateBinding.id !== input.expectedBinding.id ||
        templateBinding.templateName !== input.expectedBinding.name ||
        templateBinding.language !== input.expectedBinding.language ||
        configuration.integration.phoneNumberId !==
          input.expectedBinding.phoneNumberId)
    ) {
      return confirmedNonSubmission('whatsapp.authorization_snapshot_mismatch');
    }

    let accessToken: string | null;
    try {
      accessToken =
        await this.dependencies.accessTokenResolver.resolveAccessToken({
          secretReference,
          tenantId: configuration.integration.tenantId,
          integrationId: configuration.integration.id,
        });
    } catch {
      return confirmedNonSubmission('whatsapp.credential_resolution_failed');
    }
    if (!accessToken || !ACCESS_TOKEN.test(accessToken)) {
      return confirmedNonSubmission('whatsapp.credential_unavailable');
    }

    const requestBody = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: recipient,
      type: 'template',
      template: {
        name: input.expectedBinding?.name ?? templateBinding.templateName,
        language: {
          code: input.expectedBinding?.language ?? templateBinding.language,
        },
        components: [
          {
            type: 'body',
            parameters: bodyParameters,
          },
        ],
      },
    };
    const url = `${GRAPH_API_BASE_URL}/${WHATSAPP_GRAPH_API_VERSION}/${encodeURIComponent(
      input.expectedBinding?.phoneNumberId ??
        configuration.integration.phoneNumberId,
    )}/messages`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.runtime.timeoutMs);

    try {
      const response = await this.fetcher(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
        redirect: 'error',
        cache: 'no-store',
      });

      let responseBody: unknown;
      try {
        responseBody = await response.json();
      } catch {
        return {
          kind: 'outcome-unknown',
          safeFailureCategory: 'whatsapp.response_unparseable',
        };
      }

      if (response.status >= 500) {
        return {
          kind: 'outcome-unknown',
          safeFailureCategory: 'whatsapp.server_error_ambiguous',
        };
      }
      if (response.status >= 400) {
        const graphErrorCode = readGraphErrorCode(responseBody);
        if (graphErrorCode === null) {
          return {
            kind: 'outcome-unknown',
            safeFailureCategory: 'whatsapp.provider_error_unclassified',
          };
        }
        return confirmedNonSubmission(
          classifyProviderRejection(response.status, graphErrorCode),
          'DOCUMENTED_PROVIDER_REJECTION',
        );
      }
      if (!response.ok || hasGraphError(responseBody)) {
        return {
          kind: 'outcome-unknown',
          safeFailureCategory: 'whatsapp.provider_response_unclassified',
        };
      }

      const providerMessageId = readProviderMessageId(responseBody);
      if (!providerMessageId) {
        return {
          kind: 'outcome-unknown',
          safeFailureCategory: 'whatsapp.acceptance_id_missing',
        };
      }
      return { kind: 'provider-accepted', providerMessageId };
    } catch (error) {
      return {
        kind: 'outcome-unknown',
        safeFailureCategory:
          isAbortError(error) || controller.signal.aborted
            ? 'whatsapp.request_timeout_ambiguous'
            : 'whatsapp.network_error_ambiguous',
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

export function normalizeWhatsAppRecipient(value: unknown): string {
  if (typeof value !== 'string') throw new TypeError('Invalid recipient');
  const trimmed = value.trim();
  if (!SAFE_PHONE_INPUT.test(trimmed)) throw new TypeError('Invalid recipient');
  const normalized = trimmed.replace(/[\s()-]/g, '');
  if (!E164_PHONE.test(normalized)) throw new TypeError('Invalid recipient');
  return normalized;
}

function validateTemplateBinding(
  binding: WhatsAppTemplateBindingConfiguration,
  tenantId: string,
  integrationId: string,
  notificationType: NotificationType,
  contract: ReturnType<typeof getWhatsAppTemplateContract>,
  now: Date,
  maxAgeMs: number,
): string | null {
  if (
    binding.tenantId !== tenantId ||
    binding.integrationId !== integrationId ||
    binding.notificationType !== notificationType
  ) {
    return 'whatsapp.template_binding_scope_mismatch';
  }
  if (
    binding.status !== 'APPROVED' ||
    !binding.approvedAt ||
    Number.isNaN(binding.approvedAt.getTime()) ||
    binding.approvedAt.getTime() > now.getTime()
  ) {
    return 'whatsapp.template_not_approved';
  }
  if (
    !binding.statusVerifiedAt ||
    Number.isNaN(binding.statusVerifiedAt.getTime()) ||
    binding.statusVerifiedAt.getTime() > now.getTime() ||
    now.getTime() - binding.statusVerifiedAt.getTime() > maxAgeMs
  ) {
    return 'whatsapp.template_status_stale';
  }
  if (
    !binding.templateId ||
    !TEMPLATE_ID.test(binding.templateId) ||
    !TEMPLATE_NAME.test(binding.templateName) ||
    !TEMPLATE_LANGUAGE.test(binding.language) ||
    !binding.category ||
    !TEMPLATE_CATEGORIES.has(binding.category) ||
    binding.version !== contract.version
  ) {
    return 'whatsapp.template_mapping_invalid';
  }
  if (
    binding.parameterFormat !== contract.parameterFormat ||
    !matchesWhatsAppExpectedParameters(
      notificationType,
      binding.expectedParameters,
    )
  ) {
    return 'whatsapp.template_parameters_mismatch';
  }
  if (
    !binding.approvedContentHash ||
    !/^[a-f0-9]{64}$/i.test(binding.approvedContentHash) ||
    binding.approvedContentHash !==
      getWhatsAppTemplateContentHash(notificationType)
  ) {
    return 'whatsapp.template_content_mismatch';
  }
  return null;
}

function confirmedNonSubmission(
  safeFailureCategory: string,
  proof: 'LOCAL_PRE_SEND' | 'DOCUMENTED_PROVIDER_REJECTION' = 'LOCAL_PRE_SEND',
): WhatsAppProviderOutcome {
  return {
    kind: 'confirmed-non-submission',
    proof,
    proofReference: randomUUID(),
    safeFailureCategory,
  };
}

function isValidRuntimeConfiguration(
  runtime: WhatsAppProviderRuntimeConfiguration,
): boolean {
  return (
    Number.isInteger(runtime.timeoutMs) &&
    runtime.timeoutMs >= 1000 &&
    runtime.timeoutMs <= 30000 &&
    Number.isInteger(runtime.templateStatusMaxAgeMs) &&
    (runtime.templateStatusMaxAgeMs as number) >= 1000 &&
    (runtime.templateStatusMaxAgeMs as number) <= 86400000
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasGraphError(
  value: unknown,
): value is { error: Record<string, unknown> } {
  return isRecord(value) && isRecord(value.error);
}

function readGraphErrorCode(value: unknown): number | null {
  if (!hasGraphError(value)) return null;
  const code = value.error.code;
  return typeof code === 'number' && Number.isInteger(code) ? code : null;
}

function classifyProviderRejection(status: number, graphCode: number): string {
  if (status === 429 || [4, 17, 341].includes(graphCode)) {
    return 'whatsapp.rate_limited';
  }
  if (status === 401 || graphCode === 190) {
    return 'whatsapp.authentication_rejected';
  }
  if (
    status === 403 ||
    graphCode === 3 ||
    graphCode === 10 ||
    (graphCode >= 200 && graphCode <= 299)
  ) {
    return 'whatsapp.permission_rejected';
  }
  return 'whatsapp.provider_rejected';
}

function readProviderMessageId(value: unknown): string | null {
  if (!isRecord(value) || !Array.isArray(value.messages)) return null;
  const messages: unknown[] = value.messages;
  if (messages.length !== 1) return null;
  const first = messages[0];
  if (!isRecord(first)) return null;
  const id = first.id;
  return typeof id === 'string' && SAFE_PROVIDER_MESSAGE_ID.test(id)
    ? id
    : null;
}

function hasControlCharacters(value: string): boolean {
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (codePoint !== undefined && (codePoint < 32 || codePoint === 127)) {
      return true;
    }
  }
  return false;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}
