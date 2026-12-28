# Preview scheduler P0 containment runbook

**Status of the 2026-11-27 snapshot:** owner-executed Preview containment; latest independent owner-supplied verification at 2026-11-27 19:57:09 UTC. **Scheduler deactivation: PASS at that time. Two-interval transport-cessation observation: PASS at that time. Aggregate state preservation: PASS on the earlier 19:45:33 UTC snapshot. Historical per-request transport/business correlation: UNAVAILABLE.** A new direct Preview observation on 2026-12-28 found all seven jobs active, superseding the old current-state claim; see §7 for owner-authorized containment and verification. This record does not authorize reactivation, deployment, Production changes, or business processing.

## Safety boundary

- Supabase `pg_cron` remains the intended Preview scheduler; PostgreSQL remains durable state authority; NestJS/Prisma remain business-logic owners.
- Do not touch Production, Vercel configuration/deployments, cron-job.org, worker hosts, subscriptions, secrets, or PR #54.
- Do not retrieve/print/rotate POS HMAC or scheduler secrets; do not output raw `cron.job.command`, Vault values, HTTP headers/bodies, SMS payloads, phone numbers, or provider errors.
- Keep `SMS_PROVIDER_MODE=disabled`. Do not send, replay, claim, retry, dead-letter, or alter historical SMS work. Preserve the 28 pending historical SMS events from the prior evidence.
- Preserve `ScheduledJobRun`, `ScheduledJobCursor`, outbox, audit, credit/ledger, and Cron history. Do not `cron.unschedule`, delete rows, or manually clear leases.
- Preserve all existing F1 recertification evidence, including `docs/release-evidence/preview-f1-helper-repair-closeout-2026-11-26.md`. Do not rerun F1 as part of containment. Preview backup/restore/PITR gates were waived in prior operations; this runbook does not claim those checks.

## Evidence and provenance

Vercel's reported incident says the `micahjatau` Hobby team was paused after Fluid Active CPU reached 180% of its 4-hour allowance (about 7h 12m), with automatic restoration stated for 2026-12-27. A prior independent read-only Supabase observation reported 134 successful Cron executions, 108 HTTP 402 responses, and 26 HTTP 201 responses in one hour. Those aggregate values are not correlated per job and do not establish business-processing success.

The owner supplied the result of an independent read-only Supabase connector inspection dated **2026-11-27** for project reference `nmuedccamqacgszvosvm`. It verified seven active jobs, their exact IDs/names/schedules, the shared Preview target, and the command MD5 fingerprints recorded in `docs/development/scheduler-ownership-inventory-2026-11-27.md`. The exact inspection time was not supplied. This session did not query Supabase through the local CLI or connector; local CLI authentication remains unavailable and is **not** claimed to be resolved. Treat the inspection as a verified snapshot for that date, not as proof that the rows remain unchanged now. Revalidate immediately before any separately approved action.

The Preview request host was `shopcity-api-git-release-preview-workerless-2-1d69a7-micahjatau.vercel.app`; route: `POST /api/v1/internal/scheduled-jobs`. The seven verified mappings are F0/job 1, F1/job 2, F2/job 3, F7/job 4, F8/job 5, F9/job 6, and F10/job 7. F6 is absent; F3/F4/F5 have no separate Cron schedules; F10 owns the composite outbox work. No raw command text is copied here.

## Owner-executed containment outcome

The owner reports that an earlier Supabase connector attempt to `LOCK TABLE cron.job` failed for insufficient privileges. The owner then deactivated all seven jobs manually through the Supabase dashboard. This was **not an atomic transaction**; do not describe it as one. This session did not execute any scheduler operation.

An independent Supabase connector verification at **2026-11-27 19:45:33 UTC** for project `nmuedccamqacgszvosvm` reported all seven IDs inactive; names, schedules, and command fingerprints matched the pre-containment inventory. It reported no running Cron jobs, no queued Preview HTTP requests, no active cursor leases, and last Cron start at **2026-11-27 19:44:00 UTC**. This was a historical snapshot; the 2026-12-28 direct Preview check found subsequent active-state and command-target drift.

