# Scheduler ownership inventory — 2026-11-27

**Historical status:** owner-supplied independent pre- and post-containment snapshots dated 2026-11-27; they were not current-state evidence after that date. A direct Preview revalidation and containment was performed on 2026-12-28; see the addendum below. This inventory does not authorize reactivation, Production, deployment, account-plan, or unrelated database changes.

## Incident evidence and attribution boundary

Vercel reported that the `micahjatau` Hobby team was paused after Fluid Active CPU reached 180% of its 4-hour allowance (about 7h 12m), with automatic restoration stated for **2026-12-27**. This is provider-reported incident evidence; it was not independently re-queried in this documentation session.

A pre-containment independent read-only Supabase observation reported seven active Preview `pg_cron` jobs and, over one hour, 134 successful `pg_cron` executions, 108 HTTP 402 responses in `pg_net` response records, and 26 HTTP 201 responses. These are aggregate counts. They do **not** establish that each execution submitted exactly one HTTP request or identify which job produced which response. Do not label the 108 and 26 responses as per-job outcomes without a request-ID correlation.

The preceding P0 sample measured Preview `/api/v1/internal/scheduled-jobs` traffic and found recurring CPU, including cold-start overhead. It is a current measured contributor, not a proven explanation for the historical spike or the pause. A Vercel 201/HTTP response is transport evidence; `ScheduledJobRun` plus expected domain-state evidence is required to establish business-processing success. A completed invocation may have zero work counters.

## Supabase Preview schedules

**Evidence provenance:** this exact inventory is transcribed from the owner-provided result of an independent, read-only Supabase connector inspection dated **2026-11-27**. The inspected project reference is `nmuedccamqacgszvosvm`. The exact inspection time and query output were not supplied. This session did not query Supabase through the local CLI or connector; local CLI authentication remains unavailable and is **not** claimed to be resolved. Treat the table as a verified snapshot from the stated inspection date, not a guarantee that metadata has not changed since then. Recheck it immediately before any separately approved operation.

The connector inspection reported all seven rows active, all targeting `POST https://shopcity-api-git-release-preview-workerless-2-1d69a7-micahjatau.vercel.app/api/v1/internal/scheduled-jobs`. Flow mapping is confirmed by the job names and the prior Preview closeout. No raw `cron.job.command`, headers, bodies, or Vault values are reproduced here.

| Flow | Job ID | Exact `jobname`                           | UTC schedule  | Active in pre-containment snapshot | Target                        | Command MD5 fingerprint            |
| ---- | -----: | ----------------------------------------- | ------------- | ---------------------------------- | ----------------------------- | ---------------------------------- |
| F0   |    `1` | `shopcity-preview-approval-expiry`        | `* * * * *`   | `true`                             | Shared Preview endpoint above | `aa46b31ecf18a4ce4c6bb4eddc9e7d5a` |
| F1   |    `2` | `shopcity-preview-credit-expiry`          | `0 23 * * *`  | `true`                             | Shared Preview endpoint above | `e7a53cd568312f9c0fb5e40fea7e575a` |
| F2   |    `3` | `shopcity-preview-expiry-reminders`       | `0 7 * * *`   | `true`                             | Shared Preview endpoint above | `3056a1a760a16a0e1957841a3f0a56db` |
| F7   |    `4` | `shopcity-preview-report-materialization` | `*/5 * * * *` | `true`                             | Shared Preview endpoint above | `c8cde50e2f4abaad888620d698557d8b` |
| F8   |    `5` | `shopcity-preview-operations-snapshot`    | `0 * * * *`   | `true`                             | Shared Preview endpoint above | `848d3bc1d3c648ec068594df6e8654ef` |
| F9   |    `6` | `shopcity-preview-history-retention`      | `17 * * * *`  | `true`                             | Shared Preview endpoint above | `648501f11ed5ec69e887955549925544` |
| F10  |    `7` | `shopcity-preview-outbox-dispatch`        | `* * * * *`   | `true`                             | Shared Preview endpoint above | `b71a47d7fb25041f3cc113705cbda91e` |

