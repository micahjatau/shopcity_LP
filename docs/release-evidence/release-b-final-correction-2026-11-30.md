# Release B final correction and Preview-readiness evidence

Date: 2026-11-30. **Local-only corrective commit.** It is a direct child of frozen candidate `ac466fabdd2b9210c4efe07f575c7de1b4de3975`; obtain the exact commit SHA with `git rev-parse HEAD` on `optimization/release-b-vercel-bff-2026-11-29`. Release B compatibility parent `b6b6fc9cad65afcca6335edddddc891c194ef3ce` and Release A `591ff1251ff3960dd60d473698f0eb0a606cc993` are unchanged. No push, deployment, remote database access, shared migration, Vault/Cron change, schedule operation, SMS dispatch, financial mutation, or credential change occurred.

## 1. Financial trigger reconciliation

The migration is unchanged; SHA-256 is `535515ab21cf8878a18108226d0e75b261f4e9268c3f89e59257cba951581048`.

`test/financial-schema-reconciliation.int-spec.ts` now verifies exact trigger inventory rather than accepting only a changed count:

- All **25 original financial integrity triggers** match the expected relation, trigger name, target function, event mask and deferrable/initially-deferred flags.
- All **45 F7 invalidation triggers** match the nine intended source tables, names, target functions and events: `AllocationRestoration`, `Approval`, `AuditLog`, `CreditExpiry`, `CreditLot`, `LoyaltyLedgerEntry`, `Receipt`, `Redemption`, and `RedemptionAllocation`; each has statement AFTER INSERT/UPDATE/DELETE/TRUNCATE invalidation plus nested row AFTER INSERT/UPDATE/DELETE invalidation.
- Exact inventory equality detects missing, duplicate or unexpected triggers. The 70 trigger count remains a secondary consistency check, not the sole assertion.
- Existing financial repair, immutable ledger, allocation/restoration, expiry and tenant scoping assertions remain in place.

The F7 migration queues tenant invalidation within the originating transaction and uses a deferred commit trigger for generation changes. Rollback therefore rolls back source and invalidation state together. Local test evidence is not a substitute for target ownership/grant, external writer, RLS or privileged bypass review. Detailed inventory and owner checks are in `f7-preview-owner-rehearsal-package-2026-11-30.md`.

## 2. Lagos redemption defect and correction

The historical scenario was reproduced with persisted branch timezone `Africa/Lagos`, UTC timestamps, and the existing authoritative ledger events. ShopCity's schema/config default is Lagos, but branch-scoped reports read persisted `Branch.timezone`; that setting can override the default. No shared/Preview branch records were queried, so their values remain unknown. No stored timezone values were changed.

Boundary fixture (all in a disposable PostgreSQL database):

- Earn of 2,000 kobo at `2025-12-31T22:59:59.999Z` = Lagos 23:59:59.999, immediately before midnight.
- Redemption of 300 kobo at `2025-12-31T23:00:00.001Z` = Lagos 2026-01-01 00:00:00.001, immediately after midnight and across the month/year boundary.
- Reversal/restoration of 300 kobo at `2026-01-01T23:30:00Z` = Lagos 2026-01-02 00:30, after Lagos midnight but before UTC midnight.
- A 100-kobo debit adjustment follows on Jan 2; a separate historical 500-kobo credit adjustment expires; final live liability is 1,900 kobo.

For the Jan 1 Lagos redemption day, independent closing balance is **2,000 earned − 300 redemption = 1,700 kobo**. The prior UTC-date `dayEnd` included the next Lagos day's reversal and returned **2,000 kobo** (reproduced against the same local fixture with the old formula). The smallest safe correction changes only `buildRedemptionSummaries`'s cutoff to use the existing `endOfReportDate(reportDate, scope.timezone, asOf)` helper. The corrected output is **1,700 kobo**. No ledger, transaction, expiry, tenant/branch filter, schema, persisted timezone, DST abstraction, or incremental reporting behavior changed.

## 3. Seven-family historical report parity

New test: `test/f7-historical-parity.int-spec.ts`. It applies all 65 candidate migrations to disposable PostgreSQL 16 and checks all seven persisted output families against independently derived integer-kobo expectations. All reported expected/actual fields matched:

| Output family         | Independently expected                                                                                                                                                                                                          | Actual                       | Result |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- | ------ |
| Daily financial       | 2025-12-31: 1 transaction, purchase 100,000, credit issued 2,000, redeemed 0, closing liability 2,000; 2026-01-01 closing liability 1,700; historical 2025-03-11 expiry 500 and liability 0; as-of 2026-06-15 outstanding 1,900 | Same values and report dates | PASS   |
| Cashier daily         | 2025-12-31: 1 transaction, purchase 100,000, credit issued 2,000; 2026-01-02 reversal count 1                                                                                                                                   | Same values and report dates | PASS   |
| Customer snapshot     | Purchase 100,000; balance 1,900; one visit; last activity `2025-12-31T22:59:59.999Z`; not dormant at 180-day threshold                                                                                                          | Same                         | PASS   |
| Liability buckets     | Expiry month `2026-12`; age `90+`; one customer/lot; outstanding 1,900                                                                                                                                                          | Same                         | PASS   |
| SMS daily             | 5 messages: queued 1, sent 1, delivered 1, failed 1, suppressed 1, retry 2, dead-letter 1; date 2025-12-31                                                                                                                      | Same                         | PASS   |
| Redemption daily      | Date 2026-01-01; count 1; requested 300; confirmed 0; reversed 300; 1 consumed lot/allocation; ending balance 1,700                                                                                                             | Same                         | PASS   |
| Materialization state | `COMPLETED`; `asOf=2026-06-15T12:00:00.000Z`; `materializedAt=2026-06-15T12:05:00.000Z`                                                                                                                                         | Same                         | PASS   |

