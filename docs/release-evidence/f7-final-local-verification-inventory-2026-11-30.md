# F7 final local verification inventory

Date: 2026-11-30. Candidate: `/tmp/shopcity-release-b-vercel-bff`, HEAD `b6b6fc9cad65afcca6335edddddc891c194ef3ce`. Local disposable-test evidence only; no shared database, deployment, migration, schedule, SMS, or financial operation.

## Frontend Jest coverage

The four recorded `jest.web.config.cjs` shards passed **44 suites / 438 tests** (151 + 87 + 102 + 98). A fresh `--listTests` comparison used the same `unit:test` script, config, and `--runInBand` setting for the complete inventory and each `--shard=N/4`: 44 full-inventory paths, 44 shard assignments, 44 unique paths, no omissions, no unexpected paths, and no duplicate assignments. The full unsharded run is not required to accept this gate and was not repeated.

The package's separate `jest.a11y.config.cjs` inventory was also checked mechanically and run in four bounded shards: **40 suites / 407 tests** (144 + 78 + 92 + 93). Set comparison found 40 full-inventory paths, 40 assignments, 40 unique paths, and no omissions, unexpected paths, or duplicates. Each shard passed 10/10 suites. The token-drift check and design-system Node tests also passed previously (13/13). These results cover the web package's unit and accessibility Jest configurations without relying on the prior timed-out unsharded wrapper.

## Integration inventory and reconciliation

Jest config: `test/jest-int.json` (`testRegex: .int-spec.ts$`). The inventory contains **37** integration spec files. Seven suites account for the **74 unique passing test cases** reported from complete bounded summaries:

| Integration spec                              | Passing cases | Evidence                                                                                            |
| --------------------------------------------- | ------------: | --------------------------------------------------------------------------------------------------- |
| `test/credit-expiry-invariants.int-spec.ts`   |             6 | Complete bounded Jest summary                                                                       |
| `test/financial-state-invariants.int-spec.ts` |             8 | Complete bounded Jest summary                                                                       |
| `test/immutable-earn-ledger.int-spec.ts`      |            15 | Complete bounded Jest summary                                                                       |
| `test/outbox-worker-recovery.int-spec.ts`     |            17 | Complete bounded partitions; four-test group additionally re-run together below                     |
| `test/report-materialization.int-spec.ts`     |             7 | Complete bounded Jest summary; all 65 migrations applied to disposable PostgreSQL 16                |
| `test/reversal-lot-isolation.int-spec.ts`     |            10 | Complete bounded Jest summary                                                                       |
| `test/scheduled-jobs.int-spec.ts`             |            11 | Complete bounded Jest summary; includes F7 durable lease and PostgreSQL integer-argument regression |
| **Total**                                     |        **74** | Unique test cases, not a claim that the complete repository integration inventory passed            |

The other **30 suites** have no complete passing summary in the evidence reviewed here and remain unverified. They contain 129 direct test call sites plus two conditional shared-backup call sites (131 total). Counts below are source call sites; these are exact suite paths and test titles, not claims about how many cases a Jest parameterization would expand to.

| Unverified integration spec                         |                Declared direct test call sites |
| --------------------------------------------------- | ---------------------------------------------: |
| `test/atomic-redeem-migration-upgrade.int-spec.ts`  |                                              1 |
| `test/auth-http.int-spec.ts`                        |                                             22 |
| `test/bootstrap-credential.int-spec.ts`             |                                              3 |
| `test/credit-expiry.int-spec.ts`                    |                                              5 |
| `test/customer-email.int-spec.ts`                   |                                              1 |
| `test/device-binding-constraint.int-spec.ts`        |                                              3 |
| `test/device-binding-shared-backup.int-spec.ts`     |            0 direct; 1 conditional backup test |
| `test/expiry-reminder.int-spec.ts`                  |                                              6 |
| `test/financial-repair-restore.int-spec.ts`         | 2 direct; 1 additional conditional backup test |
| `test/financial-schema-reconciliation.int-spec.ts`  |                                              1 |
| `test/fraud-behavior.int-spec.ts`                   |                                              2 |
| `test/health.int-spec.ts`                           |                                              1 |
| `test/lot-allocation-ordering.int-spec.ts`          |                                              1 |
| `test/offline-earn-sync-http.int-spec.ts`           |                                              1 |
| `test/offline-earn-sync.int-spec.ts`                |                                             10 |
| `test/openapi.int-spec.ts`                          |                                             13 |
| `test/outbox-migration-deploy.int-spec.ts`          |                                              1 |
| `test/phase-1.int-spec.ts`                          |                                              7 |
| `test/prisma.int-spec.ts`                           |                                              1 |
| `test/receipt-migration-upgrade.int-spec.ts`        |                                              5 |
| `test/receipt-quarantine-sql.int-spec.ts`           |                                              3 |
| `test/receipts.int-spec.ts`                         |                                             19 |
| `test/redemption-allocation-invariants.int-spec.ts` |                                              5 |
| `test/redemption-approval.int-spec.ts`              |                                              8 |
| `test/redis-throttle-fail-closed.int-spec.ts`       |                                              1 |
| `test/sms-reference-backfill.int-spec.ts`           |                                              1 |
| `test/tenant-ownership.int-spec.ts`                 |                                              2 |
| `test/webauthn-phase2-migration.int-spec.ts`        |                                              1 |
| `test/webauthn-provisioning.int-spec.ts`            |                                              2 |
| `test/webauthn-session-revocation.int-spec.ts`      |                                              1 |

