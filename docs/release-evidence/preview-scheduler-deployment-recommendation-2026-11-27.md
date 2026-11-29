# Preview scheduler deployment recommendation — 2026-11-27

## Recommendation: NO-GO

Do **not** apply the local eligibility migration to Preview, deploy a Preview API build for this P0 work, modify any Preview Cron definition, or reactivate any schedule. Keep all seven owner-deactivated schedules inactive. This is a release recommendation, not an authorization to inspect or change remote state.

## Evidence status

### Positive, with provenance

- **Owner-supplied containment evidence:** at 2026-11-27 19:57:09 UTC, the owner reports all seven definitions preserved and inactive, no running jobs or queued requests, and no starts/responses during two complete one-minute intervals. The cessation observation gate is **PASS**. The owner reports 28 pending SMS events remain preserved. The earlier manual dashboard action was not atomic; the owner's `LOCK TABLE cron.job` attempt failed for insufficient privileges. This session did not query or operate Supabase.
- **Local-only application evidence:** F10 skips SMS before claims when disabled and runs non-SMS fraud/report lanes independently. The original outbox integration suite passed 16/16 tests; the subsequently expanded UTC/DST/boundary/concurrency suite passed 17/17 in disposable PostgreSQL 16 Testcontainers. Local Prisma model writes were verified as UTC-naive across five session timezones; reference instants were normalized while indexed columns remain bare. This supersedes the initial local timezone concern only; it does not establish shared historical/direct-SQL semantics or API/Cron session settings. See the final assurance review for the complete local test evidence. `npm run prisma:validate`, `npm run typecheck`, and `npm run build` passed.
- **Local-only benchmark:** three cold starts and 60 warm F0/F10 calls per variant on Testcontainers suggest a smaller Nest dependency graph may reduce initialization time. The harness had no HTTP listener, realistic backlog, or Vercel runtime; it is exploratory only. Details: `docs/release-evidence/p0-scheduler-local-benchmark-2026-11-27.md`.

### Blocking gates

1. **No historical per-request correlation:** the Cron → pg_net → HTTP → `ScheduledJobRun` relationship remains unavailable. Aggregate Cron/HTTP counts are not per-job outcomes.
2. **No reactivation authority:** the quiet-window PASS is containment evidence, not permission to re-enable anything. All seven jobs remain inactive.
3. **No confirmed Vercel restoration/runtime state:** actual restoration and Preview API reachability have not been independently confirmed in this local-only phase.
4. **Scheduler ownership is not independently current:** Vercel Cron, cron-job.org, and deployed legacy-worker owners/targets must be verified before any future owner transition.
5. **Migration lock/backup gate is open:** pinned Prisma 6.19.3 cannot model the partial indexes. Prisma applies this migration transactionally, so the tested regular `CREATE INDEX` takes a table lock; `CREATE INDEX CONCURRENTLY` cannot run inside the migration transaction. A synthetic PG16 pre-migration dump/restore matched aggregates and a held `ROW EXCLUSIVE` lock blocked index DDL with SQLSTATE `55P03`; neither is representative Preview evidence. No representative Preview clone, data-volume estimate, plan/lock review, or approved backup/restore point exists for this migration.
6. **The dispatch gate is not wired:** the local PostgreSQL helper functions are not called by any Cron command. Deploying only the migration would not suppress no-work HTTP invocations. Any future Cron SQL change requires its own review, fail-closed behavior, and request-ID correlation.
7. **Preview acceptance remains incomplete:** the separate login/POS acceptance issue is unresolved. Workerless F1 evidence remains preserved; PR #54 is still open and unmerged, and this recommendation does not alter it.
8. **Local Supabase CLI remote authentication is unresolved:** no claim is made that remote authentication works, and no remote query or change was attempted.
9. **Shared timestamp semantics remain unresolved:** the relevant database columns are `timestamp without time zone`. A later local-only follow-up established UTC-naive writes for the audited Nest/Prisma model paths and corrected SQL reference casts; five-timezone DST/boundary tests now pass. That does not prove shared historical values, direct-SQL writers, or API/Cron session settings follow the same contract. Do not wire or deploy until those shared semantics are separately verified.

## Conditions to reconsider

A later Preview decision requires, at minimum: explicit owner authorization; a verified current read-only schedule/legacy-owner inventory; confirmed Vercel service/runtime restoration; request-ID-to-Nest run correlation; successful separate Preview login/POS acceptance; an approved backup/restore point; representative migration/query-plan and blocking-lock review; separately verified shared historical/direct-SQL timestamp semantics and API/Cron session settings, in addition to the locally tested UTC-naive Nest/Prisma contract; a reviewed Cron command that invokes the helpers and fails closed; proof of a single owner per flow; SMS-disabled/no-send verification; and a separately approved staged deployment/rollback plan.

Until those gates pass, preserve the current inactive schedule state and the reported pending SMS backlog. Do not replay SMS, change Production/subscription settings, merge PRs, or perform other operational changes.

## Local verification closeout

- Passed locally: `npm test -- --runInBand`, `npm run test:integration` (with test-only `TERMII_SENDER_ID=OEAlert`), `npm run lint`, `npm run typecheck`, `npm run build`, `npm run verify:prod-entrypoints`, focused Prettier, focused OpenSpec validation, and `git diff --check`. The local Semgrep scan used three repository-local assurance rules (no scheduler `SECURITY DEFINER`, no `PUBLIC` execute grant, and no unguarded SMS batch call); it reported zero violations. It was not a remote Semgrep registry/full ruleset scan.
- `openspec validate --changes` reported 79 valid changes and one unrelated failure: `customer-reports-navigation-polish`. The P0 change validates on its own.
- `npm run verify:fast` remains non-green because Prettier reports generated `apps/web/.next-ci-fix3` / `.next-ci-fix4` artifacts and unrelated dirty files; do not reformat or clean those files as part of this change.
- This recommendation's initial GitNexus summary was 11 files, 34 symbols, 4 affected flows, medium risk. The later timestamp review refreshed the index and the authorized local-commit preflight reviewed the exact 21 staged paths: 5 flows, MEDIUM, no HIGH/CRITICAL finding. The final assurance report records the staged findings; no remote operation is authorized.
