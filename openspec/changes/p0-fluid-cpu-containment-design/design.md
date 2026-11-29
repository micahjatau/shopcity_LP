# Design: P0 Fluid CPU containment and scheduler efficiency

## 1. Decision and evidence boundary

**Design disposition:** owner-review design and containment evidence updated. **Local F0/F10 implementation: GO for isolated verification only. Preview deployment/reactivation: NO-GO.** The owner manually deactivated the seven Preview Cron jobs through the Supabase dashboard and supplied independent post-state verification. This session made only local code/schema/document changes and disposable Testcontainers writes; it did not query or change Preview, operate Cron, or modify Vercel, Production, financial/SMS history, secrets, subscriptions, deployments, or PR state.

Vercel's reported Hobby-team pause, 180% of allowance, 7h 12m equivalent, and 2026-12-27 restoration date are owner/provider-reported evidence. Pre-containment, a read-only Supabase observer reported seven active Preview Cron jobs, 134 successful `pg_cron` executions, 108 HTTP 402 response records, and 26 HTTP 201 response records in one hour. There is no verified per-job mapping in the evidence available here. `pg_cron` success may mean only that SQL enqueued a pg_net request; HTTP status is transport evidence; HTTP 201 does not prove non-zero or correct business work. Root-cause attribution remains preliminary.

The previous P0 metrics sample supports recurring scheduler invocation/cold-start overhead through the shared Nest API as a measured contributor, but not as the proven explanation for the historical incident. The Production report sweep sample used little CPU in its measurement window; the report sweep's first-page behavior is a correctness risk, not an established CPU cause.

## 2. Invariants and boundaries

- Supabase remains the only target schedule authority after staged cutover; PostgreSQL owns durable work, leases, cursors, and evidence.
- NestJS/Prisma services continue to own business rules and all side effects. No financial behavior moves into Cron SQL.
- Preserve approval/credit/outbox transaction boundaries, `FOR UPDATE SKIP LOCKED`, idempotency, audit, financial append-only history, retry ceilings, and provider-outcome ambiguity handling.
- F10 remains the only Preview composite owner for `sms.send`, `fraud.evaluate`, and `report.refresh`; do not add independent F3/F4/F5 schedules.
- SMS remains disabled. The 28 historical pending SMS events remain unchanged and are never replayed.
- No blanket PL/pgSQL rewrite, Edge Function or VPS migration, deployment, Production change, plan upgrade, or existing evidence rewrite.

## 3. Current source and operating inventory

The companion inventory is `docs/development/scheduler-ownership-inventory-2026-11-27.md`; the reversible pause procedure is `docs/runbooks/preview-scheduler-p0-containment-2026-11-27.md`.

An owner supplied an independent read-only Supabase connector inventory dated 2026-11-27 for Preview project `nmuedccamqacgszvosvm`. The pre-containment snapshot reported seven active jobs with exact IDs/names/cadences and shared target `https://shopcity-api-git-release-preview-workerless-2-1d69a7-micahjatau.vercel.app/api/v1/internal/scheduled-jobs`; full details and command fingerprints are in `docs/development/scheduler-ownership-inventory-2026-11-27.md`. This session did not query Supabase through the local CLI or connector, and local CLI authentication remains unavailable. The pre-containment mapping was F0 (ID 1, every minute), F1 (ID 2, daily at 23:00 UTC), F2 (ID 3, daily at 07:00 UTC), F7 (ID 4, every five minutes), F8 (ID 5, hourly), F9 (ID 6, at minute 17 hourly), and F10 (ID 7, every minute). F6 is absent, and no independent F3/F4/F5 schedule is intended.

### Owner-executed containment evidence — 2026-11-27 19:45:33 UTC

The owner reports the connector's `LOCK TABLE cron.job` attempt failed for insufficient privileges, then manually deactivated IDs 1–7 through the Supabase dashboard. The action was **not atomic**. The connector independently reported all seven inactive, with names/schedules/fingerprints matching the pre-containment inventory; no running Cron jobs, queued Preview HTTP requests, or active cursor leases; and last Cron start at 19:44:00 UTC.

