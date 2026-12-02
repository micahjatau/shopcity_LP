# Workerless seven-job local SQL microbenchmark — 2026-11-28

## Scope and safety

This is a disposable-local PostgreSQL query microbenchmark, not a scheduler or hosting benchmark. It used PostgreSQL 16 in a Testcontainers instance, applied the candidate migrations only to that disposable database, then removed the container. No Preview/Production/remote database, Cron schedule, HTTP dispatch, SMS, financial mutation, deployment, or Vercel operation was used.

The fixture contained 100,000 synthetic `CreditLot` rows and 100,000 synthetic `PilotOperationsSnapshot` rows, one tenant/customer, 500 F1-due lots, 500 lots in the F2 30-day reminder window, and 500 F9 snapshots older than 30 days. F0 approvals and F10 non-SMS outbox rows were empty. The `CreditLot` table's triggers were disabled only while synthetic lots were inserted (then re-enabled), so foreign-key/application invariants were not validated for those fabricated credit lots. Both tables were analyzed before querying. This is useful for checking natural plans at this scale, but it is not representative Preview data or a production-valid business fixture.

Each function/service-query measurement used five warmups and 50 sequential Prisma round trips from the local Node process. Values are wall-clock milliseconds and include local client/database round-trip overhead. Natural `EXPLAIN (ANALYZE, BUFFERS)` plans used PostgreSQL defaults; sequential scans were not disabled.

## Local measurements

| Path                                          | p50 ms | p95 ms |  min–max ms |
| --------------------------------------------- | -----: | -----: | ----------: |
| F0 eligibility helper (empty approvals)       |  0.834 |  1.733 | 0.561–2.240 |
| F10 eligibility helper (empty non-SMS outbox) |  0.956 |  2.465 | 0.662–3.128 |
| F1 eligibility helper                         |  1.042 |  2.069 | 0.573–3.325 |
| F1 read-only bounded selector query           |  0.981 |  1.344 | 0.685–1.444 |
| F2 eligibility helper (30-day window)         |  2.403 |  3.439 | 1.824–3.484 |
| F2 read-only grouped candidate query          |  2.876 |  3.762 | 2.014–5.485 |
| F9 eligibility helper                         |  0.861 |  1.226 | 0.572–1.303 |
| F9 read-only bounded selector query           |  1.083 |  1.520 | 0.683–1.667 |

These timings are deliberately not presented as savings: helper and selector work are not equivalent to complete Nest scheduler execution, and the results are small, noisy local SQL timings. No unconditional Cron invocation was executed, so there is no measured change in invocation/skip counts or end-to-end workerless behavior.

## Natural planner evidence

- **F1:** natural plan used `CreditLot_scheduler_expiry_due_idx` via an index-only scan, returned the bounded 25 rows from 500 due rows, 4 shared-buffer hits; 0.059 ms execution and 0.166 ms planning.
- **F2:** natural plan used `CreditLot_scheduler_expiry_due_idx` for the 500-row date window, plus customer/reminder indexes; grouped to one customer candidate, 20 shared-buffer hits; 1.042 ms execution and 0.944 ms planning.
- **F9:** natural plan used the existing `PilotOperationsSnapshot_capturedAt_idx` for stale snapshots; 4 shared-buffer hits; 0.049 ms execution and 0.116 ms planning.

These results establish that the intended indexes can be selected by the PostgreSQL 16 planner for this synthetic 100k-row distribution. They do not establish natural-plan behavior at Preview's PostgreSQL 17.6 version, production volume, or real data skew. Representative-volume evidence and shared DDL-lock review remain outstanding.

## Release interpretation

- No Vercel Active CPU, deployment cost, request count, Cron frequency, or hosting savings were measured. Local SQL timings cannot be used as a proxy for those metrics.
- F7 and F8 remain unconditional; this benchmark does not change their freshness assessment.
- F1/F2/F9 eligibility helpers remain advisory and unwired. Nest continues to own application claims, locks, transactions, financial effects, outbox/SMS work, and bounded deletion.
- All seven Preview schedules remain inactive. Preview stays **NO-GO** pending authorization, refreshed GitNexus analysis, representative natural-plan/volume evidence, shared DDL-lock review, and required operator approval.
