# F7 three-mode local materialization microbenchmark

Date: 2026-11-30. Candidate base: Release B `b6b6fc9cad65afcca6335edddddc891c194ef3ce`; exact-lock candidate dependencies. **This is synthetic local microbenchmark evidence, not hosted-runtime savings or release-scale performance evidence.**

## Method

- Ran `/tmp/f7-three-config-benchmark.cjs` against a fresh disposable PostgreSQL 16 Testcontainers database. Prisma applied all 65 current candidate migrations; the container was stopped after the run.
- Seeded one synthetic tenant, one branch, and 2,000 synthetic Customers. No receipt, ledger, credit, redemption, outbox, SMS, or real financial data was inserted. The materializer produced 2,000 tenant customer snapshots.
- Measured three modes: unconditional full tenant rebuild (three runs), F7 dirty eligibility + claim + full tenant rebuild (three runs, each preceded by a report-relevant Customer timestamp update), and F7 clean eligibility helper only (ten runs after successful acknowledgement). Also timed one synthetic failure, durable fail record, audited requeue, retry claim, and rebuild.
- Reported wall time and Node process CPU only. No HTTP/Nest scheduler invocation, PostgreSQL server CPU, Vercel runtime, billing, or hosted environment was measured. The first materialization sample is not a process cold start.

## Results

| Mode                                        | Samples | Median wall time |     Maximum |
| ------------------------------------------- | ------: | ---------------: | ----------: |
| Unconditional full tenant rebuild           |       3 |      1,286.15 ms | 1,565.80 ms |
| F7 dirty eligibility + claim + full rebuild |       3 |      1,080.02 ms | 1,143.15 ms |
| F7 clean eligibility helper only            |      10 |          4.04 ms |     4.82 ms |
| Failure + audited requeue + retry/rebuild   |       1 |      1,604.66 ms | 1,604.66 ms |

Raw run samples were printed in the session output. The harness is temporary and remains at `/tmp/f7-three-config-benchmark.cjs`; it is not a production/deployable benchmark tool.

## Limits and decision

This workload has one branch, only 2,000 customer rows, no financial history or activity in the other report families, and a single local container. It is not representative of large-tenant history, multi-tenant fairness, natural query plans, trigger/write amplification, production concurrency, or a freshness SLA. The clean-helper path is not an end-to-end Nest scheduler request. These numbers cannot establish hosted CPU savings, billing changes, or a release capacity limit.

**Assessment: useful local execution evidence, not representative benchmark certification.** Require database-owner-approved representative tenant/branch/history sizes, natural plans, concurrent writers, lock/WAL and cold/warm/dirty/no-work/recovery measurements, and an agreed freshness SLA before enabling F7 or release.