The two conditional backup-rehearsal tests are not run without protected local backup paths; neither was enabled. The 30-suite count is not a statement that every listed suite is relevant to F7. In particular, authentication/WebAuthn suites are listed as unverified repository-wide regression coverage, while no authentication implementation was changed by F7.

## Four-test outbox process/cleanup diagnostic

The previously timing-out four-test group was rerun as one Jest process with `--detectOpenHandles`, without `--forceExit` or assertion changes:

- `keeps Redis empty until the worker publishes committed outbox rows`
- `publishes pending outbox rows and delivers sms after worker recovery`
- `recovers and completes durable report refresh work`
- `excludes completed report refresh events from recovery`

Result: **4 passed, 13 name-filtered skips, 0 failed; Jest exited naturally with code 0 in 37.844 seconds** after applying the candidate's migrations to disposable PostgreSQL 16. The case-level reporter recorded all four as passed; no open-handle report was emitted. This supersedes the earlier 300-second timeout for this specific group; it does not retroactively turn that timed-out invocation into a pass or establish the cause of that earlier timeout.

Lifecycle review: the test suite awaits Prisma disconnect and Testcontainers stop; `OutboxWorkerRuntime.stop()` clears its polling intervals, waits for active recovery/report polling, then closes BullMQ worker and queue. Redis test support sends SIGKILL and waits 250 ms but does not await the child `exit` event, a cleanup limitation worth tracking. The successful natural process exit and `--detectOpenHandles` run found no live Jest handle. The F7 scheduler integration's competing claim paths and the report integration's stale-generation race passed; no DB lock timeout was reported. No Testcontainers-labeled container or candidate Jest process remained after the run. The earlier timeout's root cause remains unproven.

At the final diagnostic, cgroup memory events showed no OOM/OOM-kill; root storage remained critically constrained at 100% use with about 305 MB free. Thus resource pressure remains plausible but is not established as the earlier timeout's cause. Existing local Supabase/probe listeners and long-lived Redis listeners were left untouched.

## Accepted evidence and remaining local coverage

Accepted as local evidence: root unit suite **84 suites / 705 tests**, root build, exact-lock dependency-version checks, unchanged root/web lockfile hashes, F7 report unit tests **12/12**, F7 report integration **7/7**, scheduler integration **11/11**, frontend Jest unit and accessibility shards above, and the 74 unique integration cases above. The exact 10 root lint globs from `lint:src`/`lint:test` were each run with `--no-cache`; all passed across **290 TypeScript files**. The separate web `eslint . --no-cache` also exited 0 with 0 errors and one pre-existing warning at `apps/web/components/workflows/supervisor-flagged-activity.tsx:604` (missing `refresh` hook dependency). No auto-fix was used. Targeted formatting and `git diff --check` passed.

This inventory is intentionally explicit about the 30 unverified integration suites. It does not label the full integration command as passed and does not claim that bounded evidence replaces all repository integration tests.

## Exact unverified test callsites

These titles are read from the 30 unverified spec files. The two backup-gated entries are conditionally skipped unless protected local backup paths are supplied; they are not counted as passing.

### `test/atomic-redeem-migration-upgrade.int-spec.ts`

- L22: upgrades the prior schema and preserves it through pg_dump/pg_restore

### `test/auth-http.int-spec.ts`

