import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import * as axe from 'axe-core';
import {
  customersControllerEnrollExistingCustomerNotificationPreferenceV1,
  customersControllerGetCustomerNotificationPreferencesV1,
  customersControllerReenrollCustomerWhatsAppConsentV1,
  customersControllerUpdateCustomerNotificationPreferenceV1,
  customersControllerWithdrawWhatsAppConsentV1,
  type CustomersControllerGetCustomerNotificationPreferencesV1200Data,
} from '../lib/api/generated-client';
import { CustomerWhatsAppConsentPanel } from '../components/workflows/customer-whatsapp-consent-panel';

jest.mock('../lib/api/generated-client', () => ({
  customersControllerEnrollExistingCustomerNotificationPreferenceV1: jest.fn(),
  customersControllerGetCustomerNotificationPreferencesV1: jest.fn(),
  customersControllerReenrollCustomerWhatsAppConsentV1: jest.fn(),
  customersControllerUpdateCustomerNotificationPreferenceV1: jest.fn(),
  customersControllerWithdrawWhatsAppConsentV1: jest.fn(),
}));

const activeConsent: CustomersControllerGetCustomerNotificationPreferencesV1200Data =
  {
    preference: {
      channel: 'WHATSAPP',
      version: 1,
      source: 'P4_TEST',
      currentEventId: 'preference-event-id',
    },
    whatsappConsent: {
      status: 'ACTIVE',
      authorized: true,
      currentEventId: 'active-event-id',
    },
    whatsappWithdrawalAvailable: false,
    customerPreferenceCaptureAvailable: false,
    existingCustomerEnrollmentAvailable: false,
    whatsappReenrollmentAvailable: false,
  };

