'use client';

export type CustomerNotificationChannelChoice =
  'SMS' | 'WHATSAPP' | 'EMAIL' | 'NONE';

const choices: ReadonlyArray<{
  value: CustomerNotificationChannelChoice;
  label: string;
  description: string;
}> = [
  {
    value: 'SMS',
    label: 'SMS',
    description: 'Use SMS for transactional notifications.',
  },
  {
    value: 'WHATSAPP',
    label: 'WhatsApp',
    description:
      'Requires separate customer consent and current eligibility; this choice is not consent.',
  },
  {
    value: 'EMAIL',
    label: 'Email',
    description:
      'Preference only for a future channel. No email notifications are sent.',
  },
  {
    value: 'NONE',
    label: 'None',
    description: 'Choose no transactional notification channel.',
  },
];

export function CustomerNotificationChannelSelector({
  id,
  name,
  value,
  onChange,
  disabled = false,
  title = 'Transactional notification preference',
  helpText = 'No channel is selected until the customer makes a choice.',
}: Readonly<{
  id: string;
  name: string;
  value: CustomerNotificationChannelChoice | null;
  onChange: (choice: CustomerNotificationChannelChoice) => void;
  disabled?: boolean;
  title?: string;
  helpText?: string;
}>) {
  const helpId = `${id}-help`;

  return (
    <fieldset
      className="customer-notification-channel-selector"
      aria-describedby={helpId}
      disabled={disabled}
    >
      <legend>{title}</legend>
      <p id={helpId}>{helpText}</p>
      {choices.map((choice) => {
        const inputId = `${id}-${choice.value.toLowerCase()}`;
        return (
          <label
            className="customer-notification-channel-selector__option"
            htmlFor={inputId}
            aria-label={`${choice.label}. ${choice.description}`}
            key={choice.value}
          >
            <input
              id={inputId}
              type="radio"
              name={name}
              value={choice.value}
              checked={value === choice.value}
              onChange={() => onChange(choice.value)}
            />
            <span>
              <strong>{choice.label}</strong>
              <small>{choice.description}</small>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
