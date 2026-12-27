# Help Centre workflow audit

Audit scope: all 29 staff route pages under `apps/web/app/(shell)/` and the workflow components they render, mapped to 30 role-specific guide entries. The guide catalogue is `apps/web/app/(shell)/help/guides.ts`. This is a source-level documentation audit; it does not claim that external services or live business records were exercised.

## Route coverage

| Staff role    | Implemented route          | Help guide                                           | Implementation inspected                                                                                  |
| ------------- | -------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Cashier       | `/cashier`                 | Cashier overview; customer registration access       | `cashier/page.tsx`, `cashier-overview-lookup.tsx`                                                         |
| Cashier       | `/cashier/lookup`          | Find a customer                                      | `cashier/lookup/page.tsx`, `cashier-transaction-route.tsx`                                                |
| Cashier       | `/cashier/customers`       | Find a customer                                      | `cashier/customers/page.tsx`, `customer-workspace.tsx`                                                    |
| Cashier       | `/cashier/earn`            | Capture a purchase                                   | `cashier-transaction-route.tsx`, `earn-transaction-form.tsx`                                              |
| Cashier       | `/cashier/redeem`          | Redeem loyalty credit                                | `cashier-transaction-route.tsx`, `redeem-transaction-form.tsx`                                            |
| Cashier       | `/cashier/transactions`    | Check a recent transaction                           | `cashier/transactions/page.tsx`, `transaction-workspace.tsx`                                              |
| Cashier       | `/cashier/sync`            | Review offline purchases                             | `cashier/sync/page.tsx`                                                                                   |
| Supervisor    | `/supervisor`              | Supervisor overview                                  | `supervisor/page.tsx`                                                                                     |
| Supervisor    | `/supervisor/approvals`    | Review pending approvals                             | `approvals-panel.tsx`                                                                                     |
| Supervisor    | `/supervisor/cards`        | Review an issued loyalty card; Assign a loyalty card | `supervisor-card-workflows.tsx`, `supervisor-issued-card-directory.tsx`, `supervisor-card-assignment.tsx` |
| Supervisor    | `/supervisor/customers`    | Register or review a customer                        | `supervisor-customer-workflows.tsx`, `customer-registration-flow.tsx`                                     |
| Supervisor    | `/supervisor/devices`      | Review branch POS devices                            | `device-management.tsx` (`supervisor` variant)                                                            |
| Supervisor    | `/supervisor/fraud`        | Review flagged activity                              | `supervisor-flagged-activity.tsx`                                                                         |
| Supervisor    | `/supervisor/reports`      | Read a branch report                                 | `supervisor-operational-reports.tsx`                                                                      |
| Supervisor    | `/supervisor/transactions` | Review branch transactions                           | `supervisor-transactions-dashboard.tsx`, `transaction-workspace.tsx`                                      |
| Administrator | `/admin`                   | Administrator overview                               | `admin-overview.tsx`                                                                                      |
| Administrator | `/admin`                   | Administrator overview                               | `admin/page.tsx`, `admin-overview.tsx`                                                                    |
| Administrator | `/admin/adjustments`       | Submit a credit or debit adjustment                  | `admin/adjustments/page.tsx`                                                                              |
| Administrator | `/admin/approvals`         | Review approvals                                     | `approvals-panel.tsx`                                                                                     |
| Administrator | `/admin/audit`             | Review audit activity                                | `admin/audit/page.tsx`                                                                                    |
| Administrator | `/admin/branches`          | Manage branches                                      | `admin-branch-management.tsx`                                                                             |
| Administrator | `/admin/cards`             | Manage and assign loyalty cards                      | `supervisor-card-workflows.tsx` (`admin` audience)                                                        |
| Administrator | `/admin/customers`         | Manage customer records                              | `customer-workspace.tsx`, `customer-registration-flow.tsx`                                                |
| Administrator | `/admin/devices`           | Pair a POS device                                    | `device-management.tsx`                                                                                   |
| Administrator | `/admin/fraud`             | Review fraud activity                                | `fraud-flags-panel.tsx`                                                                                   |
| Administrator | `/admin/operations`        | Use the operations workspace                         | `admin/operations/page.tsx`                                                                               |
| Administrator | `/admin/policies`          | Review loyalty policies                              | `admin/policies/page.tsx`                                                                                 |
| Administrator | `/admin/reports`           | Review reports                                       | `admin/reports/page.tsx`, `supervisor-operational-reports.tsx`                                            |
| Administrator | `/admin/transactions`      | Review all transactions                              | `admin-transactions-dashboard.tsx`, `transaction-workspace.tsx`                                           |
| Administrator | `/admin/users`             | Review staff access                                  | `admin-staff-management.tsx`                                                                              |

