# F7 Preview backup/restore and database-owner review package

Date: 2026-11-30. Candidate: Release B base `b6b6fc9cad65afcca6335edddddc891c194ef3ce` plus uncommitted local F7 work. This is a **preparation checklist only**. No Preview/Production database, Vercel environment, schedule, migration, or account was accessed or changed.

## Authorization gates (all required before any Preview operation)

Record written approval for each exact target before work begins:

- **Release owner:** exact immutable candidate commit SHA, both Vercel project IDs/domains, Preview-only deployment, and explicit confirmation that Production remains on `master`.
- **Database owner:** named Preview project/database, approval to create a pre-change backup and restore it into an isolated non-serving database, approval to apply only the identified migration to that isolated copy, and a named operator/window.
- **Security/database owner:** actual app-role identities and memberships; `SECURITY DEFINER` ownership, effective grants, RLS/bypass behavior, trigger coverage, replication/restore/DDL bypass paths, and `pg_net` status reviewed and signed off.
- **Scheduler owner:** identify and attest all external Preview schedulers; verify Live Preview schedules are inactive without editing them. This state is currently unverified.
- **Operations owner:** keep `SCHEDULED_F7_ELIGIBILITY_ENABLED=false`, SMS dispatch disabled, Preview schedules inactive, and F8 unconditional. Do not change any flag or schedule under this package.
- **Backup/restore owner:** backup retention, restore point, isolated restore destination, access restrictions, deletion/retention plan, and evidence location approved.

Approval is **not** implied by this checklist. Any request to deploy, apply a shared migration, change a Preview/Production environment variable, activate a schedule, dispatch SMS, mutate financial data, or transfer an account requires separate explicit authorization.

## Preflight and data-volume record

Before the rehearsal, record timestamp/timezone, project/database identity, engine/version, current migration head, backup/PITR capability, free storage, connection limits, and whether the candidate SHA is the exact artifact under test. Never place connection strings, tokens, customer PII, or provider secrets in this evidence.

Capture per-tenant counts and total relation sizes for at least: `Tenant`, `Branch`, `Customer`, `Receipt`, `LoyaltyLedgerEntry`, `CreditLot`, `Redemption`, `CreditExpiry`, `SmsMessage`, `Approval`, `OutboxEvent`, and the six report output tables plus `ReportMaterializationState`/`ReportMaterializationWork`. Include tenant count, branch count, date span, and distributions (small/median/large tenant) without customer identifiers.

Read-only starting point for estimates (owner may adapt to the target schema):

```sql
SELECT schemaname, tablename, n_live_tup AS estimated_rows,
       pg_total_relation_size(format('%I.%I', schemaname, tablename)::regclass) AS total_bytes
FROM pg_stat_user_tables
WHERE schemaname = 'public'
  AND tablename IN (
    'Tenant', 'Branch', 'Customer', 'Receipt', 'LoyaltyLedgerEntry',
    'CreditLot', 'Redemption', 'CreditExpiry', 'SmsMessage', 'Approval',
    'OutboxEvent', 'ReportDailyFinancialSummary', 'ReportCashierDailySummary',
    'ReportCustomerSnapshot', 'ReportLiabilityBucket',
    'ReportRedemptionDailySummary', 'ReportSmsDailySummary',
    'ReportMaterializationState', 'ReportMaterializationWork'
  )
ORDER BY tablename;
```

`n_live_tup` is approximate; before/after the rehearsal, record exact counts for the selected representative tenants and exact counts of the report rows. Do not export source data outside the approved isolated environment.

## Backup and isolated restore rehearsal

1. Confirm approval, target identity, candidate SHA, migration filename, and checksum: `20261129220000_f7_report_freshness_work/migration.sql`, SHA-256 `535515ab21cf8878a18108226d0e75b261f4e9268c3f89e59257cba951581048`.
2. Create a provider-supported snapshot/PITR restore point **before** migration. Record provider backup ID, timestamp, retention, completion status, and operator. Do not treat a successful backup request as a successful restore.
3. Restore to an isolated, access-restricted, non-serving database with outbound integrations disabled. Confirm the restored database identity independently; do not point application, worker, Cron, SMS, or financial processes at it.
4. Record restored migration status and pre-migration counts/sizes. Run existing report reads/authoritative aggregate queries and save normalized, access-controlled baseline output for every report family and scope.
5. Apply the candidate migration only to the isolated restore, after checking the exact file hash and migration status. Save command output and timing. Do not edit an applied migration; corrections require a new migration.
6. Re-run all counts, trigger/function/grant checks, report comparisons, and the bounded benchmark below. Verify the restore can be discarded or retained per owner policy. Record cleanup confirmation.

## Migration and database security review

