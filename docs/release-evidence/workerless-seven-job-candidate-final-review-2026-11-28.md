# Workerless seven-job candidate — final local review (updated 2026-11-29)

## Decision

**Owner decision: GO for scoped local staging and commit only.** The owner explicitly accepts the documented CRITICAL candidate-wide GitNexus residual risk and F2 HIGH symbol impact for Release A, based on the completed behavioral review, affected-flow mapping, and regression evidence. This acceptance does not authorize remote operations, deployment, migration, Cron changes, or schedule reactivation. The last owner-provided Preview status reported all seven schedules inactive; this session made no remote query or schedule change.

F2's specific HIGH-impact symbol received source and regression review: its change is UTC normalization of SQL bind parameters, no business predicate/transaction behavior changed, and no F2 correctness defect was found. The GitNexus HIGH classification is retained as accepted residual risk, not suppressed. The CRITICAL aggregate is likewise retained as accepted for this local Release A commit. Deployment still lacks representative-volume natural plans, shared DDL-lock/maintenance and backup/rollback review, shared historical timestamp verification, authorized invocation/skip and end-to-end correlation measurements, and separate deployment authorization. F7 freshness/fairness is explicitly deferred; F7 and F8 remain unconditional for Release A. No Vercel Active CPU, hosted-runtime savings, or realized dispatch reduction is claimed.

**Staged-review disposition: GO for the exact approved manifest only.** At this pre-staging checkpoint no files are staged; exclude `node_modules`, generated artifacts, credentials, and unrelated content.

## Candidate isolation and lineage

- Candidate: `/tmp/shopcity-workerless-seven-job`, branch `optimization/workerless-seven-job-2026-11-28`, base `a6b1a3ff1ffb5bd1162274e40991a06bf6bba879`. The pre-acceptance overlay was uncommitted; the owner has now authorized one exact-scope local commit, with no push.
- The original worktree remains on `workflow-states-implementation` at `e0d48a6ae589cfe3ee4922a6fc45c2465a025559`. Its current short-status entries exactly match the saved baseline after excluding the branch header; all 19 pre-existing dirty entries remain. The existing F1 recertification evidence and original-worktree contents were not edited. No GitHub operation was performed; PR #54 was not queried or changed in this task.
- Candidate base `a6b1a3f` and original `e0d48a6` are **divergent**, not ancestor/descendant: merge base `97aca7f28a4807228588e9d404ffc9e5f750050f`; `a6b1a3f...e0d48a6` has 17 commits only on the candidate-base side and 9 only on the original side. Candidate source is an overlay on `a6b1a3f`; it has not merged `e0d48a6`.
- The approved F0/F10 lane implementation is preserved: `src/modules/outbox-processing/outbox-processing.service.ts`, its spec, and `src/jobs/approval-expiry.worker.ts` byte-match the original worktree at `e0d48a6`. `src/jobs/outbox-worker.runtime.ts` retains disabled-SMS and recovery behavior; relative to `e0d48a6`, its behavior change is the accepted fail-closed injected fraud processor contract. Relative to candidate base `a6b1a3f`, F0/F10 timestamp bind normalization is restored from the approved overlay. `src/worker.ts` and `OutboxProcessingModule` explicitly inject `FraudService`.
- `OutboxWorkerRuntime` no longer constructs a default fraud service. Missing `FraudOutboxProcessor` throws before fraud work can be handled; the outbox is left published/recoverable rather than falsely completed. `bootstrapWorker` now requires and forwards the processor. Every integration worker runtime that can process fraud explicitly injects a processor; the selector-only recovery fixture has an explicit test stub. The deliberate missing-injection unit case verifies fail-closed behavior.
- Pre-staging candidate status: **17 modified tracked paths**, **31 untracked content paths plus the `node_modules` symlink**, nothing staged. `node_modules` and generated `dist/` are not scope/manifest entries.

## Verification performed

