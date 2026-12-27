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
      'dashboard recent transactions today activity totals find customer',
    steps: [
      'Open the cashier overview to see today’s receipt, purchase, and redemption activity.',
      'Use the Recent Transactions search to narrow the loaded activity by customer name or receipt number.',
      'Choose View today’s transactions to open the full Transactions page, or Find Customer to start a lookup.',
    ],
  },
  {
    category: 'cashier',
    slug: 'find-customer',
    title: 'Find a customer',
    keywords: 'lookup search card scan balance',
    steps: [
      'Open Find Customer and scan the loyalty card or enter its number.',
      'Check the customer details and card status before continuing.',
      'Confirm the available credit and eligibility for the requested transaction.',
    ],
  },
  {
    category: 'cashier',
    slug: 'registration-access',
    title: 'Customer registration access',
    keywords: 'register customer permissions supervisor administrator',
    steps: [
      'The cashier overview shows Register Customer as unavailable to cashier accounts.',
      'Ask a supervisor or administrator to register the customer; do not use another person’s account.',
      'When the profile is available, use Find Customer to check it before recording a purchase or redemption.',
    ],
  },
  {
    category: 'cashier',
    slug: 'capture-purchase',
    title: 'Capture a purchase',
    keywords: 'earn cashback receipt',
    steps: [
      'Open Capture Purchase and verify the customer’s loyalty card.',
      'Copy the receipt number and receipt amount in naira from the POS receipt.',
      'Review the receipt date, eligible amount and estimated ShopCity Credit. Submit once.',
      'Check the result. If it says “Awaiting approval”, explain that the credit is pending. Do not enter the receipt again.',
    ],
  },
  {
    category: 'cashier',
    slug: 'redeem-credit',
    title: 'Redeem loyalty credit',
    keywords: 'spend wallet payment',
    steps: [
      'While online, open Redeem Credit and verify the customer and available balance.',
      'Enter the POS receipt number, basket subtotal and the credit the customer wants to use.',
      'Review the credit and the amount the customer will pay. Confirm the request once.',
      'Wait for a confirmed redemption before applying the credit at the till. An approval request is still pending.',
    ],
  },
  {
    category: 'cashier',
    slug: 'transactions',
    title: 'Check a recent transaction',
    keywords: 'receipt history',
    steps: [
      'Open Transactions and locate the purchase or redemption by time and amount.',
      'Compare the receipt reference and status with the original sale.',
      'Use the confirmed result when explaining the transaction to the customer.',
    ],
  },
  {
    category: 'cashier',
    slug: 'sync-queue',
    title: 'Review offline purchases',
    keywords: 'sync queue network',
    steps: [
      'On the same device used to record the purchase, open Sync Queue.',
      'After reconnecting, check which entries have synced. A queued entry is still awaiting confirmation.',
      'Check Transactions for the final result. Never capture a queued receipt a second time.',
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