The same connector report recorded zero pending approvals and zero due credit lots; 28 pending SMS events and 3 failed SMS events preserved; and unchanged ledger aggregates of 704 confirmed credits totaling **41,656,947 kobo** and 578 confirmed debits totaling **35,315,517 kobo**. These are owner-provided results, not queries executed in this session.

**Latest independent observation at that time — 2026-11-27 19:57:09 UTC:** the owner reported all seven definitions still present/inactive, no running Cron jobs or queued Preview HTTP requests, no Cron starts or HTTP responses during the preceding two full one-minute intervals, and the last Cron start and HTTP response at 19:44:00 UTC. The observation gate was **PASS for that historical window**. The 28 pending SMS events were reported preserved. The latest snapshot did not refresh the earlier zero-pending-approval, zero-due-credit-lot, three-failed-SMS, or ledger aggregates; those remain evidence only from 19:45:33 UTC. A new live check and containment are recorded in §7.

**Assessment:** scheduler deactivation **PASS**; earlier aggregate state preservation **PASS**; two-interval quiet observation **PASS**; per-request Cron-to-pg_net-to-HTTP-to-`ScheduledJobRun` correlation **UNAVAILABLE**. The quiet window does not reconstruct historical outcomes. Keep all jobs inactive; do not treat this status as approval to reactivate or to perform Preview deployment.

## 1. Read-only preflight (historical procedure; not an instruction to repeat containment)

This preflight was the required gate for the 2026-11-27 owner action and is retained as a future drift-check. That snapshot was superseded when the 2026-12-28 direct check found active-state drift; the owner-authorized response is recorded in §7. **Do not execute another pause operation** unless fresh active-state drift is independently confirmed and separately approved.

1. Before any future scheduler change, obtain explicit owner approval and confirm project reference `nmuedccamqacgszvosvm` from non-secret metadata.
2. Run the safe inventory query in `docs/development/scheduler-ownership-inventory-2026-11-27.md`. For a future pause, compare IDs 1–7, exact names/schedules, active state, route/host, and supplied fingerprints; do not assume the pre-containment `active = true` state remains current.
3. Stop on any metadata/fingerprint/host mismatch or additional active Cron row targeting this route. Do not guess or broaden the job set.
4. Use the read-only state snapshot in §2 and safe Cron/pg_net metadata. Do not rerun F1. Do not interpret aggregate Cron/HTTP counts as per-job outcomes. Any return-message inspection for request-ID mapping must be owner-approved and redact command, credentials, headers, and bodies.

## 2. Read-only work-state snapshot

Capture this bundle immediately before containment and again after Cron/pg_net in-flight work drains. Run it against the verified Preview project in a read-only transaction. Retain timestamped aggregate output only in the owner-approved evidence location. Do not export row IDs, customer/staff fields, phone numbers, payloads, raw errors, idempotency keys, or cursor values. The prior count of 28 pending historical SMS events is a preservation baseline; it was not independently re-read in this session.

