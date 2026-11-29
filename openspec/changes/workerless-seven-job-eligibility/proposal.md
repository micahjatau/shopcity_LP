# Workerless seven-job scheduler optimization

## Why

The existing F0/F10 optimization adds read-only eligibility helpers so an idle one-minute Cron tick can avoid invoking the Nest API. Five other Preview Cron identities still invoke the API on their existing cadence. This change evaluates conditional dispatch for F1, F2, F7, F8, and F9 while preserving Supabase as the sole scheduling authority and NestJS as the authority for application-owned transactions and business effects.

This change is explicitly dependent on the existing `p0-fluid-cpu-containment-design` F0/F10 implementation and its timezone contract. The release candidate is based on the locally available workerless recertification branch `release/preview-workerless-recertify-2026-11-25` at `a6b1a3ff`; the local F0/F10 commit's approved 21-path scope is overlaid without its unrelated UI or login-throttle commits. A local build exposed that the certified base's `worker.ts` and `worker.spec.ts` still used the older `FraudOutboxProcessor` constructor contract, while the overlaid runtime owns a `FraudService`; those two files are aligned to the F0/F10 tree without business-logic changes, and the outdated fraud-processor test in `outbox-worker.runtime.spec.ts` is aligned with the runtime's existing FraudService behavior. There are 24 candidate overlay paths total. The original `workflow-states-implementation` branch and dirty worktree remain untouched.

## What changes

- F1: add an indexed, advisory existence check matching the authoritative `CreditExpiryService` due-lot selection. Preserve SERIALIZABLE Nest transactions, `FOR UPDATE SKIP LOCKED`, retries, ledger/audit writes, duplicate prevention, and catch-up on subsequent invocations.
- F2: add an indexed, advisory check matching `ExpiryReminderService`'s current UTC reminder-day window, positive remaining lots, customer aggregation, and unique reminder date. Do not create or dispatch SMS in the helper. Do not invent recovery of reminder dates the existing service does not process.
- F7: design durable, coalesced invalidation with version-safe clearing, date-transition handling, initial scope creation, cursor fairness, and bounded reconciliation. Do not suppress F7 until every report source dependency and every invalidating operation has a tested transactional invalidation path. A COMPLETED report state is not freshness proof.
- F8: preserve meaningful hourly monitoring. Add a gate only if the existing bucket contract proves every required tenant snapshot for the current bucket exists and a bounded indexed predicate can establish that fact without suppressing required refreshes. Otherwise keep the existing Nest invocation unconditional.
- F9: evaluate a bounded PostgreSQL pruning function against the exact current 30-day, `PilotOperationsSnapshot`-only rule. Prefer an advisory gate plus existing Nest deletion unless the stored-function path proves equivalent privileges, counters, locks, tenant isolation, and recovery with disposable fixtures.
- Prepare a future seven-job command transformation/wiring and emergency/rollback procedure. No command is executed or changed.

## Capabilities

### Modified capabilities

- `credit-expiry-scheduling`: advisory gate does not replace financial expiry processing.
- `expiry-reminder-scheduling`: advisory gate does not create reminders or SMS work.
- `report-materialization-scheduling`: versioned invalidations are required before F7 can be gated.
- `pilot-operations-history-scheduling`: retain hourly tenant snapshots; F9 retention stays bounded and exact.
- `supabase-cron-scheduled-processing`: seven existing jobs remain the sole schedule identities; eligibility is fail-closed and advisory.

## Safety and non-goals

- Local code and disposable local Testcontainers only. No shared migration, remote query, deployment, scheduler edit/reactivation, SMS activity, financial mutation, account/subscription change, push, or commit.
- Preserve all seven Preview jobs inactive, the 28-event pending SMS backlog, F1 recertification evidence, PR #54, and original worktree changes.
- Preserve existing execution frequencies, financial ledger invariants, tenant scope, transactional outbox, retries, durable leases, scheduler authentication, idempotency, SMS-disabled safeguards, and reconciliation behavior.
- Helpers are read-only and may only skip dispatch when no authoritative work is eligible. Helper failure must fail closed; it must never fall through to unconditional HTTP.
- No Vercel Active CPU savings claim from local benchmarks. Report actual local query time/rows/plans and external invocation count estimates separately.
- Stop an increment if the existing service contract cannot be established or a safe false-negative bound cannot be proved; keep that job's prior unconditional Nest execution.

## Acceptance criteria

1. F1/F2 helpers agree with their authoritative Nest service predicates at every boundary and across UTC, Africa/Lagos, Europe/Berlin, Pacific/Auckland, and America/New_York, including DST transitions. Nest remains the only writer/claimant.
2. F7 gating is disabled unless dependency inventory covers every loaded source, every invalidating mutation is transactional, dirty versions cannot be lost during materialization, and bounded periodic reconciliation/date transitions are tested against full materialization.
3. F8's hourly monitoring semantics are preserved; no idle-based suppression. Any gate is based only on complete current-bucket tenant coverage and demonstrated safe bounded work.
4. F9 deletes only records selected by the current Nest rule; all tests use disposable fixtures and cover batch bounds, overlap, rollback/recovery, and cutoff precision.
5. Every eligible check is read-only, index-supported, fail-closed, tenant-safe, and does not expose a function through Data API/public grants.
6. Regression suites validate financial, reminder/outbox, reporting, lease/cursor, snapshot, retention, SMS-disabled, and request-correlation invariants.
7. Local benchmarks compare unconditional, F0/F10-only, and completed optimization under idle, low/moderate/burst/recovery workloads; no platform CPU savings are asserted.
8. The final candidate remains uncommitted and local-only. Preview and Production remain NO-GO; all seven jobs remain inactive.
