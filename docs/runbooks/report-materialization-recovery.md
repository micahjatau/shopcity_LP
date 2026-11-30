# F7 report-materialization recovery

Status: candidate-local guidance for `f7-report-freshness-fair-materialization`; not authorization to run SQL against Preview or Production. Do not change Cron schedules, activate a scheduler, dispatch SMS, or mutate financial/report business rows as part of recovery.

## Normal retry policy

- `SCHEDULED_F7_ELIGIBILITY_ENABLED` defaults to `false`; keep it false until the database owner approves exhaustive writer/privilege coverage. With the flag off, F7 still makes durable one-tenant claims when work is dirty and uses the unconditional full-tenant cursor fallback when no durable claim exists. It does not skip the F7 processing path.
- When durable work is claimed, `shopcity_scheduler.claim_f7_work` selects one tenant at a time; oldest never-attempted/least-recently-attempted tenants sort first. A failed claimed tenant is not left at the head of a global cursor. In unconditional fallback, a failed tenant advances the fallback cursor so healthy tenants are served; the failed tenant is revisited when the cursor wraps.
- Failure state stores a bounded error class only, increments `consecutiveFailures` (cap 30), and retries after 30s, 60s, 120s, 240s, 480s, 960s, then a 30-minute maximum. A new source invalidation can bring the retry forward.
- Lease expiry makes interrupted work reclaimable. The periodic/local-date deadline also re-enables each tenant at least once per 24 hours, even when ordinary source triggers were bypassed.
- At eight consecutive failures on the durable-claim path, the Nest service emits an error-level `F7 report retry threshold reached` log with tenant ID, count, next retry time, and a safe investigation action. This is a log alert signal; routing to an external alert product has not been verified.
- F8 remains unconditional. The report materializer does not write financial source tables or dispatch SMS.

## Triage (restricted database/operator access)

1. Correlate the failed `ScheduledJobRun` and Nest logs by environment/flow/idempotency key. Use only the safe failure category; do not copy connection strings, headers, user PII, or secrets into tickets.
2. Inspect the work row using an authorized database owner role:

   ```sql
   SELECT "tenantId", "sourceGeneration", "materializedGeneration",
          "configurationFingerprint", "lastAttemptAt", "nextAttemptAt",
          "consecutiveFailures", "lastFailureCategory", "leaseExpiresAt",
          "nextReconciliationAt", "lastMaterializedAt"
   FROM public."ReportMaterializationWork"
   WHERE "tenantId" = '<tenant-id>';
   ```

3. Check trigger coverage without reading application/report rows:

   ```sql
   SELECT shopcity_scheduler.f7_invalidation_coverage_complete();
   ```

   If false, F7 is designed to force fair full-tenant processing instead of treating the tenant as clean. Investigate missing/disabled/replaced triggers and have the database owner approve correction. Do not disable financial integrity triggers.

4. If coverage is true and the failure is transient, automatic retry occurs no later than 30 minutes after the last recorded failure. Verify completion only when `materializedGeneration = sourceGeneration`, the configuration fingerprint matches the running API, the lease is clear, and report output/state has been checked.
5. For an urgent operator-requested retry, require separate database-owner authorization and a non-sensitive reason. The restricted helper refuses to steal a live lease and writes an append-only actor/time/reason record:

   ```sql
   SELECT shopcity_scheduler.requeue_f7_work(
     '<tenant-id>',
     'incident/ticket reference and non-sensitive reason'
   );
   ```

   `true` means the work was made due; it does not mean the report was rebuilt. Observe the ordinary Nest F7 claim/materialize/CAS path. Audit history is in `shopcity_scheduler.report_materialization_recovery_audit`; do not update or delete it.

## Boundaries and shared-environment gates

- Do not directly edit `ReportMaterializationWork`, clear generations, change lease tokens, set reports `COMPLETED`, or manipulate `ScheduledJobCursor` to force a result. Use the restricted requeue helper only after owner authorization.
- Confirm that the deployed Nest `DATABASE_URL` role can access the restricted `shopcity_scheduler` functions; this migration grants execute/usage to the migration role and `postgres`, not browser-facing `anon`, `authenticated`, or `service_role`. Actual shared role identity/privileges still require owner review.
- Ordinary enabled PostgreSQL DML is covered by source triggers. Superuser trigger disable/drop, replication-role writes, restore/DDL paths, and external privileged writers are not exhaustively inventoried. A 24-hour reconciliation bounds staleness but does not prove a stricter report freshness SLA. Keep the Preview deployment NO-GO until the owner reviews these paths, trigger/security inventory, backup/restore plan, lock/write amplification, and representative F7 parity/benchmarks.
- This runbook is not an instruction to enable `SCHEDULED_F7_ELIGIBILITY_ENABLED`, apply the migration, retrieve shared data, create/activate schedules, change credentials, or deploy a candidate.
