import { AuthContext } from '../auth/session.types';
import {
  assertStaffNotificationActor,
  CustomerAuthorizationEvidenceVerifier,
  RejectUnconfiguredCustomerAuthorizationEvidenceVerifier,
} from './customer-notification-preference.service';

function staffContext(overrides: Record<string, unknown> = {}): AuthContext {
  const now = new Date(Date.now() + 60_000);
  return {
    session: {
      id: 'session-1',
      userId: 'staff-1',
      tenantId: 'tenant-1',
      status: 'ACTIVE',
      purpose: 'USER',
      expiresAt: now,
    } as unknown as AuthContext['session'],
    user: {
      id: 'staff-1',
      tenantId: 'tenant-1',
      status: 'ACTIVE',
      role: 'CASHIER',
      tenant: { id: 'tenant-1', status: 'ACTIVE' },
      ...overrides,
    } as AuthContext['user'],
  };
}

describe('P4-A staff notification authorization boundary', () => {
  it('derives tenant and actor from an active same-tenant staff context', () => {
    expect(assertStaffNotificationActor(staffContext())).toEqual({
      tenantId: 'tenant-1',
      actorId: 'staff-1',
    });
  });

  it.each(['SYSTEM', 'CUSTOMER'])('rejects non-staff role %s', (role) => {
    expect(() => assertStaffNotificationActor(staffContext({ role }))).toThrow(
      'Active same-tenant staff session required',
    );
  });

  it('rejects a session authenticated for another staff user', () => {
    const context = staffContext();
    context.session.userId = 'other-staff';
    expect(() => assertStaffNotificationActor(context)).toThrow(
      'Active same-tenant staff session required',
    );
  });

  it('rejects a tenant context that does not match the authenticated tenant id', () => {
    expect(() =>
      assertStaffNotificationActor(
        staffContext({ tenant: { id: 'other-tenant', status: 'ACTIVE' } }),
      ),
    ).toThrow('Active same-tenant staff session required');
  });

  it('rejects expired, inactive and non-user sessions', () => {
    const expired = staffContext();
    expired.session.expiresAt = new Date(Date.now() - 1);
    expect(() => assertStaffNotificationActor(expired)).toThrow(
      'Active same-tenant staff session required',
    );

    const inactive = staffContext();
    inactive.session.status = 'REVOKED';
    expect(() => assertStaffNotificationActor(inactive)).toThrow(
      'Active same-tenant staff session required',
    );

    const smoke = staffContext();
    smoke.session.purpose = 'SMOKE';
    expect(() => assertStaffNotificationActor(smoke)).toThrow(
      'Active same-tenant staff session required',
    );
  });

  it('keeps live customer-evidence verification disabled until an approved verifier is configured', async () => {
    const verifier: CustomerAuthorizationEvidenceVerifier =
      new RejectUnconfiguredCustomerAuthorizationEvidenceVerifier();
    await expect(
      verifier.verify({
        action: 'GRANT_WHATSAPP',
        decision: 'AFFIRM',
        reference: '65d6f59f-df18-4f06-a418-2dc3a14c3d76',
        tenantId: 'tenant-1',
        customerId: 'customer-1',
        purpose: 'TRANSACTIONAL_NOTIFICATIONS',
        recipientPhoneE164: '+2348012345678',
      }),
    ).resolves.toBeNull();
  });
});
