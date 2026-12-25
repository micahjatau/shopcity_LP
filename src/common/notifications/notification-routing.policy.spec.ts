import {
  CURRENT_NOTIFICATION_TYPES,
  decideNotificationRoute,
  notificationIdentity,
  validateNotificationPreferenceUpdate,
  type ConsentEvidence,
  type Evidence,
  type FallbackAuthorization,
  type NotificationRoutingInput,
} from './notification-routing.policy';
const k = <T>(value: T): Evidence<T> => ({ status: 'known', value });
const consent = (
  overrides: Partial<ConsentEvidence> = {},
): ConsentEvidence => ({
  status: 'active',
  tenantId: 't',
  customerId: 'c',
  channel: 'whatsapp',
  purpose: 'transactional-notifications',
  applicableTypes: CURRENT_NOTIFICATION_TYPES,
  noticeVersion: 4,
  validFrom: 1,
  attribution: 'customer-direct',
  directCustomerEvidence: true,
  ...overrides,
});
const fallback = (
  overrides: Partial<FallbackAuthorization> = {},
): FallbackAuthorization => ({
  authorized: true,
  tenantId: 't',
  customerId: 'c',
  channel: 'sms',
  purpose: 'transactional-notifications',
  notificationType: 'earn-confirmed',
  validFrom: 1,
  attribution: 'customer-direct',
  directCustomerEvidence: true,
  ...overrides,
});
const base = (): NotificationRoutingInput => ({
  tenantId: 't',
  customerId: 'c',
  notificationType: 'earn-confirmed',
  occurrenceId: 'o',
  preference: k('whatsapp'),
  whatsappConsent: k(consent()),
  smsEligibility: k(true),
  whatsappEnvironmentEnabled: k(true),
  whatsappTenantEnabled: k(true),
  emergencyDisabled: k(false),
  emergencyFallbackEnabled: k(false),
  smsTemplateAvailable: k(true),
  whatsappTemplateAvailable: k(true),
  smsChannelAvailable: k(true),
  whatsappChannelAvailable: k(true),
  sourceEligible: k(true),
  sourceTimingEligible: k(true),
  fallbackAuthorization: k(fallback()),
  operationalFallbackPermitted: k(true),
  previousRoute: k(null),
  submission: k('never-submitted'),
  nonSubmissionConfirmed: k(false),
  reservation: k('none'),
  priorIntent: k('none'),
  priorIntentIdentity: k(null),
  previousRouteIdentity: k(null),
  now: 10,
  currentNoticeVersion: 4,
});
const prefInput = (
  preference: unknown,
  whatsappConsent: Evidence<ConsentEvidence> = k(consent()),
  patch: Record<string, unknown> = {},
) => ({
  preference,
  tenantId: 't',
  customerId: 'c',
  purpose: 'transactional-notifications',
  now: 10,
  version: 1,
  currentNoticeVersion: 4,
  whatsappConsent,
  ...patch,
});
describe('notification routing policy', () => {
  it.each([
    ['SMS', 'sms'],
    ['WhatsApp', 'whatsapp'],
  ] as const)('honors explicit %s selection', (_, channel) =>
    expect(
      decideNotificationRoute({ ...base(), preference: k(channel) }),
    ).toMatchObject({ action: 'route', channel }),
  );
  it.each([
    [null, 'PREFERENCE_REQUIRED'],
    ['fax', 'PREFERENCE_UNSUPPORTED'],
    [undefined, 'PREFERENCE_REQUIRED'],
  ])('validates unsupported/missing preference %s', (p, reason) =>
    expect(validateNotificationPreferenceUpdate(prefInput(p)).reason).toBe(
      reason,
    ),
  );
  it.each([
    ['email', 'EMAIL_CHANNEL_UNAVAILABLE'],
    ['none', 'PREFERENCE_DECLINED'],
  ] as const)(
    'suppresses explicit %s without fallback',
    (preference, reason) => {
      expect(
        decideNotificationRoute({ ...base(), preference: k(preference) }),
      ).toMatchObject({ action: 'reject', reason });
    },
  );
  it('accepts Email and None as explicit preference values without WhatsApp evidence', () => {
    expect(
      validateNotificationPreferenceUpdate(
        prefInput('email', { status: 'unknown' }),
      ),
    ).toMatchObject({ valid: true, reason: 'VALID' });
    expect(
      validateNotificationPreferenceUpdate(
        prefInput('none', { status: 'unknown' }),
      ),
    ).toMatchObject({ valid: true, reason: 'VALID' });
  });
  it('validates transactional WA consent purpose, tenant/customer, status, time and current notice version', () => {
    expect(
      validateNotificationPreferenceUpdate(prefInput('whatsapp')).valid,
    ).toBe(true);
    expect(
      validateNotificationPreferenceUpdate(
        prefInput('whatsapp', { status: 'unknown' }),
      ).valid,
    ).toBe(false);
    expect(
      validateNotificationPreferenceUpdate(
        prefInput('whatsapp', k(null as never)),
      ).valid,
    ).toBe(false);
    expect(
      validateNotificationPreferenceUpdate(
        prefInput('whatsapp', k(consent({ purpose: 'sms' as never }))),
      ).valid,
    ).toBe(false);
    for (const c of [
      consent({ status: 'withdrawn' }),
      consent({ status: 'superseded' }),
      consent({ purpose: 'marketing' }),
      consent({ tenantId: 'x' }),
      consent({ customerId: 'x' }),
      consent({ validFrom: 11 }),
      consent({ validFrom: Number.POSITIVE_INFINITY }),
      consent({ validUntil: 10 }),
      consent({ validUntil: Number.NaN }),
      consent({ noticeVersion: 3 }),
      consent({ applicableTypes: ['earn-confirmed'] }),
      consent({ attribution: 'staff-assisted', directCustomerEvidence: false }),
    ])
      expect(
        validateNotificationPreferenceUpdate(prefInput('whatsapp', k(c))).valid,
      ).toBe(false);
    expect(
      validateNotificationPreferenceUpdate(
        prefInput(
          'whatsapp',
          k(
            consent({
              attribution: 'staff-assisted',
              directCustomerEvidence: true,
            }),
          ),
        ),
      ).valid,
    ).toBe(true);
    for (const invalid of [
      { purpose: 'marketing' },
      { now: NaN },
      { version: 2 },
      { currentNoticeVersion: 0 },
      { tenantId: '' },
      { customerId: '' },
    ])
      expect(
        validateNotificationPreferenceUpdate(
          prefInput('sms', k(consent()), invalid),
        ).valid,
      ).toBe(false);
    expect(
      validateNotificationPreferenceUpdate(
        prefInput('sms', { status: 'unknown' }),
      ).valid,
    ).toBe(true);
  });
  it('fails closed for unknown evidence at each relevant decision layer', () => {
    for (const field of [
      'preference',
      'sourceEligible',
      'sourceTimingEligible',
      'previousRoute',
      'submission',
      'reservation',
      'priorIntent',
      'priorIntentIdentity',
      'previousRouteIdentity',
    ] as const)
      expect(
        decideNotificationRoute({
          ...base(),
          [field]: { status: 'unknown' },
        }).reason,
      ).toBe('UNKNOWN_EVIDENCE');
    for (const field of [
      'whatsappConsent',
      'whatsappEnvironmentEnabled',
      'whatsappTenantEnabled',
      'emergencyDisabled',
      'whatsappTemplateAvailable',
      'whatsappChannelAvailable',
    ] as const)
      expect(
        decideNotificationRoute({
          ...base(),
          [field]: { status: 'unknown' },
        }).reason,
      ).toBe('UNKNOWN_EVIDENCE');
    for (const field of [
      'fallbackAuthorization',
      'operationalFallbackPermitted',
      'smsEligibility',
      'smsTemplateAvailable',
      'smsChannelAvailable',
    ] as const)
      expect(
        decideNotificationRoute({
          ...base(),
          whatsappEnvironmentEnabled: k(false),
          submission: k('confirmed-non-submission'),
          nonSubmissionConfirmed: k(true),
          [field]: { status: 'unknown' },
        }).reason,
      ).toBe('UNKNOWN_EVIDENCE');
    expect(
      decideNotificationRoute({
        ...base(),
        emergencyDisabled: k(true),
        whatsappEnvironmentEnabled: k(false),
        submission: k('confirmed-non-submission'),
        nonSubmissionConfirmed: k(true),
        emergencyFallbackEnabled: { status: 'unknown' },
      }).reason,
    ).toBe('UNKNOWN_EVIDENCE');
    expect(
      decideNotificationRoute({
        ...base(),
        preference: k('sms'),
        smsEligibility: { status: 'unknown' },
      }).reason,
    ).toBe('UNKNOWN_EVIDENCE');
  });
  it('rejects negative routing time even when consent validity is also negative', () => {
    expect(
      decideNotificationRoute({
        ...base(),
        now: -1,
        whatsappConsent: k(consent({ validFrom: -10 })),
      }),
    ).toMatchObject({ action: 'reject', reason: 'INVALID_TIME' });
  });
  it('primary SMS ignores unknown WhatsApp and fallback-only evidence', () => {
    for (const field of [
      'whatsappConsent',
      'whatsappEnvironmentEnabled',
      'whatsappTenantEnabled',
      'emergencyDisabled',
      'emergencyFallbackEnabled',
      'whatsappTemplateAvailable',
      'whatsappChannelAvailable',
      'fallbackAuthorization',
      'operationalFallbackPermitted',
    ] as const)
      expect(
        decideNotificationRoute({
          ...base(),
          preference: k('sms'),
          [field]: { status: 'unknown' },
        }),
      ).toMatchObject({ action: 'route', channel: 'sms' });
  });
  it('primary SMS rejects source and timing ineligibility', () => {
    expect(
      decideNotificationRoute({
        ...base(),
        preference: k('sms'),
        sourceEligible: k(false),
      }).reason,
    ).toBe('SOURCE_INELIGIBLE');
    expect(
      decideNotificationRoute({
        ...base(),
        preference: k('sms'),
        sourceTimingEligible: k(false),
      }).reason,
    ).toBe('SOURCE_TIMING_INELIGIBLE');
  });
  it('malformed known evidence fails closed', () => {
    expect(
      decideNotificationRoute({
        ...base(),
        preference: k('sms'),
        smsEligibility: { status: 'known', value: null } as never,
      }).reason,
    ).toBe('UNKNOWN_EVIDENCE');
    expect(
      decideNotificationRoute({
        ...base(),
        whatsappConsent: { status: 'known', value: null } as never,
      }).reason,
    ).toBe('UNKNOWN_EVIDENCE');
    expect(
      decideNotificationRoute({
        ...base(),
        whatsappConsent: k(consent({ status: 'superseded' })),
      }).channel,
    ).not.toBe('whatsapp');
    expect(
      decideNotificationRoute({
        ...base(),
        whatsappEnvironmentEnabled: k(false),
        submission: k('confirmed-non-submission'),
        nonSubmissionConfirmed: k(true),
        fallbackAuthorization: { status: 'known', value: null } as never,
      }).reason,
    ).toBe('UNKNOWN_EVIDENCE');
    expect(() =>
      decideNotificationRoute({ ...base(), preference: null as never }),
    ).not.toThrow();
  });
  it.each([
    ['environment', { whatsappEnvironmentEnabled: k(false) }],
    ['tenant gate', { whatsappTenantEnabled: k(false) }],
    ['WA template', { whatsappTemplateAvailable: k(false) }],
    ['WA channel', { whatsappChannelAvailable: k(false) }],
  ])(
    'blocks unavailable WA channel without implicit fallback (%s)',
    (_, patch) =>
      expect(
        decideNotificationRoute({
          ...base(),
          operationalFallbackPermitted: k(false),
          ...patch,
        }).channel,
      ).toBeUndefined(),
  );
  it('WA consent must apply to the current notification type and have valid routing validity/evidence', () => {
    const incompleteTypes = CURRENT_NOTIFICATION_TYPES.filter(
      (type) => type !== 'earn-confirmed',
    );
    expect(
      decideNotificationRoute({
        ...base(),
        whatsappConsent: k(consent({ applicableTypes: incompleteTypes })),
      }).channel,
    ).not.toBe('whatsapp');
    for (const invalid of [
      consent({ validUntil: 10 }),
      consent({ validFrom: Number.NEGATIVE_INFINITY }),
      consent({ validUntil: Number.POSITIVE_INFINITY }),
      consent({ attribution: 'staff-assisted', directCustomerEvidence: false }),
    ])
      expect(
        decideNotificationRoute({ ...base(), whatsappConsent: k(invalid) })
          .channel,
      ).not.toBe('whatsapp');
    expect(
      decideNotificationRoute({
        ...base(),
        whatsappConsent: k(
          consent({
            attribution: 'staff-assisted',
            directCustomerEvidence: true,
          }),
        ),
      }).channel,
    ).toBe('whatsapp');
  });
  it('withdrawal blocks WA but permits independently authorized SMS fallback only with proven absence', () => {
    const withdrawn: NotificationRoutingInput = {
      ...base(),
      whatsappConsent: k(consent({ status: 'withdrawn' })),
      submission: k('confirmed-non-submission'),
      nonSubmissionConfirmed: k(true),
    };
    expect(
      decideNotificationRoute({
        ...withdrawn,
        fallbackAuthorization: k(fallback()),
      }),
    ).toMatchObject({ channel: 'sms' });
    expect(
      decideNotificationRoute({
        ...withdrawn,
        previousRoute: k('whatsapp' as const),
        previousRouteIdentity: k(notificationIdentity(base())),
        preference: k('whatsapp' as const),
      }),
    ).toMatchObject({ channel: 'sms' });
    for (const submission of [
      'reserved-inconclusive',
      'in-flight',
      'provider-accepted',
      'outcome-unknown',
    ] as const)
      expect(
        decideNotificationRoute({
          ...withdrawn,
          submission: k(submission),
          reservation: k(
            submission === 'reserved-inconclusive' ? 'active' : 'none',
          ),
        }).action,
      ).toBe('reconcile');
    expect(
      decideNotificationRoute({
        ...base(),
        whatsappConsent: k(consent({ status: 'withdrawn' })),
      }).channel,
    ).toBe('sms');
  });
  it.each([
    ['direct customer', fallback(), true],
    [
      'staff with direct evidence',
      fallback({ attribution: 'staff-assisted', directCustomerEvidence: true }),
      true,
    ],
    [
      'staff without direct evidence',
      fallback({
        attribution: 'staff-assisted',
        directCustomerEvidence: false,
      }),
      false,
    ],
    ['wrong customer', fallback({ customerId: 'x' }), false],
    ['wrong type', fallback({ notificationType: 'card-replaced' }), false],
    ['wrong purpose', fallback({ purpose: 'marketing' as never }), false],
    ['expired', fallback({ validUntil: 10 }), false],
    ['revoked', fallback({ authorized: false }), false],
  ])('fallback authorization: %s', (_, auth, allowed) => {
    const d = decideNotificationRoute({
      ...base(),
      whatsappEnvironmentEnabled: k(false),
      fallbackAuthorization: k(auth),
      submission: k('confirmed-non-submission'),
      nonSubmissionConfirmed: k(true),
    });
    expect(d.channel === 'sms').toBe(allowed);
  });
  it('requires SMS eligibility, SMS template/channel and operational permission for fallback', () => {
    const common: NotificationRoutingInput = {
      ...base(),
      whatsappEnvironmentEnabled: k(false),
      submission: k('confirmed-non-submission'),
      nonSubmissionConfirmed: k(true),
    };
    for (const patch of [
      { smsEligibility: k(false) },
      { smsTemplateAvailable: k(false) },
      { smsChannelAvailable: k(false) },
      { operationalFallbackPermitted: k(false) },
    ])
      expect(decideNotificationRoute({ ...common, ...patch }).channel).not.toBe(
        'sms',
      );
  });
  it('distinguishes never attempted from confirmed non-submission and blocks inconclusive reservations', () => {
    const unavailable: NotificationRoutingInput = {
      ...base(),
      whatsappEnvironmentEnabled: k(false),
    };
    expect(decideNotificationRoute(unavailable).channel).toBe('sms'); // no prior attempt and no reservation
    expect(
      decideNotificationRoute({
        ...unavailable,
        submission: k('reserved-inconclusive'),
        reservation: k('active'),
      }).action,
    ).toBe('reconcile');
    expect(
      decideNotificationRoute({
        ...unavailable,
        submission: k('confirmed-non-submission'),
        nonSubmissionConfirmed: k(false),
      }).channel,
    ).not.toBe('sms');
  });
  it('SMS template/channel gates apply to primary SMS', () => {
    expect(
      decideNotificationRoute({
        ...base(),
        preference: k('sms'),
        smsTemplateAvailable: k(false),
      }).reason,
    ).toBe('SMS_TEMPLATE_UNAVAILABLE');
    expect(
      decideNotificationRoute({
        ...base(),
        preference: k('sms'),
        smsChannelAvailable: k(false),
      }).reason,
    ).toBe('SMS_CHANNEL_UNAVAILABLE');
  });
  it('WA emergency disable does not disable primary SMS; fallback requires emergency permission', () => {
    expect(
      decideNotificationRoute({
        ...base(),
        preference: k('sms'),
        emergencyDisabled: k(true),
      }),
    ).toMatchObject({ channel: 'sms' });
    const f: NotificationRoutingInput = {
      ...base(),
      emergencyDisabled: k(true),
      whatsappEnvironmentEnabled: k(false),
      submission: k('confirmed-non-submission'),
      nonSubmissionConfirmed: k(true),
    };
    expect(decideNotificationRoute(f).channel).not.toBe('sms');
    expect(
      decideNotificationRoute({ ...f, emergencyFallbackEnabled: k(true) })
        .channel,
    ).toBe('sms');
  });
  it('queued WA route with current SMS preference still requires fallback authorization and established non-submission', () => {
    const q: NotificationRoutingInput = {
      ...base(),
      previousRoute: k('whatsapp' as const),
      previousRouteIdentity: k(notificationIdentity(base())),
      preference: k('sms' as const),
      submission: k('confirmed-non-submission' as const),
      nonSubmissionConfirmed: k(true),
    };
    expect(decideNotificationRoute(q).channel).toBe('sms');
    expect(
      decideNotificationRoute({
        ...q,
        fallbackAuthorization: k(fallback({ authorized: false })),
      }).channel,
    ).not.toBe('sms');
    expect(
      decideNotificationRoute({
        ...q,
        submission: k('never-submitted'),
        nonSubmissionConfirmed: k(false),
      }).channel,
    ).toBe('sms');
    expect(
      decideNotificationRoute({
        ...q,
        preference: k('whatsapp' as const),
        previousRoute: k('sms' as const),
        previousRouteIdentity: k(notificationIdentity(base())),
      }).action,
    ).toBe('reject');
  });
  it('reconciles reserved, in-flight, accepted and ambiguous states after withdrawal', () => {
    for (const state of [
      'reserved-inconclusive',
      'in-flight',
      'provider-accepted',
      'outcome-unknown',
    ] as const)
      expect(
        decideNotificationRoute({
          ...base(),
          whatsappConsent: k(consent({ status: 'withdrawn' })),
          submission: k(state),
        }).action,
      ).toBe('reconcile');
  });
  it('checks prior-intent and prior-route stable identity, duplicate, accepted and conflict', () => {
    const identity = notificationIdentity(base());
    expect(
      decideNotificationRoute({
        ...base(),
        priorIntent: k('duplicate'),
        priorIntentIdentity: k(identity),
      }).reason,
    ).toBe('DUPLICATE_INTENT');
    expect(
      decideNotificationRoute({
        ...base(),
        priorIntent: k('already-submitted'),
        priorIntentIdentity: k(identity),
      }).action,
    ).toBe('reconcile');
    expect(
      decideNotificationRoute({
        ...base(),
        priorIntent: k('conflict'),
        priorIntentIdentity: k(identity),
      }).action,
    ).toBe('reconcile');
    expect(
      decideNotificationRoute({
        ...base(),
        priorIntent: k('duplicate'),
        priorIntentIdentity: k('wrong'),
      }).reason,
    ).toBe('PRIOR_INTENT_IDENTITY_MISMATCH');
    expect(
      decideNotificationRoute({
        ...base(),
        previousRoute: k('whatsapp'),
        previousRouteIdentity: k('wrong'),
      }).reason,
    ).toBe('PRIOR_INTENT_IDENTITY_MISMATCH');
  });
  it('validates all six types and identity collision/separation/determinism', () => {
    expect(CURRENT_NOTIFICATION_TYPES).toHaveLength(6);
    for (const notificationType of CURRENT_NOTIFICATION_TYPES) {
      const c = consent({ applicableTypes: CURRENT_NOTIFICATION_TYPES });
      const auth = fallback({ notificationType });
      expect(
        validateNotificationPreferenceUpdate(prefInput('whatsapp', k(c))).valid,
      ).toBe(true);
      expect(
        decideNotificationRoute({
          ...base(),
          notificationType,
          fallbackAuthorization: k(auth),
        }).action,
      ).toBe('route');
    }
    const id = (
      tenantId: string,
      customerId: string,
      notificationType: NotificationRoutingInput['notificationType'],
      occurrenceId: string,
    ) =>
      notificationIdentity({
        tenantId,
        customerId,
        notificationType,
        occurrenceId,
      });
    expect(id('a|b', 'c', 'earn-confirmed', 'o')).not.toBe(
      id('a', 'b|c', 'earn-confirmed', 'o'),
    );
    expect(id('t', 'c', 'earn-confirmed', 'o')).not.toBe(
      id('x', 'c', 'earn-confirmed', 'o'),
    );
    expect(id('t', 'c', 'earn-confirmed', 'o')).not.toBe(
      id('t', 'x', 'earn-confirmed', 'o'),
    );
    expect(id('t', 'c', 'earn-confirmed', 'o')).not.toBe(
      id('t', 'c', 'card-replaced', 'o'),
    );
    expect(id('t', 'c', 'earn-confirmed', 'o')).not.toBe(
      id('t', 'c', 'earn-confirmed', 'x'),
    );
    expect(decideNotificationRoute(base())).toEqual(
      decideNotificationRoute(base()),
    );
  });
});
