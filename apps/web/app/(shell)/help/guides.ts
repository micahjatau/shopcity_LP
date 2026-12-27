export const categories = ['cashier', 'supervisor', 'admin'] as const;
export type Category = (typeof categories)[number];
export type GuideTextPart = string | { strong: string };
export type GuideParagraph = GuideTextPart[];
export type GuideTable = {
  caption?: string;
  headers: string[];
  rows: GuideParagraph[][];
};
export type GuideCallout = {
  tone: 'info' | 'warning';
  title: string;
  paragraphs: GuideParagraph[];
};
export type GuideBlock =
  | { type: 'paragraph'; content: GuideParagraph }
  | { type: 'list'; items: GuideParagraph[] }
  | { type: 'table'; table: GuideTable }
  | { type: 'callout'; callout: GuideCallout };
export type GuideStepContent = {
  title: string;
  blocks: GuideBlock[];
};
export type GuideArticleSection = {
  id: string;
  title: string;
  blocks: GuideBlock[];
};
export type StructuredGuideContent = {
  introduction: GuideParagraph;
  beforeYouBegin?: GuideParagraph[];
  steps: GuideStepContent[];
  sections?: GuideArticleSection[];
};
export type Guide = {
  category: Category;
  slug: string;
  title: string;
  keywords: string;
  /** Legacy paragraph steps remain supported as a backwards-compatible fallback. */
  steps: string[];
  content?: StructuredGuideContent;
};

const paragraphBlock = (...content: GuideTextPart[]): GuideBlock => ({
  type: 'paragraph',
  content,
});
const listBlock = (...items: GuideParagraph[]): GuideBlock => ({
  type: 'list',
  items,
});
const tableBlock = (table: GuideTable): GuideBlock => ({
  type: 'table',
  table,
});
const calloutBlock = (callout: GuideCallout): GuideBlock => ({
  type: 'callout',
  callout,
});