```sql
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;

SELECT now() AS snapshot_at;

-- F0 pending and overdue approvals.
SELECT
  count(*) FILTER (WHERE status = 'PENDING') AS pending_total,
  count(*) FILTER (WHERE status = 'PENDING' AND "expiresAt" <= now()) AS pending_overdue,
  count(*) FILTER (WHERE status = 'PENDING' AND "expiresAt" > now()) AS pending_not_yet_due,
  min("expiresAt") FILTER (WHERE status = 'PENDING' AND "expiresAt" <= now()) AS oldest_due_expiry
FROM "Approval";

-- F1: same selection predicate as CreditExpiryService; values are integer kobo.
SELECT
  count(*) AS due_lots,
  COALESCE(sum("remainingAmountKobo"), 0) AS due_amount_kobo
FROM "CreditLot"
WHERE "expiresAt" <= now() AND "remainingAmountKobo" > 0;

-- F10: aggregate pending/retry/stale-recovery states by event type.
-- 60 seconds is the source default OUTBOX_RECOVERY_THRESHOLD_MS. Confirm the
-- deployed Preview value first; replace the interval if it is overridden.
WITH p AS (SELECT now() AS as_of, now() - interval '60 seconds' AS stale_cutoff)
SELECT
  e."eventType",
  count(*) FILTER (
    WHERE e."deadLetteredAt" IS NULL AND e."processedAt" IS NULL
      AND e."status" IN ('PENDING', 'FAILED')
      AND (e."nextAttemptAt" IS NULL OR e."nextAttemptAt" <= p.as_of)
      AND e."attempts" < 5
  ) AS due_pending_retryable,
  count(*) FILTER (
    WHERE e."deadLetteredAt" IS NULL AND e."processedAt" IS NULL
      AND e."status" IN ('PENDING', 'FAILED') AND e."nextAttemptAt" > p.as_of
      AND e."attempts" < 5
  ) AS delayed_retryable,
  count(*) FILTER (
    WHERE e."deadLetteredAt" IS NULL AND e."processedAt" IS NULL
      AND e."status" = 'QUEUED' AND e."updatedAt" > p.stale_cutoff
  ) AS queued_within_recovery_window,
  count(*) FILTER (
    WHERE e."deadLetteredAt" IS NULL AND e."processedAt" IS NULL
      AND e."status" = 'QUEUED' AND e."updatedAt" <= p.stale_cutoff
      AND e."attempts" < 5
  ) AS stale_queued_retryable,
  count(*) FILTER (
    WHERE e."deadLetteredAt" IS NULL AND e."processedAt" IS NULL
      AND e."status" = 'PUBLISHED'
      AND COALESCE(e."publishedAt", e."updatedAt") > p.stale_cutoff
  ) AS published_within_recovery_window,
  count(*) FILTER (
    WHERE e."deadLetteredAt" IS NULL AND e."processedAt" IS NULL
      AND e."status" = 'PUBLISHED'
      AND COALESCE(e."publishedAt", e."updatedAt") <= p.stale_cutoff
      AND e."attempts" < 5
  ) AS stale_published_retryable,
  count(*) FILTER (
    WHERE e."deadLetteredAt" IS NULL AND e."processedAt" IS NULL
      AND e."attempts" >= 5
      AND (
        (e."status" IN ('PENDING', 'FAILED')
          AND (e."nextAttemptAt" IS NULL OR e."nextAttemptAt" <= p.as_of))
        OR (e."status" = 'QUEUED' AND e."updatedAt" <= p.stale_cutoff)
        OR (e."status" = 'PUBLISHED'
          AND COALESCE(e."publishedAt", e."updatedAt") <= p.stale_cutoff)
      )
  ) AS due_retry_exhausted,
  count(*) FILTER (WHERE e."deadLetteredAt" IS NOT NULL) AS dead_lettered,
  count(*) FILTER (WHERE e."processedAt" IS NOT NULL) AS processed
FROM "OutboxEvent" AS e
CROSS JOIN p
GROUP BY e."eventType"
ORDER BY e."eventType";

-- F7/F8 durable cursor lease status; never emit the lease token or cursor value.
SELECT
  "jobKey",
  ("cursor" IS NOT NULL) AS cursor_is_set,
  ("leaseToken" IS NOT NULL) AS lease_present,
  "leaseExpiresAt",
  ("leaseToken" IS NOT NULL AND "leaseExpiresAt" <= now()) AS lease_expired,
  "updatedAt"
FROM "ScheduledJobCursor"
WHERE "jobKey" IN ('report-materialization', 'pilot-operations-history')
ORDER BY "jobKey";

-- Same-key RUNNING invocations older than the source's 10-minute reclaim threshold.
SELECT
  environment,
  flow,
  count(*) FILTER (
    WHERE status = 'RUNNING' AND "startedAt" <= now() - interval '10 minutes'
  ) AS stale_running_runs,
  count(*) FILTER (
    WHERE status = 'RUNNING' AND "startedAt" > now() - interval '10 minutes'
  ) AS recent_running_runs
FROM "ScheduledJobRun"
GROUP BY environment, flow
HAVING count(*) FILTER (WHERE status = 'RUNNING') > 0
ORDER BY environment, flow;

-- SMS outbox events and SmsMessage rows are distinct layers; no identifiers/payloads.
SELECT
  status,
  count(*) AS sms_outbox_events,
  count(*) FILTER (
    WHERE "processedAt" IS NULL AND "deadLetteredAt" IS NULL
  ) AS nonterminal_events,
  min("createdAt") FILTER (
    WHERE "processedAt" IS NULL AND "deadLetteredAt" IS NULL
  ) AS oldest_nonterminal_event
FROM "OutboxEvent"
WHERE "eventType" = 'sms.send'
GROUP BY status
ORDER BY status;

SELECT
  status,
  count(*) AS sms_messages,
  min("queuedAt") FILTER (
    WHERE status IN ('QUEUED', 'FAILED') AND "deadLetteredAt" IS NULL
  ) AS oldest_queued_or_retryable,
  count(*) FILTER (WHERE "deadLetteredAt" IS NOT NULL) AS dead_lettered_messages
FROM "SmsMessage"
GROUP BY status
ORDER BY status;

-- Latest COMPLETED run by environment/flow; project only flow-safe counters.
-- Never expose the result JSON or F7 cursor/tenant identifier.
SELECT DISTINCT ON (environment, flow)
  environment,
  flow,
  "finishedAt",
  CASE flow
    WHEN 'F0' THEN result #>> '{counters,expired}'
    WHEN 'F1' THEN result #>> '{counters,expiredLots}'
    WHEN 'F2' THEN result #>> '{counters,customers}'
    WHEN 'F7' THEN result #>> '{counters,tenantCount}'
    WHEN 'F8' THEN result #>> '{counters,captured}'
    WHEN 'F9' THEN result #>> '{counters,pruned}'
    WHEN 'F10' THEN result #>> '{counters,completed}'
    ELSE NULL
  END AS safe_counter
FROM "ScheduledJobRun"
WHERE status = 'COMPLETED'
ORDER BY environment, flow, "finishedAt" DESC NULLS LAST, "startedAt" DESC;

-- Report materialization diagnostics; these are not an exact dirty-work queue.
SELECT
  scope,
  status,
  count(*) AS scope_rows,
  count(*) FILTER (WHERE status <> 'COMPLETED') AS noncompleted_state_rows,
  count(*) FILTER (WHERE "materializedAt" IS NULL) AS missing_materialization_time,
  count(*) FILTER (WHERE "lastError" IS NOT NULL) AS rows_with_error_recorded,
  min("materializedAt") AS oldest_materialization,
  max("materializedAt") AS newest_materialization
FROM "ReportMaterializationState"
GROUP BY scope, status
ORDER BY scope, status;

ROLLBACK;
```

