# P0 scheduler runtime benchmark — local only

**Date:** 2026-11-27

**Disposition:** exploratory evidence; not a Preview or Production approval.

## Isolation and method

- Built the current Nest app, then ran `scripts/performance/scheduler-runtime-benchmark.cjs` against a fresh PostgreSQL 16 Testcontainers database. The script copies the Prisma schema/migrations to a temporary directory and supplies a minimal test-only environment; it does not read a repository `.env` file.
- Compared three separate Node processes per variant: the full `AppModule` and a temporary `ConfigModule` + logger + `ScheduledJobsModule` dependency-graph harness. The latter is **not** a deployable scheduler-only HTTP module.
- Each process measured context initialization, then ran 20 empty F0 and 20 empty F10 scheduled invocations and sampled the two read-only eligibility functions. SMS was disabled. Each F0/F10 call completed with no approval/outbox work; only `ScheduledJobRun` evidence records were created. The container and temporary migration copy were destroyed on exit.
- No HTTP listener, Vercel function, external provider, shared database, Preview or Production connection, Cron schedule, secret, or SMS event was used. Benchmark command: `npm run build && SCHEDULER_BENCH_COLD_RUNS=3 SCHEDULER_BENCH_WARM_ITERATIONS=20 node scripts/performance/scheduler-runtime-benchmark.cjs`.

## Results

Values are medians / p95 except RSS/module counts, which are medians. Warm latency and CPU have 60 samples per flow per variant; cold initialization and preflight have three samples.

| Measurement                       | Full `AppModule` | Scheduler dependency-graph harness |
| --------------------------------- | ---------------: | ---------------------------------: |
| Cold context initialization       | 2,321 / 2,486 ms |                   1,196 / 1,470 ms |
| Cold CPU user / system            |   2,553 / 223 ms |                     1,355 / 124 ms |
| RSS after warm loops              |         186.2 MB |                           166.5 MB |
| Loaded project JS modules / bytes |   144 / 1.244 MB |                      59 / 0.444 MB |
| Warm F0 handler latency           |   12.0 / 23.4 ms |                     11.5 / 19.8 ms |
| Warm F0 CPU user / system         |   6.48 / 1.11 ms |                     6.13 / 1.03 ms |
| Warm F10 handler latency          |   14.5 / 21.5 ms |                     15.2 / 45.0 ms |
| Warm F10 CPU user / system        |   9.65 / 1.28 ms |                     9.34 / 1.23 ms |
| F0 preflight latency              |          6.70 ms |                            5.99 ms |
| F10 preflight latency             |          5.06 ms |                            5.60 ms |

Both helper functions returned `false` for every empty-state sample. All measured F0/F10 runs completed.

## Interpretation and limits

The reduced dependency graph started faster locally and loaded fewer project JS modules, suggesting that provider-only module extraction could reduce cold initialization cost. This result is not decision-grade: only three cold runs were collected; the harness is not a deployable scheduler-only module; there was no Fastify/HTTP route, realistic backlog, multi-size dataset, query-plan/lock measurement, confidence interval, or Vercel Active CPU measurement. Loaded JS bytes are a require-cache proxy, not a deployment bundle size. The reduced harness also had a worse empty F10 p95, so no warm-path improvement is established.

Do not use these values to attribute the historical Vercel pause, claim a billing reduction, deploy a lightweight runtime, or reactivate schedules. The four-variant benchmark and representative query-plan/lock review remain open and require separate authorization before any Preview work.
