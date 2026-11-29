# Implementation and evidence tasks

## Release isolation and baseline

- [x] Preserve original `workflow-states-implementation` worktree and all unrelated dirty/untracked files.
- [x] Create the isolated candidate from base `a6b1a3ff`; preserve the approved F0/F10 runtime behavior and SMS-disabled safeguards from `e0d48a6` without merging the divergent commits or disturbing the original worktree. Keep only the scoped candidate implementation/evidence paths; `node_modules` and generated artifacts are excluded.
- [x] Record pre-change GitNexus impacts for CreditExpiryService, ExpiryReminderService, ReportMaterializerService, F8 snapshot, and scheduler execution; F2 returned HIGH and was disclosed, while candidate-wide stale-index analysis is also HIGH. See the impact tracker.
- [x] Refresh GitNexus against the isolated candidate worktree and re-run impacts/detect-changes. Fresh symbol impacts and the candidate-wide CRITICAL result (19 files, 59 symbols, 20 flows) are recorded in the impact tracker; CRITICAL is a blocking review finding, not a pass.
- [x] Restore fail-closed fraud dependency injection: `OutboxWorkerRuntime` does not construct a default `FraudService`; missing `FraudOutboxProcessor` rejects fraud work; `bootstrapWorker` requires/forwards the processor; production construction sites explicitly inject `FraudService`; and unit/integration fixtures cover configured and missing dependencies. Preserve F0/F10 runtime and SMS-disabled behavior.
- [ ] Record baseline invocation/eligibility/query/processing metrics for original and F0/F10-only configurations using disposable local database only.

## Increment A — F1 credit expiry

- [x] Freeze the authoritative predicate from `CreditExpiryService.lockDueLots`, financial constraints, duplicate-prevention schema, tenant relations, and bounded catch-up behavior.
- [x] Add minimal read-only eligibility helper and supporting partial index; use explicit timestamptz reference normalized to UTC against bare UTC-naive indexed columns.
- [x] Prove false cannot strand legitimately expired work for the tested due/positive-balance predicate; partial failures retain transaction rollback/retry behavior and missed daily work remains eligible. Inconsistent historical rows remain visible to the helper because it matches the service selector; no historical conversion is performed.
- [x] Add exact before/at/after tests, concurrent redemption/expiry tests, duplicate invocation tests, serializable retry/rollback tests, and integer-kobo ledger/audit invariants. Tenant-wide sweep semantics remain those of the existing global service; the helper is read-only.
- [x] Test equivalent SQL/Nest outcomes across UTC, Africa/Lagos, Europe/Berlin, Pacific/Auckland, America/New_York and DST transitions.
- [x] Measure F1 eligibility/index behavior with disposable fixtures. Forced `EXPLAIN (ANALYZE, BUFFERS)` used the partial index (0.087 ms execution, 1 buffer hit on tiny fixture); representative natural-plan/volume measurements remain an explicit pre-shared-deployment gate.
- [x] Record new F1 regression evidence separately; do not edit prior F1 recertification evidence.
- [x] Run focused unit/Testcontainers tests and GitNexus impact/detect-changes; F1-specific impact is LOW, while candidate-wide aggregate is HIGH and recorded for review.

## Increment B — F2 expiry reminders

- [x] Document current reminder-day UTC window, positive lots, customer-level group, dedupe date, candidate limit, transactional revalidation, outbox/SMS creation, and downstream disabled behavior. No service-level marketing-preference/suppression check exists in the current F2 candidate path; this change adds none and leaves SMS cutoff/provider handling downstream.
- [x] Preserve the existing daily-window rule: a missed reminder date is not backfilled; test the next day's invocation remains ineligible for that missed date.
- [x] Add the read-only UTC F2 eligibility helper and reuse the single positive-balance partial CreditLot index; helper creates/discards/dispatches no SMS or outbox work.
- [x] Test exact date boundaries, multi-lot aggregation, zero-balance exclusion, existing reminder, concurrent invocations, unique-date dedupe, missed run, and existing SMS-disabled lane behavior. Add disposable PostgreSQL regressions for tenant-separated reminder/outbox/SMS evidence and a committed balance change between outer candidate selection and locked transactional revalidation; downstream suppression/cutoff code is unchanged and remains Nest/outbox-owned.
- [x] Run five-timezone/DST parity, forced index-usability measurement, focused unit/Testcontainers tests, and pre-change GitNexus impact; service contract matches. Representative natural-plan/volume review and a successful post-change GitNexus refresh remain final-release gates.

## Increment C — F7 report materialization

- [x] Inventory every report output and source dependency from full materializer query/planning code, including time/branch timezone/dormant windows; see `docs/release-evidence/f7-report-materialization-freshness-assessment-2026-11-28.md`.
- [ ] Enumerate every application, job, script, trigger, and direct-SQL writer for each dependency; identify invalidation point/transaction.
- [ ] Design tenant/scope dirty generations, coalescing, initial tenant/scope state, compare-and-set acknowledgement, and race ordering; do not equate COMPLETED state with freshness.
- [ ] Design date-transition invalidation and bounded periodic full reconciliation for missed markers.
- [ ] Preserve existing cursor/lease fairness; failure must not advance cursor or erase dirty state.
- [ ] Implement transactional invalidation only after exhaustive source-writer coverage is verified; use migration only in disposable local database.
- [ ] Compare incremental output byte/semantically against existing full materialization for all scopes/dates/timezones and concurrent mutation during materialization.
- [ ] Test duplicate/coalesced invalidations, new tenants/branches, rollback, crash/recovery, DST/date changes, retry, no starvation, and reconciliation repair.
- [ ] Measure write amplification, indexed eligibility plans, materialization latency and false-negative absence after a complete invalidation design exists.
- [x] Exhaustive proof is unavailable in this candidate; keep F7 unconditional and record the blocker in the F7 assessment.
- [ ] Run focused integration tests and GitNexus impact before every changed writer/materializer symbol; review aggregate risk and `detect_changes`.