- L183: logs in, rotates, rejects stale sessions, and logs out over HTTP
- L284: pairs a target browser, authenticates a cashier from its token cookie, then atomically resets sessions
- L426: preserves browser A when browser A resets device B
- L540: returns truthful reversal and receiptless transaction boundaries over HTTP
- L616: replays concurrent same-key adjustment requests with the same response
- L671: replays concurrent same-key reversal requests with the same response
- L721: binds login sessions to attested devices
- L757: ignores an incidental device locator for Admin login but rejects invalid explicit proof
- L793: allows bearer-authenticated unsafe requests without CSRF
- L814: writes ip, account, and pair buckets for login throttling
- L844: serializes cashier customer reads with active balance and without PII
- L887: serializes supervisor customer reads without raw bigint or credit lots
- L945: serializes card lookup with minimized customer active balance
- L973: exposes the tenant-scoped management card lookup only to supervisors and admins
- L1117: lists tenant-scoped issued cards in all lifecycle states with bounded filtered cursors
- L1273: limits management card lookup with the cards.lookup policy
- L1297: returns 201 for confirmed redemption and 202 for pending approval redemption
- L1365: returns RATE_LIMITED when earn throttling is exhausted
- L1394: rejects protected requests when the tenant or branch is inactive
- L1431: serves branch config from the database
- L1463: rejects public config when the tenant or branch is inactive
- L1483: reports readiness from live postgres and redis dependencies

### `test/bootstrap-credential.int-spec.ts`

- L10: rejects weak bootstrap passwords outside tests
- L22: rejects the documented bootstrap placeholder outside tests
- L34: fails fast when Supabase credentials are missing

### `test/credit-expiry.int-spec.ts`

- L49: expires a full remaining lot exactly once
- L90: expires only the remaining amount on a partially consumed lot
- L127: skips fully consumed and future lots
- L158: retries serialization conflicts during concurrent sweeps for the same due lot
- L190: keeps advisory and Nest expiry boundaries UTC-invariant across timezones and DST

### `test/customer-email.int-spec.ts`

- L34: stores and searches customers by email and card serial

### `test/device-binding-constraint.int-spec.ts`

- L101: reconciles the legacy branch and allows reactivation of an UNPAIRED device
- L118: allows active UNPAIRED and WEBAUTHN devices without legacy HMAC secrets
- L136: requires secret metadata for active HMAC_LEGACY devices only

### `test/device-binding-shared-backup.int-spec.ts`

- L15: [conditional, skipped without protected backup] restores the current backup and rehearses the binding-aware migration without touching Supabase

### `test/expiry-reminder.int-spec.ts`

- L44: aggregates multiple qualifying lots into one customer-day reminder and dedupes on repeat sweep
- L123: keeps reminder evidence and SMS intents tenant-scoped
- L210: revalidates the balance after a lot changes between candidate selection and transaction
- L277: excludes fully consumed lots and SMS failure does not alter lot validity
- L336: does not backfill a reminder date missed by the existing daily window
- L365: matches reminder eligibility and Nest UTC-day boundaries across timezones and DST

### `test/financial-repair-restore.int-spec.ts`

- L38: reconciles synthetic upgrade-path migration objects and historical adjustment evidence
- L212: rejects adjustment evidence mismatches and immutable-field updates
- L527: [conditional, skipped without protected backup] reconciles protected shared-backup migration objects and historical adjustment evidence

### `test/financial-schema-reconciliation.int-spec.ts`

- L132: repairs Preview-shaped drift atomically and preserves F1 financial invariants

### `test/fraud-behavior.int-spec.ts`

- L90: produces all six behavioral rule codes from PostgreSQL source rows
- L340: suppresses below-threshold behavioral findings

### `test/health.int-spec.ts`

- L71: /health/ready (GET)

### `test/lot-allocation-ordering.int-spec.ts`

- L36: allocates FIFO by expiry, earned-at, and id while ignoring ineligible lots

### `test/offline-earn-sync-http.int-spec.ts`

- L115: accepts offline earn batches over HTTP and preserves replayed results

### `test/offline-earn-sync.int-spec.ts`

- L85: confirms an offline earn and replays the exact original response
- L150: rejects a changed payload for the same local record without mutating the original replay
- L202: keeps valid neighbors in a mixed batch
- L259: creates pending approval without ledger or lot effects
- L321: rejects invalid offline earn boundaries without confirming any financial effect
- L514: rejects an offline duplicate after the receipt was captured online
- L564: rejects an online duplicate after the receipt was captured offline
- L602: keeps one financial effect for concurrent online/offline duplicate submissions
- L634: keeps one financial effect for concurrent distinct offline duplicate submissions
- L671: keeps one financial effect for concurrent offline duplicate submissions

### `test/openapi.int-spec.ts`

