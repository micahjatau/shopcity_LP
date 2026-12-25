'use client';

import { useRef, useState, type Dispatch, type SetStateAction } from 'react';
import {
  customersControllerCreateCustomerV1,
  customersControllerUpdateCustomerV1,
  type CreateCustomerDto,
  type CustomerRegistrationNotificationIntentDtoSmsFallbackNotificationTypesItem,
  type UpdateCustomerDto,
} from '../../lib/api/generated-client';
import { createApiRequest } from '../../lib/api/request';

export type CustomerRegistrationFormState = {
  fullName: string;
  phone: string;
  email: string;
  cardSerialNumber: string;
  isStaff: boolean;
  loyaltyConsent: boolean;
  marketingOptIn: boolean;
  notificationChoice?: 'SMS' | 'WHATSAPP' | 'EMAIL' | 'NOT_SELECTED' | null;
  whatsappConsent?: boolean;
  smsFallbackNotificationTypes?: CustomerRegistrationNotificationIntentDtoSmsFallbackNotificationTypesItem[];
};

type RegistrationMode = 'create' | 'update';

type CustomerRegistrationControllerProps = {
  form: CustomerRegistrationFormState;
  setForm: Dispatch<SetStateAction<CustomerRegistrationFormState>>;
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
  search: () => Promise<void>;
  reloadSelectedCustomer: () => Promise<void>;
  notificationCaptureEnabled?: boolean;
};

export function useCustomerRegistrationController({
  form,
  setForm,
  selectedId,
  setSelectedId,
  search,
  reloadSelectedCustomer,
  notificationCaptureEnabled = false,
}: CustomerRegistrationControllerProps) {
  const [message, setMessage] = useState(
    'Register a customer or select one to edit their profile.',
  );
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const createIdempotencyKey = useRef<string | null>(null);
  const createIdempotencyFingerprint = useRef<string | null>(null);

  async function saveCustomer(mode: RegistrationMode) {
    if (busyRef.current) return;
    const basePayload = {
      fullName: form.fullName.trim(),
      phone: form.phone.trim(),
      ...(form.email.trim() ? { email: form.email.trim() } : {}),
      ...(mode === 'update' ? { isStaff: form.isStaff } : {}),
    };

    if (!basePayload.fullName || !basePayload.phone) {
      setMessage('Full name and phone are required.');
      return;
    }
    if (mode === 'create' && !form.cardSerialNumber.trim()) {
      setMessage('Initial card serial number is required.');
      return;
    }
    if (mode === 'create' && form.loyaltyConsent !== true) {
      setMessage('Loyalty-service consent is required.');
      return;
    }
    if (mode === 'update' && !selectedId) {
      setMessage('Select a customer before editing.');
      return;
    }

    const smsFallbackNotificationTypes =
      form.smsFallbackNotificationTypes ?? [];
    const createPayload = {
      ...basePayload,
      cardSerialNumber: form.cardSerialNumber.trim(),
      loyaltyConsent: form.loyaltyConsent === true,
      marketingOptIn: form.marketingOptIn === true,
      ...(notificationCaptureEnabled && form.notificationChoice
        ? {
            notificationRegistration: {
              choice: form.notificationChoice,
              ...(form.notificationChoice === 'WHATSAPP'
                ? {
                    whatsappConsent: form.whatsappConsent === true,
                    ...(smsFallbackNotificationTypes.length
                      ? { smsFallbackNotificationTypes }
                      : {}),
                  }
                : {}),
            },
          }
        : {}),
    };
    const createFingerprint = JSON.stringify(createPayload);
    if (
      mode === 'create' &&
      createIdempotencyFingerprint.current !== createFingerprint
    ) {
      createIdempotencyFingerprint.current = createFingerprint;
      createIdempotencyKey.current = null;
    }

    busyRef.current = true;
    setBusy(true);
    setMessage(
      mode === 'create' ? 'Registering customer…' : 'Saving customer profile…',
    );
    try {
      const response =
        mode === 'create'
          ? await customersControllerCreateCustomerV1(
              createPayload satisfies CreateCustomerDto,
              createApiRequest({
                csrf: true,
                idempotencyKey:
                  createIdempotencyKey.current ??
                  (createIdempotencyKey.current = crypto.randomUUID()),
              }),
            )
          : await customersControllerUpdateCustomerV1(
              selectedId!,
              basePayload satisfies UpdateCustomerDto,
              createApiRequest({
                csrf: true,
                idempotencyKey: crypto.randomUUID(),
              }),
            );
      const successStatus = mode === 'create' ? 201 : 200;
      if (response.status !== successStatus) {
        setMessage(
          response.status === 503 &&
            mode === 'create' &&
            form.notificationChoice
            ? 'Notification capture is unavailable; customer registration was not saved. Clear the notification choice to continue without it.'
            : `${mode === 'create' ? 'Registration' : 'Profile update'} unavailable (${response.status}).`,
        );
        return;
      }

      const record = response.data.data as { id?: string };
      setMessage(
        mode === 'create' ? 'Customer registered.' : 'Customer profile saved.',
      );
      if (mode === 'create') {
        createIdempotencyKey.current = null;
        createIdempotencyFingerprint.current = null;
        if (record.id) setSelectedId(record.id);
      }
      await search();
      if (mode === 'update') await reloadSelectedCustomer();
    } catch {
      setMessage(
        mode === 'create'
          ? 'Registration did not return confirmation. Keep the details unchanged and retry to resolve the result safely.'
          : 'Profile update unavailable.',
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return { busy, message, saveCustomer, setForm, setMessage };
}