## Permission and behavior checks

- Guide records are partitioned by `cashier`, `supervisor`, and `admin`; `guidesVisibleTo` returns cashier-only guides to cashiers, cashier plus supervisor guides to supervisors, and all three groups to administrators.
- The authenticated Help page resolves the staff session on the server and uses the role-filtered guide set for both the index and article lookup. A restricted direct article path is not returned as an article.
- Cashier registration is explicitly unavailable in the cashier overview; the guide directs the cashier to an authorized supervisor or administrator instead of suggesting a bypass.
- Supervisor approval decisions require a decision reason. Administrator approval decisions use the implemented reason selector and optional additional detail.
- Supervisor and administrator fraud workflows use the implemented `Acknowledge` / `Resolve` choices and require a reason before recording/submitting a decision.
- Card assignment describes the implemented eligibility check, review step, and final confirmation. Issued-card management links to the customer card view and only names the rendered block, reactivate, and replace operations.
- Device pairing instructions are limited to the UI's target-browser confirmation and pairing steps; they warn that re-pairing invalidates existing device sessions.
- Financial guidance treats an approval as pending until confirmed and does not recommend repeating queued receipts or altering confirmed ledger history.

## GitNexus scope

- The canonical GitNexus index includes `workflow-states-implementation` but not the target optimization branch. Branch-qualified target impacts therefore could not be resolved from that index.
- Canonical-index upstream impact was LOW/exact for `AppShellContent` (one direct caller, the ShellLayout process) and LOW/exact for `AppSidebar` (one direct caller, two shell flows).
- Target-worktree `detect_changes({scope: 'all'})` mapped the expected four changed files and two existing symbols, but returned HIGH and six affected ShellLayout flows. This is a real shared-shell review signal, not the unrelated broad dirty-worktree result. The source change is limited to admitting `/help` in the shell route check and setting its breadcrumb; server-side Help session/role checks remain independent. Existing session/navigation regression tests and the added role tests passed, and the target production build completed.

## Verification results and limits

- `help-guides.spec.ts` is a Jest-only suite; `playwright.config.ts` explicitly ignores it so Playwright does not collect Jest globals as browser tests.
- Against the production build, a local mock backend issued synthetic cashier, supervisor, and administrator sessions. Each role loaded its index and an allowed direct article; unauthorized Admin article paths rendered the application's `Page not found` UI without article text, and an anonymous visitor was redirected to login.
- Search returned role-appropriate receipt results; the policy query produced no cashier/supervisor match and the administrator result. Desktop and 390px mobile layouts were captured for all roles; measured document width matched the 390px viewport, and the browser reported no page errors.
- Screenshot files: `test-results/help-centre-preview/{cashier,supervisor,admin}-{desktop,mobile}.png`.
- `apps/web` typecheck, targeted ESLint, and four Jest suites passed (35 tests). The production Next build compiled and generated all static pages; the Help route is dynamically rendered. One pre-existing hook-dependency warning remains in `supervisor-flagged-activity.tsx`.
- Restricted direct paths render the not-found UI; in the browser run, Next's streamed document response status was 200. No restricted article content rendered. The URL/content access check passed, but the transport status is recorded rather than described as an HTTP 404.
- API-backed business mutations and live external services were not exercised; only the Help Centre shell/article behavior used synthetic data. On 2026-12-27, GitHub's Vercel integration completed Preview deployments for `shopcity-lp` and `shopcity-api`; the Help Centre Preview URL is `https://shopcity-ck7hiqsfd-shop-city.vercel.app`.
- Manual UI acceptance was recorded on 2026-12-27: the user reviewed and approved the Help Centre interface. This is interface acceptance, not a claim of remote authenticated role testing. An unauthenticated request to Preview `/help` redirected to Vercel SSO, so automated remote synthetic-role/search/article/responsive checks were not run. Those behaviors were checked locally against the production build with synthetic sessions. No Production deployment occurred.