Reported aggregate state: zero pending approvals, zero due credit lots, 28 pending SMS events and 3 failed SMS events preserved, and unchanged ledger totals of 704 confirmed credits / 41,656,947 kobo and 578 confirmed debits / 35,315,517 kobo. The 19:45:33 evidence passed scheduler deactivation and aggregate preservation, while the quiet-window gate was still outstanding at that snapshot. These are owner-provided connector results; this session did not query or mutate the database.

### Owner-supplied cessation observation — 2026-11-27 19:57:09 UTC

The owner supplied a later snapshot reporting all seven definitions preserved and inactive, no running jobs or queued requests, and no starts/responses during two complete one-minute intervals. The cessation observation gate is **PASS**; 28 pending SMS events remain preserved. Historical per-request Cron → pg_net → HTTP → `ScheduledJobRun` correlation remains unavailable. The evidence is owner-supplied; this session did not query Supabase or change operational state. Schedules remain inactive and this is not reactivation authorization.

The repository's `vercel.json` declares daily `/api/v1/cron/report-materialization` at `0 0 * * *`. Prior read-only P0 evidence reports the route active on Production deployments for `shopcity-api`, `web`, `shopcity-staging-fix`, and `shopcity-bb1951f`; `shopcity-lp` has no active Cron reported. Prior logs included one HTTP 500 each for `web` and `shopcity-staging-fix`, with unknown causes, and no matching request for `shopcity-bb1951f`. The OpenSpec proposal `vercel-report-materialization-cron` describes a cron-job.org five-minute schedule, but its current provider-side state, owner, target, timezone, and last successful materialization are not verified. `src/worker.ts` exists, but no deployed worker host was confirmed. Do not retire any owner until the exact environment, owner, target, and replacement are established.

### Transport-to-business evidence chain

For each future observation, keep four records distinct:

1. `cron.job_run_details`: job ID/run ID/times/Cron status.
2. `net._http_response`: pg_net request ID/times/status/timeout/error metadata.
3. A safe persistent correlation from that request ID to job/flow/invocation key.
4. Nest `ScheduledJobRun` and expected domain-state counters/results.

Do not join by timestamp alone. First inspect whether the existing Cron command's safe return message records the pg_net request ID. If not, a separately reviewed, non-secret dispatch-receipt mechanism is required before per-job claims can be made. It may store only request ID, job ID, flow, idempotency key, and timestamps; never credentials, headers, request bodies, SMS data, or response bodies. Verify source/domain results after correlation.

## 4. Per-job eligibility and execution matrix

The owner-supplied Preview schedules remain inactive and unchanged. The local migration provides advisory read-only F0/F10 functions, but no Cron command was edited to call them. If separately approved later, the PostgreSQL preflight is intended to prevent an empty tick from invoking Vercel; it must never claim, lock, update, retry, or dead-letter rows. The existing application transaction repeats the predicate and remains authoritative. Local PostgreSQL 16 probes verified that relevant Nest/Prisma model writes store UTC-naive values under five session timezones, while raw Prisma SQL Date parameters are `timestamptz` and raw `CURRENT_TIMESTAMP` defaults are session-local. The local correction converts reference instants with `AT TIME ZONE 'UTC'` and leaves indexed columns bare. Actual SQL helpers and Nest F0/F10 predicates now pass before/at/after, DST, backlog, cutoff, and concurrency tests across UTC, Africa/Lagos, Europe/Berlin, Pacific/Auckland, and America/New_York. This is not verification of shared historical rows or API/Cron role settings; confirm shared writers and history through a separately authorized read-only process before helper wiring/deployment. A false positive is an extra bounded API call; a false negative delays work only until the next approved cadence and cannot permanently discard durable state.

