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
  if (channel === 'EMAIL') return 'Email (future-only)';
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
            ? 'WhatsApp consent was already withdrawn. Existing accepted, in-flight or ambiguous submissions are not recalled; ambiguous outcomes may require reconciliation.'
            : count > 0
              ? `WhatsApp consent withdrawn. ${count} existing submission${count === 1 ? '' : 's'} require reconciliation; they were not recalled.`
              : 'WhatsApp consent withdrawn. The current P3-B check reported no submission requiring reconciliation.',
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
          'Withdrawal is unavailable until an approved customer-request evidence process is configured.',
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
        ? 'Capturing fresh WhatsApp authorization…'
        : 'Saving the customer notification choice…',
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
            'A notification preference was already enrolled. Current state refreshed.',
          );
          setRetryAttempt((attempt) => attempt + 1);
          return;
        }
        setMessage(
          isReenrollment
            ? 'Fresh WhatsApp authorization was recorded. Previous fallback permission was not restored.'
            : currentChoice === 'EMAIL'
              ? 'Email preference saved for future support. No email was sent.'
              : currentChoice === 'NONE'
                ? 'No transactional notification channel was selected.'
                : 'Customer notification preference saved. No message was sent.',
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
        setMessage(
          'Preference capture is unavailable until an approved customer-evidence process is configured.',
        );
        return;
      }
      setMessage(
        `Customer preference could not be saved (${response.status}).`,
      );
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
      <h3 id="profile-whatsapp-preferences-title">
        Transactional notification preferences
      </h3>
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
                ? 'A channel choice requires customer-attributable evidence. Email is preference-only; no email is sent.'
                : 'Preference changes are unavailable until an approved customer-evidence process is configured.'
            }
            onChange={(choice) => setDraft({ customerId, choice })}
          />
          <p className="mt-2 text-sm">
            None records no transactional channel; it does not withdraw separate
            WhatsApp consent or change marketing consent.
          </p>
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
              ? 'Record fresh WhatsApp authorization'
              : 'Save notification preference'}
          </Button>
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
                      consent? This blocks new WhatsApp submissions. Existing
                      accepted or in-flight submissions are not recalled, and
                      the channel will not switch to SMS.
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
                Withdrawal is unavailable until an approved customer-request
                evidence process is configured. Staff confirmation alone is not
                customer evidence.
              </p>
            )
          ) : currentResource.data.whatsappConsent.status === 'WITHDRAWN' ? (
            <p className="mt-3">
              Consent is withdrawn. Existing accepted, in-flight or ambiguous
              submissions are not recalled; ambiguous outcomes may require
              reconciliation. Staff cannot reactivate consent from this profile;
              fresh evidence is required for a separate re-enrolment flow.
            </p>
          ) : (
            <p className="mt-3">
              No active WhatsApp consent is available to withdraw.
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
