# P0 Fluid CPU containment and local scheduler efficiency implementation

## Why

Vercel reported that the `micahjatau` Hobby team was paused after Fluid Active CPU reached 180% of its 4-hour allowance (about 7h 12m), with restoration stated for 2026-12-27. A pre-containment independent read-only Preview inspection reported seven active Supabase Cron jobs; over one hour it saw 134 successful `pg_cron` executions, 108 HTTP 402 responses, and 26 HTTP 201 responses. The transport responses have not been correlated to individual Cron submissions or `ScheduledJobRun` records, so they are preliminary evidence—not per-job outcomes or final root-cause attribution.

When active, the F0/F10 schedules can invoke a full Nest `AppModule` even when there is no eligible business work. The original F10 path also tied SMS configuration to non-SMS processing. The local implementation now separates the SMS lane and adds read-only PostgreSQL eligibility helpers, but no Cron command uses those helpers yet. Duplicate report-materialization owners and an in-memory-only legacy sweep cursor create additional CPU and correctness risks that require owner verification.

## What Changes

- Provide a reversible Preview-only pause/reactivation procedure that preserves all seven Cron rows and durable work, with safe preflight and per-submission correlation requirements.
- Add local read-only PostgreSQL eligibility functions and partial indexes for F0 and non-SMS F10 work; retain application-owned row claims, transactions, audit, idempotency, and business effects.
- Make F10's SMS lane independent: with SMS disabled or its cutoff missing/invalid, no SMS claim/dead-letter occurs; non-SMS fraud/report processors continue independently.
- Benchmark the full Nest application context against a scheduler dependency-graph assessment harness; a deployable scheduler-only runtime remains deferred pending better comparative evidence and separate authorization.
- Inventory and retire duplicate Vercel/cron-job.org report schedules only after environment, owner, and replacement are proven.
- Replace the Production report sweep's first-page behavior with a bounded, persistent, starvation-free cursor; assess incremental refresh separately.

## Capabilities

### Modified Capabilities

- `supabase-cron-scheduled-processing`: advisory eligibility, independent F10 lanes, safe dispatch correlation, and lightweight-runtime constraints.
- `report-materialization-scheduling`: durable fairness and explicit ownership/reconciliation requirements.

## Scope and non-goals

This proposal preserves Supabase as the sole target scheduling authority, PostgreSQL as durable state authority, existing NestJS/Prisma business services, financial transaction boundaries, leases, audit trails, and the transactional outbox. SMS remains disabled. It preserves Local → Preview → Production progression.

Local-only F0/F10 code, SQL migration, tests, and a Testcontainers runtime benchmark are authorized and recorded by this change. No Preview or Production database, scheduler setting, Vercel project/deployment, subscription, secret, external schedule, or PR is changed. The owner manually deactivated the seven Preview Cron jobs and supplied independent post-containment evidence; that external action is recorded in the design/runbook and was not performed by this implementation session. This change does not authorize migration/deployment to Preview, reactivation, Production operation, external schedule removal, subscription upgrade, SMS send/replay, or PR merge. The prior F1 recertification and workerless evidence are not modified.

## Impact

- Scheduler source: `src/modules/scheduled-jobs/`, `src/modules/outbox-processing/`, `src/jobs/approval-expiry.worker.ts`, `src/jobs/outbox-worker.runtime.ts`.
- Runtime: `api/index.ts`, `src/bootstrap.ts`, `src/app.module.ts`, `src/database/prisma.service.ts` and feature-module boundaries.
- Reporting: `src/modules/reports/report-materialization-cron.controller.ts`, `src/modules/reports/report-materializer.service.ts`, `src/jobs/report-materialization.worker.ts`, and `ScheduledJobCursor`/`ReportMaterializationState`.
- Schema: additive migration `prisma/migrations/20261127202255_scheduler_work_eligibility/migration.sql` adds restricted read-only eligibility functions and SQL-only partial indexes. Pinned Prisma 6.19.3 cannot represent partial indexes in `schema.prisma`; the schema documents that limitation. The migration was applied only to disposable Testcontainers databases. It uses regular index DDL because Prisma wraps migrations in a transaction; any shared deployment needs a separately approved backup/lock plan.
- Operations: `docs/runbooks/preview-scheduler-p0-containment-2026-11-27.md` and `docs/development/scheduler-ownership-inventory-2026-11-27.md`.

## Local implementation acceptance and separate Preview gates

- The owner-supplied seven-job inventory and deactivation evidence are recorded; two full quiet one-minute intervals passed in the 2026-11-27 19:57:09 UTC owner snapshot. The session did not query or change remote state, and per-submission correlation remains unavailable.
- F0/F10 eligibility functions are read-only/advisory, index-supported, versioned against the local application predicates, and cannot claim/update work. The Cron jobs have not been changed to call them; application claims and transactions remain authoritative.
- SMS-disabled F10 skips the SMS lane before claim/dead-letter, preserves SMS/outbox state, and continues fraud/report work. Local Testcontainers tests cover SMS-only backlog dispatch suppression and non-SMS processing.
- The lightweight runtime reuses business services and preserves the scheduler's constant-time secret check, environment check, bounded payload, logging redaction, Prisma lifecycle, and no-SMS guarantee; it exposes no unrelated HTTP controllers.
- Local isolated benchmark reports cold Nest context CPU/duration, warm F0/F10 latency and CPU, RSS, loaded project-module size, and no-work preflight timings. It is exploratory (3 cold starts and 60 warm calls per variant), is not a deployment bundle or Vercel CPU measurement, and does not replace the four-variant Preview comparison. No benchmark runs against Preview or Production.
- Vercel, cron-job.org, and worker-host retirement is conditional on owner/environment/replacement evidence. Production report reconciliation advances a durable cursor without starvation and does not claim a full tenant scan from one page.
- Focused local unit/Testcontainers tests and migration/rollback review pass. Preview deployment remains NO-GO pending separate authorization and operational gates; Production remains a separate change and gate.