| Flow                   | Source behavior                                                                                                                                                                                                                                                                                      | Eligibility/preflight in Preview design                                                                                                                                                                                                                                                  | Claim/result and recovery                                                                                                                                                                                                                                                 |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F0                     | `expireOverdueApprovals` in `src/jobs/approval-expiry.worker.ts` selects pending approvals due by `expiresAt`, orders by `expiresAt, requestedAt, id`, limits by `SCHEDULED_JOB_BATCH_SIZE` (default 10, max 25), then `FOR UPDATE OF a SKIP LOCKED` and expires/audits inside a Prisma transaction. | Local `shopcity_scheduler.f0_has_eligible_work(now)` performs read-only `EXISTS (Approval WHERE status='PENDING' AND expiresAt <= (now AT TIME ZONE 'UTC'))`, supported by the existing `[status, expiresAt, requestedAt, id]` index. Not yet called by Preview Cron.                    | The preflight may be stale by dispatch time; the application query rechecks/locks. Missed ticks leave approvals durable; a later normal F0 run catches up in bounded audited batches. Integration tests cover `<`, `=`, and `>` expiry boundaries and overlapping sweeps. |
| F1                     | Existing `CreditExpiryService` owns financial expiry, serializable retry, ledger, audit, and bounded batch.                                                                                                                                                                                          | No new preflight proposed in this design; the prior daily cadence remains.                                                                                                                                                                                                               | Resume only through the existing handler after separate approval. Reconcile due-lot count and immutable ledger/audit evidence. Never recreate missed ledger effects manually.                                                                                             |
| F2                     | Existing `ExpiryReminderService` creates a unique reminder and transactional `sms.send` intent; it does not call a provider.                                                                                                                                                                         | No new preflight proposed.                                                                                                                                                                                                                                                               | Due reminders may be enqueued after normal reactivation; keep SMS disabled, preserve unique constraints, and do not replay historical intents.                                                                                                                            |
| F3/F4/F5               | Individual handlers still exist in source; they are not independent owners in the certified Preview inventory.                                                                                                                                                                                       | No Cron job.                                                                                                                                                                                                                                                                             | Do not schedule alongside F10.                                                                                                                                                                                                                                            |
| F7                     | `ScheduledJobsService` takes one tenant per invocation, acquires the persistent `report-materialization` cursor, has a 420-second token-fenced lease and a 240-second maximum configured execution budget, and advances only after successful rebuild.                                               | Dirty-state gate is **not** currently safe; see §7. Keep the existing bounded cursor pass.                                                                                                                                                                                               | An expired lease is recoverable after seven minutes by the existing acquisition path; do not clear it manually. Failure keeps the cursor on the unfinished tenant.                                                                                                        |
| F8                     | Captures up to ten tenant snapshots with the `pilot-operations-history` cursor.                                                                                                                                                                                                                      | No new preflight proposed.                                                                                                                                                                                                                                                               | Resume at the next regular bucket; missed snapshots are not fabricated/backfilled.                                                                                                                                                                                        |
| F9                     | Deletes at most the scheduled batch of pilot snapshots older than 30 days.                                                                                                                                                                                                                           | No new preflight proposed.                                                                                                                                                                                                                                                               | Resume the same bounded prune; preserve the retention boundary and other history.                                                                                                                                                                                         |
| F10 / `fraud.evaluate` | Composite processor claims nonterminal rows and delegates to `FraudService.processOutboxEvent`; that service locks the outbox row, evaluates and persists findings, and completes the event transactionally.                                                                                         | Local helper considers due/retryable/stale `fraud.evaluate` work under the same predicate below. It is not wired into Preview Cron.                                                                                                                                                      | App claim/transaction remains authoritative. Attempts below five are processed; attempts at/above `OUTBOX_RETRY_ATTEMPTS = 5` are dead-letter work, not “no work.”                                                                                                        |
| F10 / `report.refresh` | Composite processor claims due/retryable/stale `report.refresh` events and delegates to `OutboxWorkerRuntime.processReportRefreshEvent`, which invokes the existing tenant/branch materializer and completes the event.                                                                              | Local helper considers `report.refresh` under the same predicate below. It is not wired into Preview Cron.                                                                                                                                                                               | This lane is distinct from a global F7 cursor sweep. The preflight cannot infer report correctness from HTTP status.                                                                                                                                                      |
| F10 / `sms.send`       | `processAllBatches()` runs fraud/report independently and includes SMS only when enabled with a valid cutoff. Direct `processBatch('sms.send')` returns zero counts before any claim when SMS is disabled.                                                                                           | `shopcity_scheduler.f10_has_eligible_non_sms_work(now, threshold)` excludes SMS by construction; SMS-only backlog returns false while this helper is used. No Cron command currently calls it. A future SMS-enabled mode needs a separately reviewed preflight including the SMS cutoff. | Local unit and Testcontainers tests verify disabled SMS state/attempts are unchanged while non-SMS lanes complete. No Preview schedule, provider, or SMS event was touched; the owner-reported 28 pending events remain unchanged.                                        |