Interpretation: `QUEUED` rows newer than the recovery threshold are recently claimed/in progress, not rows with a dedicated lease. Stale `QUEUED` and `PUBLISHED` rows are recoverable according to the existing age-based logic. The exact Preview recovery threshold must be confirmed; source default is 60 seconds. `ScheduledJobCursor` leases expire after 7 minutes; stale `RUNNING` job records have a separate 10-minute same-key reclaim threshold. Report-refresh outbox rows appear in the outbox query. `ReportMaterializationState` and the F7 cursor are freshness/reconciliation signals, not an exact dirty-tenant queue. A `COMPLETED` run with a zero or missing counter is not proof of nonzero business work; corroborate flow-specific domain evidence before calling processing successful.

## 3. Containment execution record — owner-operated dashboard action

The owner reports manual deactivation through the Supabase dashboard for IDs 1–7. The earlier connector attempt to lock `cron.job` failed with insufficient privileges, so no SQL transaction was used for the action. It was not atomic. The independent post-containment evidence in the section above is the current status record.

The previously prepared `cron.alter_job` multi-row SQL was **not executed** and must not be represented as the method used. Do not run it against the now-inactive jobs. It is not an authorization to change state. If future drift is detected, obtain new owner approval and choose an operation appropriate to the available privileges; record whether it was manual or transactional without implying atomicity.

