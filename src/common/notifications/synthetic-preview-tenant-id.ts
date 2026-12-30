const RFC_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * One explicitly approved legacy Preview fixture predates RFC UUID version bits.
 * This exception is consumed only by the synthetic Preview evidence gate.
 */
export const LEGACY_PREVIEW_SYNTHETIC_TENANT_ID =
  '00000000-0000-0000-0000-000000000001';

export function isAllowedSyntheticPreviewTenantId(
  value: unknown,
): value is string {
  return (
    typeof value === 'string' &&
    (RFC_UUID_PATTERN.test(value) ||
      value === LEGACY_PREVIEW_SYNTHETIC_TENANT_ID)
  );
}
