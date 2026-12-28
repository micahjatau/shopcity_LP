'use client';

import { useEffect, useRef, useState } from 'react';
import {
  customersControllerEnrollExistingCustomerNotificationPreferenceV1,
  customersControllerGetCustomerNotificationPreferencesV1,
  customersControllerReenrollCustomerWhatsAppConsentV1,
  customersControllerUpdateCustomerNotificationPreferenceV1,
  customersControllerWithdrawWhatsAppConsentV1,
  type CustomersControllerGetCustomerNotificationPreferencesV1200Data,
} from '../../lib/api/generated-client';
import { createApiRequest } from '../../lib/api/request';
import { Button } from '../ui';
import {
  CustomerNotificationChannelSelector,
  type CustomerNotificationChannelChoice,
} from './customer-notification-channel-selector';

function channelLabel(
  channel: 'SMS' | 'WHATSAPP' | 'EMAIL' | 'NONE' | null | undefined,
): string {
  if (channel === 'SMS') return 'SMS';
  if (channel === 'WHATSAPP') return 'WhatsApp';
  if (channel === 'EMAIL') return 'Email';
  if (channel === 'NONE') return 'None';
  return 'No channel selected';
}

type PreferenceResource =
  | Readonly<{ customerId: string; state: 'loading' }>
  | Readonly<{ customerId: string; state: 'error' }>
  | Readonly<{
      customerId: string;
      state: 'ready';
      data: CustomersControllerGetCustomerNotificationPreferencesV1200Data;
    }>;

function consentLabel(
  status: CustomersControllerGetCustomerNotificationPreferencesV1200Data['whatsappConsent']['status'],
): string {
  switch (status) {
    case 'ACTIVE':
      return 'Active';
    case 'WITHDRAWN':
      return 'Withdrawn';
    case 'SUPERSEDED':
      return 'Superseded';
    default:
      return 'Not recorded';
  }
}