### Predicate details and index design

The contract is one UTC instant and `staleCutoff = now - OUTBOX_RECOVERY_THRESHOLD_MS` (source default 60 seconds). Relevant model-written `timestamp without time zone` values are UTC-naive; every timestamptz reference used by the helper or Nest raw SQL is converted with `(<instant>::timestamptz AT TIME ZONE 'UTC')`, while the indexed columns remain unwrapped. The source-level eligible outbox states are:

```text
utcNow := nowTimestamptz AT TIME ZONE 'UTC'
staleCutoffUtc := utcNow - (OUTBOX_RECOVERY_THRESHOLD_MS * interval '1 millisecond')
nonterminal := deadLetteredAt IS NULL AND processedAt IS NULL
normal_due :=
  (status IN ('PENDING','FAILED') AND (nextAttemptAt IS NULL OR nextAttemptAt <= utcNow))
  OR (status = 'QUEUED' AND updatedAt <= staleCutoffUtc)
  OR (status = 'PUBLISHED' AND COALESCE(publishedAt, updatedAt) <= staleCutoffUtc)
```

The local `shopcity_scheduler.f10_has_eligible_non_sms_work` predicate is `nonterminal AND eventType IN ('fraud.evaluate','report.refresh') AND normal_due`. It intentionally omits `sms.send` for the current disabled-SMS profile. The application splits each event type into attempts `< 5` (requeue/process) and `>= 5` (bounded dead-letter) branches, both using the same due/stale states. An exhausted row is still eligible application work. The helper is not called by the inactive Preview Cron jobs. Any future SMS-enabled environment needs an explicitly reviewed predicate that also respects `createdAt >= SCHEDULED_SMS_NOT_BEFORE`.

Existing `OutboxEvent` schema includes `@@index([tenantId, status, nextAttemptAt])`. The local additive migration adds three partial indexes matching due, queued-recovery, and published-recovery predicates. Pinned Prisma 6.19.3 cannot express partial indexes in `schema.prisma`; a schema comment documents these SQL-managed indexes. The current F10 helper uses separate published timestamp and `updatedAt` fallback branches:

```sql
CREATE INDEX OutboxEvent_scheduler_retryable_due_idx
  ON OutboxEvent (nextAttemptAt)
  WHERE eventType IN ('fraud.evaluate','report.refresh')
    AND status IN ('PENDING','FAILED')
    AND deadLetteredAt IS NULL AND processedAt IS NULL;

CREATE INDEX OutboxEvent_scheduler_queued_recovery_idx
  ON OutboxEvent (updatedAt)
  WHERE eventType IN ('fraud.evaluate','report.refresh')
    AND status = 'QUEUED'
    AND deadLetteredAt IS NULL AND processedAt IS NULL;

CREATE INDEX OutboxEvent_scheduler_published_recovery_idx
  ON OutboxEvent (publishedAt, updatedAt)
  WHERE eventType IN ('fraud.evaluate','report.refresh')
    AND status = 'PUBLISHED'
    AND deadLetteredAt IS NULL AND processedAt IS NULL;
```

These are candidates, not a recommendation to add all three. Check the actual Postgres version, row distribution, write overhead, existing indexes, and `EXPLAIN (ANALYZE, BUFFERS)` on a disposable restored/representative database. The due-time `OR`, ordered limit, and row lock may produce a sort or heap fetch even with a partial index. Consider splitting due and stale branches into `UNION ALL` only if measured and only if row-lock semantics/idempotency tests remain equivalent. Do not add a partial index on attempts unless the measured plan warrants it; attempts 5 must remain visible as dead-letter work.

If a separately approved Cron command later invokes these helpers, database/permission/query errors must fail closed for HTTP dispatch and leave domain rows untouched. F0/F10 handler transactions remain the only place that mutates or claims work.

## 5. Lightweight NestJS runtime feasibility

### Current path