- L15: does not double-prefix versioned routes
- L23: documents the response envelope
- L44: keeps the card contract on serialNumber
- L61: documents report snapshot, drilldown, and SMS inspection paths
- L78: documents required registration consent choices
- L92: documents the receipt capture contract
- L116: documents the earn contract for confirmed and pending approval outcomes
- L142: documents endpoint-specific earn error codes
- L171: documents approval decision policy-change errors on the approval endpoint
- L181: documents the branch-scoped Supervisor receipt search contract
- L214: documents the public reversal review contract
- L225: documents the receiptless unsupported transaction response
- L236: documents the transaction, ledger, and approval list payloads

### `test/outbox-migration-deploy.int-spec.ts`

- L6: applies the outbox schema cleanly and exposes the expected indexes

### `test/phase-1.int-spec.ts`

- L46: normalizes phones and blocks duplicate active customers
- L112: records store marketing withdrawal without changing registration consent
- L193: rolls back withdrawal evidence and idempotency when audit recording fails
- L257: preserves card replacement history
- L381: issues and refreshes backend sessions
- L429: rejects concurrent session rotation attempts
- L483: blocks duplicate active card creation and replacement races

### `test/prisma.int-spec.ts`

- L31: executes a basic query

### `test/receipt-migration-upgrade.int-spec.ts`

- L285: copies only migrations before the receipt integrity target
- L310: preserves trimmed legacy identity and drops legacy receipt columns
- L370: rejects null and whitespace-only legacy receipt references
- L396: rejects duplicate legacy POS receipt identities
- L431: keeps unapproved duplicate rows untouched during staged quarantine

### `test/receipt-quarantine-sql.int-spec.ts`

- L14: executes the operational receipt quarantine SQL runbooks
- L191: rejects placeholder operator metadata without deleting receipts
- L332: rejects a second batch that races for the same receipt claim

### `test/receipts.int-spec.ts`

- L157: captures and replays the same receipt for the same idempotency key
- L203: rejects the same receipt when idempotency keys differ
- L217: rejects the same receipt when a different cashier submits it
- L242: serializes concurrent captures of the same physical receipt
- L273: rejects the same receipt when a different card is used
- L320: accepts the same receipt on a week boundary
- L391: accepts a zero-based receipt week start day
- L449: rejects invalid stored receipt week start values
- L496: keeps cashier device binding separate from Admin login locators and rejects spoofed receipt device fields
- L565: derives the receipt branch from the transaction snapshot when a device is reassigned after login
- L608: rejects future and stale cashier timestamps
- L650: allows a privileged timestamp override with audit evidence
- L685: marks purchases beyond the approval threshold as pending approval
- L710: enforces the hard purchase ceiling
- L756: approves a pending receipt from a different reviewer
- L797: rejects self-approval on a pending receipt
- L828: rejects a pending receipt through the approval workflow
- L869: allows an expired completed idempotency record to be ignored
- L907: allows an expired pending idempotency record to be ignored

### `test/redemption-allocation-invariants.int-spec.ts`

- L41: accepts allocation rows when debit totals and lot balance evidence match
- L72: rejects allocation rows that are not reflected in credit lot balance
- L94: rejects allocation totals that do not equal the debit ledger amount
- L125: rejects restoration rows that are not reflected in credit lot balance
- L186: rejects restorations that point to the wrong original debit

### `test/redemption-approval.int-spec.ts`

- L87: creates, lists, and executes a real high-value redemption approval
- L252: atomically redeems prior credit and earns on the paid remainder
- L353: returns the same response for concurrent same-key redemption requests
- L388: returns RECEIPT_ALREADY_USED for concurrent different-key duplicate receipts
- L449: prevents concurrent immediate redemptions from overdrawing lots
- L492: allows only one supervisor to execute a redemption approval
- L561: prevents manual debit adjustments racing redemptions from overdrawing balance
- L607: prevents approval execution racing another redemption from overdrawing balance

### `test/redis-throttle-fail-closed.int-spec.ts`

- L100: returns service unavailable when Redis cannot be reached

### `test/sms-reference-backfill.int-spec.ts`

- L29: derives historical sms references from outbox payloads where possible

### `test/tenant-ownership.int-spec.ts`

- L33: rejects cross-tenant actor and audit writes
- L103: persists actorless system audit events

### `test/webauthn-phase2-migration.int-spec.ts`

- L120: keeps existing devices fail-closed as UNPAIRED and preserves legacy sessions

### `test/webauthn-provisioning.int-spec.ts`

- L48: persists pairing, two-phase cashier login, and device deactivation revocation
- L231: keeps UNPAIRED, HMAC_LEGACY, and WEBAUTHN proof paths exclusive

### `test/webauthn-session-revocation.int-spec.ts`

- L38: revokes the rotated successor when credential revocation races refresh
