import { TransactionalProducerRoutingService } from './transactional-producer-routing.service';

const identity = {
  tenantId: 'tenant-1',
  customerId: 'customer-1',
  notificationType: 'earn-confirmed' as const,
  occurrenceId: 'ledger-1',
};

function setup(input: {
  enabled?: boolean;
  preferenceRows?: unknown[];
  consentRows?: unknown[];
  whatsappRows?: unknown[];
  reservation?: unknown;
}) {
  const queryResults = [
    input.preferenceRows ?? [],
    input.consentRows ?? [],
    input.whatsappRows ?? [],
  ];
  const queryRaw = jest
    .fn()
    .mockImplementation(() => Promise.resolve(queryResults.shift() ?? []));
  const tx = { $queryRaw: queryRaw } as never;
  const reservation = input.reservation ?? null;
  const submissionService = {
    createRouteInTransaction: jest.fn().mockResolvedValue({
      routeId: 'route-1',
      reservation,
    }),
    releaseBeforeSubmissionInTransaction: jest
      .fn()
      .mockResolvedValue({ status: 'RELEASED' }),
  };
  const configService = {
    get: jest.fn((key: string) => {
      if (key === 'P3D_TRANSACTIONAL_NOTIFICATION_ROUTING_ENABLED') {
        return input.enabled ?? true;
      }
      if (key === 'SMS_PROVIDER_MODE') return 'deterministic';
      return false;
    }),
  };
  return {
    tx,
    queryRaw,
    submissionService,
    service: new TransactionalProducerRoutingService(
      configService as never,
      submissionService as never,
    ),
  };
}

describe('TransactionalProducerRoutingService', () => {
  it('does not open a route transaction when the default-off gate is disabled', async () => {
    const fixture = setup({ enabled: false });

    expect(fixture.service.enabled).toBe(false);
    await expect(
      fixture.service.routeInTransaction(fixture.tx, {
        ...identity,
        now: new Date('2026-12-20T12:00:00.000Z'),
      }),
    ).rejects.toThrow('routing is disabled');
    expect(fixture.queryRaw).not.toHaveBeenCalled();
    expect(
      fixture.submissionService.createRouteInTransaction,
    ).not.toHaveBeenCalled();
  });

  it('persists selection-required as a successful decision without a reservation', async () => {
    const fixture = setup({});

    await expect(
      fixture.service.routeInTransaction(fixture.tx, {
        ...identity,
        now: new Date('2026-12-20T12:00:00.000Z'),
      }),
    ).resolves.toBe('route-1');

    expect(fixture.queryRaw).toHaveBeenCalledTimes(3);
    expect(
      fixture.submissionService.createRouteInTransaction,
    ).toHaveBeenCalledWith(
      fixture.tx,
      identity,
      expect.objectContaining({ action: 'select-preference' }),
      null,
      null,
      expect.any(String),
      60_000,
    );
    expect(
      fixture.submissionService.releaseBeforeSubmissionInTransaction,
    ).not.toHaveBeenCalled();
  });

  it('releases selected-channel reservations before returning a non-dispatchable route', async () => {
    const reservation = {
      status: 'RESERVED',
      routeId: 'route-1',
      channel: 'SMS',
      ownerId: 'owner-1',
      token: 'token-1',
      fence: 1,
      expiresAt: new Date('2026-12-20T12:01:00.000Z'),
    };
    const fixture = setup({
      preferenceRows: [
        {
          preferenceId: 'preference-1',
          channel: 'SMS',
          currentEventId: 'preference-event-1',
          eventChannel: 'SMS',
          eventPreferenceId: 'preference-1',
        },
      ],
      reservation,
    });

    await expect(
      fixture.service.routeInTransaction(fixture.tx, {
        ...identity,
        now: new Date('2026-12-20T12:00:00.000Z'),
      }),
    ).resolves.toBe('route-1');

    expect(
      fixture.submissionService.createRouteInTransaction,
    ).toHaveBeenCalledWith(
      fixture.tx,
      identity,
      expect.objectContaining({ action: 'route', channel: 'sms' }),
      'preference-event-1',
      null,
      expect.any(String),
      60_000,
    );
    expect(
      fixture.submissionService.releaseBeforeSubmissionInTransaction,
    ).toHaveBeenCalledWith(
      fixture.tx,
      identity,
      reservation.ownerId,
      reservation.token,
      reservation.fence,
      'dispatch.disabled.p3d_required',
    );
  });
});
