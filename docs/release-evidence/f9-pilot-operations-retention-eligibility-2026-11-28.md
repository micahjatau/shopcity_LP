# F9 pilot-operations history retention eligibility — local evidence

Date: 2026-11-28. Candidate branch/worktree: `optimization/workerless-seven-job-2026-11-28`. Disposable local PostgreSQL 16 Testcontainers only; no remote/shared database or schedule was accessed. No row was deleted except synthetic fixture rows in disposable containers. The helper is advisory and remains unwired.

## Exact contract and change

`ScheduledJobsService.execute('F9')` computes `cutoff = now - 30 * 24 * 60 * 60 * 1000`, then deletes at most the existing configured scheduler batch size from `PilotOperationsSnapshot` where `capturedAt < cutoff`, ordered by `capturedAt, id`, selected `FOR UPDATE SKIP LOCKED`. Exactly-at-cutoff rows are retained. Nest still owns deletion, batch limit, locking, and the `pruned` counter.

Added `shopcity_scheduler.f9_has_eligible_work(p_now timestamptz DEFAULT statement_timestamp())`, a `STABLE SECURITY INVOKER` boolean `EXISTS` helper with fixed `search_path=pg_catalog`, fully qualified `public.PilotOperationsSnapshot`, and exact strict 30-day UTC-naive cutoff. Execute is revoked from `PUBLIC` and app roles and granted only to local Cron role `postgres`, matching the other candidate functions. It makes no mutation and is not called from the current F9 Nest flow or any Cron definition.

The existing F9 raw Nest predicate now normalizes only its cutoff reference as `(${cutoff}::timestamptz AT TIME ZONE 'UTC')`; indexed `capturedAt` stays bare. It continues using the existing `PilotOperationsSnapshot_capturedAt_idx`; no new index was added. The separate legacy `runPilotOperationsHistorySweep` `deleteMany` cleanup was inspected but not modified; it has its own existing whole-old-set deletion behavior and is not the scheduled F9 path being optimized here.

## Validation performed

- `jest test/scheduled-jobs.int-spec.ts --config ./test/jest-int.json --runInBand`: **1 suite, 11/11 tests passed**. The Testcontainers database applied all 64 migrations from scratch.
- `jest src/modules/scheduled-jobs/scheduled-jobs.service.spec.ts --runInBand`: **1 suite, 14/14 passed**.
- The F9 helper was compared at `cutoff - 1ms` (true), `cutoff` (false after removing the older row), and `cutoff + 1ms` (false), for UTC, Africa/Lagos, Europe/Berlin, Pacific/Auckland, and America/New_York sessions at both spring and fall DST transition instants. Each session timezone was asserted.
- Scheduled F9 batch test deletes only 2 of 3 old synthetic rows with batch size 2, remains eligible, then deletes the last row and becomes ineligible. A concurrent pair of F9 invocations pruned four rows in disjoint batches, each counter no larger than 2; no target rows remained. A synthetic delete-trigger failure left its row intact and a later scheduled F9 invocation recovered and pruned it.
- Forced `EXPLAIN (ANALYZE, BUFFERS)` with `enable_seqscan=off` on the strict cutoff/order/limit query used `PilotOperationsSnapshot_capturedAt_idx` via `Index Scan`; observed 0.156 ms execution, 0.266 ms planning, 11 shared-buffer hits on a tiny synthetic fixture. This is index-usability evidence only, not a natural-plan or representative-volume benchmark.
- Pre-change GitNexus `ScheduledJobsService.execute` impact was LOW/exact (6 impacted symbols, 1 direct caller, no processes). The candidate graph is stale at `a6b1a3f`; no refreshed post-change impact is claimed. The new helper is unindexed. Candidate-wide detection remains HIGH and is recorded separately.

## Limitations and disposition

- No natural plan on representative restored data or shared lock-duration estimate exists; the current 30-day cutoff and index distribution are synthetic here.
- The existing bounded Nest delete is unchanged except UTC parameter normalization. The helper does not authorize a query skip automatically; future guarded wiring needs separate Cron authorization and proof that the chosen Cron database role can execute it.
- F9 is locally eligible for future advisory gating only; Preview definitions remain inactive, and deployment/reactivation remains **NO-GO**.