function readResult(
  overrides: Partial<CustomersControllerGetCustomerNotificationPreferencesV1200Data> = {},
) {
  return {
    status: 200,
    data: {
      data: { ...activeConsent, ...overrides },
    },
  } as never;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

async function runAxe(container: HTMLElement) {
  const { documentElement } = container.ownerDocument;
  documentElement.lang = 'en';
  container.ownerDocument.title = 'ShopCity';
  return axe.run(container.ownerDocument, {
    elementRef: container,
    rules: { 'color-contrast': { enabled: false } },
  });
}

describe('CustomerWhatsAppConsentPanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .mocked(customersControllerGetCustomerNotificationPreferencesV1)
      .mockReset()
      .mockResolvedValue(readResult());
    jest
      .mocked(customersControllerEnrollExistingCustomerNotificationPreferenceV1)
      .mockReset();
    jest
      .mocked(customersControllerReenrollCustomerWhatsAppConsentV1)
      .mockReset();
    jest
      .mocked(customersControllerUpdateCustomerNotificationPreferenceV1)
      .mockReset();
    jest.mocked(customersControllerWithdrawWhatsAppConsentV1).mockReset();
  });

  it('shows current preference and consent while keeping unavailable withdrawal disabled', async () => {
    const { container } = render(
      <CustomerWhatsAppConsentPanel customerId="p4c-customer" />,
    );

    expect(await screen.findAllByText('WhatsApp')).toHaveLength(2);
    expect(screen.getByText('Active')).toBeVisible();
    expect(
      screen.getByText(
        'Withdrawal is not available here. Please contact your supervisor.',
      ),
    ).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Withdraw WhatsApp consent' }),
    ).not.toBeInTheDocument();
    expect(customersControllerWithdrawWhatsAppConsentV1).not.toHaveBeenCalled();
    const { violations } = await runAxe(container);
    expect(violations).toHaveLength(0);
  });

  it('keeps a persisted synthetic preference visibly marked after capture is unavailable', async () => {
    jest
      .mocked(customersControllerGetCustomerNotificationPreferencesV1)
      .mockResolvedValueOnce(
        readResult({
          preference: {
            channel: 'SMS',
            version: 1,
            source: 'SYNTHETIC_PREVIEW:P4_SMS_SELECTION',
            currentEventId: 'synthetic-preference-event-id',
          },
        }),
      );
    render(<CustomerWhatsAppConsentPanel customerId="p4-synthetic-customer" />);

    expect(
      await screen.findByText(
        'This preference is test data, not customer consent. It cannot authorize messages.',
      ),
    ).toBeVisible();
  });

  it('keeps the existing-customer selection unselected and disabled while capture is unavailable', async () => {
    jest
      .mocked(customersControllerGetCustomerNotificationPreferencesV1)
      .mockResolvedValueOnce(
        readResult({
          preference: null,
          whatsappConsent: {
            status: 'ABSENT',
            authorized: false,
            currentEventId: null,
          },
        }),
      );
    render(<CustomerWhatsAppConsentPanel customerId="p4d-customer" />);

    for (const choice of ['SMS', 'WhatsApp', 'Email', 'None']) {
      const radio = await screen.findByRole('radio', {
        name: new RegExp(choice),
      });
      expect(radio).not.toBeChecked();
      expect(radio).toBeDisabled();
    }
    expect(
      screen.getByRole('button', { name: 'Save notification preference' }),
    ).toBeDisabled();
  });

  it('does not present WhatsApp re-enrolment when synthetic capture is unavailable', async () => {
    jest
      .mocked(customersControllerGetCustomerNotificationPreferencesV1)
      .mockResolvedValueOnce(
        readResult({
          preference: {
            channel: 'WHATSAPP',
            version: 1,
            source: 'P4_TEST',
            currentEventId: 'preference-event-id',
          },
          whatsappConsent: {
            status: 'WITHDRAWN',
            authorized: false,
            currentEventId: 'withdrawn-event-id',
          },
          customerPreferenceCaptureAvailable: true,
          existingCustomerEnrollmentAvailable: false,
          whatsappReenrollmentAvailable: false,
        }),
      );
    render(<CustomerWhatsAppConsentPanel customerId="p4d-customer" />);

    expect(
      await screen.findByText(
        'WhatsApp cannot be re-enabled here. A new customer request is required.',
      ),
    ).toBeVisible();
    expect(
      screen.queryByRole('button', {
        name: 'Start WhatsApp consent re-enrolment',
      }),
    ).not.toBeInTheDocument();
    expect(
      customersControllerReenrollCustomerWhatsAppConsentV1,
    ).not.toHaveBeenCalled();
  });

  it('requires explicit confirmation and preserves preference while reporting reconciliation', async () => {
    jest
      .mocked(customersControllerGetCustomerNotificationPreferencesV1)
      .mockResolvedValueOnce(readResult({ whatsappWithdrawalAvailable: true }));
    jest
      .mocked(customersControllerWithdrawWhatsAppConsentV1)
      .mockResolvedValueOnce({
        status: 200,
        data: {
          data: {
            status: 'APPLIED',
            preferenceChannel: 'WHATSAPP',
            consentStatus: 'WITHDRAWN',
            consentEventId: 'withdrawn-event-id',
            reconciliationRequiredCount: 2,
          },
        },
      } as never);

    render(<CustomerWhatsAppConsentPanel customerId="p4c-customer" />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Withdraw WhatsApp consent' }),
    );
    expect(screen.getByText(/Test mode only/)).toBeVisible();
    expect(screen.getByText(/These are disposable test records/)).toBeVisible();
    expect(
      screen.getByRole('group', {
        name: 'Confirm WhatsApp consent withdrawal',
      }),
    ).toBeVisible();
    expect(customersControllerWithdrawWhatsAppConsentV1).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole('button', { name: 'Confirm WhatsApp withdrawal' }),
    );

    expect(
      await screen.findByText(
        'WhatsApp consent withdrawn. 2 existing messages need follow-up; sent messages cannot be recalled.',
      ),
    ).toBeVisible();
    expect(screen.getByText('Withdrawn')).toBeVisible();
    expect(customersControllerWithdrawWhatsAppConsentV1).toHaveBeenCalledWith(
      'p4c-customer',
      { expectedCurrentEventId: 'active-event-id' },
      expect.anything(),
    );
    expect(
      screen.queryByRole('button', { name: 'Withdraw WhatsApp consent' }),
    ).not.toBeInTheDocument();
  });

  it('refreshes current state when the consent pointer is stale', async () => {
    jest
      .mocked(customersControllerGetCustomerNotificationPreferencesV1)
      .mockResolvedValueOnce(readResult({ whatsappWithdrawalAvailable: true }))
      .mockResolvedValueOnce(
        readResult({
          whatsappConsent: {
            status: 'ACTIVE',
            authorized: true,
            currentEventId: 'new-current-event-id',
          },
          whatsappWithdrawalAvailable: true,
        }),
      );
    jest
      .mocked(customersControllerWithdrawWhatsAppConsentV1)
      .mockResolvedValueOnce({ status: 409, data: {} } as never);

    render(<CustomerWhatsAppConsentPanel customerId="p4c-customer" />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Withdraw WhatsApp consent' }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirm WhatsApp withdrawal' }),
    );

    expect(
      await screen.findByText(
        'Consent changed. Refreshing the current preference…',
      ),
    ).toBeVisible();
    await waitFor(() =>
      expect(
        customersControllerGetCustomerNotificationPreferencesV1,
      ).toHaveBeenCalledTimes(2),
    );
    expect(
      await screen.findByRole('button', { name: 'Withdraw WhatsApp consent' }),
    ).toBeVisible();
    expect(customersControllerWithdrawWhatsAppConsentV1).toHaveBeenCalledWith(
      'p4c-customer',
      { expectedCurrentEventId: 'active-event-id' },
      expect.anything(),
    );
  });

  it('turns off the action when the server reports capture unavailable', async () => {
    jest
      .mocked(customersControllerGetCustomerNotificationPreferencesV1)
      .mockResolvedValueOnce(readResult({ whatsappWithdrawalAvailable: true }));
    jest
      .mocked(customersControllerWithdrawWhatsAppConsentV1)
      .mockResolvedValueOnce({ status: 503, data: {} } as never);

    render(<CustomerWhatsAppConsentPanel customerId="p4c-customer" />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Withdraw WhatsApp consent' }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirm WhatsApp withdrawal' }),
    );

    expect(
      await screen.findByText(
        'Withdrawal was not recorded. Please contact your supervisor.',
      ),
    ).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Withdraw WhatsApp consent' }),
    ).not.toBeInTheDocument();
  });

  it('offers retry after notification preference loading fails', async () => {
    jest
      .mocked(customersControllerGetCustomerNotificationPreferencesV1)
      .mockRejectedValueOnce(new Error('synthetic read failure'))
      .mockResolvedValueOnce(readResult());

    render(<CustomerWhatsAppConsentPanel customerId="p4c-customer" />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Notification preferences could not be loaded.',
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Retry notification preferences' }),
    );

    expect(await screen.findByText('Active')).toBeVisible();
    expect(
      customersControllerGetCustomerNotificationPreferencesV1,
    ).toHaveBeenCalledTimes(2);
  });

  it('keeps confirmation available after a generic withdrawal error', async () => {
    jest
      .mocked(customersControllerGetCustomerNotificationPreferencesV1)
      .mockResolvedValueOnce(readResult({ whatsappWithdrawalAvailable: true }));
    jest
      .mocked(customersControllerWithdrawWhatsAppConsentV1)
      .mockResolvedValueOnce({ status: 500, data: {} } as never);

    render(<CustomerWhatsAppConsentPanel customerId="p4c-customer" />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Withdraw WhatsApp consent' }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirm WhatsApp withdrawal' }),
    );

    expect(
      await screen.findByText(
        'WhatsApp withdrawal could not be recorded (500).',
      ),
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Confirm WhatsApp withdrawal' }),
    ).toBeVisible();
  });

  it('keeps confirmation available after a withdrawal network exception', async () => {
    jest
      .mocked(customersControllerGetCustomerNotificationPreferencesV1)
      .mockResolvedValueOnce(readResult({ whatsappWithdrawalAvailable: true }));
    jest
      .mocked(customersControllerWithdrawWhatsAppConsentV1)
      .mockRejectedValueOnce(new Error('synthetic network failure'));

    render(<CustomerWhatsAppConsentPanel customerId="p4c-customer" />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Withdraw WhatsApp consent' }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirm WhatsApp withdrawal' }),
    );

    expect(
      await screen.findByText(
        'WhatsApp withdrawal could not be recorded. Try again.',
      ),
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Confirm WhatsApp withdrawal' }),
    ).toBeVisible();
  });

  it('discards the prior customer state when the customer changes', async () => {
    jest
      .mocked(customersControllerGetCustomerNotificationPreferencesV1)
      .mockResolvedValueOnce(readResult({ whatsappWithdrawalAvailable: true }))
      .mockResolvedValueOnce(
        readResult({
          whatsappConsent: {
            status: 'WITHDRAWN',
            authorized: false,
            currentEventId: 'other-customer-event',
          },
          whatsappWithdrawalAvailable: false,
        }),
      );

    const view = render(
      <CustomerWhatsAppConsentPanel customerId="first-customer" />,
    );
    expect(await screen.findByText('Active')).toBeVisible();
    view.rerender(
      <CustomerWhatsAppConsentPanel customerId="second-customer" />,
    );

    expect(await screen.findByText('Withdrawn')).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Withdraw WhatsApp consent' }),
    ).not.toBeInTheDocument();
    expect(
      customersControllerGetCustomerNotificationPreferencesV1,
    ).toHaveBeenNthCalledWith(2, 'second-customer', expect.anything());
  });

  it('hides the prior customer consent and action while the next customer preference is loading', async () => {
    type PreferenceResponse = Awaited<
      ReturnType<typeof customersControllerGetCustomerNotificationPreferencesV1>
    >;
    const nextCustomerRead = deferred<PreferenceResponse>();
    jest
      .mocked(customersControllerGetCustomerNotificationPreferencesV1)
      .mockResolvedValueOnce(readResult({ whatsappWithdrawalAvailable: true }))
      .mockReturnValueOnce(nextCustomerRead.promise);

    const view = render(
      <CustomerWhatsAppConsentPanel customerId="first-customer" />,
    );
    expect(await screen.findByText('Active')).toBeVisible();
    view.rerender(
      <CustomerWhatsAppConsentPanel customerId="second-customer" />,
    );

    expect(screen.getByRole('status')).toHaveTextContent(
      'Loading notification preferences…',
    );
    expect(screen.queryByText('Active')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Withdraw WhatsApp consent' }),
    ).not.toBeInTheDocument();
    expect(customersControllerWithdrawWhatsAppConsentV1).not.toHaveBeenCalled();

    await act(async () => {
      nextCustomerRead.resolve(
        readResult({
          whatsappConsent: {
            status: 'WITHDRAWN',
            authorized: false,
            currentEventId: 'second-customer-withdrawn-event',
          },
          whatsappWithdrawalAvailable: false,
        }),
      );
      await nextCustomerRead.promise;
    });
    expect(screen.getByText('Withdrawn')).toBeVisible();
  });

  it('ignores a prior customer withdrawal response while the current customer request is pending', async () => {
    type WithdrawalResponse = Awaited<
      ReturnType<typeof customersControllerWithdrawWhatsAppConsentV1>
    >;
    const firstWithdrawal = deferred<WithdrawalResponse>();
    const secondWithdrawal = deferred<WithdrawalResponse>();
    jest
      .mocked(customersControllerGetCustomerNotificationPreferencesV1)
      .mockResolvedValueOnce(readResult({ whatsappWithdrawalAvailable: true }))
      .mockResolvedValueOnce(
        readResult({
          preference: { channel: 'SMS', version: 2, source: 'P4_TEST' },
          whatsappConsent: {
            status: 'ACTIVE',
            authorized: true,
            currentEventId: 'second-customer-current-event',
          },
          whatsappWithdrawalAvailable: true,
        }),
      );
    jest
      .mocked(customersControllerWithdrawWhatsAppConsentV1)
      .mockReturnValueOnce(firstWithdrawal.promise)
      .mockReturnValueOnce(secondWithdrawal.promise);

    const view = render(
      <CustomerWhatsAppConsentPanel customerId="first-customer" />,
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Withdraw WhatsApp consent' }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirm WhatsApp withdrawal' }),
    );

    view.rerender(
      <CustomerWhatsAppConsentPanel customerId="second-customer" />,
    );
    expect(await screen.findByRole('radio', { name: /SMS/ })).toBeVisible();
    fireEvent.click(
      screen.getByRole('button', { name: 'Withdraw WhatsApp consent' }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirm WhatsApp withdrawal' }),
    );
    expect(
      screen.getByRole('button', { name: 'Recording withdrawal…' }),
    ).toBeDisabled();

    await act(async () => {
      firstWithdrawal.resolve({
        status: 200,
        data: {
          data: {
            status: 'APPLIED',
            preferenceChannel: 'WHATSAPP',
            consentStatus: 'WITHDRAWN',
            consentEventId: 'first-customer-withdrawn-event',
            reconciliationRequiredCount: 0,
          },
        },
      } as never);
      await firstWithdrawal.promise;
    });

    expect(screen.getByRole('radio', { name: /SMS/ })).toBeVisible();
    expect(screen.getByText('Active')).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Recording withdrawal…' }),
    ).toBeDisabled();
    expect(
      screen.queryByText(/WhatsApp consent withdrawn\./),
    ).not.toBeInTheDocument();

    await act(async () => {
      secondWithdrawal.resolve({ status: 500, data: {} } as never);
      await secondWithdrawal.promise;
    });
    expect(
      await screen.findByText(
        'WhatsApp withdrawal could not be recorded (500).',
      ),
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Confirm WhatsApp withdrawal' }),
    ).toBeVisible();
  });

  it('updates the preference with a current pointer and does not send Email', async () => {
    jest
      .mocked(customersControllerGetCustomerNotificationPreferencesV1)
      .mockResolvedValueOnce(
        readResult({
          preference: {
            channel: 'SMS',
            version: 1,
            source: 'P4_TEST',
            currentEventId: 'preference-event-id',
          },
          customerPreferenceCaptureAvailable: true,
        }),
      );
    jest
      .mocked(customersControllerUpdateCustomerNotificationPreferenceV1)
      .mockResolvedValueOnce({
        status: 200,
        data: { data: { status: 'APPLIED' } },
      } as never);

    render(<CustomerWhatsAppConsentPanel customerId="p4d-customer" />);
    fireEvent.click(await screen.findByRole('radio', { name: /Email/ }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Save notification preference' }),
    );

    expect(
      await screen.findByText(
        'Email preference saved for future support. No email was sent.',
      ),
    ).toBeVisible();
    expect(
      customersControllerUpdateCustomerNotificationPreferenceV1,
    ).toHaveBeenCalledWith(
      'p4d-customer',
      { choice: 'EMAIL', expectedCurrentEventId: 'preference-event-id' },
      expect.anything(),
    );
    expect(
      customersControllerEnrollExistingCustomerNotificationPreferenceV1,
    ).not.toHaveBeenCalled();
  });

  it('records an existing-customer None choice through one-time enrollment', async () => {
    jest
      .mocked(customersControllerGetCustomerNotificationPreferencesV1)
      .mockResolvedValueOnce(
        readResult({
          preference: null,
          customerPreferenceCaptureAvailable: true,
          existingCustomerEnrollmentAvailable: true,
          whatsappConsent: {
            status: 'ABSENT',
            authorized: false,
            currentEventId: null,
          },
        }),
      );
    jest
      .mocked(customersControllerEnrollExistingCustomerNotificationPreferenceV1)
      .mockResolvedValueOnce({
        status: 200,
        data: { data: { status: 'APPLIED' } },
      } as never);

    render(<CustomerWhatsAppConsentPanel customerId="p4d-customer" />);
    fireEvent.click(await screen.findByRole('radio', { name: /None/ }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Save notification preference' }),
    );

    expect(
      await screen.findByText('No notification channel was selected.'),
    ).toBeVisible();
    expect(
      customersControllerEnrollExistingCustomerNotificationPreferenceV1,
    ).toHaveBeenCalledWith(
      'p4d-customer',
      { choice: 'NONE' },
      expect.anything(),
    );
  });

  it('uses the dedicated fresh-evidence route to re-enroll withdrawn WhatsApp consent', async () => {
    jest
      .mocked(customersControllerGetCustomerNotificationPreferencesV1)
      .mockResolvedValueOnce(
        readResult({
          customerPreferenceCaptureAvailable: true,
          whatsappReenrollmentAvailable: true,
          whatsappConsent: {
            status: 'WITHDRAWN',
            authorized: false,
            currentEventId: 'withdrawn-event-id',
          },
        }),
      );
    jest
      .mocked(customersControllerReenrollCustomerWhatsAppConsentV1)
      .mockResolvedValueOnce({
        status: 200,
        data: { data: { status: 'APPLIED' } },
      } as never);

    render(<CustomerWhatsAppConsentPanel customerId="p4d-customer" />);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Start WhatsApp consent re-enrolment',
      }),
    );

    expect(
      await screen.findByText(
        'WhatsApp consent was recorded from a separate customer request.',
      ),
    ).toBeVisible();
    expect(
      customersControllerReenrollCustomerWhatsAppConsentV1,
    ).toHaveBeenCalledWith(
      'p4d-customer',
      { expectedCurrentEventId: 'withdrawn-event-id' },
      expect.anything(),
    );
    expect(
      customersControllerUpdateCustomerNotificationPreferenceV1,
    ).not.toHaveBeenCalled();
  });

  it('keeps current-customer success when the older withdrawal fails afterward', async () => {
    type WithdrawalResponse = Awaited<
      ReturnType<typeof customersControllerWithdrawWhatsAppConsentV1>
    >;
    const firstWithdrawal = deferred<WithdrawalResponse>();
    const secondWithdrawal = deferred<WithdrawalResponse>();
    jest
      .mocked(customersControllerGetCustomerNotificationPreferencesV1)
      .mockResolvedValueOnce(readResult({ whatsappWithdrawalAvailable: true }))
      .mockResolvedValueOnce(
        readResult({
          whatsappWithdrawalAvailable: true,
          whatsappConsent: {
            status: 'ACTIVE',
            authorized: true,
            currentEventId: 'second-customer-current-event',
          },
        }),
      );
    jest
      .mocked(customersControllerWithdrawWhatsAppConsentV1)
      .mockReturnValueOnce(firstWithdrawal.promise)
      .mockReturnValueOnce(secondWithdrawal.promise);

    const view = render(
      <CustomerWhatsAppConsentPanel customerId="first-customer" />,
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Withdraw WhatsApp consent' }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirm WhatsApp withdrawal' }),
    );
    view.rerender(
      <CustomerWhatsAppConsentPanel customerId="second-customer" />,
    );
    expect(
      await screen.findByRole('button', { name: 'Withdraw WhatsApp consent' }),
    ).toBeVisible();
    fireEvent.click(
      screen.getByRole('button', { name: 'Withdraw WhatsApp consent' }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirm WhatsApp withdrawal' }),
    );

    await act(async () => {
      secondWithdrawal.resolve({
        status: 200,
        data: {
          data: {
            status: 'APPLIED',
            preferenceChannel: 'WHATSAPP',
            consentStatus: 'WITHDRAWN',
            consentEventId: 'second-customer-withdrawn-event',
            reconciliationRequiredCount: 0,
          },
        },
      } as never);
      await secondWithdrawal.promise;
    });
    expect(screen.getByText('Withdrawn')).toBeVisible();
    expect(
      screen.getByText(
        'WhatsApp consent withdrawn. The current P3-B check reported no submission requiring reconciliation.',
      ),
    ).toBeVisible();

    await act(async () => {
      firstWithdrawal.resolve({ status: 500, data: {} } as never);
      await firstWithdrawal.promise;
    });
    expect(screen.getByText('Withdrawn')).toBeVisible();
    expect(
      screen.getByText(
        'WhatsApp consent withdrawn. The current P3-B check reported no submission requiring reconciliation.',
      ),
    ).toBeVisible();
    expect(
      screen.queryByText('WhatsApp withdrawal could not be recorded (500).'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Withdraw WhatsApp consent' }),
    ).not.toBeInTheDocument();
  });
});