The MD5 values are the fingerprints supplied by the connector inspection; they are comparison metadata only, not authentication or proof that a command is secret-free. Do not attempt to reconstruct or publish stored commands from them. The inspection and prior closeout agree that **F6 is absent**, F3/F4/F5 have no separate Cron jobs, and F10 owns the composite `sms.send`, `fraud.evaluate`, and `report.refresh` processing.

## Owner-executed Preview containment — 2026-11-27 19:45:33 UTC

**Evidence source:** owner-provided report of independent Supabase connector verification for project `nmuedccamqacgszvosvm` at **2026-11-27 19:45:33 UTC**. This session did not query the connector or local Supabase CLI.

**Status: PASS** for scheduler deactivation and reported aggregate state preservation. All seven IDs `1`–`7` were inactive at verification. Names, schedules, and command fingerprints matched the pre-containment inventory. There were no running Cron jobs, queued Preview HTTP requests, or active cursor leases. The last Cron start was **2026-11-27 19:44:00 UTC**.

The connector reported zero pending approvals and zero due credit lots; 28 pending SMS events and 3 failed SMS events were preserved. It reported unchanged confirmed-ledger aggregates: 704 credits totaling **41,656,947 kobo** and 578 debits totaling **35,315,517 kobo**. These are owner-provided aggregate results, not a query executed in this session.

**Execution method:** the owner's earlier connector attempt to `LOCK TABLE cron.job` failed with insufficient privileges. The owner then deactivated the jobs manually through the Supabase dashboard. This was **not an atomic transaction**. Do not describe it as an atomic database operation.

### Latest owner-supplied independent observation — 2026-11-27 19:57:09 UTC

The owner reports a second independent read-only connector snapshot for the same Preview project. It found all seven definitions preserved and inactive, zero running Cron jobs, zero queued Preview HTTP requests, and no Cron starts or HTTP responses in the preceding two full one-minute intervals. The last Cron start and last HTTP response were both reported at **19:44:00 UTC**. The snapshot again reported the **28 pending SMS events preserved**. This session did not query Supabase or change operational state.

**Status:** the two-interval transport-cessation observation gate is now **PASS**; keep all seven schedules inactive. Historical per-request Cron-to-pg_net-to-HTTP-to-`ScheduledJobRun` correlation remains **UNAVAILABLE**, so individual historical transport or business outcomes are not established. The latest snapshot does not refresh the prior approval, failed-SMS, or ledger aggregates; those remain attributable only to the earlier 19:45:33 UTC report. This is not standing authorization to reactivate any job.

This is now an exact-ID snapshot, but not a standing execution authorization. Before any pause/reactivation, verify the project reference, all seven IDs/names/schedules/active states, and the safe route/host against the immediately current database metadata; stop on any mismatch or additional active scheduled-jobs owner.

### Safe read-only inventory capture

After access is re-authorized, capture `cron.job` metadata without selecting or exporting the raw `command` column. The following shape emits the known route and, when a literal URL exists, only its authority with any URL user-info masked. If the URL is assembled from Vault or another setting, the origin will be marked indirect and must be confirmed through a separate approved metadata source.

```sql
BEGIN READ ONLY;
SELECT
  jobid,
  jobname,
  schedule,
  active,
  md5(command) AS command_fingerprint_md5,
  database,
  username,
  CASE
    WHEN command LIKE '%/api/v1/internal/scheduled-jobs%' THEN
      COALESCE(
        regexp_replace(
          substring(command FROM '(https?://[^/?#[:space:]''"()]+)'),
          '^(https?://)[^@/]+@',
          '\1[REDACTED]@'
        ),
        '[origin stored indirectly]'
      ) || '/api/v1/internal/scheduled-jobs'
    WHEN command LIKE '%/api/v1/cron/report-materialization%' THEN
      COALESCE(
        regexp_replace(
          substring(command FROM '(https?://[^/?#[:space:]''"()]+)'),
          '^(https?://)[^@/]+@',
          '\1[REDACTED]@'
        ),
        '[origin stored indirectly]'
      ) || '/api/v1/cron/report-materialization'
    ELSE '[route not classified; do not inspect raw command in output]'
  END AS safe_target
FROM cron.job
ORDER BY jobid;
ROLLBACK;
```

