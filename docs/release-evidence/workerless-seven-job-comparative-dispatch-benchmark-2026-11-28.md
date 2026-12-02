# Workerless seven-job comparative dispatch benchmark — 2026-11-28

## Scope and safety

Local-only counterfactual benchmark in an isolated PostgreSQL 16 Testcontainers database. The harness applied a temporary copy of the candidate Prisma migrations, seeded synthetic fixtures, ran only the read-only eligibility functions, and destroyed the container. It did not connect to Supabase/Preview/Production, inspect or change Cron metadata, invoke an HTTP endpoint, run Nest processors, send SMS, or create ledger/financial transactions. Synthetic `CreditLot` and `Approval` rows existed only in the disposable database; their table triggers were disabled for fixture insertion and re-enabled before querying. No business processor ran. The F10 helper checks only non-SMS fraud/report events; the model does not justify skipping an SMS-enabled invocation.

This compares _modeled dispatch counts_, not observed dispatches. Current F1/F2/F9 eligibility helpers remain advisory and unwired, no remote schedules were queried, and all Preview jobs remain inactive per last owner-provided status. Therefore the candidate has no measured external HTTP invocation/skip delta. The dispatch columns below are projections for one hypothetical scheduler tick if the stated gates were wired.

## Architecture model

- **Original unconditional:** all seven flows dispatch: F0, F1, F2, F7, F8, F9, F10.
- **F0/F10-only:** gate F0 and F10; F1, F2, F7, F8, F9 remain unconditional (5 baseline dispatches plus eligible F0/F10). This projection assumes SMS is disabled; the F10 helper does not cover the SMS lane.
- **Final candidate if wired:** gate F0, F1, F2, F9, F10; F7 and F8 remain unconditional (2 baseline dispatches plus eligible helpers).

F7/F8 are intentionally counted in every architecture because no safe freshness/completeness predicate was established. F3–F6 are not separate flows in this seven-job comparison.

## Workload results

| Synthetic workload                                                                                                    | Helper results (F0 / F1 / F2 / F9 / F10) | Original dispatches | F0/F10-only projected dispatches | Final projected dispatches | Projected skips: F0/F10-only / final |
| --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ------------------: | -------------------------------: | -------------------------: | -----------------------------------: |
| Idle: no eligible rows                                                                                                | `false / false / false / false / false`  |                   7 |                                5 |                          2 |                                2 / 5 |
| Normal: 1 due lot, 1 reminder-window lot, 1 due report-refresh event                                                  | `false / true / true / false / true`     |                   7 |                                6 |                          5 |                                1 / 2 |
| Moderate: 50 expired approvals, 50 F1-due lots, 50 F2-window lots, 50 stale snapshots, 50 due report-refresh events   | `true / true / true / true / true`       |                   7 |                                7 |                          7 |                                0 / 0 |
| Burst: 500 expired approvals, 500 F1-due lots, 500 F2-window lots, 500 stale snapshots, 500 due report-refresh events | `true / true / true / true / true`       |                   7 |                                7 |                          7 |                                0 / 0 |
| Recovery: 1 expired approval, 1 stale snapshot, 1 stale published fraud event                                         | `true / false / false / true / true`     |                   7 |                                7 |                          5 |                                0 / 2 |

The workload model verifies that the read-only predicates distinguish the constructed idle/normal/burst/recovery rows. It does **not** prove natural Cron behavior, work completeness, processing latency, or that a false result cannot strand a business event outside the tested predicates.

## Local helper latency

Each read-only helper was measured separately in the same disposable PG16 database with five warmups and 20 timed Prisma round trips per helper/workload. Values are median / p95 milliseconds:

| Workload |             F0 |            F1 |            F2 |            F9 |           F10 |
| -------- | -------------: | ------------: | ------------: | ------------: | ------------: |
| Idle     | 0.855 / 12.019 | 1.007 / 1.925 | 0.773 / 1.905 | 0.727 / 0.995 | 0.657 / 0.910 |
| Normal   |  0.807 / 1.095 | 0.787 / 1.001 | 0.716 / 1.074 | 0.827 / 1.640 | 0.731 / 0.863 |
| Moderate |  0.728 / 0.840 | 0.628 / 1.649 | 0.660 / 0.704 | 0.577 / 0.654 | 0.775 / 1.110 |
| Burst    |  0.912 / 1.372 | 0.898 / 1.121 | 2.464 / 3.032 | 0.473 / 1.420 | 0.538 / 3.157 |
| Recovery |  0.886 / 2.004 | 0.745 / 1.496 | 0.832 / 3.958 | 1.765 / 3.130 | 0.766 / 2.117 |

These are tiny-fixture local database round trips, not independent measurements of hosted function CPU or the cost of a skipped route. Summing helper percentiles would not yield a measured combined gate-dispatch latency. Separate 100k-row natural-plan/index evidence and its synthetic-data caveats are recorded in `workerless-seven-job-local-sql-microbenchmark-2026-11-28.md`.

## Interpretation and limits

- Dispatch savings are only projected for future wiring; there was no schedule activation, Cron/HTTP invocation, or end-to-end measurement.
- Workload eligibility is static and synthetic. It does not model concurrency, mutation between check and processing, query skew, multi-tenant volume, batch limits, fairness, or recovery beyond the one stale outbox row.
- No Vercel Active CPU, request billing, actual network dispatch, hosted DB execution, or realized savings is measured or inferred.
- F1/F2/F9 remain advisory and unwired; Nest remains the authoritative business processor. F7/F8 remain unconditional. Preview stays **NO-GO**.

## Reproduction note

The one-off harness ran as `BENCH_ITERATIONS=20 node /tmp/workerless-seven-job-workload-bench.cjs`; raw output was saved to `/tmp/workerless-seven-job-workload-bench.json` in this session. The harness is intentionally not part of the application or deployable scheduler bundle. For a durable benchmark, port it to a reviewed test-only script with source review and a fresh impact/detect-changes check.