`api/index.ts` memoizes `serverPromise`, then calls `createApp()` from `src/bootstrap.ts`; `createApp` starts Nest with the full `AppModule`. Warm instances reuse this initialized server, but a cold instance initializes the complete module graph. `AppModule` imports Supabase/Auth, Redis, health, customer/branch/card/receipt/loyalty/redemption/reversal/adjustment/offline-sync modules, reports, fraud, credit expiry, outbox, scheduler, audit, and configuration modules. The earlier CPU report measured materially higher CPU on cold scheduler invocations, but did not separate module bootstrap from route work.

`ScheduledJobsModule` already points at reusable services; the core dependency chain is:

```text
POST /api/v1/internal/scheduled-jobs
  -> ScheduledJobsController
       -> ConfigService: SCHEDULER_SECRET, configured/runtime environment
       -> ScheduledJobsService.run (durable ScheduledJobRun/idempotency/recovery)
            -> F0 expireOverdueApprovals + AuditService + Prisma
            -> F1 CreditExpiryService
            -> F2 ExpiryReminderService
            -> F3/F4/F5/F10 OutboxProcessingService
                 -> OutboxWorkerRuntime + DeferredSmsProvider
                 -> FraudService + FraudRulesService + AuditService
                 -> ReportMaterializerService
            -> F6 delivery-report handler
            -> F7 ReportMaterializerService + ScheduledJobCursor
            -> F8 ReportsService (pilot snapshot)
            -> F9 Prisma retention query
  -> PrismaService (Vercel connection limit currently set to 1)
```

F1/F2/F7/F8/F9 are also in the certified schedule; a scheduler runtime cannot omit their providers merely because F0/F10 are the CPU focus.

### Feasibility and blockers

A scheduler-specific Nest/Fastify function is **feasible** without duplicating business rules, but it is not a one-line switch:

- `ReportsModule` contains both report providers and customer-facing/report Cron controllers; `FraudModule`, `AuditModule`, and `OutboxProcessingModule` also register controllers. Importing them directly into a scheduler HTTP module may mount unrelated routes. Extract provider-only core modules or otherwise compose provider instances without duplicate business logic; do not expose extra controllers.
- `ScheduledJobsModule` currently imports these modules directly. Module extraction must preserve one provider graph and existing service instances, not hand-construct a second fraud/materializer implementation.
- Preserve the controller's constant-time bearer comparison, exact expected/request/runtime environment checks, closed body shape (`flow`, `invocationKey` only), bounded invocation key, and idempotent `ScheduledJobRun` path. `@PublicRoute` bypasses session/CSRF guards in the full app; `RolesGuard` has no requirement without role metadata; `RequestThrottleGuard` only acts when throttle metadata exists. A standalone module must not accidentally rely on guards it did not install; the controller's scheduler authorization remains mandatory.
- Preserve shared HTTP behavior that matters: API prefix/versioning, request/body bounds, exception mapping, security headers, structured logging with credential/header/query/body redaction, and safe internal-route visibility. Do not initialize Redis/auth sessions merely to support this endpoint; Redis remains for user authentication throttling elsewhere.
- `ConfigModule.forRoot` currently validates the full application environment. A scheduler-specific configuration profile must require DB URL, scheduler secret/environment, runtime environment, and flow-specific settings without weakening the existing full-app schema or loading/unsetting existing secrets. SMS-disabled behavior must fail closed.
- `PrismaService` sets `connection_limit=1` when `VERCEL=1` and disconnects on module destroy. Keep one Prisma instance per warm function, reuse the cached Nest/Fastify server across invocations, and disconnect only on process shutdown; do not create/connect/disconnect Prisma on every scheduled request. Verify cold initialization, first query, warm pool reuse, and shutdown behavior.
- Preserve Sentry/Pino behavior where configured, but avoid initializing observability integrations or modules that introduce non-scheduler dependencies unless measured and required.

**Assessment:** use a dedicated Nest scheduler application/module plus a dedicated Vercel function entrypoint, after provider-only module boundaries and tests are designed. This is not implemented now. It should coexist with `api/index.ts` only as a later authorized release. Avoid a hand-coded duplicate HTTP handler that reimplements scheduler auth/flow dispatch.

## 6. Comparative benchmark plan