export const guides: Guide[] = [
  {
    category: 'cashier',
    slug: 'overview',
    title: 'Use the cashier overview',
    keywords:
      'dashboard recent transactions today activity receipts purchases redemptions find customer',
    steps: [],
    content: {
      introduction: [
        'Use the cashier overview to check today’s activity, search recent transactions, and open customer or transaction workspaces.',
      ],
      steps: [
        {
          title: 'Review today’s activity',
          blocks: [
            paragraphBlock(
              'Under ',
              { strong: "Today's Activity" },
              ', review the metrics returned for today.',
            ),
            listBlock(
              ['Receipts loaded: receipts returned in the activity feed.'],
              [
                'Purchases captured: number of purchase entries in the loaded activity for today.',
              ],
              [
                'Credit issued: server-reported credit from the loaded purchase activity.',
              ],
              ['Redemptions: redemption transactions returned for today.'],
            ),
            paragraphBlock(
              'A metric can show — while activity is unavailable or still loading. Credit issued can also show — when returned transactions are pending.',
            ),
          ],
        },
        {
          title: 'Search recent transactions',
          blocks: [
            paragraphBlock(
              'In ',
              { strong: 'Recent Transactions' },
              ', enter a customer name or receipt number in ',
              { strong: 'Search recent transactions' },
              '. This narrows the loaded activity for today; if nothing matches, try a customer name or receipt number.',
            ),
          ],
        },
        {
          title: 'Open a workspace',
          blocks: [
            listBlock(
              [
                'Choose ',
                { strong: 'Find Customer' },
                ' to search customer profiles and cards.',
              ],
              [
                'Choose ',
                { strong: 'View today’s transactions' },
                ' to open the Transactions page.',
              ],
              [
                'Use the sidebar’s ',
                { strong: 'Capture Purchase' },
                ' or ',
                { strong: 'Redeem Credit' },
                ' entry to start a sale workflow.',
              ],
            ),
          ],
        },
      ],
    },
  },
  {
    category: 'cashier',
    slug: 'find-customer',
    title: 'Find a customer',
    keywords:
      'lookup search card scan balance profile phone name recent customers',
    steps: [],
    content: {
      introduction: [
        'Use Find Customer to locate a customer profile or card before a purchase or redemption.',
      ],
      steps: [
        {
          title: 'Search for the customer',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Find Customer' },
              '. In ',
              { strong: 'Customer search' },
              ', enter a customer name, phone number, or card number, then choose ',
              { strong: 'Search' },
              '. With an empty search, the page can show recently registered profiles under ',
              { strong: 'Recent customers' },
              '.',
            ),
            paragraphBlock(
              'Choose ',
              { strong: 'Scan' },
              ' to focus the search field, then scan or type the card serial.',
            ),
          ],
        },
        {
          title: 'Check the result',
          blocks: [
            paragraphBlock(
              'Review the customer name, masked phone, card status, and available balance. Choose ',
              { strong: 'View profile' },
              ' to inspect the customer profile.',
            ),
            paragraphBlock(
              'Continue only when the result matches the person at the till and the card is active. If no matching profile appears or the card is not active, ask a supervisor for help.',
            ),
          ],
        },
        {
          title: 'Continue to a transaction',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Capture Purchase' },
              ' or ',
              { strong: 'Redeem Credit' },
              ' from the sidebar and verify the customer again in that workflow before proceeding.',
            ),
          ],
        },
      ],
    },
  },
  {
    category: 'cashier',
    slug: 'registration-access',
    title: 'Customer registration access',
    keywords:
      'register customer permissions supervisor administrator cashier unavailable',
    steps: [],
    content: {
      introduction: [
        'Cashier access can find customer profiles, but customer registration is reserved for supervisor and administrator roles.',
      ],
      steps: [
        {
          title: 'Check the cashier overview',
          blocks: [
            paragraphBlock(
              'On the cashier overview, ',
              { strong: 'Register Customer' },
              ' is unavailable. The cashier customer workspace does not offer customer registration or profile-management actions; this work belongs to a supervisor or administrator.',
            ),
          ],
        },
        {
          title: 'Request registration',
          blocks: [
            paragraphBlock(
              'Ask a supervisor or administrator to register the customer using the customer-management tools available to their role. Do not use another staff member’s account to get around the role restriction.',
            ),
          ],
        },
        {
          title: 'Verify the profile',
          blocks: [
            paragraphBlock(
              'After the profile is available, choose ',
              { strong: 'Find Customer' },
              ' and check the customer and card details. Continue only when the result matches the customer and the card is active.',
            ),
          ],
        },
      ],
    },
  },
  {
    category: 'cashier',
    slug: 'capture-purchase',
    title: 'Capture a purchase',
    keywords:
      'earn cashback purchase receipt amount receipt date approval offline sync card serial phone estimated credit',
    steps: [],
    content: {
      introduction: [
        'Record a customer’s POS purchase so the customer can earn ShopCity Credit.',
      ],
      beforeYouBegin: [
        ['Have the customer’s loyalty card serial or registered phone number.'],
        ['Have the customer’s POS receipt available.'],
      ],
      steps: [
        {
          title: 'Find customer',
          blocks: [
            paragraphBlock(
              'Select ',
              { strong: 'Capture Purchase' },
              ' from the sidebar. Search using the customer’s registered phone number or card serial. A matching customer and card appear for confirmation.',
            ),
            listBlock([
              'If using a scanner, select ',
              { strong: 'Scan' },
              ' to focus the search field, then scan or type the card serial.',
            ]),
          ],
        },
        {
          title: 'Confirm customer',
          blocks: [
            paragraphBlock(
              'Check the displayed customer name and card status. Read the name back to confirm this is the customer at the till.',
            ),
            paragraphBlock(
              'Continue only when the card is active. Select ',
              { strong: 'Proceed' },
              ' to open Receipt details for the verified customer.',
            ),
          ],
        },
        {
          title: 'Receipt details',
          blocks: [
            paragraphBlock(
              'Enter the values exactly as printed on the POS receipt.',
            ),
            paragraphBlock(
              'All three fields are required, and the receipt amount must be greater than zero.',
            ),
            tableBlock({
              headers: ['Field', 'What to enter'],
              rows: [
                [
                  [{ strong: 'Receipt number' }],
                  ['The number printed on the POS receipt.'],
                ],
                [
                  [{ strong: 'Receipt amount (₦)' }],
                  ['The full purchase total shown on the POS receipt.'],
                ],
                [
                  [{ strong: 'Receipt date & time' }],
                  [
                    'The timestamp shown on the receipt. ShopCity validates receipt age and approval eligibility.',
                  ],
                ],
              ],
            }),
            paragraphBlock(
              'After entering the required values, select ',
              { strong: 'Proceed' },
              ' to open the Review step.',
            ),
          ],
        },
        {
          title: 'Review',
          blocks: [
            paragraphBlock(
              'Before submitting, compare the review details with the POS receipt.',
            ),
            listBlock(
              [{ strong: 'Customer' }],
              [{ strong: 'Receipt number' }],
              [{ strong: 'Receipt amount' }],
              [{ strong: 'Eligible amount' }],
              [{ strong: 'Cashback rate' }],
              [{ strong: 'Receipt date' }],
              [{ strong: 'Estimated ShopCity credit' }],
              [{ strong: 'Balance before' }],
              [{ strong: 'Estimated new balance' }],
            ),
            calloutBlock({
              tone: 'warning',
              title: 'Check before confirming',
              paragraphs: [
                [
                  'Before submitting, check Transactions or Sync Queue if this receipt may already have been captured. Do not repeat a submission while it is awaiting approval or saved locally for sync.',
                ],
              ],
            }),
            paragraphBlock(
              'If the details match, select ',
              { strong: 'Confirm & Add Credit' },
              ' once, then wait for the result below.',
            ),
          ],
        },
      ],
      sections: [
        {
          id: 'sc-help-section-outcomes',
          title: 'What happens next',
          blocks: [
            tableBlock({
              headers: ['Outcome', 'What it means'],
              rows: [
                [
                  [{ strong: 'Confirmed' }],
                  [
                    'The purchase was captured and ShopCity Credit was added to the customer’s wallet.',
                  ],
                ],
                [
                  [{ strong: 'Awaiting approval' }],
                  [
                    'The purchase is recorded and needs a supervisor’s review. Credit has not been added yet.',
                  ],
                ],
                [
                  [{ strong: 'Saved locally for sync' }],
                  [
                    'The purchase could not be sent and is saved on this device. Open Sync Queue on the same device to sync and review its status.',
                  ],
                ],
              ],
            }),
            calloutBlock({
              tone: 'info',
              title: 'Estimated credit is not a final result',
              paragraphs: [
                ['Use the final outcome to verify whether credit was added.'],
              ],
            }),
          ],
        },
      ],
    },
  },
  {
    category: 'cashier',
    slug: 'redeem-credit',
    title: 'Redeem loyalty credit',
    keywords:
      'spend wallet payment redemption basket subtotal credit approval available balance customer can redeem up to',
    steps: [],
    content: {
      introduction: [
        'Apply ShopCity Credit to a POS sale after verifying the customer, basket, and redemption amount.',
      ],
      beforeYouBegin: [
        ['Confirm the correct customer and active card.'],
        ['Have the POS basket subtotal and receipt number.'],
      ],
      steps: [
        {
          title: 'Find customer',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Redeem Credit' },
              ' and find the customer by phone number, card serial, or name. Choose ',
              { strong: 'Scan' },
              ' to focus the search field, then scan or type the card serial.',
            ),
            paragraphBlock(
              'Confirm the matching customer and active card. Check ',
              { strong: 'Available Credit' },
              ' before entering the sale.',
            ),
          ],
        },
        {
          title: 'Enter basket details',
          blocks: [
            paragraphBlock(
              'After the basket is scanned at the POS, enter the subtotal shown there; do not estimate it.',
            ),
            listBlock(
              [{ strong: 'Basket subtotal (₦)' }],
              [{ strong: 'POS receipt number' }],
            ),
            paragraphBlock('Both values are needed before you can proceed.'),
          ],
        },
        {
          title: 'Choose the redemption amount',
          blocks: [
            paragraphBlock(
              'Review ',
              { strong: 'Customer can redeem up to' },
              ', then enter the amount under ',
              { strong: 'Redemption amount (₦)' },
              '. The maximum is based on available credit and the configured basket limit when those values are available. If no amount can be calculated, the card says Not available and explains that limits are verified by the server.',
            ),
            paragraphBlock(
              'Choose ',
              { strong: 'Use maximum' },
              ' only when the customer wants to apply the full displayed amount. The form will not proceed when the requested amount exceeds the calculated maximum.',
            ),
            calloutBlock({
              tone: 'warning',
              title: 'Review required',
              paragraphs: [
                [
                  'The requested redemption exceeds the current calculated maximum. Correct the amount before selecting Proceed.',
                ],
              ],
            }),
          ],
        },
        {
          title: 'Review and confirm',
          blocks: [
            paragraphBlock(
              'Compare the basket breakdown and the customer details with the POS sale.',
            ),
            listBlock(
              [{ strong: 'Basket' }],
              [{ strong: 'ShopCity Credit' }],
              [{ strong: 'Customer pays' }],
              [{ strong: 'Customer' }],
              [{ strong: 'POS receipt number' }],
              [{ strong: 'Card number' }],
              [{ strong: 'Available credit before redemption' }],
            ),
            paragraphBlock(
              'Expand ',
              { strong: 'Transaction time' },
              ' to review or correct ',
              { strong: 'Occurred at' },
              ' when needed.',
            ),
            calloutBlock({
              tone: 'warning',
              title: 'Confirm the final result',
              paragraphs: [
                [
                  'Awaiting approval means the redemption is not yet confirmed. Do not treat it as completed until the final result says Confirmed.',
                ],
              ],
            }),
            paragraphBlock(
              'When the details match, choose ',
              { strong: 'Confirm redemption' },
              ' once and wait for the result.',
            ),
          ],
        },
      ],
      sections: [
        {
          id: 'sc-help-section-redemption-result',
          title: 'After submission',
          blocks: [
            listBlock(
              [
                { strong: 'Confirmed' },
                ': the redemption completed and the success message confirms credit was redeemed.',
              ],
              [
                { strong: 'Awaiting approval' },
                ': the request is waiting for a supervisor decision; it is not complete yet.',
              ],
              [
                { strong: 'Error' },
                ': follow the displayed message and check Transactions before submitting again.',
              ],
            ),
          ],
        },
      ],
    },
  },
  {
    category: 'cashier',
    slug: 'transactions',
    title: 'Check a recent transaction',
    keywords:
      'receipt history status transaction id today search filter approved failed pending reversed unknown',
    steps: [],
    content: {
      introduction: [
        'Use Transactions to find and review today’s cashier receipts and their displayed status.',
      ],
      steps: [
        {
          title: 'Open today’s transactions',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Transactions' },
              '. The page shows today’s cashier activity, loading five records per page. Choose ',
              { strong: 'Refresh transactions' },
              ' to reload the current page of results.',
            ),
          ],
        },
        {
          title: 'Search and filter',
          blocks: [
            paragraphBlock(
              'Use the ',
              { strong: 'Search' },
              ' control to find a receipt, customer name, or transaction ID. You can also use the status and operation filters, and enter a value in ',
              { strong: 'Minimum purchase amount in naira' },
              '. These controls narrow the currently loaded today’s results.',
            ),
            listBlock(
              [
                'Status choices: Approved, Failed, Pending, Reversed, or Unknown.',
              ],
              ['Operation choices: Earn or Redeem.'],
            ),
            paragraphBlock(
              'Use the page controls to move through today’s activity; this view does not promise older history.',
            ),
          ],
        },
        {
          title: 'Review the transaction',
          blocks: [
            paragraphBlock(
              'Select a transaction row to open its details. Compare the receipt number, customer, amount, credit, date and time, and outcome with the POS receipt and any approval result.',
            ),
            paragraphBlock(
              'Approved means the app is showing an approved status for that transaction. Pending is still waiting and is not final. If no row appears, adjust the search or filters and refresh before deciding the transaction is missing.',
            ),
          ],
        },
      ],
    },
  },
  {
    category: 'cashier',
    slug: 'sync-queue',
    title: 'Review offline purchases',
    keywords:
      'sync queue offline saved device waiting retry approval confirmed rejected local id sync eligible records',
    steps: [],
    content: {
      introduction: [
        'Review purchases saved on this device, sync eligible records, and check each result.',
      ],
      beforeYouBegin: [
        [
          'Open the queue on the same browser/device where the purchase was saved.',
        ],
        [
          'Sync requires local queue access and a cashier session linked to this device.',
        ],
      ],
      steps: [
        {
          title: 'Check device access',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Sync Queue' },
              ' and review the queue summary and device information. If local access is unavailable, choose ',
              { strong: 'Retry access' },
              '. If the session needs device access, choose ',
              { strong: 'Sign in again' },
              ' before syncing.',
            ),
          ],
        },
        {
          title: 'Find a saved purchase',
          blocks: [
            paragraphBlock(
              'Use ',
              { strong: 'Search sync queue' },
              ' to find a receipt, card serial, or local ID. Narrow the visible records with ',
              { strong: 'Filter sync queue by status' },
              ', then select a ',
              { strong: 'Local ID' },
              ' to inspect the record details, server transaction or approval ID, and last error when available.',
            ),
          ],
        },
        {
          title: 'Sync eligible records',
          blocks: [
            paragraphBlock(
              'When device access is ready, choose ',
              { strong: 'Sync eligible records' },
              '. The action submits all eligible saved records, not only the rows visible under the current search or status filter.',
            ),
            paragraphBlock(
              'Review the per-record result; a request being sent does not mean the purchase is confirmed.',
            ),
          ],
        },
        {
          title: 'Retry or follow the result',
          blocks: [
            calloutBlock({
              tone: 'warning',
              title: 'Use the existing saved record',
              paragraphs: [
                [
                  'A Retry required purchase is already represented by its local record. Retry that record instead of creating another capture for the same receipt.',
                ],
              ],
            }),
            listBlock(
              [
                { strong: 'Retry required' },
                ': choose ',
                { strong: 'Retry now' },
                ', then choose ',
                { strong: 'Sync eligible records' },
                ' to submit it.',
              ],
              [
                { strong: 'Awaiting approval' },
                ': wait for a supervisor decision and check the final transaction status.',
              ],
              [
                { strong: 'Confirmed' },
                ': the server confirmed the saved purchase.',
              ],
              [
                { strong: 'Rejected' },
                ': review the displayed error and ask a supervisor for help; this state does not offer Retry now.',
              ],
            ),
          ],
        },
      ],
    },
  },
  {
    category: 'supervisor',
    slug: 'overview',
    title: 'Use the supervisor overview',
    keywords: 'dashboard branch activity approvals metrics',
    steps: [],
    content: {
      introduction: [
        'Use the supervisor overview to check the branch activity summary and open approval requests for review.',
      ],
      steps: [
        {
          title: 'Review the summary',
          blocks: [
            paragraphBlock(
              'Check the branch context and the ',
              { strong: 'Transactions today' },
              ', ',
              { strong: 'Credit issued' },
              ', and ',
              { strong: 'Credit redeemed' },
              ' metrics. Use the date and status shown with the report to understand which activity is included.',
            ),
            calloutBlock({
              tone: 'info',
              title: 'Use the overview as a summary',
              paragraphs: [
                [
                  'A dashboard total is not an approval decision or a receipt-level record. Open Transactions or the report workspace to check an individual item.',
                ],
              ],
            }),
          ],
        },
        {
          title: 'Open an approval request',
          blocks: [
            paragraphBlock(
              'Use the approval list on the overview to open a request, or choose ',
              { strong: 'Approval Centre' },
              ' to review the queue and request details.',
            ),
          ],
        },
        {
          title: 'Check the source details',
          blocks: [
            listBlock(
              [
                'Use ',
                { strong: 'Transactions' },
                ' to check an individual transaction and its current status.',
              ],
              [
                'Use ',
                { strong: 'Reports' },
                ' to review branch totals for the selected reporting period.',
              ],
              [
                'Use ',
                { strong: 'Approval Centre' },
                ' to make a decision only after reviewing the request evidence.',
              ],
            ),
          ],
        },
      ],
    },
  },
  {
    category: 'supervisor',
    slug: 'cards',
    title: 'Review an issued loyalty card',
    keywords:
      'cards issued search serial owner status block reactivate replace',
    steps: [],
    content: {
      introduction: [
        'Use Cards to verify an issued card and, when needed, take the action available for its current status.',
      ],
      steps: [
        {
          title: 'Find and verify the card',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Cards' },
              ' and search with ',
              { strong: 'Search cards or owners' },
              '. Narrow the list with the status or issue-date filters if needed, then select the matching card and choose ',
              { strong: 'View card' },
              '.',
            ),
            paragraphBlock(
              'Check the customer, card serial, and current status before choosing an operation. If the details cannot be verified, search again and do not act on a stale result.',
            ),
          ],
        },
        {
          title: 'Choose an available card action',
          blocks: [
            paragraphBlock(
              'The available actions depend on the card status: ',
              { strong: 'Block card' },
              ', ',
              { strong: 'Reactivate card' },
              ', or ',
              { strong: 'Replace card' },
              '. Each action changes card status or assignment.',
            ),
            calloutBlock({
              tone: 'warning',
              title: 'Check before changing a card',
              paragraphs: [
                [
                  'Make sure the customer and serial are correct. Blocking or reactivating changes whether the card can be used; replacement changes the issued card. Only continue with the operation you were asked and authorized to perform.',
                ],
              ],
            }),
            paragraphBlock(
              'For the selected operation, follow the confirmation shown on screen. Block card requires typing ',
              { strong: 'BLOCK' },
              ', Reactivate card requires ',
              { strong: 'REACTIVATE' },
              ', and Replace card requires a new serial and typing ',
              { strong: 'REPLACE' },
              '.',
            ),
          ],
        },
        {
          title: 'Verify the result',
          blocks: [
            paragraphBlock(
              'Check the refreshed card status before telling the customer the change is complete. If a replacement response is uncertain, search both the old and new serials before trying again.',
            ),
          ],
        },
      ],
    },
  },
  {
    category: 'supervisor',
    slug: 'approvals',
    title: 'Review pending approvals',
    keywords: 'approve reject receipt high-value late receipt needs review',
    steps: [],
    content: {
      introduction: [
        'Use Approval Centre to review a request that needs a supervisor decision and record the outcome.',
      ],
      beforeYouBegin: [
        [
          'Check that you are reviewing the correct branch request and have the receipt or transaction evidence available.',
        ],
      ],
      steps: [
        {
          title: 'Find the request',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Approval Centre' },
              ' and select the request category, such as ',
              { strong: 'High-value transaction' },
              ' or ',
              { strong: 'Late receipt claim' },
              '. Set ',
              { strong: 'Approval status filter' },
              ' to ',
              { strong: 'Needs review' },
              ' and select the matching request.',
            ),
          ],
        },
        {
          title: 'Review the evidence',
          blocks: [
            paragraphBlock(
              'Compare the customer, transaction, receipt, amount, and submitted reason with the original source. If anything is missing or does not match, do not decide from the summary alone.',
            ),
            listBlock(
              [{ strong: 'Customer and branch' }],
              [{ strong: 'Receipt number and transaction' }],
              [{ strong: 'Amount and request category' }],
              [{ strong: 'Submitted reason and supporting details' }],
            ),
          ],
        },
        {
          title: 'Record your decision',
          blocks: [
            calloutBlock({
              tone: 'warning',
              title: 'A decision changes the request outcome',
              paragraphs: [
                [
                  'Approve or reject only after checking the evidence. A decision may affect a purchase or redemption; it is not just a note. If you are unsure, leave the request pending and ask an authorized administrator.',
                ],
              ],
            }),
            paragraphBlock(
              'Choose ',
              { strong: 'Approve' },
              ' or ',
              { strong: 'Reject' },
              ', select a ',
              { strong: 'Decision reason' },
              ', and submit the decision. The reason is required.',
            ),
          ],
        },
      ],
      sections: [
        {
          id: 'sc-help-section-approval-result',
          title: 'After you submit',
          blocks: [
            listBlock(
              [{ strong: 'Needs review' }, ': the request is still pending.'],
              [
                { strong: 'Approved or Rejected' },
                ': the decision is recorded.',
              ],
              [
                { strong: 'Expired' },
                ': the request is no longer available for a decision.',
              ],
            ),
            paragraphBlock(
              'Check the refreshed status in Approval Centre, then check Transactions for the transaction status before telling the cashier the outcome. If the result is unclear, refresh and check the request before submitting another decision.',
            ),
          ],
        },
      ],
    },
  },
  {
    category: 'supervisor',
    slug: 'devices',
    title: 'Review branch POS devices',
    keywords: 'devices status branch session binding',
    steps: [],
    content: {
      introduction: [
        'Use Devices to check the POS devices for your branch and verify their current binding status.',
      ],
      steps: [
        {
          title: 'Find the device',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Devices' },
              ' and confirm the branch shown is the branch you are responsible for. Select a device to review its status and binding mode. Choose ',
              { strong: 'Refresh devices' },
              ' to reload the list.',
            ),
          ],
        },
        {
          title: 'Check whether pairing is needed',
          blocks: [
            paragraphBlock(
              'Use the pairing action shown for that device’s current status. Depending on the device, the UI may offer ',
              { strong: 'Pair this target POS browser' },
              ' or ',
              { strong: 'Replace browser credential' },
              '. Pairing is not available for every status or binding mode.',
            ),
          ],
        },
        {
          title: 'Confirm the target browser',
          blocks: [
            paragraphBlock(
              'On the intended POS browser, choose the pairing action and confirm the target-browser checkbox in the dialog. Check that you are pairing the correct device to the correct browser.',
            ),
            calloutBlock({
              tone: 'warning',
              title: 'Re-pairing signs out existing device sessions',
              paragraphs: [
                [
                  'Starting a new pairing invalidates existing sessions for that device. Coordinate with the cashier before continuing.',
                ],
              ],
            }),
            paragraphBlock(
              'Choose ',
              { strong: 'Start pairing on this browser' },
              ' and wait for the result. Verify the refreshed binding status before the POS is used.',
            ),
          ],
        },
      ],
    },
  },
  {
    category: 'supervisor',
    slug: 'reports',
    title: 'Read a branch report',
    keywords: 'daily totals',
    steps: [],
    content: {
      introduction: [
        'Use Operational reports to review activity for your assigned branch and reporting period.',
      ],
      steps: [
        {
          title: 'Choose the report period',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Reports' },
              ' and review the branch scope and reporting dates. The supervisor view is branch-scoped; use the available period controls to choose the dates you need.',
            ),
          ],
        },
        {
          title: 'Read the totals in context',
          blocks: [
            paragraphBlock(
              'Compare purchase and redemption values for the same branch and period. The report may use a saved snapshot rather than live transaction-by-transaction totals, and loyalty purchase value is not the same as total POS sales.',
            ),
            calloutBlock({
              tone: 'info',
              title: 'Check a record when a total matters',
              paragraphs: [
                [
                  'Open Transactions to verify an individual receipt or its current status. Do not treat a summary total as proof that a particular transaction was approved.',
                ],
              ],
            }),
          ],
        },
      ],
    },
  },
  {
    category: 'supervisor',
    slug: 'customers',
    title: 'Register or review a customer',
    keywords: 'customer profile register contact consent find',
    steps: [],
    content: {
      introduction: [
        'Use Customers to find a profile or register a new customer when the customer is not already in the system.',
      ],
      beforeYouBegin: [
        [
          'Ask the customer for the details needed to identify or register them.',
        ],
        [
          'Explain the loyalty consent choice and keep marketing consent separate.',
        ],
      ],
      steps: [
        {
          title: 'Search before registering',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Customers' },
              ' and search by the customer details first. Review any matching profiles so you do not create a duplicate record.',
            ),
          ],
        },
        {
          title: 'Register a new customer',
          blocks: [
            paragraphBlock(
              'If there is no matching profile, choose ',
              { strong: 'Register customer' },
              '. Enter the requested name and phone details, the first card serial, and the required loyalty consent. Marketing opt-in is a separate optional choice.',
            ),
            listBlock(
              [{ strong: 'Full name and phone number' }],
              [{ strong: 'First card serial' }],
              [{ strong: 'Loyalty consent' }],
              ['Marketing choice, if the customer wants to make one'],
            ),
          ],
        },
        {
          title: 'Review and save',
          blocks: [
            paragraphBlock(
              'Review the customer details and consent choices with the customer before submitting. If the system reports a duplicate or conflict, return to the search and check the existing profile instead of submitting again.',
            ),
            paragraphBlock(
              'After a successful result, open the saved profile and check the customer and card details.',
            ),
          ],
        },
      ],
    },
  },
  {
    category: 'supervisor',
    slug: 'flagged-activity',
    title: 'Review flagged activity',
    keywords: 'fraud flags risk review severity status branch',
    steps: [],
    content: {
      introduction: [
        'Use Flagged activity to review a case and record the next case-level decision.',
      ],
      steps: [
        {
          title: 'Find and open a case',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Flagged activity' },
              ' and use the available ',
              { strong: 'Status' },
              ', ',
              { strong: 'Severity' },
              ', and branch filters. Choose ',
              { strong: 'Review case' },
              ' for the matching item.',
            ),
          ],
        },
        {
          title: 'Review the case details',
          blocks: [
            paragraphBlock(
              'Compare the case summary and available linked customer or transaction details with the records you can verify. Treat suggested information as a prompt to investigate, not as proof by itself.',
            ),
          ],
        },
        {
          title: 'Record a case decision',
          blocks: [
            calloutBlock({
              tone: 'warning',
              title: 'This records a case decision, not a transaction decision',
              paragraphs: [
                [
                  'Acknowledge or Resolve changes the case status. It does not approve, reject, or reverse a purchase or redemption.',
                ],
              ],
            }),
            paragraphBlock(
              'Choose ',
              { strong: 'Acknowledge' },
              ' or ',
              { strong: 'Resolve' },
              ', enter the required ',
              { strong: 'Decision reason' },
              ', and choose ',
              { strong: 'Record decision' },
              '. Check the displayed case status before following up.',
            ),
          ],
        },
      ],
    },
  },
  {
    category: 'supervisor',
    slug: 'transactions',
    title: 'Review branch transactions',
    keywords: 'purchases redemptions receipt history',
    steps: [],
    content: {
      introduction: [
        'Use Transactions to find and review transactions in your branch scope.',
      ],
      steps: [
        {
          title: 'Find the transaction',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Transactions' },
              ' and use the branch-scoped date and status filters to narrow the results. Open a row to check its customer, receipt, amount, and current status.',
            ),
          ],
        },
        {
          title: 'Review the details',
          blocks: [
            paragraphBlock(
              'Compare the transaction with the receipt or related approval. A status shown in the details is the current returned status; use the linked approval when a decision is still pending.',
            ),
          ],
        },
        {
          title: 'If a reversal action is shown',
          blocks: [
            paragraphBlock(
              'The details may offer ',
              { strong: 'Request reversal' },
              ' for an eligible record. This is a separate financial action, not part of ordinary review.',
            ),
            calloutBlock({
              tone: 'warning',
              title: 'Do not reverse a transaction as a lookup step',
              paragraphs: [
                [
                  'Only continue with an authorized reversal after confirming the record and reason. Enter the reason, type REVERSE, then choose Confirm reversal. The system records a separate reversal entry; it does not edit or delete the original transaction. If you only need to investigate, close the details without submitting a reversal.',
                ],
              ],
            }),
          ],
        },
      ],
    },
  },
  {
    category: 'supervisor',
    slug: 'assign-card',
    title: 'Assign a loyalty card',
    keywords: 'cards assign issue serial eligible customer',
    steps: [],
    content: {
      introduction: [
        'Assign a new card serial to an eligible customer after checking the customer and the serial.',
      ],
      beforeYouBegin: [
        ['Have the physical card serial and confirm the intended customer.'],
      ],
      steps: [
        {
          title: 'Select the customer',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Cards' },
              ' and choose ',
              { strong: 'Assign card' },
              '. Use ',
              { strong: 'Search customers' },
              ' to find the intended person, then select the matching customer.',
            ),
          ],
        },
        {
          title: 'Check assignment eligibility',
          blocks: [
            paragraphBlock(
              'Review ',
              { strong: 'Assignment eligibility' },
              '. An inactive customer or a customer who already has an active card cannot be assigned another card through this workflow.',
            ),
            paragraphBlock(
              'For an eligible customer, enter the physical serial under ',
              { strong: 'New card serial' },
              ' and choose ',
              { strong: 'Review assignment' },
              '.',
            ),
          ],
        },
        {
          title: 'Confirm the assignment',
          blocks: [
            listBlock(
              [{ strong: 'Customer name' }],
              [{ strong: 'New card serial' }],
              [{ strong: 'Eligibility result' }],
            ),
            calloutBlock({
              tone: 'warning',
              title: 'Check the customer and serial before assigning',
              paragraphs: [
                [
                  'Assign card links this serial to the selected customer. If either detail is wrong, go back and correct it before submitting.',
                ],
              ],
            }),
            paragraphBlock(
              'When the review is correct, choose ',
              { strong: 'Assign card' },
              '. Wait for the success message and check the refreshed customer/card details.',
            ),
          ],
        },
      ],
    },
  },
  {
    category: 'admin',
    slug: 'overview',
    title: 'Use the administrator overview',
    keywords: 'dashboard metrics activity reports approvals refresh',
    steps: [],
    content: {
      introduction: [
        'Use Overview to get a summary of portal activity, then open a workspace for the source records.',
      ],
      steps: [
        {
          title: 'Review the overview',
          blocks: [
            listBlock(
              [{ strong: 'Credit issued vs redeemed' }, ' chart'],
              [{ strong: 'Customer registrations' }, ' chart'],
              [{ strong: 'Recent activity' }, ' list'],
              ['The key metrics shown at the top of the page'],
            ),
            paragraphBlock(
              'Choose ',
              { strong: 'Refresh overview' },
              ' to request an update. Wait for the displayed result before assuming the figures changed.',
            ),
          ],
        },
        {
          title: 'Open the source workspace',
          blocks: [
            paragraphBlock(
              'Use ',
              { strong: 'Reports' },
              ' for scoped totals, ',
              { strong: 'Audit' },
              ' for actor activity, or the relevant operations workspace for a record-level review. The overview is a summary, not proof of an individual transaction or decision.',
            ),
          ],
        },
      ],
    },
  },
  {
    category: 'admin',
    slug: 'users',
    title: 'Review staff access',
    keywords: 'users accounts roles',
    steps: [],
    content: {
      introduction: [
        'Use Operations → Users to review staff accounts and apply an approved access change.',
      ],
      beforeYouBegin: [
        [
          'Have the approved staff access request before changing a role, branch, or account status.',
        ],
      ],
      steps: [
        {
          title: 'Find the staff account',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Operations' },
              ', then choose ',
              { strong: 'Users' },
              '. Search for the staff account and compare the assigned branch, account status, and role with the approved request.',
            ),
          ],
        },
        {
          title: 'Review the requested access',
          blocks: [
            paragraphBlock(
              'Open the account workflow shown on screen. Check each staff, branch, role, and status value before saving. Use the exact action available for creating a new account or updating an existing account.',
            ),
          ],
        },
        {
          title: 'Confirm an access change',
          blocks: [
            calloutBlock({
              tone: 'warning',
              title: 'Role and status changes affect what staff can do',
              paragraphs: [
                [
                  'Change access only to match an approved request. A wrong role, branch, or status can expose or block staff workflows.',
                ],
              ],
            }),
            paragraphBlock(
              'For profile changes, type ',
              { strong: 'UPDATE' },
              ' in the confirmation field and choose the displayed update action. After the response, refresh or reopen the account and verify the saved details before trying again.',
            ),
          ],
        },
      ],
    },
  },
  {
    category: 'admin',
    slug: 'devices',
    title: 'Pair a POS device',
    keywords: 'devices register terminal',
    steps: [],
    content: {
      introduction: [
        'Pair a registered POS device with its intended browser and verify the binding before staff use the POS.',
      ],
      steps: [
        {
          title: 'Select the registered device',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Devices' },
              ' and select the device registered for the intended branch. Confirm the device and branch details before starting a pairing.',
            ),
          ],
        },
        {
          title: 'Confirm the target POS browser',
          blocks: [
            paragraphBlock(
              'On the authorized target POS browser, choose the pairing action shown for that device and confirm the target-browser checkbox in the dialog. The available action depends on the device’s current binding state.',
            ),
            calloutBlock({
              tone: 'warning',
              title: 'Pairing replaces existing device sessions',
              paragraphs: [
                [
                  'Re-pairing invalidates existing sessions for the device. Coordinate with the cashier and make sure you selected the correct browser before continuing.',
                ],
              ],
            }),
            paragraphBlock(
              'Choose ',
              { strong: 'Start pairing on this browser' },
              ', wait for the result, and verify the refreshed binding status.',
            ),
          ],
        },
      ],
    },
  },
  {
    category: 'admin',
    slug: 'cards',
    title: 'Manage and assign loyalty cards',
    keywords: 'cards assign issue serial block reactivate replace',
    steps: [],
    content: {
      introduction: [
        'Use Cards to assign a serial to an eligible customer or manage an issued card that you have verified.',
      ],
      steps: [
        {
          title: 'Choose assignment or card management',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Cards' },
              ' to search issued cards, or choose ',
              { strong: 'Assign card' },
              ' to start an assignment.',
            ),
          ],
        },
        {
          title: 'Assign a card',
          blocks: [
            paragraphBlock(
              'Search customers and select the intended customer. Check ',
              { strong: 'Assignment eligibility' },
              '; inactive customers and customers who already have an active card are not eligible. For an eligible customer, enter ',
              { strong: 'New card serial' },
              ', choose ',
              { strong: 'Review assignment' },
              ', and compare the customer and serial.',
            ),
            calloutBlock({
              tone: 'warning',
              title: 'Verify before assigning',
              paragraphs: [
                [
                  'The assignment links the serial to the selected customer. Correct any mismatch before choosing Assign card.',
                ],
              ],
            }),
            paragraphBlock(
              'Choose ',
              { strong: 'Assign card' },
              ' and check the success result and refreshed customer details.',
            ),
          ],
        },
        {
          title: 'Manage an issued card',
          blocks: [
            paragraphBlock(
              'Search for the card by serial and verify the customer and current status. Use only the action available for that status: ',
              { strong: 'Block card' },
              ', ',
              { strong: 'Reactivate card' },
              ', or ',
              { strong: 'Replace card' },
              '.',
            ),
            calloutBlock({
              tone: 'warning',
              title: 'Check before changing the issued card',
              paragraphs: [
                [
                  'Block and Reactivate change whether the current card can be used. Replace changes the issued card and requires a new serial. Only submit the operation that matches the approved request.',
                ],
              ],
            }),
            paragraphBlock(
              'Type the confirmation shown for the chosen operation: ',
              { strong: 'BLOCK' },
              ', ',
              { strong: 'REACTIVATE' },
              ', or ',
              { strong: 'REPLACE' },
              '. For Replace card, enter the new serial first. Verify the refreshed card status; if the response is uncertain, search both serials before retrying.',
            ),
          ],
        },
      ],
    },
  },
  {
    category: 'admin',
    slug: 'audit',
    title: 'Review audit activity',
    keywords: 'audit history changes actor id record action',
    steps: [],
    content: {
      introduction: [
        'Use Audit to look up recent audit entries for a staff actor and review what records were affected.',
      ],
      steps: [
        {
          title: 'Search by actor ID',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Audit' },
              ' and enter the Actor ID (the ID of the staff user whose activity you are checking). This workspace searches by actor ID; it does not provide a general filter by event time or action.',
            ),
          ],
        },
        {
          title: 'Review the returned entries',
          blocks: [
            paragraphBlock(
              'Check the actor, action, affected record, and time shown for each result. Compare the event with the approved change request and use the linked workspace if you need more record details.',
            ),
            calloutBlock({
              tone: 'info',
              title: 'Audit is a read-only review',
              paragraphs: [
                [
                  'Audit entries explain recorded activity. This page does not edit or reverse the action.',
                ],
              ],
            }),
          ],
        },
      ],
    },
  },
  {
    category: 'admin',
    slug: 'branches',
    title: 'Manage branches',
    keywords: 'branch location create edit status timezone receipt week',
    steps: [],
    content: {
      introduction: [
        'Use Branches to find a branch, review its settings, create an approved new branch, or update an existing branch.',
      ],
      steps: [
        {
          title: 'Find or open a branch',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Operations' },
              ' and choose ',
              { strong: 'Branches' },
              '. Use ',
              { strong: 'Search branches' },
              ', ',
              { strong: 'Filter branches by status' },
              ', or ',
              { strong: 'Refresh' },
              '. Choose ',
              { strong: 'View branch' },
              ' to inspect the branch settings and assigned devices.',
            ),
          ],
        },
        {
          title: 'Create a branch',
          blocks: [
            paragraphBlock(
              'Choose ',
              { strong: 'Create branch' },
              ' only when you have an authorized request and the correct branch details. Complete ',
              { strong: 'Branch name' },
              ', ',
              { strong: 'Timezone' },
              ', and ',
              { strong: 'Receipt-week start day' },
              '. Check the timezone spelling and the correct week-start day before submitting.',
            ),
            paragraphBlock(
              'After the response, check the created branch in the directory. If creation is uncertain, refresh and inspect the list before trying again; do not create a duplicate.',
            ),
          ],
        },
        {
          title: 'Update existing branch settings',
          blocks: [
            paragraphBlock(
              'Open the branch and review ',
              { strong: 'Branch settings' },
              ' and ',
              { strong: 'Assigned devices' },
              '. Make only the approved changes.',
            ),
            calloutBlock({
              tone: 'warning',
              title: 'Branch changes affect staff operations',
              paragraphs: [
                [
                  'Check the branch and settings carefully before saving. A wrong timezone or receipt-week start can change how branch activity is grouped.',
                ],
              ],
            }),
            paragraphBlock(
              'Type ',
              { strong: 'UPDATE' },
              ' in the confirmation field and choose ',
              { strong: 'Save branch settings' },
              '. Verify the updated branch after the response.',
            ),
          ],
        },
      ],
    },
  },
  {
    category: 'admin',
    slug: 'policies',
    title: 'Review loyalty policies',
    keywords:
      'policies earn rate redemption minimum basket purchase threshold offline',
    steps: [],
    content: {
      introduction: [
        'Use Policies to review or change the purchase and redemption rules for a selected branch.',
      ],
      steps: [
        {
          title: 'Select a branch and review its policy',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Policies' },
              ', choose the correct ',
              { strong: 'Branch' },
              ', and wait for the policy to load. Check the displayed version before editing.',
            ),
            listBlock(
              [{ strong: 'Earn rate (%)' }],
              [{ strong: 'Minimum redemption (₦)' }],
              [{ strong: 'Max redemption per basket (%)' }],
              [{ strong: 'Flag purchases over (₦)' }],
              [{ strong: 'Purchase approval over (₦)' }],
              [{ strong: 'Maximum purchase (₦)' }],
              [{ strong: 'Redemption approval over (₦)' }],
              [{ strong: 'Disable offline redemption' }],
            ),
          ],
        },
        {
          title: 'Check and save an approved change',
          blocks: [
            paragraphBlock(
              'Enter the values from the approved policy change. If a value is invalid, the page asks you to check the policy values before saving.',
            ),
            calloutBlock({
              tone: 'warning',
              title: 'Policy changes affect future transactions',
              paragraphs: [
                [
                  'Confirm the branch and every value before saving. These settings control how purchase and redemption workflows calculate or route transactions.',
                ],
              ],
            }),
            paragraphBlock(
              'Choose ',
              { strong: 'Save changes' },
              ' and wait for ',
              { strong: 'Policy saved.' },
              '. If the page says the policy changed elsewhere, reload it and review the current version before entering the change again.',
            ),
          ],
        },
      ],
    },
  },
  {
    category: 'admin',
    slug: 'adjustments',
    title: 'Submit a credit or debit adjustment',
    keywords:
      'adjustments customer amount reason balance credit debit submit consequence preview',
    steps: [],
    content: {
      introduction: [
        'Use Adjustments only for an authorized correction to a customer’s ShopCity Credit balance.',
      ],
      beforeYouBegin: [
        ['Have the approved adjustment request and the correct customer ID.'],
        [
          'Know whether the correction is a credit or debit and the exact amount and reason.',
        ],
      ],
      steps: [
        {
          title: 'Enter the adjustment details',
          blocks: [
            listBlock(
              [{ strong: 'Customer ID' }],
              [{ strong: 'Amount' }, ' (in naira; enter a positive amount)'],
              [{ strong: 'Adjustment type' }, ': choose Credit or Debit'],
              [{ strong: 'Reason' }],
            ),
            paragraphBlock(
              'Check the customer ID and amount carefully. The page converts the entered naira amount to kobo for the financial request.',
            ),
          ],
        },
        {
          title: 'Review the consequence',
          blocks: [
            paragraphBlock(
              'Read the ',
              { strong: 'Consequence preview' },
              ' and check the ',
              { strong: 'Confirmation' },
              ' value. Make sure the direction, amount, customer, and reason match the approved request.',
            ),
            calloutBlock({
              tone: 'warning',
              title: 'This changes the customer’s balance',
              paragraphs: [
                [
                  'A credit adds value and a debit removes value. This adds an entry to financial history; do not submit a test or a second adjustment to fix an uncertain response.',
                ],
              ],
            }),
            paragraphBlock(
              'Type ',
              { strong: 'SUBMIT' },
              ' in the confirmation field and choose ',
              { strong: 'Submit adjustment' },
              ' once.',
            ),
          ],
        },
        {
          title: 'Verify the response',
          blocks: [
            paragraphBlock(
              'Check ',
              { strong: 'Action response' },
              '. If the result is unavailable or uncertain, verify the customer’s current balance and adjustment history before any retry.',
            ),
          ],
        },
      ],
    },
  },
  {
    category: 'admin',
    slug: 'transactions',
    title: 'Review all transactions',
    keywords:
      'purchases redemptions receipt history status search branch date reversal',
    steps: [],
    content: {
      introduction: [
        'Use Transactions to search the available transaction records and inspect their details and current status.',
      ],
      steps: [
        {
          title: 'Search the available records',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Transactions' },
              ' and use the receipt, branch, date, or status filters shown on screen. Results are paged and filtered; this page is not an unlimited export of every transaction.',
            ),
          ],
        },
        {
          title: 'Review the transaction',
          blocks: [
            paragraphBlock(
              'Open the matching record and compare the customer, receipt, amount, date, and status with the source receipt or approval. Use the linked record context to investigate a question.',
            ),
          ],
        },
        {
          title: 'If a reversal action is available',
          blocks: [
            paragraphBlock(
              'Some eligible transaction details may show ',
              { strong: 'Request reversal' },
              '. This is a separate financial action, not part of ordinary review.',
            ),
            calloutBlock({
              tone: 'warning',
              title: 'Do not reverse a record to investigate it',
              paragraphs: [
                [
                  'Only perform an authorized reversal after checking the transaction and its reason. Enter the reason, type REVERSE, then choose Confirm reversal. The system records a separate reversal entry; it does not edit or delete the original transaction. If you only need details, leave the record unchanged.',
                ],
              ],
            }),
          ],
        },
      ],
    },
  },
  {
    category: 'admin',
    slug: 'approvals',
    title: 'Review approvals',
    keywords:
      'approval centre pending purchase redemption decision needs review reason detail',
    steps: [],
    content: {
      introduction: [
        'Use Approval Centre to review a pending purchase or redemption request and record an administrator decision.',
      ],
      steps: [
        {
          title: 'Find a pending request',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Approval Centre' },
              ' and set ',
              { strong: 'Approval status filter' },
              ' to ',
              { strong: 'Needs review' },
              '. Choose a request category, then search or page through the results.',
            ),
          ],
        },
        {
          title: 'Review the evidence',
          blocks: [
            listBlock(
              [{ strong: 'Customer and branch' }],
              [{ strong: 'Receipt number and transaction' }],
              [{ strong: 'Amount and request type' }],
              [{ strong: 'Submitted reason and supporting details' }],
            ),
            paragraphBlock(
              'Compare these details with the original receipt or transaction evidence before deciding. A request that is no longer pending is read-only.',
            ),
          ],
        },
        {
          title: 'Submit the decision',
          blocks: [
            calloutBlock({
              tone: 'warning',
              title: 'Approval or rejection is a financial decision',
              paragraphs: [
                [
                  'Only decide after verifying the evidence and following the approved policy. If the result of a previous submission is unclear, refresh the queue and check the request before trying again.',
                ],
              ],
            }),
            paragraphBlock(
              'Choose ',
              { strong: 'Approve' },
              ' or ',
              { strong: 'Reject' },
              ', select a ',
              { strong: 'Decision reason' },
              ', and optionally enter ',
              { strong: 'Additional detail' },
              '. Choose the matching ',
              { strong: 'Submit approval' },
              ' or ',
              { strong: 'Submit rejection' },
              ' action once. The decision reason is required.',
            ),
          ],
        },
      ],
      sections: [
        {
          id: 'sc-help-section-admin-approval-result',
          title: 'Verify the result',
          blocks: [
            listBlock(
              [{ strong: 'Needs review' }, ': the request is still pending.'],
              [
                { strong: 'Approved or Rejected' },
                ': the decision is recorded.',
              ],
              [
                { strong: 'Expired' },
                ': the request is no longer available for a decision.',
              ],
            ),
            paragraphBlock(
              'Wait for the response and check the updated status in the refreshed queue. Then check Transactions for the transaction status before contacting the cashier.',
            ),
          ],
        },
      ],
    },
  },
  {
    category: 'admin',
    slug: 'fraud',
    title: 'Review fraud activity',
    keywords: 'fraud flags risk monitoring severity status branch review case',
    steps: [],
    content: {
      introduction: [
        'Use Fraud to review a flagged case and record a case-level decision.',
      ],
      steps: [
        {
          title: 'Find the case',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Fraud' },
              ' and use the available ',
              { strong: 'Status' },
              ', ',
              { strong: 'Severity' },
              ', and branch filters. Choose ',
              { strong: 'Review case' },
              ' for the matching record.',
            ),
          ],
        },
        {
          title: 'Review the linked information',
          blocks: [
            paragraphBlock(
              'Compare the case details with any linked customer or transaction information that is available. Suggested context is not a substitute for checking the source record.',
            ),
          ],
        },
        {
          title: 'Record the case decision',
          blocks: [
            calloutBlock({
              tone: 'warning',
              title: 'This does not approve or reverse a transaction',
              paragraphs: [
                [
                  'Acknowledge or Resolve records the case outcome only. Use Approval Centre or the transaction workflow for a separate financial decision.',
                ],
              ],
            }),
            paragraphBlock(
              'Choose ',
              { strong: 'Acknowledge' },
              ' or ',
              { strong: 'Resolve' },
              ', enter the required ',
              { strong: 'Reason for your decision' },
              ', and choose ',
              { strong: 'Submit decision' },
              '. Check the displayed result and case status.',
            ),
          ],
        },
      ],
    },
  },
  {
    category: 'admin',
    slug: 'operations',
    title: 'Use the operations workspace',
    keywords:
      'operations users devices branches audit adjustments overview reports controls',
    steps: [],
    content: {
      introduction: [
        'Use Operations to open the administration workspace for the task you need to complete.',
      ],
      steps: [
        {
          title: 'Choose a workspace tab',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Operations' },
              ' and choose ',
              { strong: 'Overview' },
              ', ',
              { strong: 'Reports' },
              ', or ',
              { strong: 'Controls' },
              '. Controls links to Users, Devices, Branches, Audit, and Adjustments.',
            ),
          ],
        },
        {
          title: 'Open the task workspace',
          blocks: [
            listBlock(
              [{ strong: 'Users' }, ' to review staff access'],
              [{ strong: 'Devices' }, ' to review or pair a POS device'],
              [{ strong: 'Branches' }, ' to review or manage branch settings'],
              [{ strong: 'Audit' }, ' to review recorded staff activity'],
              [
                { strong: 'Adjustments' },
                ' for an approved balance correction',
              ],
            ),
            paragraphBlock(
              'Each destination has its own permissions, validation, and confirmation. Follow the guide for that workspace before making a change.',
            ),
          ],
        },
      ],
    },
  },
  {
    category: 'admin',
    slug: 'reports',
    title: 'Review reports',
    keywords: 'reports insights branch period totals timezone transactions',
    steps: [],
    content: {
      introduction: [
        'Use Reports to review the metrics for a selected reporting period, branch, and timezone.',
      ],
      steps: [
        {
          title: 'Choose the report scope',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Reports' },
              ' and select the reporting period and branch scope shown on the page. Check the displayed timezone so you know which business dates the report uses.',
            ),
          ],
        },
        {
          title: 'Read the measures carefully',
          blocks: [
            paragraphBlock(
              'Review the totals and metrics for that scope. Some figures are saved report snapshots, not a simple sum of records in the selected period. Loyalty purchase value is not the same as total POS sales.',
            ),
            calloutBlock({
              tone: 'info',
              title: 'Verify individual records separately',
              paragraphs: [
                [
                  'Open Transactions to inspect a receipt or current status. A report total does not prove that a particular transaction was approved.',
                ],
              ],
            }),
          ],
        },
      ],
    },
  },
  {
    category: 'admin',
    slug: 'customers',
    title: 'Manage customer records',
    keywords:
      'customers registration profile lookup consent card serial phone duplicate',
    steps: [],
    content: {
      introduction: [
        'Use Customers to find an existing profile or register a new customer with the correct details and consent.',
      ],
      steps: [
        {
          title: 'Search before creating a profile',
          blocks: [
            paragraphBlock(
              'Open ',
              { strong: 'Customers' },
              ' and search for the person first. Open a matching profile to review the available details instead of creating a second record.',
            ),
          ],
        },
        {
          title: 'Enter new customer details',
          blocks: [
            paragraphBlock(
              'If no matching profile exists, use the customer registration workflow. The required details are ',
              { strong: 'Full name' },
              ', ',
              { strong: 'Phone number' },
              ', ',
              { strong: 'First card serial' },
              ', and loyalty consent. Marketing opt-in is a separate optional choice.',
            ),
            listBlock(
              [{ strong: 'Full name' }],
              [{ strong: 'Phone number' }],
              [{ strong: 'First card serial' }],
              [{ strong: 'Loyalty consent' }],
              ['Marketing opt-in, if the customer chooses it'],
            ),
          ],
        },
        {
          title: 'Review and submit',
          blocks: [
            calloutBlock({
              tone: 'warning',
              title: 'Confirm the customer and consent before saving',
              paragraphs: [
                [
                  'Check the name, phone, card serial, and loyalty choice with the customer. Do not select marketing opt-in unless the customer chooses it.',
                ],
              ],
            }),
            paragraphBlock(
              'Submit the registration and wait for the result. A duplicate or conflict means you should review the existing record and correct the details, not immediately submit again. After success, verify the customer, first card, and consent shown by the app.',
            ),
          ],
        },
      ],
    },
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

function flattenGuideParagraph(paragraph: GuideParagraph) {
  return paragraph
    .map((part) => (typeof part === 'string' ? part : part.strong))
    .join('');
}

function flattenGuideBlock(block: GuideBlock): string[] {
  switch (block.type) {
    case 'paragraph':
      return [flattenGuideParagraph(block.content)];
    case 'list':
      return block.items.map(flattenGuideParagraph);
    case 'table':
      return [
        block.table.headers.join(' '),
        ...block.table.rows.flatMap((row) => row.map(flattenGuideParagraph)),
      ];
    case 'callout':
      return [
        block.callout.title,
        ...block.callout.paragraphs.map(flattenGuideParagraph),
      ];
  }
}

function flattenStructuredGuideContent(content: StructuredGuideContent) {
  const text = [flattenGuideParagraph(content.introduction)];
  if (content.beforeYouBegin) {
    text.push(...content.beforeYouBegin.map(flattenGuideParagraph));
  }
  for (const step of content.steps) {
    text.push(step.title, ...step.blocks.flatMap(flattenGuideBlock));
  }
  for (const section of content.sections ?? []) {
    text.push(section.title, ...section.blocks.flatMap(flattenGuideBlock));
  }
  return text.join(' ');
}

export function guideSearchText(guide: Guide) {
  return [
    guide.category,
    guide.title,
    guide.keywords,
    ...guide.steps,
    ...(guide.content ? [flattenStructuredGuideContent(guide.content)] : []),
  ].join(' ');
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
        guideSearchText(guide).toLowerCase().includes(term),
      ),
  );
}
