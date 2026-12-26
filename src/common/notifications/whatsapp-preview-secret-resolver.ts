export const WHATSAPP_SECRET_REFERENCE_ALLOWLIST_ENV =
  'WHATSAPP_SECRET_REFERENCE_ALLOWLIST_JSON' as const;

export const WHATSAPP_SECRET_ENV_NAME_PATTERN =
  /^WHATSAPP_SECRET_[A-F0-9]{32}$/;

const MAX_ALLOWLIST_BYTES = 64 * 1024;
const MAX_ALLOWLIST_ENTRIES = 100;
const MAX_SECRET_LENGTH = 4_096;
const SECRET_REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,511}$/;
const SCOPE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const SECRET_VALUE_PATTERN = /^[\x21-\x7e]{32,4096}$/;

export type WhatsAppSecretPurpose =
  'ACCESS_TOKEN' | 'APP_SECRET' | 'VERIFICATION_TOKEN';

export type WhatsAppSecretResolutionRequest = Readonly<{
  reference: string;
  tenantId: string;
  integrationId: string;
  purpose: WhatsAppSecretPurpose;
}>;

type AllowlistEntry = WhatsAppSecretResolutionRequest &
  Readonly<{ envName: string }>;

type Environment = Readonly<Record<string, unknown>>;

/**
 * Resolves only exact, tenant/integration/purpose-bound references configured
 * by the deployment owner. It never logs configuration or credential data.
 */
export class VercelPreviewWhatsAppSecretResolver {
  private readonly entries: ReadonlyMap<string, AllowlistEntry>;

  constructor(private readonly environment: Environment = process.env) {
    this.entries = parseAllowlist(
      readEnvironmentValue(
        environment,
        WHATSAPP_SECRET_REFERENCE_ALLOWLIST_ENV,
      ),
    );
  }

  resolveSecret(
    request: WhatsAppSecretResolutionRequest,
  ): Promise<string | null> {
    try {
      if (
        readEnvironmentValue(this.environment, 'VERCEL_ENV') !== 'preview' ||
        readEnvironmentValue(this.environment, 'SHOPCITY_DEPLOYMENT_ENV') !==
          'preview' ||
        !isValidRequest(request)
      ) {
        return Promise.resolve(null);
      }

      const entry = this.entries.get(request.reference);
      if (
        !entry ||
        entry.tenantId !== request.tenantId ||
        entry.integrationId !== request.integrationId ||
        entry.purpose !== request.purpose
      ) {
        return Promise.resolve(null);
      }

      const value = readEnvironmentValue(this.environment, entry.envName);
      return Promise.resolve(isValidSecretValue(value) ? value : null);
    } catch {
      return Promise.resolve(null);
    }
  }
}

function parseAllowlist(
  raw: string | undefined,
): ReadonlyMap<string, AllowlistEntry> {
  const empty = new Map<string, AllowlistEntry>();
  if (
    typeof raw !== 'string' ||
    raw.length === 0 ||
    raw.length > MAX_ALLOWLIST_BYTES ||
    Buffer.byteLength(raw, 'utf8') > MAX_ALLOWLIST_BYTES
  ) {
    return empty;
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      !Array.isArray(parsed) ||
      parsed.length === 0 ||
      parsed.length > MAX_ALLOWLIST_ENTRIES
    ) {
      return empty;
    }

    const entries = new Map<string, AllowlistEntry>();
    const environmentNames = new Set<string>();
    const scopedPurposes = new Set<string>();
    for (const candidate of parsed) {
      if (!isRecord(candidate) || !hasExactKeys(candidate)) return empty;
      const entry = candidate as Record<string, unknown>;
      if (!isValidEntry(entry)) return empty;
      const scopedPurpose = `${entry.tenantId}\u0000${entry.integrationId}\u0000${entry.purpose}`;
      if (
        entries.has(entry.reference) ||
        environmentNames.has(entry.envName) ||
        scopedPurposes.has(scopedPurpose)
      ) {
        return empty;
      }
      const normalized: AllowlistEntry = {
        reference: entry.reference,
        tenantId: entry.tenantId,
        integrationId: entry.integrationId,
        purpose: entry.purpose,
        envName: entry.envName,
      };
      entries.set(normalized.reference, normalized);
      environmentNames.add(normalized.envName);
      scopedPurposes.add(scopedPurpose);
    }
    return entries;
  } catch {
    return empty;
  }
}

function hasExactKeys(value: Record<string, unknown>): boolean {
  const keys = Object.keys(value).sort();
  return (
    keys.length === 5 &&
    keys[0] === 'envName' &&
    keys[1] === 'integrationId' &&
    keys[2] === 'purpose' &&
    keys[3] === 'reference' &&
    keys[4] === 'tenantId'
  );
}

function isValidEntry(value: Record<string, unknown>): value is AllowlistEntry {
  return (
    typeof value.reference === 'string' &&
    SECRET_REFERENCE_PATTERN.test(value.reference) &&
    typeof value.tenantId === 'string' &&
    SCOPE_ID_PATTERN.test(value.tenantId) &&
    typeof value.integrationId === 'string' &&
    SCOPE_ID_PATTERN.test(value.integrationId) &&
    isSecretPurpose(value.purpose) &&
    typeof value.envName === 'string' &&
    WHATSAPP_SECRET_ENV_NAME_PATTERN.test(value.envName)
  );
}

function isValidRequest(value: WhatsAppSecretResolutionRequest): boolean {
  return (
    isRecord(value) &&
    typeof value.reference === 'string' &&
    SECRET_REFERENCE_PATTERN.test(value.reference) &&
    typeof value.tenantId === 'string' &&
    SCOPE_ID_PATTERN.test(value.tenantId) &&
    typeof value.integrationId === 'string' &&
    SCOPE_ID_PATTERN.test(value.integrationId) &&
    isSecretPurpose(value.purpose)
  );
}

function isSecretPurpose(value: unknown): value is WhatsAppSecretPurpose {
  return (
    value === 'ACCESS_TOKEN' ||
    value === 'APP_SECRET' ||
    value === 'VERIFICATION_TOKEN'
  );
}

function isValidSecretValue(value: string | undefined): value is string {
  return (
    typeof value === 'string' &&
    value.length <= MAX_SECRET_LENGTH &&
    SECRET_VALUE_PATTERN.test(value)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readEnvironmentValue(
  environment: Environment,
  name: string,
): string | undefined {
  try {
    const value = environment[name];
    return typeof value === 'string' ? value : undefined;
  } catch {
    return undefined;
  }
}