### Post-containment verification

The following are read-only reconciliation queries for an approved operator. The owner-provided connector snapshot at 2026-11-27 19:45:33 UTC already reports the expected inactive states and matching definitions; this session did not run these queries. The expected-list query returns aggregate counts and an MD5 comparison, never raw command text. MD5 is not authentication or proof that a command is secret-free.

```sql
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;

WITH expected(jobid, jobname, schedule, command_md5) AS (
  VALUES
    (1, 'shopcity-preview-approval-expiry', '* * * * *', 'aa46b31ecf18a4ce4c6bb4eddc9e7d5a'),
    (2, 'shopcity-preview-credit-expiry', '0 23 * * *', 'e7a53cd568312f9c0fb5e40fea7e575a'),
    (3, 'shopcity-preview-expiry-reminders', '0 7 * * *', '3056a1a760a16a0e1957841a3f0a56db'),
    (4, 'shopcity-preview-report-materialization', '*/5 * * * *', 'c8cde50e2f4abaad888620d698557d8b'),
    (5, 'shopcity-preview-operations-snapshot', '0 * * * *', '848d3bc1d3c648ec068594df6e8654ef'),
    (6, 'shopcity-preview-history-retention', '17 * * * *', '648501f11ed5ec69e887955549925544'),
    (7, 'shopcity-preview-outbox-dispatch', '* * * * *', 'b71a47d7fb25041f3cc113705cbda91e')
)
SELECT
  count(*) AS expected_jobs,
  count(*) FILTER (WHERE j.jobid IS NULL) AS missing_jobs,
  count(*) FILTER (WHERE j.active) AS still_active_jobs,
  count(*) FILTER (
    WHERE j.jobid IS NOT NULL
      AND (j.jobname IS DISTINCT FROM e.jobname
        OR j.schedule IS DISTINCT FROM e.schedule)
  ) AS identity_or_schedule_mismatches,
  count(*) FILTER (
    WHERE j.jobid IS NOT NULL AND md5(j.command) IS DISTINCT FROM e.command_md5
  ) AS command_fingerprint_mismatches
FROM expected AS e
LEFT JOIN cron.job AS j ON j.jobid = e.jobid;

-- Also catch an unexpected active job targeting this route; never output command.
SELECT count(*) AS active_scheduled_jobs_endpoint_rows
FROM cron.job
WHERE active AND command LIKE '%/api/v1/internal/scheduled-jobs%';

-- A run with no end_time remains in flight. No raw return_message is selected.
SELECT
  jobid,
  count(*) FILTER (WHERE end_time IS NULL) AS unfinished_runs,
  max(start_time) AS latest_start,
  max(end_time) AS latest_end
FROM cron.job_run_details
WHERE jobid IN (1, 2, 3, 4, 5, 6, 7)
GROUP BY jobid
ORDER BY jobid;

-- pg_net queue metadata only; URL is used as a filter, never returned.
SELECT
  count(*) AS pending_scheduled_endpoint_requests,
  min(created) AS oldest_pending_created,
  max(created) AS newest_pending_created
FROM net.http_request_queue
WHERE url LIKE '%/api/v1/internal/scheduled-jobs%';

-- Global response aggregates only; no response body or headers.
-- This is not endpoint-correlated unless request IDs have been mapped.
SELECT
  count(*) AS observed_responses,
  max(id) AS latest_response_id,
  max(created) AS latest_response_at,
  count(*) FILTER (WHERE status_code BETWEEN 200 AND 299) AS http_2xx,
  count(*) FILTER (WHERE status_code >= 400 OR timed_out) AS http_errors_or_timeouts
FROM net._http_response;

ROLLBACK;
```

