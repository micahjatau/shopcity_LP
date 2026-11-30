# F7 report freshness and fair materialization readiness

Date: 2026-11-29. Worktree: `/tmp/shopcity-release-b-vercel-bff`; branch `optimization/release-b-vercel-bff-2026-11-29`; preserved committed HEAD `b6b6fc9cad65afcca6335edddddc891c194ef3ce`; parent Release A `591ff1251ff3960dd60d473698f0eb0a606cc993`. The F7 implementation and evidence are uncommitted candidate-local changes. No further commit is authorized.

## Decision

**NO-GO for Preview/Production migration, deployment, schedule activation, and enabling F7 eligibility.** `SCHEDULED_F7_ELIGIBILITY_ENABLED` defaults to `false`. While disabled, F7 still claims and processes durable dirty work; when no claim exists it runs the unconditional tenant fallback. F8 remains unconditional. The candidate is not evidence that report output parity, writer completeness, freshness SLA, fairness at scale, or hosted savings has been established.

## Candidate state against acceptance

| Requirement                   | Candidate state                                                                                                                                                                                                    | Remaining evidence / assessment                                                                                                                                                                            |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Durable source invalidation   | Additive `ReportMaterializationWork` generations, transaction-coalesced source invalidation queue, deferred commit trigger, enumerated DML/nested/TRUNCATE hooks, tenant initialization, config fingerprint.       | Covers the known application/schema writer matrix. External/admin/privileged writers and trigger bypass/restore/DDL paths remain unverified.                                                               |
| Atomic report freshness       | Tenant `Repeatable Read` rebuild, captured-generation compare-and-set acknowledgement in the same transaction as report output, lease ownership, safe error category.                                              | Local concurrency integration passed; exhaustive source rollback/scope-move and all-output parity remain open.                                                                                             |
| Materialization granularity   | One tenant is the durable unit; it still loads authoritative tenant history and fully replaces report output families.                                                                                             | Not row/date-bounded incremental report math. Large-tenant work is not bounded by row count; representative benchmarks are mandatory.                                                                      |
| Fairness/recovery             | Oldest/least-recently-attempted tenant claims, per-tenant lease, capped exponential retry/backoff, failure threshold log, owner-only requeue with actor/time/reason audit, fallback cursor advances after failure. | Local fairness/operator-recovery tests passed. Production alert routing and scale behavior are not verified.                                                                                               |
| Calendar/configuration        | Fingerprint plus next-local-date/24-hour reconciliation; scheduler timestamps are explicitly stored/compared as UTC-naive values.                                                                                  | Local non-UTC session test passed. Full DST, midnight, leap-day, lifecycle/expiry/dormancy, and seven-output-family parity remain open. A 24-hour reconciliation is not proof of a stricter freshness SLA. |
| Advisory eligibility          | SQL precheck/claim path exists but is gated by `SCHEDULED_F7_ELIGIBILITY_ENABLED=false` by default. Helper/claim uncertainty falls back to full processing; incomplete trigger coverage makes all tenants due.     | Do not enable the flag until the owner approves complete writer, privilege, and trigger-bypass coverage.                                                                                                   |
| F8 and financial/SMS behavior | F8 remains unconditional. F7 does not mutate financial source rows or dispatch SMS.                                                                                                                                | Focused tests passed; broad financial/outbox/SMS-disabled/F8 regression suites remain open.                                                                                                                |

## Impact and graph limitations

Pre-proposal GitNexus results are recorded in `docs/development/gitnexus-impact-tracker.md`: `ReportMaterializerService.materialize` LOW/exact (7 impacted, 3 direct); `materializeNextTenant` LOW/exact (5 impacted, one direct caller and one scheduled flow); `ReportMaterializerService` MEDIUM/exact (17 impacted, 8 direct callers); `refreshSupervisorDashboard` LOW/exact (0 indexed upstream callers). `envValidationSchema` follow-up impact was LOW/exact with 0 upstream dependants.

