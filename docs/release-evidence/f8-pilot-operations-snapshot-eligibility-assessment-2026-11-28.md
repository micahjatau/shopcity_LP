# F8 pilot-operations snapshot eligibility — local assessment

Date: 2026-11-28. Candidate branch/worktree: `optimization/workerless-seven-job-2026-11-28`. Assessment only: no code, SQL helper/index, cursor, schedule, or API behavior changed. No remote or shared system was queried. **Disposition: preserve the hourly F8 invocation.**

## Existing contract

`ScheduledJobsService.captureNextPilotSnapshot` acquires the `pilot-operations-history` cursor lease, selects a bounded tenant page in ascending ID order, wraps to the first page when needed, and calls `ReportsService.recordPilotOperationsSnapshot(tenantId, now)` for each selected tenant. It counts per-tenant failures and advances the durable cursor through the selected page; lease release occurs in `finally`. A false global gate could therefore suppress tenant catch-up, not just avoid duplicate work.

`recordPilotOperationsSnapshot` samples current metrics at `capturedAt`, computes `bucketStart = floor(capturedAt / 1 hour) * 1 hour` in UTC, and upserts by unique `(tenantId, bucketStart)`. Repeated capture of the same bucket overwrites `capturedAt` and all metric values; the unique bucket is not proof that the contents remain current.

The sampled fields are:

- Outbox backlog: counts tenant `OutboxEvent` in `PENDING`, `QUEUED`, `PUBLISHED`.
- Stale outbox: same statuses with `updatedAt` before `asOf - OUTBOX_STALE_THRESHOLD_MINUTES` (default 30).
- Failed SMS: tenant `SmsMessage` with `FAILED` status.
- Offline-sync failures: tenant `OfflineSyncAttempt` with `REJECTED` or `RETRYABLE` status.
- Open fraud: tenant `FraudFlag` with `OPEN` status.
- Stale reports: tenant `ReportMaterializationState` not `COMPLETED` or updated before `asOf - REPORT_STALENESS_THRESHOLD_MINUTES` (default 180).
- Reconciliation: current mismatch count recomputed by comparing each tenant `CreditLot.remainingAmountKobo` against original amount minus allocations plus restorations minus credit expiries; `healthy` is derived from zero mismatches.

These values can change between invocations without customer-facing application activity, including worker processing, provider callbacks, background sync/fraud/report work, and financial reconciliation. The cutoff metrics also change as time/config advances. A presence check for the current bucket would suppress the existing refresh behavior after any earlier capture in that hour; a global missing-bucket check still needs complete tenant enumeration and cursor/error/recovery semantics.

## Why no eligibility gate is safe

No application-idle predicate proves that the seven metrics remain unchanged. An existing `(tenantId,bucketStart)` row is intentionally refreshed by `upsert`; it may be stale or reflect a prior partial state. A missing-row-only predicate would change that behavior. New tenants and per-tenant failures also require eventual capture through the existing bounded cursor and wrap logic. No complete timestamped snapshot generation or all-tenant current-bucket completion watermark exists.

Therefore no helper/index or conditional skip is added. Retain the hourly schedule semantics, cursor lease, bounded page, per-tenant counters, and current-metric upsert. This is a deliberate safety decision, not a partial implementation.

## GitNexus and verification context

After the candidate index refresh, exact upstream impacts remain LOW: `captureNextPilotSnapshot` (6 impacted, 1 direct; scheduled `execute` process) and `recordPilotOperationsSnapshot` (4 impacted, 2 direct; scheduled `execute` process). The index is current for the candidate at base `a6b1a3f`; these are symbol impact counts, not proof of metric completeness. No F8 source symbol was modified and no F8-specific test suite was rerun for this assessment; existing behavior remains unchanged. Source review confirms bounded ascending tenant pages, wraparound, per-tenant failure counting, cursor advancement through the page, and lease release in `finally`; missed/failed captures are revisited on a later wrap rather than pinning the cursor.

## Outcome

F8 remains **unconditional** because metrics can change independently of user activity and the same-hour upsert is a refresh contract. Any future gate needs explicit owner-approved semantics for same-bucket refresh suppression, complete tenant/bucket watermarking, bounded indexed enumeration, new-tenant inclusion, per-tenant failure recovery, and verified parity under concurrent operational metric changes. Preview remains inactive and deployment/reactivation remains **NO-GO**.
