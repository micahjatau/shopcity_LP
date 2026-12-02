# F0/F10 local assurance review — 2026-11-27

## Disposition

- **Preview migration, API deployment, Cron command changes, and schedule reactivation: NO-GO.** Keep all seven owner-reported Preview schedules inactive. This is a local-only review, not remote authorization.
- **Commit disposition: owner-authorized scoped local-only commit.** The UTC-naive application write contract is locally verified, UTC normalization plus five-timezone regression tests pass, and the P0 design formatting issue is resolved. Shared historical data/session settings and migration safety gates remain unverified; the SQL helpers are advisory and not deployed or wired. Only the approved 21-path manifest may be committed. No Preview/Production operation, push, or merge is authorized; the final staged GitNexus results and commit SHA are captured in this closeout/Git history.
- F1 recertification evidence and PR #54 remain preserved; PR #54 remains open and unmerged.

## Safety boundary and provenance

No Preview or Production query/change, deployment, migration, Cron edit/reactivation, SMS send/replay, subscription change, secret operation, or provider contact occurred. Disposable PostgreSQL 16 Testcontainers and synthetic rows were used for local verification only. Local Supabase CLI remote authentication remains unresolved.

Owner-supplied Preview evidence reports seven Cron definitions still present/inactive and two quiet one-minute intervals as of 2026-11-27 19:57:09 UTC. The reported cessation observation passes, but historical Cron → pg_net → HTTP → `ScheduledJobRun` correlation remains unavailable. The reported 28 pending SMS events remain preserved. Quiet transport is not proof of business success or reactivation authority.

## Implementation and safety checks

- F10 now returns before SMS claims when SMS is disabled. `processAllBatches()` runs fraud and report lanes without requiring the SMS cutoff and only includes SMS when enabled with a valid cutoff.
- SQL helpers `shopcity_scheduler.f0_has_eligible_work` and `f10_has_eligible_non_sms_work` are read-only/advisory. Nest remains responsible for claims, transactions, audit, retry/dead-letter state, idempotency, and business effects. No Cron command calls the helpers.
- The locally verified timestamp contract is UTC-naive storage for relevant Nest/Prisma `DateTime` writes. Raw Prisma SQL `Date` parameters are `timestamptz`; comparisons/assignments now convert only those reference values with `AT TIME ZONE 'UTC'`, leaving indexed timestamp columns unwrapped. This is a local code-path contract, not proof about shared historical rows or Cron/API session settings.
- Testcontainers checked F0 expiry boundaries, new work after a negative result, tenant scoping, overlapping sweeps, and audit behavior. F10 checks covered due/retryable/exhausted/stale states, future retries, recent queued/published exclusion, terminal rows, SMS-only backlog exclusion, and new work after a negative result.
- With 28 synthetic pending SMS events and SMS disabled, the processor made no SMS claim and left SMS/outbox state unchanged; eligible fraud and report work completed independently. No provider was contacted.
- A lane-failure probe showed the other F10 lane continues, but `Promise.all()` can reject before that sibling finishes. This is an observed execution caveat, not evidence that the sibling was cancelled; consider waiting for all lanes before reporting aggregate completion in a separately reviewed follow-up.
- Local role checks showed `SECURITY INVOKER`, pinned `search_path=pg_catalog`, no access for `anon`, `authenticated`, or `service_role`, and helper access for test role `postgres`. Confirm the eventual Cron execution role before any wiring; do not broaden grants to `PUBLIC`.

## UTC-naive timestamp contract and local correction

`Approval.expiresAt` and relevant `OutboxEvent` columns are PostgreSQL `timestamp without time zone`. Disposable PostgreSQL 16 probes established that actual Prisma model writes of approval expiry/requested/created timestamps, outbox retry/created/updated timestamps, `ScheduledJobRun.startedAt`, and `ScheduledJobCursor.leaseExpiresAt` store UTC wall-clock values under UTC, Africa/Lagos, Europe/Berlin, Pacific/Auckland, and America/New_York sessions. Raw Prisma SQL `Date` binds are `timestamp with time zone`; an implicit cast or cast to `timestamp` uses the session timezone. A raw `CURRENT_TIMESTAMP` default on a naive column also stores session-local wall time, but the audited runtime write paths use Prisma model operations and no runtime raw `INSERT` into these F0/F10 rows was found. Direct SQL writers that omit timestamps would need to follow the UTC-naive contract.

