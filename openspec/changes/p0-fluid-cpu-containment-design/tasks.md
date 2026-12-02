# Tasks — local F0/F10 scope authorized; Preview/Production operations remain unauthorized

## Owner review and containment prerequisites

- [x] Record the owner-supplied independent read-only Preview connector snapshot with exact IDs, names, schedules, target, active states, and command fingerprints in `docs/development/scheduler-ownership-inventory-2026-11-27.md`; do not expose raw commands or credentials.
- [ ] Revalidate that exact metadata through an approved read-only path immediately before any separately approved pause/reactivation; local Supabase CLI authentication remains unavailable and is not claimed resolved.
- [ ] Correlate `cron.job_run_details` to pg_net request IDs, HTTP statuses, Nest `ScheduledJobRun`, and domain counters; do not assign the 108/26 HTTP responses by timestamp alone.
- [ ] Confirm the Vercel team restoration state and Preview API reachability without changing plan, secrets, deployments, or schedules.
- [x] Owner manually deactivated Preview jobs 1–7 via the Supabase dashboard; independent connector verification at 2026-11-27 19:45:33 UTC reported all inactive with definitions unchanged. The action was manual, not atomic; an earlier connector `LOCK TABLE cron.job` attempt failed for insufficient privileges.
- [x] Owner-supplied snapshot at 2026-11-27 19:57:09 UTC reports two complete quiet one-minute intervals; cessation observation gate PASS. Historical per-request correlation remains unavailable and is tracked separately above.
- [ ] Obtain separate owner approval before any reactivation procedure.
- [ ] Confirm the status/owner/environment of each Vercel report Cron, cron-job.org job, and any deployed worker host before retirement.

## Local-only implementation (authorized)

- [x] Add and Testcontainer-verify advisory F0/F10 eligibility functions and indexed predicates; preserve `FOR UPDATE SKIP LOCKED`, existing transactions, audit, retry, and idempotency. The functions are not wired into Preview Cron commands.
- [x] Establish the local UTC-naive Nest/Prisma write contract and normalize raw SQL reference instants with `AT TIME ZONE 'UTC'` before comparing to bare indexed columns. Actual helper and Nest F0/F10 paths pass before/at/after, DST, backlog, SMS cutoff, and concurrent-claim tests across UTC, Africa/Lagos, Europe/Berlin, Pacific/Auckland, and America/New_York. Shared historical data, direct-SQL writers, and API/Cron session settings remain unverified; verify them via a separately authorized read-only process before helper wiring or deployment.
- [x] Make F10 skip the SMS lane before any claim/dead-letter when disabled or missing a valid cutoff; continue fraud/report processing independently and verify SMS/outbox state remains unchanged in local tests.
- [ ] Add request-ID/invocation-key dispatch evidence without storing credentials, bodies, headers, phone numbers, or message payloads; requires separately authorized operational design.
- [ ] Extract provider-only Nest modules as needed and add a scheduler-specific API entrypoint that reuses existing services without loading unrelated controllers/modules.
- [ ] Implement a durable, bounded, starvation-free Production report reconciliation cursor; design and test any incremental scope/date watermark before claiming incremental materialization.
- [x] Add additive partial-index migration locally and record the Prisma 6.19.3 partial-index limitation and blocking-DDL caveat; fresh Testcontainers migrate deploy passed. Shared application is blocked on backup/lock and representative plan review.
- [ ] Measure partial/composite index plans with `EXPLAIN (ANALYZE, BUFFERS)` on representative data before any shared deployment. A local synthetic planner probe with `enable_seqscan=off` selected the Approval expiry and three partial-index paths; this is only an index-usability check, not representative plan evidence.
- [ ] Complete the four-variant runtime/eligibility benchmark locally; the current 3-cold/60-warm two-context benchmark is exploratory only. Any Preview benchmark requires service restoration and separate approval.
- [ ] Review and retire duplicate schedules individually only after replacement success and separate owner approval; keep Production cutover in its own OpenSpec change.

## Verification gates

- [x] Focused unit and Testcontainers tests cover F0 expiry boundaries/no dispatch/missed-job recovery/overlapping sweeps and F10 due, retryable, exhausted, stale, SMS-only, terminal, and disabled-lane behavior; the F0/F10 Testcontainers file now runs 17/17 tests, including five-timezone DST, boundary, and concurrency coverage.
- [ ] Module/HTTP tests prove the scheduler-only bundle exposes only intended routes and preserves auth/environment checks, body limits, error handling, logging redaction, and Prisma reuse/shutdown.
- [ ] Report tests prove cursor fairness under failure, concurrency, tenant insertion/deletion, wraparound, and bounded processing.
- [ ] Compare representative query plans and DB activity; no Preview/Production index or query measurement is authorized here.
- [x] Local verification passed: full unit and Testcontainers integration suites, `npm run lint`, `npm run typecheck`, `npm run build`, `npm run verify:prod-entrypoints`, Prisma validate/generate, focused Prettier/OpenSpec, four local Semgrep structural assertions matched expected conditions (including SMS gating and helper security; no `PUBLIC` execute match), benchmark `node --check`, and `git diff --check`. Integration required test-only `TERMII_SENDER_ID=OEAlert`.
- [x] Run GitNexus `detect_changes()` against exactly the owner-approved 21 staged paths before commit. It reports 21 files, 122 symbols, 5 affected execution flows, MEDIUM risk; reviewed flows are worker bootstrap/publish recovery, cron SMS cutoff/disabled gating, batch sizing, and claims. No HIGH/CRITICAL result. Rerun if staged scope changes.
- Full OpenSpec validation ran: 79 changes passed; the untouched `customer-reports-navigation-polish` change is the sole failure. `npm run verify:fast` is non-green due formatting reports in generated `.next-ci-fix3`/`.next-ci-fix4` and unrelated dirty files; preserve them. Owner authorization is limited to this local commit; no push, merge, deployment, or remote operation is authorized.
- [ ] Obtain a separate Preview deployment/reactivation GO and separately approved Local → Preview → Production progression. Local F0/F10 implementation is authorized; Preview/Production operations remain **NO-GO**.

## Containment evidence and local implementation validation — 2026-11-27

- **PASS:** owner-reported scheduler deactivation and aggregate state preservation at 2026-11-27 19:45:33 UTC. The connector reported zero pending approvals/due credit lots, preserved 28 pending and 3 failed SMS events, unchanged ledger totals, no running Cron jobs, no queued Preview HTTP requests, and no active cursor leases.
- **PASS:** owner-supplied 2026-11-27 19:57:09 UTC observation reports two full quiet one-minute intervals, all seven definitions still inactive, no running jobs or queued requests, and 28 pending SMS events preserved. Historical per-request correlation remains **UNAVAILABLE**. No remote query was made by this session.
- Containment was performed manually by the owner through the dashboard; it was not atomic. The earlier connector attempt to lock `cron.job` failed due to insufficient privileges.
- Focused OpenSpec validation for `p0-fluid-cpu-containment-design` passed locally. Repository-wide validation still has the unrelated `customer-reports-navigation-polish` failure.
- Repository-wide `npm run openspec:validate` remains blocked by the unrelated pre-existing `customer-reports-navigation-polish` change. That change was not edited as part of this work.