The migration adds durable work/generation state, invalidation and recovery-audit behavior, trigger functions, F7 eligibility/claim/capture/acknowledgement/failure/requeue functions, and grants. Before activation, the database owner must verify against the **actual target roles**:

- Every supported write path for source dependencies is covered, including service writes, raw SQL, imports/admin tooling, external writers, cascades, bulk operations, partition maintenance, and migration/restore paths. Confirm `f7_invalidation_coverage_complete()` is true only when this attestation is sound.
- Trigger existence, enablement, function owner, function definition/checksum, `search_path`, effective `EXECUTE` grants, role memberships, table/schema privileges, RLS behavior, and whether the function owner bypasses RLS.
- Whether privileged roles can set `session_replication_role`, disable/replace triggers, truncate source tables, use replication, restore data without invalidation, or change trigger/function DDL. Define monitoring/attestation for any unavoidable bypass.
- No unintended network side effects or `pg_net` use; no Cron definition or scheduler activation is part of this migration.
- Lease fencing and generation CAS remain effective for multiple app instances, expired leases, retries, concurrent writes, and owner-operated maintenance.

Any unknown role, writer, bypass, grant, or trigger state is a **fail-closed result**: leave F7 eligibility off and use unconditional full materialization.

## Report parity and failure/replay procedure

In the isolated restore, choose representative small, median, and largest tenants; include multiple branches/timezones, earn/reversal/adjustment, redemption and allocation/restoration, expiry, approvals, fraud flags, and each SMS status. Compare normalized pre-change authoritative outputs with post-migration full-rebuild outputs for all seven persisted families: daily financial, cashier daily, customer snapshot, liability bucket, redemption daily, SMS daily, and materialization state. Compare tenant and branch scopes, exact kobo integers, counts, dates, null/empty behavior, and row cardinalities; ignore only explicitly nondeterministic IDs/timestamps.

Exercise source rollback, commit-time invalidation, stale-generation CAS, concurrent source DML, worker interruption after claim, expired-lease reclaim, retry/backoff, replay, tenant/branch scope changes, timezone/configuration fingerprint change, local-midnight reconciliation, DST transitions, and month/leap-day boundaries. Run each fault injection only in the isolated copy. Require exact expected row-level diffs and zero cross-tenant leakage. If any output differs without an approved formula change, stop and keep F7 off.

## Representative benchmark and fairness procedure

Use the measured data-volume distribution, not synthetic customer count alone. For the same restored snapshot and fixed workload, run (1) current unconditional full tenant rebuild, (2) F7 enabled with dirty work, and (3) F7 enabled with clean work. Repeat enough times to report p50/p95 and variance; measure per-tenant rebuild duration, eligibility/claim latency, DB CPU/IO, rows read/written, lock waits, transaction conflicts, retries, work age/freshness lag, maximum tenant wait, and failure recovery. Include cold/warm cache, concurrent tenants, large-tenant skew, and SMS-disabled conditions. Confirm that one failing/large tenant cannot starve other due work and that F8 still runs unconditionally. Establish owner-approved freshness and capacity SLOs before interpreting savings.

The existing 2,000-customer local run is a nonrepresentative microbenchmark only; it is not evidence of Preview/hosted savings, representative throughput, or an SLA. Do not publish savings until the owner-reviewed representative run is complete.

## Fail-closed and evidence record

Stop and retain F7-off state if target identity/SHA is uncertain, backup/restore is unverified, any migration checksum/status differs, a writer or grant is unknown, coverage attestation is false/uncertain, report parity fails, freshness/fairness limits are exceeded, or retries/replay are not bounded. Do not reset or delete financial history to make a test pass.

| Evidence                                  | Owner / timestamp             | Result / artifact reference                                     |
| ----------------------------------------- | ----------------------------- | --------------------------------------------------------------- |
| Exact Preview SHA and project mapping     | Not authorized / not verified | Pending separate approval                                       |
| Backup ID and completion                  | Not run                       | No shared database access                                       |
| Isolated restore identity and completion  | Not run                       | No shared database access                                       |
| Data-volume profile                       | Not run                       | Requires owner-approved Preview snapshot                        |
| Migration/status/checksum review          | Not run on Preview            | Local migration checksum recorded above                         |
| Role/grant/trigger/bypass/`pg_net` review | Pending database owner        | Current external writers/grants remain unverified               |
| Seven-family parity and transition matrix | Partial local only            | See report parity and timezone reviews                          |
| Representative benchmark/SLO              | Not run                       | Existing local benchmark is synthetic                           |
| Scheduler/SMS/flag state attestation      | Not verified remotely         | Keep schedules inactive, SMS disabled, F7 off, F8 unconditional |
