export const categories = ['cashier', 'supervisor', 'admin'] as const;
export type Category = (typeof categories)[number];
export type Guide = {
  category: Category;
  slug: string;
  title: string;
  keywords: string;
  steps: string[];
};
export const guides: Guide[] = [
  {
    category: 'cashier',
    slug: 'overview',
    title: 'Use the cashier overview',
    keywords:
      'dashboard recent transactions today activity receipts purchases redemptions find customer',
    steps: [
      'Open the cashier overview. Under Today’s Activity, check Receipts loaded, Purchases captured, Credit issued, and Redemptions. These figures describe the activity returned for today; Credit issued may show — while activity is unavailable or still pending.',
      'In Recent Transactions, enter a customer name or receipt number in Search recent transactions. The list narrows to matching loaded activity; if nothing matches, try another name or receipt number.',
      'Choose View today’s transactions to open the Transactions page for today’s cashier activity, or choose Find Customer to search customer profiles and cards.',
      'Register Customer is unavailable to cashier accounts. Ask a supervisor or administrator to register a customer; do not use someone else’s account.',
    ],
  },
  {
    category: 'cashier',
    slug: 'find-customer',
    title: 'Find a customer',
    keywords: 'lookup search card scan balance profile phone name',
    steps: [
      'Choose Find Customer. In Customer search, enter at least two characters from the customer’s name, phone number, or card serial. Choose Search; the page also shows recent customer profiles when the search is empty.',
      'Check the result’s customer name, masked phone, card status, and available balance. Use the result’s View profile link to inspect the customer profile. Cashier access does not provide customer registration or card-management actions.',
      'To continue a purchase or redemption, open Capture Purchase or Redeem Credit and find the customer there. Search by phone, card serial, or name, or choose Scan to focus the input and scan/type the card serial. Use an active card and make sure the matched customer is the person at the till.',
      'If the card is not active, the customer or balance cannot be verified, or no matching profile appears, do not continue with that card. Ask a supervisor for help; cashier access cannot register a customer or change card status.',
    ],
  },
  {
    category: 'cashier',
    slug: 'registration-access',
    title: 'Customer registration access',
    keywords:
      'register customer permissions supervisor administrator cashier unavailable',
    steps: [
      'On the cashier overview, Register Customer is shown as unavailable. Cashier accounts cannot register or edit customer profiles.',
      'Ask a supervisor or administrator to register the customer from the Customers workspace. Do not borrow another staff member’s account or try to work around the role restriction.',
      'After the profile is available, use Find Customer to check the customer and card details. Continue only when the correct active card is verified.',
    ],
  },
  {
    category: 'cashier',
    slug: 'capture-purchase',
    title: 'Capture a purchase',
    keywords:
      'earn cashback purchase receipt amount receipt date approval offline',
    steps: [
      'Open Capture Purchase. In Step 1 — Find customer, search by phone number, card serial, or name, or choose Scan and scan/type the card serial. Confirm the matching customer and active card; in Step 2, read the customer’s name back and choose Proceed.',
      'In Step 3 — Receipt details, enter the POS receipt number, the full Receipt amount (₦), and the Receipt date & time exactly as printed. All three are required, and the amount must be greater than zero. ShopCity checks receipt age and eligibility; a receipt already used this week cannot earn again.',
      'Choose Proceed to review. Check the customer, receipt number, amount, date, and estimated ShopCity Credit against the POS receipt. The estimate uses the current policy and is not the final result.',
      'If everything is correct, choose Confirm & Add Credit once. Read the result: Confirmed means the purchase was captured; Awaiting approval means a supervisor must review it and credit has not been added yet. Do not submit the same receipt again while it is pending.',
      'If the page says the purchase was saved locally for sync, open Sync Queue on the same device and review its status. Do not re-enter that receipt while its saved record is awaiting sync or approval.',
    ],
  },
  {
    category: 'cashier',
    slug: 'redeem-credit',
    title: 'Redeem loyalty credit',
    keywords: 'spend wallet payment redemption basket subtotal credit approval',
    steps: [
      'Open Redeem Credit. Find the customer by phone number, card serial, or name, or choose Scan and scan/type the card serial. Confirm the correct customer and active card; check Available Credit before entering the sale.',
      'In Step 2 — Basket subtotal, enter the POS Basket subtotal (₦) and POS receipt number. Use the subtotal shown by the POS after scanning the basket, not an estimate.',
      'In Step 3 — Redemption amount, enter the ShopCity Credit to apply. Check Customer can redeem up to, which reflects the available balance and any displayed basket limit. Use maximum only if the customer wants to use that full amount. The form will not proceed with an amount above its calculated maximum.',
      'Choose Proceed and review the basket, credit, customer pays amount, customer, receipt number, and available credit. Expand Transaction time if the recorded time needs correction. Choose Confirm redemption once only after the details match the POS sale.',
      'Check the result before applying credit at the till. Confirmed means the redemption completed; Awaiting approval means it is pending a supervisor decision and must not be treated as completed. If it is rejected or an error appears, follow the message and check the transaction before trying again.',
    ],
  },
  {
    category: 'cashier',
    slug: 'transactions',
    title: 'Check a recent transaction',
    keywords: 'receipt history status transaction id today search filter',
    steps: [
      'Open Transactions. The page lists today’s cashier activity; use Refresh transactions if you need to reload it. Older activity is not promised by this page.',
      'Use Search for a receipt, customer name, or transaction ID. Narrow the displayed results with Filter by status, Filter by operation (Earn or Redeem), or Minimum purchase amount in naira. Use the page controls to move through today’s results.',
      'Select a transaction row to open its details. Compare the receipt number, customer, amount, credit, date and time, and outcome with the POS receipt and any approval result.',
      'Use Confirmed/Approved only when the displayed outcome says it completed. Pending or Awaiting approval is not final. If no row appears, adjust the search or filters and refresh before deciding the transaction is missing.',
    ],
  },
  {
    category: 'cashier',
    slug: 'sync-queue',
    title: 'Review offline purchases',
    keywords:
      'sync queue offline saved device waiting retry approval confirmed rejected',
    steps: [
      'Open Sync Queue on the same browser/device where the purchase was saved. Check Queue status and Device: syncing requires local queue access and a cashier session linked to that device. If the page asks you to sign in again, do so before trying to sync.',
      'Use Search sync queue for a receipt, card serial, or local ID, and Filter sync queue by status to narrow the list. Select a Local ID to inspect its sync trail, including server transaction, approval, and last error when available.',
      'When device access is ready, choose Sync eligible records to submit waiting, saved-on-device, and retry-required records. Review each per-record result: Confirmed, Awaiting approval, Rejected, or Needs another attempt. A submission is not proof of confirmation.',
      'For a record marked Needs another attempt, choose Retry now, then choose Sync eligible records. Do not capture or redeem the same POS receipt again while the saved record is unresolved; first check its status and any server transaction or approval ID.',
      'If the record is Awaiting approval, wait for a supervisor decision and check the final transaction status. If it is Rejected or keeps failing, use the displayed error and ask a supervisor for help rather than creating a duplicate.',
    ],
  },
  {
    category: 'supervisor',
    slug: 'overview',
    title: 'Use the supervisor overview',
    keywords: 'dashboard branch activity approvals metrics',
    steps: [
      'Open the supervisor overview and confirm the branch context shown for the activity.',
      'Review Transactions today, Credit issued, and Credit redeemed. Use the dashboard approval list to inspect a request or Approval Centre to review its full details.',
      'Treat the overview as a summary. Verify individual decisions and transaction statuses in their dedicated workspaces.',
    ],
  },
  {
    category: 'supervisor',
    slug: 'cards',
    title: 'Review an issued loyalty card',
    keywords:
      'cards issued search serial owner status block reactivate replace',
    steps: [
      'Open Cards and use Search cards or owners to find the issued card. Narrow the list with the status or issue-date filters when needed.',
      'Choose View card to open the linked customer profile and review the card details and current status.',
      'Use only the available Block card, Reactivate card, or Replace card action. Confirm the operation and verify the refreshed card status.',
    ],
  },
  {
    category: 'supervisor',
    slug: 'approvals',
    title: 'Review pending approvals',
    keywords: 'approve reject receipt high-value late receipt needs review',
    steps: [
      'Open Approval Centre and choose the relevant request category, such as High-value transaction or Late receipt claim.',
      'Set Approval status filter to Needs review, then choose the request to inspect its customer, transaction, and submitted reason.',
      'Choose Approve or Reject, enter the required Decision reason, and submit the decision. Verify the updated status before informing the cashier.',
    ],
  },
  {
    category: 'supervisor',
    slug: 'devices',
    title: 'Review branch POS devices',
    keywords: 'devices status branch session binding',
    steps: [
      'Open Devices and check that the displayed branch is the one you are responsible for.',
      'Select the device and review its status and binding mode. Use Refresh devices to reload the list when needed.',
      'For an authorized re-pair, choose Pair this target POS browser, confirm the target POS browser in the dialog, then choose Start pairing on this browser. Verify the resulting binding status; re-pairing invalidates existing device sessions.',
    ],
  },
  {
    category: 'supervisor',
    slug: 'reports',
    title: 'Read a branch report',
    keywords: 'daily totals',
    steps: [
      'Open Reports and check the branch and reporting period.',
      'Compare purchases and redemptions for the same period.',
      'Use Transactions to verify individual entries behind the totals.',
    ],
  },
  {
    category: 'supervisor',
    slug: 'customers',
    title: 'Register or review a customer',
    keywords: 'customer profile register contact consent find',
    steps: [
      'Open Customers and search by the customer details before creating a record, so you can check for an existing profile.',
      'To register, choose the customer registration action and enter the details requested on screen.',
      'Review the customer details and any consent choices with the customer before submitting.',
      'Open the saved customer record and confirm the displayed details.',
    ],
  },
  {
    category: 'supervisor',
    slug: 'flagged-activity',
    title: 'Review flagged activity',
    keywords: 'fraud flags risk review severity status branch',
    steps: [
      'Open Flagged activity and use the available Status, Severity, and branch filters to locate the case.',
      'Choose Review case and compare the Case summary, Key details, and Suggested review information with the available records.',
      'Choose Acknowledge or Resolve, enter the required Decision reason, and choose Record decision. Check the displayed case status before taking follow-up action.',
    ],
  },
  {
    category: 'supervisor',
    slug: 'transactions',
    title: 'Review branch transactions',
    keywords: 'purchases redemptions receipt history',
    steps: [
      'Open Transactions and set the available branch, date, and status filters.',
      'Open the relevant transaction to check its customer, receipt, amount, and current status.',
      'Use the transaction details when reviewing a related approval or customer question.',
    ],
  },
  {
    category: 'supervisor',
    slug: 'assign-card',
    title: 'Assign a loyalty card',
    keywords: 'cards assign issue serial eligible customer',
    steps: [
      'Open Cards and choose Assign card. Use Search customers to locate the intended customer, then select that customer.',
      'Review Assignment eligibility. Assignment is unavailable for an inactive customer or one who already has an active card.',
      'For an eligible customer, enter the New card serial and choose Review assignment. Check the customer and serial, then choose Assign card and verify the success message and refreshed customer details.',
    ],
  },
  {
    category: 'admin',
    slug: 'overview',
    title: 'Use the administrator overview',
    keywords: 'dashboard metrics activity reports approvals refresh',
    steps: [
      'Open Overview to review the latest activity across the loyalty portal.',
      'Review the displayed key metrics, Credit issued vs redeemed chart, Customer registrations chart, and Recent activity list.',
      'Choose Refresh overview to request an update. Open Reports, Audit, or the relevant operations workspace to inspect source records and details.',
    ],
  },
  {
    category: 'admin',
    slug: 'users',
    title: 'Review staff access',
    keywords: 'users accounts roles',
    steps: [
      'Open Operations, then choose Users to review the staff directory.',
      'Search for the staff account and check the assigned branch, account status, and role against the approved staff list.',
      'To create or update an account, use the displayed user workflow and confirm the saved details match the approved access request.',
    ],
  },
  {
    category: 'admin',
    slug: 'devices',
    title: 'Pair a POS device',
    keywords: 'devices register terminal',
    steps: [
      'Open Devices and select the registered device for the intended branch.',
      'On the authorized target POS browser, choose Pair this target POS browser and confirm the target-browser checkbox in the dialog.',
      'Choose Start pairing on this browser and verify the success message and updated binding status. Re-pairing invalidates existing device sessions.',
    ],
  },
  {
    category: 'admin',
    slug: 'cards',
    title: 'Manage and assign loyalty cards',
    keywords: 'cards assign issue serial block reactivate replace',
    steps: [
      'Open Cards to review issued cards, or choose Assign card to start an assignment.',
      'For assignment, search customers, select the intended customer, and review Assignment eligibility. Inactive customers and customers with an active card are not eligible.',
      'For an eligible customer, enter the New card serial, choose Review assignment, confirm the customer and serial, then choose Assign card. Verify the success message and refreshed details.',
      'To manage an issued card, search by serial and select the matching result. Use the available Block card, Reactivate card, or Replace card action, confirm it, and verify the refreshed status.',
    ],
  },
  {
    category: 'admin',
    slug: 'audit',
    title: 'Review audit activity',
    keywords: 'audit history changes',
    steps: [
      'Open Audit and locate the relevant event by time and action.',
      'Check who performed the action and which record was affected.',
      'Compare the event with the authorised change request.',
    ],
  },
  {
    category: 'admin',
    slug: 'branches',
    title: 'Manage branches',
    keywords: 'branch location create edit status',
    steps: [
      'Open Operations, then choose Branches from the available operations workspace links.',
      'Use Search branches, Filter branches by status, or Refresh to find a record. Choose View branch to inspect settings, or Create branch to add an approved branch.',
      'For an existing branch, review Branch settings and Assigned devices. Enter UPDATE before choosing Save branch settings; for a new branch, complete Branch details and verify the created record.',
    ],
  },
  {
    category: 'admin',
    slug: 'policies',
    title: 'Review loyalty policies',
    keywords: 'policies earn rate cap expiry redemption',
    steps: [
      'Open Policies and select the Branch shown in the policy editor.',
      'Review the current policy values before making an authorised change.',
      'Submit the change using the on-screen action and check the response for confirmation.',
    ],
  },
  {
    category: 'admin',
    slug: 'adjustments',
    title: 'Submit a credit or debit adjustment',
    keywords: 'adjustments customer amount reason balance credit debit',
    steps: [
      'Open Adjustments and enter the Customer ID, Amount, and Reason for the authorised credit or debit adjustment.',
      'Review the Consequence preview and the Confirmation details before proceeding.',
      'Choose Submit adjustment once and check Action response for the result.',
    ],
  },
  {
    category: 'admin',
    slug: 'transactions',
    title: 'Review all transactions',
    keywords: 'purchases redemptions receipt history status',
    steps: [
      'Open Transactions and use the available filters to locate the relevant record.',
      'Review the transaction details and status against the source receipt or approval.',
      'Use the linked record context to investigate; do not alter confirmed financial history.',
    ],
  },
  {
    category: 'admin',
    slug: 'approvals',
    title: 'Review approvals',
    keywords:
      'approval centre pending purchase redemption decision needs review',
    steps: [
      'Open Approval Centre and set Approval status filter to Needs review. Search or page through the results to locate the request.',
      'Choose Review and compare the customer, receipt, amount, and submitted reason with the original transaction evidence.',
      'Choose Approve or Reject, select a Decision reason, optionally enter Additional detail, and choose the matching Submit approval or Submit rejection action. Verify the updated status.',
    ],
  },
  {
    category: 'admin',
    slug: 'fraud',
    title: 'Review fraud activity',
    keywords: 'fraud flags risk monitoring severity status branch review case',
    steps: [
      'Open Fraud and use the available Status, Severity, and branch filters to locate a case.',
      'Choose Review case and compare the case details with the available linked customer or transaction information.',
      'Choose Acknowledge or Resolve, enter the required Reason for your decision, and choose Submit decision. Check the displayed result.',
    ],
  },
  {
    category: 'admin',
    slug: 'operations',
    title: 'Use the operations workspace',
    keywords: 'operations users devices branches audit adjustments',
    steps: [
      'Open Operations to view available administration workspaces.',
      'Choose the required Users, Devices, Branches, Audit, or Adjustments link.',
      'Return to Operations when finished; each workspace applies its own permissions and confirmation steps.',
    ],
  },
  {
    category: 'admin',
    slug: 'reports',
    title: 'Review reports',
    keywords: 'reports insights branch period totals',
    steps: [
      'Open Reports and select the available reporting period and branch context.',
      'Review the displayed totals and metrics for the selected scope.',
      'Open Transactions to verify individual records behind a reported total.',
    ],
  },
  {
    category: 'admin',
    slug: 'customers',
    title: 'Manage customer records',
    keywords: 'customers registration profile lookup',
    steps: [
      'Open Customers and search for the person before creating a new record.',
      'Open a matching profile to review the available customer details, or use the customer registration workflow for a new customer.',
      'Review the entered details and consent choices with the customer before saving.',
    ],
  },
];

export function guidesVisibleTo(role: 'CASHIER' | 'SUPERVISOR' | 'ADMIN') {
  return guides.filter(
    (guide) =>
      role === 'ADMIN' ||
      guide.category === 'cashier' ||
      (role === 'SUPERVISOR' && guide.category === 'supervisor'),
  );
}

export function guideForPath(
  role: 'CASHIER' | 'SUPERVISOR' | 'ADMIN',
  path: string[],
) {
  if (path.length !== 2) return undefined;
  return guidesVisibleTo(role).find(
    (guide) => guide.category === path[0] && guide.slug === path[1],
  );
}

export function searchGuides(
  items: Guide[],
  query: string,
  category?: Category,
) {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return items.filter(
    (guide) =>
      (!category || category === guide.category) &&
      terms.every((term) =>
        [guide.category, guide.title, guide.keywords, ...guide.steps]
          .join(' ')
          .toLowerCase()
          .includes(term),
      ),
  );
}