The local fix normalizes only reference parameters as `(<instant>::timestamptz AT TIME ZONE 'UTC')`; indexed columns remain bare. It covers the SQL helpers, Nest approval expiry/outbox claim predicates and writes, the configured SMS cutoff, and legacy worker recovery SQL. It does not change column types, stored values, indexes, or database session defaults.

A disposable PostgreSQL 16 integration test now executes the actual SQL helpers and Nest/Prisma eligibility paths across all five session zones. It covers approval backlog and before/at/after expiry, retry and stale queued/published boundaries, SMS-only and mixed fraud/report/SMS backlogs, before/at/after `SCHEDULED_SMS_NOT_BEFORE`, DST transition instants, and concurrent approval/outbox claims. It confirms Date parameter typing, state preservation for disabled SMS, and exactly-once claims. A local planner probe with sequential scans disabled selected the Approval expiry index and all three new partial indexes with the normalized parameter expression; the timestamp columns remain index conditions. These are synthetic local results only: no shared historical data or API/Cron role settings were queried. Do not convert existing values or change column types without a separately reviewed data/backfill plan. This closes the local blocker but does **not** authorize helper wiring or deployment.

## Migration and performance rehearsal

- Fresh Prisma migration deployment passed in a disposable PG16 Testcontainer with 1,028 synthetic starting outbox rows; application-state aggregates remained unchanged and Prisma migration status was up to date.
- A synthetic pre-migration dump/restore matched aggregates. This was not a representative snapshot or production-equivalent backup/restore.
- Dropping only the advisory schema/functions/indexes and reapplying the migration SQL left synthetic business-row aggregates unchanged.
- A held `ROW EXCLUSIVE` lock blocked index DDL with SQLSTATE `55P03`. The migration uses regular blocking `CREATE INDEX` because Prisma 6.19.3 wraps migration execution transactionally and does not model partial indexes; `CREATE INDEX CONCURRENTLY` is not available in that migration.
- Synthetic plan/index measurements at 1k, 50k, and 250k target scales are exploratory, not representative-data evidence. Shared application remains blocked on an approved backup/restore point, representative plans/volume, DDL lock estimate, and maintenance/rollback plan.

## Future Preview scheduler wiring — design only

The detailed runbook is `docs/runbooks/supabase-cron-workerless-processing.md` under “Future Preview scheduler wiring — design only, not authorized.” In brief:

1. The UTC-naive Nest/Prisma write contract and local cross-timezone boundary tests are now established. Before wiring either helper, separately verify the shared API/Cron roles, actual shared write sources, and any historical direct-SQL values; do not infer shared data semantics from Testcontainers.
2. Pass explicit backup/restore, representative query-plan/volume, DDL-lock, and rollback gates. Keep all seven jobs inactive throughout migration and API deployment.
3. Only after separate approval, update the existing F0/job 1 and F10/job 7 dispatch conditions; do not create duplicate jobs or alter F1/F2/F7/F8/F9. Preserve the existing request target/auth/payload and make a false preflight result skip HTTP dispatch. Keep Nest as the sole business processor.
4. Verify the Cron execution role has only required schema/function privileges and pass the exact deployed `OUTBOX_RECOVERY_THRESHOLD_MS` to F10; helper errors must fail closed. Do not assume the source default if runtime configuration differs.
5. Test the command wrapper and helper roles in a disposable restored clone first. Any later command edit/reactivation needs separate owner authorization and fresh read-only inventory.
6. After any separately approved activation, correlate Cron, pg_net request, HTTP response, `ScheduledJobRun`, and domain evidence. Cron/HTTP status alone is not business success. Keep SMS disabled and verify SMS/outbox state remains unchanged.

## Verification results

Passed locally:

- `npm test -- --runInBand`
- `npm run test:integration` with test-only `TERMII_SENDER_ID=OEAlert` (the initial run used an invalid `OE_Alert` value and failed validation)
- `npm run lint`, `npm run typecheck`, `npm run build`, `npm run verify:prod-entrypoints`
- `npm run prisma:validate` / Prisma generation, focused Prettier (including the P0 design), focused OpenSpec validation, and `git diff --check`
- `npx jest test/outbox-worker-recovery.int-spec.ts --config test/jest-int.json --runInBand` including the five-timezone/DST/concurrency matrix; PostgreSQL 16 planner probe selected the expected UTC-normalized index paths
- Local Semgrep assurance scan completed successfully: four expected structural-assertion matches (the two helper security/search-path checks and two SMS gating checks); the no-public-execute rule did not match. This was not a Semgrep registry/full ruleset scan.

Known verification limitations:

- `openspec validate --changes` returned 79 passing changes and one unrelated failure: `customer-reports-navigation-polish`. The P0 change validates independently.
- `npm run verify:fast` is non-green because Prettier reports generated `apps/web/.next-ci-fix3` / `.next-ci-fix4` artifacts and unrelated dirty files. Those files were not reformatted or cleaned.
- GitNexus was refreshed after the timestamp changes. Exact upstream impacts: `expireOverdueApprovals` LOW (12 symbols; 4 direct; `execute` and worker `bootstrap` flows), `claimBatch` LOW (7; 1 direct; `execute` and cron `run` flows), `recoverAndPublishOnce` LOW (5; 1 direct; worker `bootstrap` flow), and `processBatch` MEDIUM (9; 5 direct; `execute` and cron `run` flows across Scheduled-jobs/Outbox-processing). Staged `detect_changes` reviewed the exact 21-path manifest: 122 symbols, 5 affected flows, MEDIUM risk; affected flows are worker bootstrap/publish recovery, cron SMS cutoff/disabled gating, batch sizing, and claims. New SQL helper names are not indexed and were reviewed manually. No HIGH/CRITICAL result. The 21 staged paths match the approved manifest; unrelated dirty files remain unstaged/untracked.

## Approved scoped commit manifest

The owner authorized a local-only commit on 2026-11-28. Include exactly these paths:

```text
docs/database/migration-tracker.md
docs/development/gitnexus-impact-tracker.md
docs/development/scheduler-ownership-inventory-2026-11-27.md
docs/release-evidence/f0-f10-local-assurance-review-2026-11-27.md
docs/release-evidence/p0-scheduler-local-benchmark-2026-11-27.md
docs/release-evidence/preview-scheduler-deployment-recommendation-2026-11-27.md
docs/runbooks/preview-scheduler-p0-containment-2026-11-27.md
docs/runbooks/supabase-cron-workerless-processing.md
openspec/changes/p0-fluid-cpu-containment-design/.openspec.yaml
openspec/changes/p0-fluid-cpu-containment-design/design.md
openspec/changes/p0-fluid-cpu-containment-design/proposal.md
openspec/changes/p0-fluid-cpu-containment-design/specs/supabase-cron-scheduled-processing/spec.md
openspec/changes/p0-fluid-cpu-containment-design/tasks.md
prisma/migrations/20261127202255_scheduler_work_eligibility/migration.sql
prisma/schema.prisma
src/jobs/approval-expiry.worker.ts
src/jobs/outbox-worker.runtime.ts
scripts/performance/scheduler-runtime-benchmark.cjs
src/modules/outbox-processing/outbox-processing.service.spec.ts
src/modules/outbox-processing/outbox-processing.service.ts
test/outbox-worker-recovery.int-spec.ts
```

Exclude unrelated pre-existing tracked changes in `AGENTS.md`, `CLAUDE.md`, `apps/web/next-env.d.ts`, and `apps/web/tsconfig.json`; exclude generated `.next*`/build/test artifacts and the unrelated `docs/scripts/ShopCity_Preview_Cron_Review.zip`. Preserve all of them in the worktree. At pre-commit review exactly these 21 paths are staged; all other dirty paths remain unstaged or untracked. F1 recertification evidence is excluded and unchanged. No push, merge, deployment, or remote operation is authorized.