The fixture re-materializes after a dormant-threshold configuration change and asserts the branch remains `Africa/Lagos`; no non-Nigeria timezone behavior is introduced or asserted. Stored financial source data is synthetic and disposable only.

## 4. Targeted regression verification

Environment: Node.js `v22.23.4`, npm `10.9.9`, lockfile-pinned Prisma `6.19.3`; all integration databases were disposable Testcontainers PostgreSQL. Protected backup paths were not supplied or accessed, and protected-backup tests remain skipped/not run.

- Targeted integration run: **12 suites passed, 92 tests passed, 0 failed**. Eleven suites ran together for the financial schema reconciliation; financial state and immutable-ledger invariants; redemption allocation/approval/reversal isolation; credit expiry; report materialization and Lagos seven-family parity; scheduled-job lease/retry and outbox recovery. The tenant-ownership suite passed separately: 1 suite / 2 tests.
- Root unit tests: **84 suites passed, 705 tests passed**.
- ESLint on the changed TypeScript implementation and integration tests: passed.
- `npm run typecheck`: passed.
- `npm run build`: passed.
- Strict OpenSpec validation of `f7-report-freshness-fair-materialization`: **1/1 valid, 0 issues**.
- Prettier check on all seven proposed changed paths: passed after formatting the three new/updated Markdown evidence files.
- `git diff --check`: passed at the recorded final review.

The first targeted integration invocation used an out-of-date generated Prisma client and failed 2 suites / 7 tests because `ReportMaterializationWork` was absent from the generated client. After generating Prisma Client from this frozen candidate schema, the complete targeted set passed 11/11 suites and 90/90 tests. The previous generated client artifact was restored after verification; no dependency or lockfile changed. This initial failed attempt is not counted as passing evidence.

The owner-supplied completed assurance remains accepted and preserved; broad unrelated suites/OpenSpec failures were not rerun or repaired. In particular, the 37 previously confirmed repository-wide OpenSpec failures remain pre-existing and are outside this correction.

## 5. Exact corrective manifest — owner-authorized

Only these seven paths are in the owner-authorized corrective patch:

1. `src/modules/reports/report-materializer.service.ts`
2. `test/financial-schema-reconciliation.int-spec.ts`
3. `test/f7-historical-parity.int-spec.ts`
4. `docs/release-evidence/f7-preview-owner-rehearsal-package-2026-11-30.md`
5. `docs/release-evidence/f7-gitnexus-manual-impact-inventory-2026-11-30.md`
6. `docs/release-evidence/release-a-b-combined-manifest-corrected-2026-11-30.md`
7. `docs/release-evidence/release-b-final-correction-2026-11-30.md`

No Prisma migration, lockfile, generated artifact, environment file, scheduler implementation, source financial writer, or persisted configuration is in scope. GitNexus index is stale/unavailable; manual impact analysis was updated. This is not a GitNexus pass.

## 6. Database-owner package and Preview blockers

The owner handoff package is updated with the migration checksum, 25+45 trigger inventory, transactional invalidation, target role ownership/grants, external/privileged writer coverage, trigger-bypass risks, tenant isolation, backup/isolated restore, sequential migration rehearsal, protected backup test paths, Lagos report parity, financial reconciliation, and forward-recovery procedure. Protected backup tests and all shared-target attestations remain outstanding.

Known Preview blockers only:

- Hosting eligibility for `shop-city` and both Preview projects.
- Preview Redis availability/connectivity/credentials.
- Preview device authentication/WebAuthn credentials.
- Verified Preview-only DB connectivity and isolation from Production.
- Frontend/backend Preview origins, CORS and CSRF mapping.
- API deployment-protection bypass credential.
- Scheduler authentication credential.
- Representative database-owner-approved backup, isolated restore, sequential migration, role/writer/bypass and financial/report rehearsal.
- Fresh authorized live scheduler-state verification; no claim is made that schedules are inactive.
- Read-only verification of actual branch timezone settings; a non-Lagos stored branch timezone can override the Lagos default and must be surfaced before any separately approved correction.
- Exact-SHA deployment authorization after corrective commit.

No complete environment-variable audit is repeated. Destination mapping is recorded in `release-a-b-combined-manifest-corrected-2026-11-30.md`. Production remains isolated and untouched. Keep F7 disabled, F8 unconditional, SMS disabled, and do not activate Preview schedules.

## 7. Separate rollout decisions

- **Gate A — corrective local commit: GO.** Owner authorized the exact seven-path manifest subject to pre-commit verification, which passed. The commit is local only; no push is authorized.
- **Gate B — combined Preview deployment: NO-GO.** Infrastructure, target security, backup/restore, representative migration and fresh scheduler-state blockers remain open.
- **Gate C — F7 eligibility activation: NO-GO.** Requires separate external-writer, trigger/grant, freshness, representative performance, eligibility-parity and recovery certification plus explicit approval. It is not a prerequisite for initial Preview deployment if the migration/durable processing is shown safe while eligibility remains false.

Only the authorized local corrective commit was created. No push, deployment, shared migration, schedule activation, SMS dispatch, financial mutation or credential change occurred. Separate exact-SHA Preview authorization and all other deployment gates remain outstanding.