export function CustomerWhatsAppConsentPanel({
  customerId,
}: Readonly<{ customerId: string }>) {
  const [resource, setResource] = useState<PreferenceResource>({
    customerId,
    state: 'loading',
  });
  const currentResource: PreferenceResource =
    resource.customerId === customerId
      ? resource
      : { customerId, state: 'loading' };
  const currentPreferences =
    currentResource.state === 'ready' ? currentResource.data : null;
  const [draft, setDraft] = useState<{
    customerId: string;
    choice: CustomerNotificationChannelChoice | null;
  } | null>(null);
  const currentChoice =
    draft?.customerId === customerId
      ? draft.choice
      : (currentPreferences?.preference?.channel ?? null);
  const [retryAttempt, setRetryAttempt] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const requestGenerationRef = useRef(0);

  useEffect(() => {
    const generation = ++requestGenerationRef.current;
    let active = true;
    setBusy(false);
    setResource({ customerId, state: 'loading' });
    void customersControllerGetCustomerNotificationPreferencesV1(
      customerId,
      createApiRequest({ csrf: true }),
    )
      .then((response) => {
        if (!active) return;
        if (response.status !== 200 || !response.data.data) {
          setResource({ customerId, state: 'error' });
          return;
        }
        setResource({
          customerId,
          state: 'ready',
          data: response.data.data,
        });
        setDraft({
          customerId,
          choice: response.data.data.preference?.channel ?? null,
        });
      })
      .catch(() => {
        if (!active) return;
        setResource({ customerId, state: 'error' });
      });
    return () => {
      active = false;
      if (requestGenerationRef.current === generation) {
        requestGenerationRef.current += 1;
      }
    };
  }, [customerId, retryAttempt]);

  useEffect(() => {
    setConfirming(false);
    setMessage('');
  }, [customerId]);

  async function confirmWithdrawal() {
    const expectedCurrentEventId =
      currentPreferences?.whatsappConsent.currentEventId;
    if (
      !currentPreferences?.whatsappWithdrawalAvailable ||
      !expectedCurrentEventId ||
      busy
    ) {
      return;
    }

    const requestGeneration = requestGenerationRef.current;
    const requestCustomerId = customerId;
    setBusy(true);
    setMessage('Recording customer-requested WhatsApp withdrawal…');
    try {
      const response = await customersControllerWithdrawWhatsAppConsentV1(
        requestCustomerId,
        { expectedCurrentEventId },
        createApiRequest({ csrf: true }),
      );
      if (requestGenerationRef.current !== requestGeneration) return;
      if (response.status === 200) {
        const result = response.data.data;
        setResource((current) =>
          current.customerId === requestCustomerId && current.state === 'ready'
            ? {
                customerId: requestCustomerId,
                state: 'ready',
                data: {
                  ...current.data,
                  whatsappConsent: {
                    ...current.data.whatsappConsent,
                    status: result.consentStatus,
                    authorized: result.consentStatus === 'ACTIVE',
                    currentEventId:
                      result.consentEventId ??
                      current.data.whatsappConsent.currentEventId,
                  },
                  preference: current.data.preference
                    ? {
                        ...current.data.preference,
                        channel: result.preferenceChannel,
                      }
                    : null,
                  whatsappWithdrawalAvailable: false,
                },
              }
            : current,
        );
        const count = result.reconciliationRequiredCount;
        setMessage(
          result.status === 'ALREADY_APPLIED'
            ? 'WhatsApp consent was already withdrawn. Messages already sent or in progress cannot be recalled.'
            : count > 0
              ? `WhatsApp consent withdrawn. ${count} existing message${count === 1 ? '' : 's'} need follow-up; sent messages cannot be recalled.`
              : 'WhatsApp consent withdrawn. Messages already sent or in progress cannot be recalled.',
        );
        setConfirming(false);
        return;
      }
      if (response.status === 409) {
        setMessage('Consent changed. Refreshing the current preference…');
        setConfirming(false);
        setResource({ customerId: requestCustomerId, state: 'loading' });
        setRetryAttempt((attempt) => attempt + 1);
        return;
      }
      if (response.status === 503) {
        setResource((current) =>
          current.customerId === requestCustomerId && current.state === 'ready'
            ? {
                ...current,
                data: {
                  ...current.data,
                  whatsappWithdrawalAvailable: false,
                },
              }
            : current,
        );
        setMessage(
          'Withdrawal was not recorded. Please contact your supervisor.',
        );
        setConfirming(false);
        return;
      }
      setMessage(
        `WhatsApp withdrawal could not be recorded (${response.status}).`,
      );
    } catch {
      if (requestGenerationRef.current === requestGeneration) {
        setMessage('WhatsApp withdrawal could not be recorded. Try again.');
      }
    } finally {
      if (requestGenerationRef.current === requestGeneration) {
        setBusy(false);
      }
    }
  }

  async function savePreference() {
    const preferences = currentPreferences;
    if (
      !preferences?.customerPreferenceCaptureAvailable ||
      !currentChoice ||
      busy
    ) {
      return;
    }

    const requestGeneration = requestGenerationRef.current;
    const requestCustomerId = customerId;
    const isReenrollment =
      currentChoice === 'WHATSAPP' &&
      ['WITHDRAWN', 'SUPERSEDED'].includes(preferences.whatsappConsent.status);
    if (isReenrollment && !preferences.whatsappReenrollmentAvailable) return;

    setBusy(true);
    setMessage(
      isReenrollment
        ? 'Recording the new customer request…'
        : 'Saving notification preference…',
    );
    try {
      const response = isReenrollment
        ? await customersControllerReenrollCustomerWhatsAppConsentV1(
            requestCustomerId,
            {
              expectedCurrentEventId:
                preferences.whatsappConsent.currentEventId!,
            },
            createApiRequest({ csrf: true }),
          )
        : !preferences.preference?.currentEventId
          ? await customersControllerEnrollExistingCustomerNotificationPreferenceV1(
              requestCustomerId,
              { choice: currentChoice },
              createApiRequest({ csrf: true }),
            )
          : await customersControllerUpdateCustomerNotificationPreferenceV1(
              requestCustomerId,
              {
                choice: currentChoice,
                expectedCurrentEventId: preferences.preference.currentEventId,
              },
              createApiRequest({ csrf: true }),
            );

      if (requestGenerationRef.current !== requestGeneration) return;
      if (response.status === 200) {
        if (
          response.data.data.status === 'ALREADY_APPLIED' &&
          !isReenrollment
        ) {
          setMessage(
            'A preference already exists. The current setting was refreshed.',
          );
          setRetryAttempt((attempt) => attempt + 1);
          return;
        }
        setMessage(
          isReenrollment
            ? 'WhatsApp consent was recorded from a separate customer request.'
            : currentChoice === 'EMAIL'
              ? 'Email preference saved for future use. No email was sent.'
              : currentChoice === 'NONE'
                ? 'No notification channel was selected.'
                : 'Notification preference saved. No message was sent.',
        );
        setRetryAttempt((attempt) => attempt + 1);
        return;
      }
      if (response.status === 409) {
        setMessage(
          'The customer preference changed. Refreshing current state…',
        );
        setRetryAttempt((attempt) => attempt + 1);
        return;
      }
      if (response.status === 503) {
        setMessage('Preference was not saved. Please contact your supervisor.');
        return;
      }
      setMessage('Notification preference could not be saved. Try again.');
    } catch {
      if (requestGenerationRef.current === requestGeneration) {
        setMessage('Customer preference could not be saved. Try again.');
      }
    } finally {
      if (requestGenerationRef.current === requestGeneration) {
        setBusy(false);
      }
    }
  }

  const canSavePreference = Boolean(
    currentPreferences?.customerPreferenceCaptureAvailable &&
    currentChoice &&
    (currentChoice === 'WHATSAPP' &&
    ['WITHDRAWN', 'SUPERSEDED'].includes(
      currentPreferences.whatsappConsent.status,
    )
      ? currentPreferences.whatsappReenrollmentAvailable
      : currentPreferences.preference?.channel !== currentChoice),
  );

  return (
    <section
      className="supervisor-profile-card"
      aria-labelledby="profile-whatsapp-preferences-title"
      aria-busy={resource.customerId === customerId && busy}
    >
      <h3 id="profile-whatsapp-preferences-title">Notification preferences</h3>
      {currentResource.state === 'loading' ? (
        <p role="status">Loading notification preferences…</p>
      ) : currentResource.state === 'error' ? (
        <div role="alert">
          <p>Notification preferences could not be loaded.</p>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setRetryAttempt((attempt) => attempt + 1)}
          >
            Retry notification preferences
          </Button>
        </div>
      ) : (
        <>
          {currentResource.data.customerPreferenceCaptureAvailable ||
          currentResource.data.existingCustomerEnrollmentAvailable ||
          currentResource.data.whatsappWithdrawalAvailable ||
          currentResource.data.whatsappReenrollmentAvailable ? (
            <div
              role="status"
              aria-live="polite"
              className="mb-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
            >
              Test mode only. These are disposable test records. This does not
              record valid real consent or send messages.
            </div>
          ) : null}
          {currentResource.data.preference?.source?.startsWith(
            'SYNTHETIC_PREVIEW:',
          ) ? (
            <p
              role="status"
              aria-live="polite"
              className="mb-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
            >
              This preference is test data, not customer consent. It cannot
              authorize messages.
            </p>
          ) : null}
          <dl className="supervisor-profile-consent-grid">
            <div>
              <dt>Current notification preference</dt>
              <dd>{channelLabel(currentResource.data.preference?.channel)}</dd>
            </div>
            <div>
              <dt>WhatsApp consent</dt>
              <dd>
                {consentLabel(currentResource.data.whatsappConsent.status)}
              </dd>
            </div>
          </dl>
          <CustomerNotificationChannelSelector
            id={`customer-notification-channel-${customerId}`}
            name={`customer-notification-channel-${customerId}`}
            value={currentChoice}
            disabled={
              busy || !currentResource.data.customerPreferenceCaptureAvailable
            }
            helpText={
              currentResource.data.customerPreferenceCaptureAvailable
                ? 'Test preferences only. Email is saved for future use; no email is sent.'
                : 'Preferences cannot be changed right now.'
            }
            onChange={(choice) => setDraft({ customerId, choice })}
          />
          <p className="mt-2 text-sm">
            None means no notification channel. It does not change marketing
            choices or withdraw WhatsApp consent.
          </p>
          {currentChoice === 'WHATSAPP' &&
          ['WITHDRAWN', 'SUPERSEDED'].includes(
            currentResource.data.whatsappConsent.status,
          ) &&
          !currentResource.data.whatsappReenrollmentAvailable ? (
            <p className="mt-2 text-sm">
              WhatsApp cannot be re-enabled here. A new customer request is
              required.
            </p>
          ) : (
            <Button
              type="button"
              variant="secondary"
              disabled={busy || !canSavePreference}
              onClick={() => void savePreference()}
            >
              {currentChoice === 'WHATSAPP' &&
              ['WITHDRAWN', 'SUPERSEDED'].includes(
                currentResource.data.whatsappConsent.status,
              )
                ? 'Start WhatsApp consent re-enrolment'
                : 'Save notification preference'}
            </Button>
          )}
          {currentResource.data.whatsappConsent.status === 'ACTIVE' ? (
            currentResource.data.whatsappWithdrawalAvailable ? (
              <div className="mt-3">
                {confirming ? (
                  <div
                    role="group"
                    aria-label="Confirm WhatsApp consent withdrawal"
                    className="grid gap-2"
                  >
                    <p>
                      Record the customer&apos;s request to withdraw WhatsApp
                      consent? This stops new WhatsApp messages. Messages
                      already sent or in progress cannot be recalled.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => setConfirming(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        variant="danger"
                        disabled={busy}
                        onClick={() => void confirmWithdrawal()}
                      >
                        {busy
                          ? 'Recording withdrawal…'
                          : 'Confirm WhatsApp withdrawal'}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="danger"
                    disabled={busy}
                    onClick={() => setConfirming(true)}
                  >
                    Withdraw WhatsApp consent
                  </Button>
                )}
              </div>
            ) : (
              <p className="mt-3">
                Withdrawal is not available here. Please contact your
                supervisor.
              </p>
            )
          ) : currentResource.data.whatsappConsent.status === 'WITHDRAWN' ? (
            <p className="mt-3">
              WhatsApp consent is withdrawn. A new customer request is required
              before it can be re-enabled.
            </p>
          ) : (
            <p className="mt-3">
              There is no active WhatsApp consent to withdraw.
            </p>
          )}
          {message ? (
            <p role="status" aria-live="polite" className="mt-3">
              {message}
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}