This query intentionally does not reveal bearer headers, request bodies, Vault values, or arbitrary SQL. Do not run `SELECT command`, `pg_dump` the Cron table, or paste raw command output into chat/tickets. If the deployed command format differs, stop and have the owner provide a redacted route/flow mapping. Record the timestamp, project/environment identity, and read-only role separately.

## `pg_cron` / `pg_net` correlation required

For each observation window, preserve these layers independently:

1. `cron.job_run_details`: `jobid`, `runid`, start/end time, Cron status, and safe return message; never the stored command.
2. `net._http_response`: request/response ID, creation time, HTTP status, timeout/error fields only; do not export body or headers.
3. A durable mapping from `pg_net` request ID to Cron `jobid`/runid-equivalent, flow, and invocation key.
4. Nest `ScheduledJobRun` for flow/environment/idempotency key/status/result counters, followed by domain evidence appropriate to that flow.

First determine whether the existing Cron SQL's recorded `return_message` provides the `net.http_post` request ID. If it does not, timestamps alone are ambiguous in a 134-run window. Add a **non-secret dispatch receipt** mapping in a separately reviewed design before using per-job HTTP outcomes. The mapping must not store Authorization headers, Vault values, request bodies, or phone/message data. Do not claim that `pg_cron` success means HTTP success, that HTTP 201 means the scheduled job completed, or that a completed run processed business work.

## Vercel and external report-materialization schedules

At the 2026-11-27 source snapshot, root `vercel.json` declared `/api/v1/cron/report-materialization` at `0 0 * * *`. Release B removes that declaration and returns `410 Gone` from the legacy report route in the local source baseline. A prior read-only P0 inventory reported active Production-targeting Cron registrations for four Vercel projects; no current Vercel read was made for Release B, and no deployment/settings change occurred. Those rows are historical snapshots, not a current live inventory. A future authorized deployment may change Vercel's registered Cron behavior; verify current owner, target, and replacement first.

| Project                | Prior observed state                                         | Route/schedule                                     | Prior runtime-log note                              | Retirement disposition                                             |
| ---------------------- | ------------------------------------------------------------ | -------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------ |
| `shopcity-api`         | Active Production deployment Cron                            | `/api/v1/cron/report-materialization`, `0 0 * * *` | Production requests observed                        | Keep until ownership/replacement is verified; no change authorized |
| `web`                  | Active Production deployment Cron                            | Same                                               | One HTTP 500 in the available sample; cause unknown | Keep until environment and owner are confirmed                     |
| `shopcity-staging-fix` | Active Production deployment Cron                            | Same                                               | One HTTP 500 in the available sample; cause unknown | Keep until environment and owner are confirmed                     |
| `shopcity-bb1951f`     | Active Production deployment Cron                            | Same                                               | No matching request in the available sample         | Keep until environment and owner are confirmed                     |
| `shopcity-lp`          | No active Cron reported; an undeployed declaration was noted | `apps/web/vercel.json` has no Cron                 | Not evidence of a live schedule                     | Recheck project/root configuration; do not alter                   |

The historical `openspec/changes/vercel-report-materialization-cron/` proposal/design records a cron-job.org five-minute report schedule and is superseded by Release B for source configuration. Current cron-job.org account configuration, owner, target URL, timezone, status, and worker-host status remain unverified. `src/worker.ts` remains a legacy worker entrypoint, but no deployed host/process was established. These are inventory gaps, not authorization to change remote schedules or workers.

### Retirement sequence (design only)

- For each project/provider, establish account owner, environment/target, exact cadence, last successful business refresh, and an auditable active/inactive state.
- Establish which replacement schedule has already completed representative work in that same environment. Supabase is the intended sole scheduler, but its existence alone is not proof of replacement health.
- Disable one known duplicate owner at a time only after separate approval; retain its configuration and rollback path until the replacement's persisted cursor/freshness evidence is sound.
- Reconcile Cron run ID → pg_net request ID → API run ID → report watermark. Do not use the HTTP 500/no-log observations to infer root cause.
- Never remove a schedule, Vercel project, secret, deployment, or worker host from this inventory based solely on its name.