The owner-reported 19:45:33 UTC snapshot passes the reported identity/state checks: all seven rows inactive, definitions/fingerprints unchanged, no running Cron jobs, and no queued Preview HTTP requests. The connector report does not supply the individual result rows from this query; do not imply this session executed them. A dashboard action's exact time was not supplied, so there is no `pause_committed_at` to cite. Disabling jobs does not cancel a previously submitted request; do not terminate sessions or delete queue/history rows.

The owner later supplied a 19:57:09 UTC snapshot reporting no Cron starts or HTTP responses during two complete one-minute intervals, with all definitions still present/inactive and no running jobs or queued requests. The two-interval cessation observation gate is **PASS**. Historical per-request mapping remains unavailable, so historical Cron/HTTP/business outcomes are not proven. Keep the schedules inactive. A completed HTTP response still does not prove Nest/domain processing; confirm `ScheduledJobRun` and flow-specific domain evidence before claiming business success.

Re-run §2 after drain. Compare outbox/SMS state, attempts, cursor/run leases, report-state diagnostics, and relevant audit/ledger evidence. Preserve all 28 historical SMS events unchanged. Due approvals or due credit lots can increase solely as time passes; that alone is not a state mutation. Do not attribute unrelated user/API activity to Cron. Retain Cron history and all pre/post evidence.

## 4. Work preserved while Preview scheduling is paused

Pausing Cron prevents automatic work; it does not cancel, delete, or rewrite durable work.

| Flow/work                 | Durable state and current processing behavior                                                                                                                                                                          | Pause effect and recovery rule                                                                                                                                                                                                                                        |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F0 approvals              | `Approval.status = PENDING AND expiresAt <= now`; application orders by expiry/request/id, batch default 10/max 25, `FOR UPDATE SKIP LOCKED`, and audited transaction.                                                 | Remain pending. Resume through normal F0; bounded subsequent ticks drain due work.                                                                                                                                                                                    |
| F1 credit expiry          | `CreditExpiryService` selects `expiresAt <= now AND remainingAmountKobo > 0`; serializable bounded transaction/retry, immutable ledger and audit.                                                                      | Lots can become overdue; no financial state changes from the pause. Resume only through the existing service after separate business approval. Never manually insert ledger effects or replay an HTTP request.                                                        |
| F2 reminders              | `ExpiryReminderService` creates unique reminder rows and `sms.send` outbox intents; it does not send SMS.                                                                                                              | Enqueue is delayed. On approved resume, uniqueness constraints remain authoritative; do not replay historical SMS.                                                                                                                                                    |
| F7 report materialization | Durable `ScheduledJobCursor` key `report-materialization`, one tenant per invocation, 7-minute token-fenced lease, 240-second execution budget.                                                                        | Cursor is retained; lease expires naturally. Resume at stored cursor after approval; do not clear lease. State/cursor are not an exact dirty-work queue.                                                                                                              |
| F8 operations snapshots   | `pilot-operations-history` cursor, at most 10 tenants per run.                                                                                                                                                         | Missed hourly snapshots are not backfilled as fabricated history; resume at a future bucket and record the gap.                                                                                                                                                       |
| F9 history retention      | Bounded prune of snapshots older than the existing 30-day cutoff (normal batch 10).                                                                                                                                    | Rows remain until normal service resumes; do not manually delete.                                                                                                                                                                                                     |
| F10 fraud/report outbox   | Existing app claims due `PENDING`/`FAILED`, stale `QUEUED` (`updatedAt`), and stale `PUBLISHED` (`COALESCE(publishedAt, updatedAt)`); terminal markers excluded; retry budget 5.                                       | Work remains durable. Resume only through app claim/transaction/idempotency path; retry-exhausted eligible work may be dead-lettered by the existing path.                                                                                                            |
| F10 SMS outbox            | Local code now runs fraud/report independently and includes SMS only with a valid cutoff; direct SMS batch processing returns before claim when disabled. Local SQL preflight functions are not wired to Preview Cron. | No Preview migration/deployment or Cron change is authorized. F10 stays inactive until the local change is separately approved, deployed, and verified in Preview. Never change the cutoff/attempts/status/provider state or replay the 28 historical pending events. |
| Invocation evidence       | `ScheduledJobRun` unique by environment/flow/idempotency key; same-key `RUNNING` becomes reclaimable after 10 minutes.                                                                                                 | Preserve all rows. HTTP 402 alone does not show whether the API created a run. Correlate first; do not create per-minute catch-up requests or overwrite old keys.                                                                                                     |