Run first on Local with disposable Postgres and synthetic state, then on Preview only after account restoration, explicit owner approval, and a separately approved deployment. No Production benchmark. Keep SMS disabled and do not replay existing messages. Use the same commit, Node version, region, memory/runtime, DB dataset, and schedule mix. Record the application release SHA and cold/warm classification.

| Variant                         | Nest runtime                            | Eligibility gate                                            | Purpose                                                                         |
| ------------------------------- | --------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 1. Existing full app            | Current `AppModule` via `api/index.ts`  | Current dispatch                                            | Baseline cold/warm startup and no-op/work cost                                  |
| 2. Lightweight scheduler        | Provider-only scheduler module/function | No database preflight                                       | Isolate bootstrap/module/bundle savings                                         |
| 3. Conditional existing runtime | Current full `AppModule`                | Read-only Postgres preflight suppresses empty HTTP requests | Measure fewer invocations, including avoided cold starts, and predicate DB cost |
| 4. Combined                     | Lightweight scheduler module/function   | Same preflight                                              | Measure total benefit and identify interactions                                 |

Workload classes: no eligible F0 work; one and batch-sized F0 due approvals; F10 no work; F10 fraud-only; F10 report-only; F10 mixed fraud/report; SMS-only backlog with SMS disabled; F10 exhausted retry and stale `QUEUED`/`PUBLISHED` states; F7 one tenant and a tenant count above 10. Use isolated fixtures, no real providers and no shared/Production data. Assert business counters and expected status transitions; the disabled SMS-only case must remain byte/state-equivalent for all SMS/outbox rows.

For each variant/workload, gather:

- Vercel Active CPU per function/invocation and aggregate CPU per observed interval; record cold starts separately. Active CPU excludes I/O wait, so also report DB/network wait and wall time.
- Cold initialization and warm handler duration (median, p95, max), memory/peak RSS, function bundle raw/gzip sizes, and initialization failures.
- DB connection count, queries, rows scanned/returned, lock waits, transaction duration, buffer hits/reads, preflight false positives/negatives, and claim counts.
- Work age from eligibility to `ScheduledJobRun.COMPLETED`, retry/dead-letter counts, report freshness/cursor progress, and no-work request suppression.
- pg_cron executions, pg_net requests, HTTP statuses, and API run counts with request-ID correlation; do not use their aggregate difference as a CPU attribution.

Target at least 50 cold starts and 200 warm invocations per variant/workload after stable instrumentation, or report a lower sample with confidence limits and no firm comparison. Randomize run order, repeat at two dataset sizes, compare medians/p95 and confidence intervals, and calculate CPU per useful completed batch as well as gross CPU per tick. The no-work gate must not be credited with API CPU savings unless its Postgres cost is counted and it provably prevents an HTTP submission. Do not extrapolate to a bill without invoice/usage data.

### Local isolated benchmark — 2026-11-27

`scripts/performance/scheduler-runtime-benchmark.cjs` applied the migration chain to a disposable PostgreSQL 16 Testcontainer, then spawned 3 separate local Node processes per variant. Each process initialized a Nest application context, ran 20 empty F0 and 20 empty F10 invocations, and timed both read-only preflight functions. SMS was disabled; only `ScheduledJobRun` evidence rows were created. No HTTP listener, external provider, Preview/Production endpoint, or remote database was used.

| Measurement (local only)                         | Full `AppModule` | Scheduler dependency-graph harness |
| ------------------------------------------------ | ---------------: | ---------------------------------: |
| Cold context initialization median / p95         | 2,321 / 2,486 ms |                   1,196 / 1,470 ms |
| Cold CPU user median / system median             |   2,553 / 223 ms |                     1,355 / 124 ms |
| RSS after warm loops, median                     |         186.2 MB |                           166.5 MB |
| Loaded project JS modules / bytes, median        |   144 / 1.244 MB |                      59 / 0.444 MB |
| Warm F0 handler latency median / p95 (60 calls)  |   12.0 / 23.4 ms |                     11.5 / 19.8 ms |
| Warm F10 handler latency median / p95 (60 calls) |   14.5 / 21.5 ms |                     15.2 / 45.0 ms |
| F0 preflight latency median (3 calls)            |          6.70 ms |                            5.99 ms |
| F10 preflight latency median (3 calls)           |          5.06 ms |                            5.60 ms |

