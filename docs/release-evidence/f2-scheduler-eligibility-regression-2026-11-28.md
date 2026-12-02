# F2 expiry-reminder scheduler eligibility — local evidence

Date: 2026-11-28. Candidate: `/tmp/shopcity-workerless-seven-job`, branch `optimization/workerless-seven-job-2026-11-28`. Local disposable evidence only; no remote query, migration, Cron, schedule, SMS provider, or shared database was accessed. The F1 regression evidence remains separate and unchanged.

## Preserved behavior and implementation

The existing `ExpiryReminderService.enqueueDueReminders` uses `startOfUtcDay(addDaysUtc(now, reminderDays))` through the next UTC midnight, selecting positive-balance `CreditLot` rows joined to their same-tenant customer; it groups by tenant, customer and phone, orders by tenant/customer, and applies the positive `batchSize` limit. It excludes a customer/day already present in `CreditExpiryReminder`. It then reselects and `FOR UPDATE` locks the matching lots inside the existing Nest transaction before creating the outbox event, queued `SmsMessage`, and reminder evidence. The unique tenant/customer/reminder-date constraint remains the duplicate/concurrency authority.

Added an unwired, read-only `shopcity_scheduler.f2_has_eligible_work(p_now timestamptz, p_reminder_days integer)` to the candidate migration. It computes the UTC reminder date, matches the positive-lot/customer/date-deduplication predicate, groups at customer level, and returns boolean `EXISTS`. It does not lock/claim lots or create, delete, dispatch, suppress, or send SMS/outbox work. The single partial `CreditLot_scheduler_expiry_due_idx` supports both F1's global due ordering and F2's expiration-day range; included tenant/customer values avoid duplicating the same positive-balance partial index. Function access follows the restricted local migration pattern; no Cron command calls it.

The existing Nest candidate and locked revalidation raw SQL now convert reminder-date bounds and the reminder-deduplication date bind using `::timestamptz AT TIME ZONE 'UTC'`, leaving indexed columns bare. No other F2 service predicate, transaction, locking, unique-conflict handling, payload, or SMS behavior changed. A missed reminder date is not backfilled: the next daily invocation still looks only at its existing `now + reminderDays` UTC day.

### Exact revalidation delta and callers

Against both `a6b1a3f` and `e0d48a6`, the only changes inside `buildRevalidatedReminderCandidate` are the two raw-SQL time-bound expressions:

```sql
-- Before
AND cl."expiresAt" >= ${input.reminderDate}
AND cl."expiresAt" < ${input.reminderDateEnd}

-- After
AND cl."expiresAt" >= (${input.reminderDate}::timestamptz AT TIME ZONE 'UTC')
AND cl."expiresAt" < (${input.reminderDateEnd}::timestamptz AT TIME ZONE 'UTC')
```

Its tenant/customer predicates, `remainingAmountKobo > 0`, expiry/earned/id ordering, `FOR UPDATE`, empty-result handling, aggregate calculation and returned date range are identical. It has one direct source caller: `ExpiryReminderService.enqueueDueReminders`, which invokes it inside the existing Prisma transaction before building the SMS payload and atomically writing the outbox event, queued SMS row and unique customer/day reminder. That service method is called from `ScheduledJobsService.execute` for F2 and from `CreditExpiryWorkerRuntime.runSweep` after the expiry sweep; neither caller changed. The F2 outer candidate query separately normalizes both date bounds and its dedupe-date bind with the same UTC expression.

SMS stays behind the existing outbox path. This eligibility helper cannot call the provider. Existing `OutboxProcessingService` behavior returns before claiming the SMS lane when `SMS_PROVIDER_MODE=disabled`; the F2 change does not bypass that gate or alter downstream suppression/cutoff behavior. The reminder service itself continues to enqueue the same SMS/outbox intent as before; no SMS was sent in these tests.

## Validation performed

- `jest src/modules/credit-expiry/expiry-reminder.service.spec.ts src/modules/outbox-processing/outbox-processing.service.spec.ts --runInBand`: **2 suites, 12/12 passed**, including the existing SMS-disabled before-claim skip test.
- `npm run test:integration -- test/expiry-reminder.int-spec.ts`: **1 suite, 6/6 passed** after the focused F2 regression additions. The disposable Testcontainers PostgreSQL database applied all 64 migrations from scratch.
- Final bounded full integration run: `TERMII_SENDER_ID=OEAlert npm run test:integration -- --json --outputFile=/tmp/shopcity-candidate-full-integration.json` completed in 733.5 seconds with **36 suites passed, 199 tests passed, 0 failed**; one suite and two tests were skipped because protected shared-backup fixture paths were not supplied. No shared backup path was read or used.
- Coverage includes inclusive start/exclusive end of the UTC day, multiple lots aggregated once, exact UTC-day transition, pre-window and next-day lot exclusion, repeat and concurrent invocation dedupe, consumed/zero-balance lot exclusion, a missed daily reminder date with no historical backfill, and helper/service parity for UTC, Africa/Lagos, Europe/Berlin, Pacific/Auckland, and America/New_York at spring/fall DST transition instants. Each timezone client asserted its configured PostgreSQL session timezone.
- Added database-backed F2 regressions for two independent tenants (separate reminder evidence, SMS payload totals, and same-tenant outbox linkage) and a committed balance change after candidate selection but before the Nest transaction (the persisted reminder and SMS payload use the revalidated 3,000-kobo remainder, not the stale 5,000-kobo candidate). This deterministically exercises the stale-candidate window; it is not a test of actual lock-wait contention. Existing unit coverage also verifies that a fully consumed candidate yields no reminder/SMS/outbox.
- `EXPLAIN (ANALYZE, BUFFERS)` for the matching ordered/grouped customer candidate query with `enable_seqscan=off` selected `CreditLot_scheduler_expiry_due_idx` via an `Index Only Scan`; synthetic fixture plan showed 0.252 ms execution, planning 0.824 ms, 5 shared-buffer hits, and 1 heap fetch. This is forced index-usability evidence on a tiny disposable fixture, not a natural-plan, representative-volume, remote, or Vercel Active CPU benchmark.
- F1 credit-expiry integration suites were rerun after extending the same migration/index: **2 suites, 11/11 tests passed**. F1's focused unit suite previously passed **14/14**; the F2 code did not modify that service.
- Current GitNexus review: `enqueueDueReminders` is LOW (10 impacted, 3 direct callers, 2 process groups); `buildRevalidatedReminderCandidate` remains HIGH (7 impacted symbols, one direct caller). The HIGH classification reflects linked blast radius through both the scheduled-job and legacy worker paths, not a discovered business-logic defect. The F2 code diff from both candidate base `a6b1a3f` and original-worktree `e0d48a6` is limited to explicit UTC normalization of the reminder bounds/deduplication bind in candidate selection and the two bounds in locked revalidation. Tenant/customer scope, positive-balance filter, ordering, `FOR UPDATE`, transaction, conflict handling, and SMS/outbox writes are unchanged. Human review finds the specific F2 change justified by UTC-naive indexed columns and timezone/DST parity tests; the aggregate CRITICAL GitNexus result still blocks release.

## Limitations and disposition

- No natural plan or representative restored dataset was measured. Shared migration lock duration, data distribution, historical timestamp semantics, and role behavior remain unknown. Existing stored timestamps were not inspected or converted; shared data compatibility must be reviewed before deployment.
- No SMS provider call, Cron activation, schedule edit, or shared system was used. The helper is advisory and unwired; F2 Preview remains inactive. Deployment/reactivation remains **NO-GO** pending the overall seven-job review and separately authorized shared-environment gates.