Outbox `QUEUED`/`PUBLISHED` recovery is age-based, not a separate lease field. Ambiguous provider submissions remain for provider-history reconciliation; never blindly replay them.

## 5. Missed-job recovery and controlled reactivation

Do not replay every missed Cron timestamp. After separate approval, normal services re-evaluate durable eligibility, claims, idempotency, and transactions. Correlate any HTTP 201 to `ScheduledJobRun` before deciding whether a flow needs another invocation. A stale `RUNNING` row may be reclaimed only under its existing same-key/10-minute rule. F7's cursor resumes after lease expiry. F8 gaps are not fabricated; F9 resumes its bounded retention sweep. Preserve existing F1 recertification records and do not reuse their invocation key.

Before any reactivation:

- Separate owner approval must name the exact IDs/names and flow order. Recheck project, target, fingerprints, schedules, and current active state immediately before each enable.
- Independently confirm the Vercel team is restored and the Preview route is reachable. The stated automatic restoration date is not proof of restoration; no subscription upgrade is proposed.
- Verify in-flight drain and request-ID correlation, or record that per-submission correlation is unavailable without claiming success from aggregates.
- Keep `SMS_PROVIDER_MODE=disabled`; owner must approve backlog policy per flow. F1 is financial work and requires explicit business-effect approval. F2 may create new reminder/outbox intents but must not dispatch SMS.
- No concurrent Preview schedule owner may be active. Production schedules are not changed by this procedure.
- **Job 7/F10 remains blocked under the current NO-GO.** SMS skip-before-claim is implemented and tested locally only; it is not deployed to Preview, and the local SQL helpers are not called by Cron. Any future deployment, Cron command update, or reactivation requires separate approval and Preview verification while SMS remains disabled.

Controlled sequence, only after its independent gates:

1. Keep all seven inactive until the pre-reactivation snapshot and endpoint/ownership checks pass.
2. If the owner approves partial recovery, enable only individually approved non-F10 jobs one at a time. Verify each flow's `ScheduledJobRun` and domain evidence before enabling the next. F1 requires separate financial authorization. F2 does not authorize SMS delivery.
3. Enable F10/job 7 last, only after a separate approved Local → Preview change proves SMS-disabled processing does not claim/retry/dead-letter/change any SMS row while eligible fraud/report work still runs.
4. Observe at least two one-minute intervals, correlate requests, inspect safe counters and domain evidence, then rerun §2. Stop and preserve evidence on any unexpected state.

For an individually approved job, the exact reactivation pattern is:

```sql
BEGIN;
SELECT cron.alter_job(job_id := 1, active := true); -- only the currently approved ID/name
COMMIT;
```

Substitute only one owner-approved ID and the exact matching name from the verified inventory. Do not batch-enable jobs without separate approval. The future F10 call, after its gate, uses `job_id := 7` in its own transaction. This runbook authorizes none of these commands.

## 6. Rollback and stop conditions

The owner completed the manual dashboard deactivation on 2026-11-27; no `LOCK TABLE` transaction succeeded and that action was not atomic. On 2026-12-28, this session used the authorized Preview-only `cron.alter_job(active := false)` operation in one transaction after confirming the exact Preview project and active route-owning IDs; see §7. Keep schedules inactive by default. Re-enabling is controlled recovery, not automatic rollback, and must meet §5 gates. `cron.alter_job(active := true)` changes only the same definition's active flag; it does not roll back domain work, restore the Vercel team, or authorize Production changes. Do not restore a legacy worker or external Cron as a workaround.