- Focused unit regression: 6 suites / 71 tests passed across runtime, worker bootstrap, credit expiry, reminder revalidation, outbox processing, and scheduled jobs. F7 deadline unit suite: 1 suite / 2 tests passed.
- The earlier focused integration set passed 5 suites / 43 tests before the two F2 cases were added; the updated expiry-reminder suite then passed **6/6**. The full bounded run below includes the current test file. The candidate migration was applied only inside disposable PostgreSQL Testcontainers; the local migration tracker records no shared apply.
- Full bounded integration run: `TERMII_SENDER_ID=OEAlert npm run test:integration -- --json --outputFile=/tmp/shopcity-candidate-full-integration.json` completed in 733.5 seconds using the standard `--runInBand` runner: **36 suites passed, 199 tests passed, 0 failed**. One protected-shared-backup suite and one protected-shared-backup test were skipped because fixture paths were not supplied; no shared backup was accessed.
- Outbox recovery passed under the standard runner in 55.843s and under `--detectOpenHandles --forceExit` in 56.309s. Two `--detectOpenHandles` runs without `--forceExit` timed out at the 300-second command bound despite the standard suite passing; no Jest assertion summary was produced, and the diagnostic-mode cause remains unknown. The earlier missing-processor logs exposed integration test constructors without fraud injection; those fixtures now explicitly inject a processor and the standard/force-exit reruns pass.
- `npm run build` and `npm run prisma:validate` passed in the candidate verification cycle. After the F2 regression additions, `npm run lint`, `npm run typecheck`, full `npm run format:check`, and `git diff --check HEAD` passed.
- Focused OpenSpec validation passed for `workerless-seven-job-eligibility`; the existing `npm run openspec:validate` also passed all 83 active changes. No OpenSpec artifact validation gap remains.
- Two optional outbox `--detectOpenHandles` runs without `--forceExit` remain timed out without Jest summaries (todo #37). This diagnostic-mode issue is separate from the successful standard full integration run; do not claim that `--forceExit` proves cleanup.
- Comparative dispatch projections and SQL timings are synthetic/local evidence only; see `workerless-seven-job-comparative-dispatch-benchmark-2026-11-28.md` and `workerless-seven-job-local-sql-microbenchmark-2026-11-28.md`. They do not measure Cron/HTTP activity, hosted CPU, billing, or realized savings.

## GitNexus disposition

The candidate GitNexus index is current at base `a6b1a3f`. Before fraud dependency restoration, `detect_changes(scope: all)` was **CRITICAL** (19 tracked files, 59 symbols, 20 flows). The final post-restoration `detect_changes(scope: all)` after F2 regression additions and evidence updates is **CRITICAL** (17 tracked files, 59 changed symbols, 17 flows): the four fraud flows are no longer affected; `Bootstrap → GetDeliveryReport` is included in the current set. The 17 residual flows are classified in `workerless-seven-job-gitnexus-flow-review-2026-11-29.md`; no new correctness defect was identified in source review. The owner explicitly accepts the aggregate residual risk for the scoped Release A local commit; it remains a classification and does not authorize deployment.

`buildRevalidatedReminderCandidate` remains individually **HIGH**, exact: 7 impacted symbols, one direct caller (`ExpiryReminderService.enqueueDueReminders`), one `ScheduledJobsService.execute` flow group with 11 linked paths / 15 hits / earliest affected step 1, and three modules (`Credit-expiry`, `Scheduled-jobs`, `Jobs`). Caller-level `enqueueDueReminders` is LOW (10 symbols, 3 direct callers across 2 process groups). Unit and database-backed integration regressions cover fully consumed and updated-balance candidates, tenant-scoped reminder/outbox/SMS evidence, and unique-day dedupe. The F2 task's semantic review resolves no remaining F2 code defect; the HIGH classification is recorded and explicitly accepted for the scoped local commit, alongside the CRITICAL aggregate.

After staging the exact approved manifest (17 modified tracked paths and 31 added content paths), `gitnexus detect-changes --scope staged --repo /tmp/shopcity-workerless-seven-job` reported **CRITICAL**, 48 changed files, 281 changed symbols, and 17 affected processes. The broader changed-file/symbol totals include GitNexus-mapped documentation/OpenSpec sections; they are not a 48-file runtime blast radius. The CLI displayed 10 of the 17 affected processes. The affected-process total matches the previously reviewed 17-flow candidate result; no new process count appeared. The staged acceptance and check results are recorded in `workerless-seven-job-gitnexus-flow-review-2026-11-29.md`. The `node_modules` symlink remains excluded and unstaged.

## Scoped path manifest

This is a candidate-worktree inventory relative to `a6b1a3f`, **not a staging list**. Keep the work local and unstaged; exclude `node_modules` and generated `dist/`.

### Modified tracked paths (17)

```text
docs/database/migration-tracker.md
docs/development/gitnexus-impact-tracker.md
docs/runbooks/supabase-cron-workerless-processing.md
prisma/schema.prisma
src/jobs/approval-expiry.worker.ts
src/jobs/outbox-worker.runtime.spec.ts
src/jobs/outbox-worker.runtime.ts
src/modules/credit-expiry/credit-expiry.service.ts
src/modules/credit-expiry/expiry-reminder.service.ts
src/modules/outbox-processing/outbox-processing.service.spec.ts
src/modules/outbox-processing/outbox-processing.service.ts
src/modules/scheduled-jobs/scheduled-jobs.service.ts
test/credit-expiry-invariants.int-spec.ts
test/credit-expiry.int-spec.ts
test/expiry-reminder.int-spec.ts
test/outbox-worker-recovery.int-spec.ts
test/scheduled-jobs.int-spec.ts
```

### Untracked candidate content paths (31; `node_modules` symlink excluded)

```text
docs/development/scheduler-ownership-inventory-2026-11-27.md
docs/release-evidence/f0-f10-local-assurance-review-2026-11-27.md
docs/release-evidence/f1-scheduler-eligibility-regression-2026-11-28.md
docs/release-evidence/f2-scheduler-eligibility-regression-2026-11-28.md
docs/release-evidence/f7-report-materialization-freshness-assessment-2026-11-28.md
docs/release-evidence/f8-pilot-operations-snapshot-eligibility-assessment-2026-11-28.md
docs/release-evidence/f9-pilot-operations-retention-eligibility-2026-11-28.md
docs/release-evidence/p0-scheduler-local-benchmark-2026-11-27.md
docs/release-evidence/preview-scheduler-deployment-recommendation-2026-11-27.md
docs/release-evidence/workerless-seven-job-candidate-final-review-2026-11-28.md
docs/release-evidence/workerless-seven-job-comparative-dispatch-benchmark-2026-11-28.md
docs/release-evidence/workerless-seven-job-gitnexus-flow-review-2026-11-29.md
docs/release-evidence/workerless-seven-job-local-sql-microbenchmark-2026-11-28.md
docs/runbooks/preview-scheduler-p0-containment-2026-11-27.md
docs/runbooks/workerless-seven-job-dispatch-guidance.md
openspec/changes/p0-fluid-cpu-containment-design/.openspec.yaml
openspec/changes/p0-fluid-cpu-containment-design/design.md
openspec/changes/p0-fluid-cpu-containment-design/proposal.md
openspec/changes/p0-fluid-cpu-containment-design/specs/supabase-cron-scheduled-processing/spec.md
openspec/changes/p0-fluid-cpu-containment-design/tasks.md
openspec/changes/workerless-seven-job-eligibility/.openspec.yaml
openspec/changes/workerless-seven-job-eligibility/design.md
openspec/changes/workerless-seven-job-eligibility/proposal.md
openspec/changes/workerless-seven-job-eligibility/specs/credit-expiry-scheduling/spec.md
openspec/changes/workerless-seven-job-eligibility/specs/expiry-reminder-scheduling/spec.md
openspec/changes/workerless-seven-job-eligibility/specs/pilot-operations-history-scheduling/spec.md
openspec/changes/workerless-seven-job-eligibility/specs/report-materialization-scheduling/spec.md
openspec/changes/workerless-seven-job-eligibility/specs/supabase-cron-scheduled-processing/spec.md
openspec/changes/workerless-seven-job-eligibility/tasks.md
prisma/migrations/20261127202255_scheduler_work_eligibility/migration.sql
scripts/performance/scheduler-runtime-benchmark.cjs
```

## Release A versus Release B

- **Release A (current candidate scope):** retain the five conditional eligibility helpers F0, F1, F2, F9, and F10, with F0/F10 depending on the preserved P0 lane contract. The candidate helpers are read-only and remain unwired; Nest owns transactions, ledger/audit effects, locking, bounded retention deletion, outbox retries, and SMS processing. Keep F7 unconditional and preserve hourly F8 refresh unconditionally. No scheduler feature expansion is authorized after this acceptance review.
- **Release B (separate future OpenSpec change):** design and prove F7 report freshness plus tenant fairness/recovery. This requires exhaustive writer/invalidation coverage, date/config invalidation, dirty-generation/CAS race proof, bounded reconciliation, and anti-starvation tests before any gate is proposed. No Release B spec or implementation was created in this frozen candidate; create/select that separate OpenSpec change before beginning Release B work. Do not implement, gate, or suppress F7 in Release A. F8 remains unconditional unless its own separately approved evidence establishes complete and fresh mutable metrics.
- This turn changed only F2 integration coverage and review/evidence documents after the owner's scheduler-feature freeze; no scheduler runtime or migration code was changed.

## Staged review and deployment-only gates

**Staged-review GO/NO-GO: GO for the exact approved manifest and local commit.** The owner explicitly accepts the CRITICAL and F2 HIGH residual classifications for Release A. This GO is limited to local staging/commit; the manifest below is the only authorized scope. No deployment or remote operation is authorized.

Deployment-only blockers, separate from the F7 Release B work:

1. Obtain explicit owner authorization and a fresh owner-run read-only check of Preview job identity, target, inactive state, and legacy-owner inventory; this session did not query remote state.
2. Approve a backup/restore point and perform representative-volume natural-plan, index-build, DDL-lock, maintenance, rollback/forward-fix review against a disposable restored clone. The local forced-plan and synthetic benchmark results are not substitutes.
3. Verify shared historical timestamp values, actual API/Cron session roles/timezones, function grants, and any direct-SQL writers; no shared database or role was inspected here.
4. Obtain authorized end-to-end invocation/skip and request-correlation evidence (Cron → pg_net → HTTP → `ScheduledJobRun` → domain evidence), plus processing latency, missed-work, and duplicate measurements. Do not infer hosted CPU or savings from synthetic projections.
5. Keep all seven schedules inactive and SMS disabled until a separate staged deployment/reactivation approval, preserve pending SMS events, and prove no provider claim/send behavior.

The lack of F7 freshness/fairness proof is not a Release A deployment condition while F7 remains unconditional; it is a Release B design gate. No migration, command transformation, deployment, or reactivation may proceed under this local acceptance task.

## Explicitly deferred

- F7 dirty-generation implementation: no complete writer/invalidation coverage, date/config invalidation, CAS race proof, bounded reconciliation, or anti-starvation recovery. Keep F7 unconditional; do not skip failed tenants.
- F8 eligibility gate: rejected because the hourly snapshot includes mutable operational metrics; keep refresh unconditional.
- All five F0/F1/F2/F9/F10 database eligibility helpers remain advisory and unwired; Nest owns transactions, ledger effects, bounded retention deletion, locks, counters, retries, and SMS effects. Preserve the F0/F10 SMS-disabled safeguards.
- Representative-volume natural plans, shared DDL-lock/maintenance review, authorized invocation/skip/end-to-end measurements, and separate deployment authorization remain deployment gates. The owner has accepted the candidate-wide CRITICAL aggregate and F2 HIGH blast-radius label for the local Release A commit; no F2 correctness defect was found.
- No Preview command transformation, migration outside disposable Testcontainers, deployment, schedule activation, SMS reactivation, or push was authorized or performed. The owner subsequently authorized only the scoped local commit described above.
