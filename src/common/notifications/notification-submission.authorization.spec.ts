import { isValidCustomerAuthorizationAttribution } from './notification-submission.service';

describe('P6 real-customer authorization attribution', () => {
  it.each([
    ['CUSTOMER_DIRECT', true, true],
    ['STAFF_ASSISTED', true, true],
    ['CUSTOMER_DIRECT', false, false],
    ['STAFF_ASSISTED', false, false],
    ['SYSTEM', false, false],
    ['SYSTEM', true, false],
    ['UNKNOWN', true, false],
  ])(
    'returns %s/%s -> %s',
    (captureMethod, directCustomerEvidence, expected) => {
      expect(
        isValidCustomerAuthorizationAttribution(
          captureMethod,
          directCustomerEvidence,
        ),
      ).toBe(expected);
    },
  );
});