## Increment D — F8 operations snapshots

- [x] Document UTC bucket identity, tenant set, metric calculations/thresholds, upsert, duplicate semantics, cursor pagination/wrap, partial failures and recovery; see the F8 assessment evidence.
- [ ] Prove whether current-bucket completeness can be checked with an indexed bounded predicate without suppressing fresh metrics or tenant catch-up.
- [x] No safe completeness proof is available because the bucket upsert refreshes mutable operational metrics; keep hourly invocation unconditional and document why.
- [ ] Test missing tenant/bucket, duplicate capture, partial page/failure, new tenant, missed hour, cursor fairness and operational metric changes while user activity is idle.
- [ ] Preserve every snapshot metric; consider DB-native generation only after parity verification.

## Increment E — F9 retention

- [x] Confirm only `PilotOperationsSnapshot` rows are in scope; cutoff is strict `< now - 30 days`; batch and `SKIP LOCKED` semantics are authoritative.
- [x] Inspect audit requirements, global all-tenant scope, overlapping execution, failure/recovery and leases; no per-row deletion audit exists in the current scheduled flow.
- [x] Add only a read-only indexed `EXISTS` helper with Nest-owned bounded deletion; no stored-function deletion or counter change.
- [x] Test strict cutoff, bounded batches, concurrent cleanup, statement failure atomicity, retention-only target, and later retry/recovery exclusively in disposable Testcontainers fixtures.
- [x] Measure forced existing-index usability and run focused unit/Testcontainers tests plus pre-change GitNexus impact. Representative natural-plan/volume evidence and a successful post-change GitNexus refresh remain final-release gates.

## Unified dispatch guidance — documentation only

- [x] Build a seven-row historical identity/flow/eligibility/fingerprint matrix without raw commands/secrets in `docs/runbooks/workerless-seven-job-dispatch-guidance.md`.
- [x] Specify target/environment, identity/fingerprint, parser/one-dispatch, double-wrap, privilege, and fail-closed guards in future-only guidance.
- [x] Specify request correlation as an explicit open gate, missed-work recovery, evidence retention and redaction.
- [x] Document staged inactive migration/deploy, progressive owner-authorized reactivation, emergency deactivation, and prior-definition restoration.
- [x] Keep guidance non-executable; no remote query, migration, command transformation, deployment, or schedule operation was executed.

## Benchmark and final gates

- [x] Compare original unconditional, F0/F10-only, and F0/F1/F2/F9/F10-gated projections under idle, low/normal, moderate, burst and recovery synthetic workloads; projected per-tick dispatch counts and local helper timings are recorded in `docs/release-evidence/workerless-seven-job-comparative-dispatch-benchmark-2026-11-28.md`. These are not observed Cron/HTTP counts.
- [ ] Measure external HTTP invocation/skip counts, DB execution duration, rows examined, query plans, processing latency, missed work and duplicates.
- [x] State explicitly that local results do not measure Vercel Active CPU or realized hosting savings.
- [x] Run a bounded 100k-row-per-table synthetic local SQL microbenchmark with natural PostgreSQL 16 plans for F1/F2/F9; evidence and limitations are recorded in `docs/release-evidence/workerless-seven-job-local-sql-microbenchmark-2026-11-28.md`.
- [x] Run focused tests after each increment before moving to the next.
- [x] Run build, lint, typecheck, Prisma validation, formatting, diff check, focused unit tests, and bounded Testcontainers regressions. Six unit suites/71 tests and the F7 deadline suite/2 tests passed. The bounded full integration run completed with 36 suites and 199 tests passing, 0 failures; one shared-backup suite and one shared-backup test were skipped because protected fixture paths were not supplied. Two optional `--detectOpenHandles` runs timed out without a Jest summary; the standard outbox suite and `--detectOpenHandles --forceExit` passed.
- [x] Restore focused OpenSpec validation through the existing `openspec:validate` package script: `workerless-seven-job-eligibility` validates successfully, and all 83 active changes pass. Run the full integration suite with the bounded `--runInBand` runner; document the two protected-backup skips rather than fabricating or accessing shared fixtures.
- [x] Record the fresh GitNexus CRITICAL aggregate and exact symbol impacts without changing unrelated files to reduce the count. The owner explicitly accepts the residual CRITICAL and F2 HIGH classifications for the scoped Release A local commit; this does not waive deployment gates.
- [x] Produce the final scoped manifest and record owner-authorized **local staging/commit GO** with separate deployment NO-GO in `docs/release-evidence/workerless-seven-job-candidate-final-review-2026-11-28.md`. No push or remote operation is authorized.