## Source references

- `src/modules/scheduled-jobs/scheduled-jobs.controller.ts`
- `src/modules/scheduled-jobs/scheduled-jobs.service.ts`
- `src/modules/outbox-processing/outbox-processing.service.ts`
- `src/modules/reports/report-materialization-cron.controller.ts`
- `src/jobs/report-materialization.worker.ts`
- `prisma/schema.prisma`
- `vercel.json`, `apps/web/vercel.json`
- `openspec/changes/supabase-cron-workerless-processing/`
- `openspec/changes/vercel-report-materialization-cron/`

## 2026-12-28 direct Preview revalidation and containment

The owner requested investigation and confirmation of Preview scheduler containment while keeping live messaging disabled. A direct repeatable read-only database check used the configured Preview connection and verified project `nmuedccamqacgszvosvm`, PostgreSQL 17.6. At approximately 09:39 UTC, all seven jobs (IDs 1–7) were active. Names and schedules matched the historical inventory, but every current command fingerprint differed from the 2026-11-27 snapshot. Each safe-target projection identified `/api/v1/internal/scheduled-jobs`; Vercel `inspect` resolved the target alias to project `shopcity-api`, target Preview, READY deployment created 2026-12-05. The older 2026-11-27 host/fingerprint snapshot was therefore stale. Raw Cron commands, headers, bodies, and secret values were not selected or emitted. The candidate root `vercel.json` contains no Vercel Cron declaration.

The active Cron run history continued through 09:39 UTC, including F0/job 1 and F10/job 7 every-minute records. `ScheduledJobRun` showed latest F8 at 2026-12-28 09:00:04.807 UTC and latest F10 at 2026-12-05 14:34:00.981 UTC. The six retained `pg_net` response records in the observation range were HTTP 201 and spanned 04:00–09:00 UTC on 2026-12-28; `net._http_response` did not retain the endpoint URL, and there is no established request-ID map from these records to Cron jobs or app runs. Do not equate Cron SQL success or HTTP 201 with business success.

Because all seven route-owning schedules were active despite the no-scheduler requirement, the owner request was treated as authorization for a reversible Preview-only pause. In one transaction, `cron.alter_job(job_id := <id>, active := false)` was called once for each exact verified ID 1 through 7. The rows, definitions, and run history were preserved; no `cron.unschedule`, history deletion, queue edit, SMS retry, or message replay occurred. An auxiliary trailing verification query in the shell wrapper had a SQL typo after `COMMIT`; the transaction had already committed. A separate read-only verification at 09:46:29 UTC confirmed all seven rows still present and inactive, 0 active jobs, 0 unfinished Cron runs, and 0 queued requests targeting the route. The latest Cron start remained 09:39:00.119 UTC; the latest retained global `pg_net` response remained 09:00:00.127 UTC. More than two one-minute intervals passed without another Cron start or retained HTTP response. Current containment and two-interval quiet observation: **PASS**; historical per-request correlation: **UNAVAILABLE**.

Read-only Preview messaging aggregates show no SMS attempt/provider-ID/sent/delivery markers since 2026-11-27. Three `SmsMessage` rows created after that cutoff have no attempt markers. The database contains 1,232 delivered SMS records from earlier dates, with the latest recorded attempt on 2026-09-21; therefore no claim is made that no outbound messages ever existed. `WhatsAppMessage` and `WhatsAppSubmissionAttempt` were empty; no notification submission-state events occurred after the cutoff. Thirty-one `sms.send` outbox events remain PENDING, latest created 2026-12-05. Preserve these rows; do not retry. This supports no recorded Preview SMS/WhatsApp provider submission after 2026-11-27, not an external provider-side audit. No provider dashboard or delivery history was queried; the remote effective SMS provider-mode value remains unverified.

Keep all seven jobs inactive. The older Preview deployment's effective DB target remains unverified, the authenticated preference UI is still blocked by the protected-browser session, and the schema drift/recovery gates remain open. No reactivation or live messaging is authorized.