Both preflights returned `false` in every empty-state sample. This small sample suggests lower cold context cost for a reduced dependency graph, but it is **not** a decision-grade runtime comparison: the harness is not a deployable scheduler-only module, excludes Fastify/Vercel route overhead, uses no realistic backlog, records only three cold starts, and does not measure provider/platform CPU billing. Warm F10 p95 was worse in the reduced harness. Loaded JS bytes are a require-cache proxy, not a Vercel bundle size. This evidence does not authorize replacing the full runtime or deploying the migration; it motivates a properly instrumented four-variant benchmark only after separate authorization.

## 7. F7 dirty-state gating and report correctness

### F7 dirty gate: separate decision

Current `F7` performs a round-robin tenant rebuild. `ReportMaterializationState` stores scope, `asOf`, status, error, and `materializedAt`; it is updated by materialization and is not an atomic “source changed since snapshot” marker. Current `report.refresh` events originate from explicit report-export requests and are not emitted for every receipt, redemption, expiry, approval, SMS transition, or audit change. Therefore:

- Do **not** gate F7 on `ReportMaterializationState.status` or current report-refresh events.
- Keep the existing bounded cursor-based reconciliation until every source mutation that affects a read model atomically advances a versioned dirty scope/work item.
- If a future dirty gate is designed, write the dirty version in the same transaction as the source mutation/outbox intent; materialization records the version it consumed and clears only with a compare-and-set/version check. Continue a lower-frequency full reconciliation to detect missed dirty markers.

### Vercel Production sweep

`ReportMaterializationCronController.run()` calls `runReportMaterializationSweep(prisma, materializer)` without passing a cursor. The function defaults to a 10-tenant batch, orders tenants by ID, and starts from the first tenant when the cursor is undefined. `ReportMaterializationWorkerRuntime` has an in-memory cursor, but the Vercel controller does not use that runtime and a function instance is not a durable cross-invocation cursor. Repeated Production Cron calls can therefore rebuild the same first ten tenants; tenants after the first page can starve. This is a source-grounded correctness risk, not evidence explaining the historical CPU pause.

### Bounded starvation-free reconciliation

Short-term correctness design:

1. Make Supabase F7 the single report-reconciliation owner after separately approved, same-environment cutover.
2. Reuse the existing durable `ScheduledJobCursor` and token-fenced lease; process one tenant (current conservative bound) or a measured bounded batch.
3. Query `Tenant.id > cursor`, order by ID, limit batch; if empty, wrap once to the first tenant. Advance only after the existing report service completes successfully; on failure retain the cursor at the failed tenant and record only safe error metadata.
4. Renew or size leases against the measured bounded request duration; never allow an expired lease holder to advance/release a newer token's cursor.
5. Observe cursor age, per-tenant freshness, failed tenant, and round completion. Tenant additions/deletions are covered by periodic wraparound; add tests for insertion/deletion and failure fairness.

This fixes starvation but still performs a full-tenant rebuild. The existing `ReportMaterializerService` reads broad tenant source sets in its transaction and replaces derived rows. `docs/architecture/incremental-report-materialization.md` describes a desired date watermark, but current code does not implement that incremental algorithm. Long-term incremental design should use a tenant/branch/business-date scope and source version/watermark, deterministic half-open date ranges, timezone-aware boundaries, idempotent upserts, and transactionally advanced cursors. Current snapshots must remain separate from historical daily rows, and report values must continue deriving from authoritative financial source state.

## 8. Migration, rollback, and missed-job recovery

### Migration path and deployment gate