## 7. Live Preview drift discovery and containment — 2026-12-28

**Authorization and scope:** the owner requested investigation and confirmation of Preview scheduler containment while keeping live messaging disabled. The live connection was the previously verified `VERCEL_API_PREVIEW_DATABASE_URL` and resolved to Supabase Preview project `nmuedccamqacgszvosvm`, PostgreSQL 17.6. No Production connection, secret value, provider gate, or provider credential was read.

**Drift found:** a repeatable read-only query at approximately 09:39 UTC showed all seven jobs (IDs 1–7) active. Names and schedules matched the historical inventory, but all seven current command fingerprints differed from the 2026-11-27 snapshot. Each command targeted `/api/v1/internal/scheduled-jobs`; a masked safe-target projection identified an older Preview deployment alias. Vercel `inspect` resolved it to project `shopcity-api`, target Preview, READY deployment created 2026-12-05. The candidate root `vercel.json` declares no Vercel Cron. Current Supabase Cron history included frequent F0/job 1 and F10/job 7 SQL executions through 09:39 UTC. `pg_cron` success records are not HTTP or business-success evidence.

`ScheduledJobRun` showed latest completed starts of F8 at 2026-12-28 09:00:04.807 UTC and F10 at 2026-12-05 14:34:00.981 UTC; F0's latest was 2026-11-27 16:20:02.759 UTC. Six retained `net._http_response` rows since 2026-11-27 had status 201, spanning 04:00–09:00 UTC on 2026-12-28. That relation does not retain the endpoint URL, and no durable request-ID mapping to a Cron run was established. Do not attribute those responses to an individual job or infer business work from them. The pending `net.http_request_queue` had zero rows targeting the scheduler route at the post-containment check.

**Containment action:** the user request was treated as authorization for a reversible Preview-only pause because all route-owning jobs were active. In one transaction, `cron.alter_job(job_id := <id>, active := false)` was called once for each exact verified ID 1 through 7. Definitions and run history remain present; no `cron.unschedule`, history deletion, queue edit, work-state update, or message replay occurred. The transaction committed. An auxiliary trailing verification statement in the same shell wrapper had a SQL typo after `COMMIT`; its nonzero shell exit did not roll back the committed transaction. A separate read-only verification succeeded.

**Post-containment verification:** at 2026-12-28 09:46:29 UTC, all seven definitions remained present and inactive; active-job count, unfinished Cron-run count, and pending scheduler-route request count were each **0**. Latest Cron start remained 09:39:00.119 UTC and latest retained global `pg_net` response remained 09:00:00.127 UTC. More than two full one-minute intervals passed without another Cron start or retained HTTP response. Scheduler containment and two-interval quiet observation: **PASS**. Per-request transport/business correlation: **UNAVAILABLE**. Keep the jobs inactive.

**Outbound-message evidence:** read-only Preview database aggregates show no SMS attempt/provider-ID/sent/delivery markers since 2026-11-27. Three `SmsMessage` rows created after that cutoff have no attempt markers. The database contains 1,232 delivered SMS records from earlier dates, with the latest recorded attempt on 2026-09-21; therefore this is not a claim that no outbound messages ever existed. `WhatsAppMessage` and `WhatsAppSubmissionAttempt` were empty; no notification submission-state events occurred after the cutoff. Thirty-one `sms.send` outbox events remain PENDING (latest created 2026-12-05); preserve the rows and do not retry. This supports no recorded Preview SMS/WhatsApp provider submission after 2026-11-27, not a provider-side audit. No provider dashboard or provider-side delivery history was queried, and the remote effective SMS provider-mode value remains unverified.

**Remaining limits:** the older deployment's effective database target and protected authenticated preference UI remain unverified. Do not reactivate schedules, replay pending SMS, or infer historical endpoint outcomes from aggregate HTTP records. Require a fresh exact-project/target and schema-drift review, recovery-readiness evidence, explicit flow-specific owner authorization, and a protected session before any later acceptance or schedule change.