A post-proposal candidate GitNexus refresh failed because its local FTS index reported a missing document. `materializeTenantUnconditionally` was not indexed; a comparable Release A result is not a candidate-specific proof. Candidate-wide `detect_changes` was not completed after that failure. No HIGH/CRITICAL result was returned for the exact candidate impacts that did resolve, but the fallback-cursor change lacks a fresh candidate symbol graph review. SQL triggers/functions and external writer paths are outside ordinary source-call graph coverage.

## Verification completed

- `test/report-materialization.int-spec.ts` with `test/jest-int.json`: **7/7 passed**. Testcontainers created a fresh disposable PostgreSQL 16 database and Prisma applied all 65 migrations, including F7. Covered source invalidation, atomic acknowledgement, concurrent generation-CAS rejection, UTC-naive timestamps under `America/New_York`, fair retry, and owner requeue audit. This was local-only; no shared database was accessed.
- Focused unit tests: **4 suites, 57 tests passed** (`env.validation`, scheduled jobs, F7 deadline/fallback/fairness, report materializer).
- `tsc --noEmit -p tsconfig.typecheck.json`: passed.
- `prisma validate --schema prisma/schema.prisma`: passed using a local placeholder `DATABASE_URL` (validation did not connect to that URL).
- `openspec validate f7-report-freshness-fair-materialization --strict`: passed.
- `npm run lint`, `npm run format:check`, and `npm run build`: passed.
- Separate prior disposable PostgreSQL 16.15 probe exercised source insert/update/audit filtering, transaction coalescing, tenant initialization, TRUNCATE, claim and CAS acknowledgement.
- Exact lockfile-wide dependency installation remains blocked: `npm ci --ignore-scripts --no-audit --no-fund` previously exited 137 under host resource pressure. Focused verification used the candidate-local dependency overlay from the existing root tree; exact lockfile-wide dependency parity is unverified.

Not run: full unit/e2e/integration regressions; report-output parity for all seven families; explicit rollback, all scope-move, crash/replay, and trigger-bypass suites; complete DST/config/lifecycle matrix; representative F7 cold/warm/dirty/no-work/recovery benchmarks and natural query plans; backup/restore rehearsal; shared role privilege review; external alert routing. Do not treat local verification as proof of hosted CPU savings.

## Deployment and safety boundaries

Release A and Release B commit history/parent-child relationship remain unchanged. Keep the standalone API/frontend Vercel projects, Node 22.x, `master` as Production, and Deployment Protection. The F7 migration has not been applied to Preview or Production; the F7 flag remains false. All seven Preview Supabase schedules remain inactive, Preview SMS remains disabled, and no remote scheduler, Vercel Cron, secrets, database rows, financial records, or deployments were changed.

Supabase Vault does not prevent roles able to use `pg_net` from reading queued request headers. Review that exposure before any scheduler activation. Exact Preview database/project mapping, actual application database-role grants, privileged external writer coverage, backup/restore, lock/write amplification and migration maintenance gates all require database-owner review. The current F7 candidate has no exact release SHA or F7 Preview allow rule. The earlier Release B-only handoff does not authorize an F7 release.

## Required before reconsideration

1. Obtain database-owner review of every source relation/field/output, application and external writer, role privilege, replication-role path, trigger bypass, restore/DDL path, and `pg_net` exposure.
2. Complete report parity, rollback/scope-move/concurrency/crash recovery, full DST/date/config/lifecycle tests across all seven report families.
3. Benchmark representative tenant/branch/history sizes, natural SQL plans, write amplification, fairness, retry recovery, and no-work behavior; establish an acceptable freshness SLA.
4. Complete broad scheduler/report/outbox/financial/SMS-disabled/F8 regressions, exact dependency install, and migration backup/restore rehearsal.
5. Repair/refresh GitNexus and run final candidate `detect_changes`; obtain a separately authorized owner review and deployment plan before any exact-SHA release handoff.

Until those gates are met, keep F7 eligibility disabled and Preview deployment NO-GO. Do not commit, push, deploy, apply shared migration, activate schedules, dispatch SMS, or mutate financial state without separate authorization.
