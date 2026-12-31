import { act, fireEvent, render, screen } from '@testing-library/react';
import { CustomerRegistrationFlow } from '../components/workflows/customer-registration-flow';
import {
  customersControllerCreateCustomerV1,
  customersControllerRegistrationNotificationCaptureStatusV1,
} from '../lib/api/generated-client';

jest.mock('../lib/api/generated-client', () => ({
  customersControllerCreateCustomerV1: jest.fn(),
  customersControllerRegistrationNotificationCaptureStatusV1: jest.fn(),
}));

describe('CustomerRegistrationFlow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(customersControllerCreateCustomerV1).mockReset();
    jest
      .mocked(customersControllerRegistrationNotificationCaptureStatusV1)
      .mockReset()
      .mockResolvedValue({
        status: 200,
        data: {
          data: { registrationNotificationCaptureAvailable: false },
        },
      } as never);
  });

  async function renderFlow() {
    render(<CustomerRegistrationFlow backHref="/supervisor/customers" />);
    await act(async () => {
      await Promise.resolve();
    });
  }

  function fillDetails() {
    fireEvent.change(screen.getByLabelText('Customer full name'), {
      target: { value: 'Ada Shopper' },
    });
    fireEvent.change(screen.getByLabelText('Customer phone'), {
      target: { value: '+2348000000000' },
    });
    fireEvent.change(screen.getByLabelText('Initial card serial number'), {
      target: { value: 'CARD-001' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Proceed' }));
  }

  function acceptAndReview(marketingOptIn = false) {
    fireEvent.click(
      screen.getByLabelText('Loyalty service consent (required)'),
    );
    if (marketingOptIn) {
      fireEvent.click(screen.getByLabelText('Marketing opt-in (optional)'));
    }
    fireEvent.click(screen.getByRole('button', { name: 'Proceed' }));
  }

  it('requires customer details and required loyalty consent before review or mutation', async () => {
    await renderFlow();
    fireEvent.click(screen.getByRole('button', { name: 'Proceed' }));
    expect(screen.getByLabelText('Customer full name')).toBeInvalid();
    expect(screen.getByLabelText('Customer phone')).toBeInvalid();
    expect(screen.getByLabelText('Initial card serial number')).toBeInvalid();
    expect(customersControllerCreateCustomerV1).not.toHaveBeenCalled();

    fillDetails();
    expect(
      screen.getByRole('heading', { name: 'Consent' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Proceed' }));
    expect(screen.getByRole('status')).toHaveTextContent(
      'Loyalty-service consent is required.',
    );
    expect(customersControllerCreateCustomerV1).not.toHaveBeenCalled();
  });

  it('keeps notification intent absent and registration available when capture is off', async () => {
    jest.mocked(customersControllerCreateCustomerV1).mockResolvedValueOnce({
      status: 201,
      data: { data: { id: 'customer-default-off' } },
    } as never);
    await renderFlow();
    expect(screen.queryByText('Test mode only')).not.toBeInTheDocument();
    fillDetails();
    acceptAndReview();
    expect(screen.getByRole('heading', { name: 'Review' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Register customer' }));
    await screen.findByRole('heading', { name: 'Registration successful' });
    const request = jest.mocked(customersControllerCreateCustomerV1).mock
      .calls[0][0];
    expect(request).not.toHaveProperty('notificationRegistration');
  });

  it('reviews consent choices and submits them to the API', async () => {
    jest.mocked(customersControllerCreateCustomerV1).mockResolvedValueOnce({
      status: 201,
      data: { data: { id: 'customer-1' } },
    } as never);
    await renderFlow();
    fillDetails();
    acceptAndReview(true);

    expect(screen.getByRole('heading', { name: 'Review' })).toBeInTheDocument();
    expect(screen.getByText('Loyalty service consent')).toBeInTheDocument();
    expect(screen.getAllByText('Granted')).toHaveLength(2);
    expect(screen.getByText('Marketing opt-in')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Register customer' }));
    await screen.findByRole('heading', { name: 'Registration successful' });
    expect(customersControllerCreateCustomerV1).toHaveBeenCalledWith(
      expect.objectContaining({
        fullName: 'Ada Shopper',
        phone: '+2348000000000',
        cardSerialNumber: 'CARD-001',
        loyaltyConsent: true,
        marketingOptIn: true,
      }),
      expect.anything(),
    );
  });

  it('keeps the channel radios simple and blocks WhatsApp without separate customer consent', async () => {
    jest
      .mocked(customersControllerRegistrationNotificationCaptureStatusV1)
      .mockResolvedValueOnce({
        status: 200,
        data: {
          data: { registrationNotificationCaptureAvailable: true },
        },
      } as never);

    await renderFlow();
    fillDetails();
    await screen.findByText('Test mode only');
    expect(screen.getByText(/These are disposable test records/)).toBeVisible();
    fireEvent.click(
      screen.getByLabelText('Loyalty service consent (required)'),
    );
    expect(screen.getByRole('radio', { name: /SMS/ })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: /WhatsApp/ })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: /Email/ })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: /None/ })).not.toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: /WhatsApp/ }));
    expect(screen.getByRole('radio', { name: /WhatsApp/ })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Proceed' }));
    expect(
      screen.getByRole('heading', { name: 'Consent' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'WhatsApp needs separate customer consent',
    );
    expect(customersControllerCreateCustomerV1).not.toHaveBeenCalled();
  });

  it('keeps the form open and reports a fail-closed capture error', async () => {
    jest
      .mocked(customersControllerRegistrationNotificationCaptureStatusV1)
      .mockResolvedValueOnce({
        status: 200,
        data: {
          data: { registrationNotificationCaptureAvailable: true },
        },
      } as never);
    jest.mocked(customersControllerCreateCustomerV1).mockResolvedValueOnce({
      status: 503,
      data: { data: {} },
    } as never);
    await renderFlow();
    fillDetails();
    await screen.findByText('Test mode only');
    fireEvent.click(
      screen.getByLabelText('Loyalty service consent (required)'),
    );
    fireEvent.click(screen.getByRole('radio', { name: /SMS/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Proceed' }));
    fireEvent.click(screen.getByRole('button', { name: 'Register customer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Notification capture is unavailable',
    );
    expect(screen.getByRole('heading', { name: 'Review' })).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Registration successful' }),
    ).not.toBeInTheDocument();
  });

  it('records an explicit refusal without blocking registration', async () => {
    jest
      .mocked(customersControllerRegistrationNotificationCaptureStatusV1)
      .mockResolvedValueOnce({
        status: 200,
        data: {
          data: { registrationNotificationCaptureAvailable: true },
        },
      } as never);
    jest.mocked(customersControllerCreateCustomerV1).mockResolvedValueOnce({
      status: 201,
      data: { data: { id: 'customer-declined' } },
    } as never);

    await renderFlow();
    fillDetails();
    fireEvent.click(
      screen.getByLabelText('Loyalty service consent (required)'),
    );
    fireEvent.click(screen.getByLabelText('Marketing opt-in (optional)'));
    await screen.findByText('Test mode only');
    fireEvent.click(
      screen.getByRole('radio', {
        name: /None/,
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Proceed' }));
    expect(
      screen.getByText('None selected; no notification channel'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Register customer' }));
    await screen.findByRole('heading', { name: 'Registration successful' });
    expect(customersControllerCreateCustomerV1).toHaveBeenCalledWith(
      expect.objectContaining({
        marketingOptIn: true,
        notificationRegistration: { choice: 'NOT_SELECTED' },
      }),
      expect.anything(),
    );
  });

  it('records Email as a preference-only choice without WhatsApp consent or email delivery', async () => {
    jest
      .mocked(customersControllerRegistrationNotificationCaptureStatusV1)
      .mockResolvedValueOnce({
        status: 200,
        data: {
          data: { registrationNotificationCaptureAvailable: true },
        },
      } as never);
    jest.mocked(customersControllerCreateCustomerV1).mockResolvedValueOnce({
      status: 201,
      data: { data: { id: 'customer-email-preference' } },
    } as never);

    await renderFlow();
    fillDetails();
    fireEvent.click(
      screen.getByLabelText('Loyalty service consent (required)'),
    );
    fireEvent.click(screen.getByLabelText('Marketing opt-in (optional)'));
    await screen.findByText('Test mode only');
    fireEvent.click(screen.getByRole('radio', { name: /Email/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Proceed' }));
    expect(
      screen.getByText('Email selected; no email is sent'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Register customer' }));
    await screen.findByRole('heading', { name: 'Registration successful' });

    expect(customersControllerCreateCustomerV1).toHaveBeenCalledWith(
      expect.objectContaining({
        marketingOptIn: true,
        notificationRegistration: { choice: 'EMAIL' },
      }),
      expect.anything(),
    );
  });

  it('records SMS as a preference-only choice without WhatsApp consent', async () => {
    jest
      .mocked(customersControllerRegistrationNotificationCaptureStatusV1)
      .mockResolvedValueOnce({
        status: 200,
        data: {
          data: { registrationNotificationCaptureAvailable: true },
        },
      } as never);
    jest.mocked(customersControllerCreateCustomerV1).mockResolvedValueOnce({
      status: 201,
      data: { data: { id: 'customer-sms-preference' } },
    } as never);

    await renderFlow();
    fillDetails();
    fireEvent.click(
      screen.getByLabelText('Loyalty service consent (required)'),
    );
    await screen.findByText('Test mode only');
    fireEvent.click(screen.getByRole('radio', { name: /SMS/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Proceed' }));
    fireEvent.click(screen.getByRole('button', { name: 'Register customer' }));
    await screen.findByRole('heading', { name: 'Registration successful' });

    expect(customersControllerCreateCustomerV1).toHaveBeenCalledWith(
      expect.objectContaining({
        notificationRegistration: { choice: 'SMS' },
      }),
      expect.anything(),
    );
    const request = jest.mocked(customersControllerCreateCustomerV1).mock
      .calls[0][0] as Record<string, unknown>;
    expect(request.notificationRegistration).toEqual({ choice: 'SMS' });
    expect(request).not.toHaveProperty('whatsappConsent');
    expect(request).not.toHaveProperty('smsFallbackNotificationTypes');
  });

  it('leaves preference unset when capture is available but the choice is cleared', async () => {
    jest
      .mocked(customersControllerRegistrationNotificationCaptureStatusV1)
      .mockResolvedValueOnce({
        status: 200,
        data: {
          data: { registrationNotificationCaptureAvailable: true },
        },
      } as never);
    jest.mocked(customersControllerCreateCustomerV1).mockResolvedValueOnce({
      status: 201,
      data: { data: { id: 'customer-unset' } },
    } as never);

    await renderFlow();
    fillDetails();
    fireEvent.click(
      screen.getByLabelText('Loyalty service consent (required)'),
    );
    await screen.findByText('Test mode only');
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Clear choice',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Proceed' }));
    expect(screen.getByText('No choice saved')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Register customer' }));
    await screen.findByRole('heading', { name: 'Registration successful' });
    expect(customersControllerCreateCustomerV1).toHaveBeenCalledWith(
      expect.not.objectContaining({
        notificationRegistration: expect.anything(),
      }),
      expect.anything(),
    );
  });

  it('prevents duplicate submission and exposes a pending state', async () => {
    let resolveRequest!: (value: {
      status: number;
      data: { data: { id: string } };
    }) => void;
    const pendingResponse = new Promise<{
      status: number;
      data: { data: { id: string } };
    }>((resolve) => {
      resolveRequest = resolve;
    });
    jest
      .mocked(customersControllerCreateCustomerV1)
      .mockReturnValueOnce(pendingResponse as never);

    await renderFlow();
    fillDetails();
    acceptAndReview();
    const submit = screen.getByRole('button', { name: 'Register customer' });
    fireEvent.click(submit);
    expect(submit).toBeDisabled();
    expect(submit).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(submit);
    expect(customersControllerCreateCustomerV1).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveRequest({
        status: 201,
        data: { data: { id: 'customer-pending' } },
      });
      await pendingResponse;
    });
    await screen.findByRole('heading', { name: 'Registration successful' });
  });

  it('preserves one idempotency key across an uncertain retry and never falsely succeeds', async () => {
    jest
      .mocked(customersControllerCreateCustomerV1)
      .mockResolvedValueOnce({ status: 503, data: { data: {} } } as never)
      .mockResolvedValueOnce({
        status: 201,
        data: { data: { id: 'customer-retry' } },
      } as never);
    await renderFlow();
    fillDetails();
    acceptAndReview();
    fireEvent.click(screen.getByRole('button', { name: 'Register customer' }));
    expect(
      await screen.findByText('Registration unavailable (503).', {
        selector: 'p[role="status"]',
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Registration successful' }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Register customer' }));
    await screen.findByRole('heading', { name: 'Registration successful' });

    const calls = jest.mocked(customersControllerCreateCustomerV1).mock.calls;
    expect(calls).toHaveLength(2);
    const firstKey = (
      calls[0][1] as RequestInit & { headers: Record<string, string> }
    ).headers['idempotency-key'];
    const retryKey = (
      calls[1][1] as RequestInit & { headers: Record<string, string> }
    ).headers['idempotency-key'];
    expect(retryKey).toBe(firstKey);
    expect(calls[0][0]).toMatchObject({
      loyaltyConsent: true,
      marketingOptIn: false,
    });
  });
});