- Local migration `20261127202255_scheduler_work_eligibility` creates restricted, read-only `shopcity_scheduler` functions for due approval and non-SMS F10 eligibility and three partial `OutboxEvent` indexes. It changes no business, Cron, pg_net, SMS, or financial rows. Fresh Prisma `migrate deploy` succeeded only in disposable Testcontainers PostgreSQL 16; no shared database has the migration.
- The pinned Prisma 6.19.3 schema engine rejects `partialIndexes`; `schema.prisma` therefore records the SQL-managed index limitation in a comment rather than advertising unsupported syntax. Do not upgrade Prisma just for this migration without separate compatibility review.
- Prisma wraps migration files in transactions. `CREATE INDEX CONCURRENTLY` failed in the disposable Testcontainer with SQLSTATE 25001; the tested migration uses regular `CREATE INDEX IF NOT EXISTS`, which takes a table lock. Preview application is **NO-GO** until an approved backup/restore point, representative schema/data/plan review, lock-duration estimate, and explicit maintenance/rollback gate exist. If a no-blocking build is required, design a separately reviewed nontransactional index rollout; do not silently remove indexes or edit an applied migration.
- Keep the migration additive; do not rewrite shared-applied SQL. Record local fresh-chain tests separately from shared upgrade/restore evidence in `docs/database/migration-tracker.md`.
- If adding a dirty-work/version marker later, write it transactionally with all relevant source mutations and provide expand-and-contract compatibility. Do not infer dirty work from existing state statuses.
- No migration, deployment, scheduler function call, or schedule change is authorized in Preview or Production by this OpenSpec change.

### Rollback

- The seven owner-deactivated Preview schedules remain inactive; this session does not pause/reactivate them. Preserve their IDs, names, cadence, targets, Vault references, and history.
- Local code rollback is safe only while all schedules remain inactive and SMS remains disabled. Do not roll back to an F10 implementation that may claim SMS without the separate guard.
- Keep additive eligibility functions/indexes and all durable job/outbox/financial/audit history during code rollback. Because Prisma does not provide down migrations, remove these new SQL objects only with a separately reviewed forward migration, after proving no Cron command or application version depends on them.
- Do not drop outbox/SMS/approval rows, reset attempts, or edit confirmed ledger entries. Never use `DROP SCHEMA ... CASCADE` as a rollback shortcut.
- Any later Preview deployment rollback or schedule reactivation requires separate explicit approval and single-owner verification. Production Vercel/cron-job.org registrations remain untouched.

### Missed jobs

- Do not replay one HTTP request for every missed Cron minute. After approval, invoke the normal flow with a new schedule-window idempotency key; the existing app service re-evaluates durable eligibility and locks work. Local F0 integration tests show the normal F0 handler catches up overdue approvals after a missed invocation and concurrent `FOR UPDATE SKIP LOCKED` sweeps expire/audit each row once.
- Before any re-run, correlate 201 responses and inspect `ScheduledJobRun` so work that completed before the team pause is not misclassified. A stale `RUNNING` run is reclaimable only for its existing key after the 10-minute threshold; do not overwrite or delete it.
- F0 expires currently due approvals through the existing bounded audited transaction; F1 processes currently due lots through the existing serializable/idempotent financial service; F2 uses unique reminder/outbox constraints; F10 processes due/retryable/stale fraud/report rows. These are future owner-approved business effects, not performed in this design.
- F7's 420-second cursor lease expires naturally and its persisted cursor resumes; do not clear it. F8 missed hourly snapshot gaps are not fabricated. F9 prunes old snapshots in normal bounded batches.
- Keep every historical SMS row unchanged while SMS is disabled. Do not process an SMS retry or stale claim, create a provider attempt, or clear a provider-outcome-unknown dead-letter. Any future SMS activation requires separate provider reconciliation/idempotency approval.

## 9. Local implementation and Preview deployment GO/NO-GO

**Local F0/F10 implementation and isolated tests: GO. Preview deployment and reactivation: NO-GO.** Owner-supplied containment evidence reports two full quiet one-minute intervals with all seven definitions preserved and inactive; the cessation observation gate is **PASS**, while historical per-submission correlation remains unavailable. The local migration, service changes, focused tests, build/typecheck, and small context benchmark are not evidence of Preview deployment safety. Do not query or change Preview, apply the migration, update Cron commands, deploy, or reactivate schedules in this phase. Remaining gates include the separate Preview login/POS acceptance issue, authoritative scheduler/legacy-owner inventory, Vercel runtime/team restoration confirmation, migration lock/backup plan, approved pg_net correlation, and explicit remote authorization. Preserve the 28 owner-reported pending SMS events. Production, financial, SMS, subscription, deployment, and PR changes remain out of scope.
