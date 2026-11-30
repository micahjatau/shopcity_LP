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

## Corrective candidate addendum — frozen Release B

Updated against frozen base `ac466fabdd2b9210c4efe07f575c7de1b4de3975`, parent `b6b6fc9cad65afcca6335edddddc891c194ef3ce`, Release A `591ff1251ff3960dd60d473698f0eb0a606cc993`. The correction remains uncommitted in an isolated detached worktree; no commit SHA exists yet. This does not amend or rewrite any frozen commit. No remote target was accessed.

### Migration checksum and trigger reconciliation

Migration `prisma/migrations/20261129220000_f7_report_freshness_work/migration.sql` SHA-256: `535515ab21cf8878a18108226d0e75b261f4e9268c3f89e59257cba951581048` (unchanged from frozen candidate).

The affected financial-schema test now asserts the complete inventory, not only an aggregate count:

- **25 original financial integrity triggers** remain by exact table/name/function/event-mask/deferral signature: `Adjustment` (3: `prevent_adjustment_evidence_update`, `prevent_adjustment_orphan_insert_update`, `validate_adjustment_ledger_source_insert_update`); `AllocationRestoration` (4: prevent delete/update, validate commit-state insert, validate restoration total insert); `CreditExpiry` (3: prevent delete/update, validate commit-state insert); `CreditLot` (7: prevent delete, prevent source update, validate balance-evidence update, lifecycle insert/update, source insert/update); `LoyaltyLedgerEntry` (3: prevent confirmed-ledger delete/update, validate commit-state insert); `Receipt` (1: prevent evidence update); `Redemption` (1: prevent evidence update); `RedemptionAllocation` (3: prevent delete/update, validate commit-state insert). Names, relation, target function, event mask, and deferred/initially-deferred flags are compared to fixed expectations. Existing financial reconciliation, immutable-ledger, allocation/restoration and expiry assertions remain in place.
- **45 intentional F7 invalidation triggers**, five on each of `AllocationRestoration`, `Approval`, `AuditLog`, `CreditExpiry`, `CreditLot`, `LoyaltyLedgerEntry`, `Receipt`, `Redemption`, and `RedemptionAllocation`: statement-level AFTER INSERT, UPDATE, DELETE and TRUNCATE each target `shopcity_scheduler.queue_report_invalidation_statement()`; row-level AFTER INSERT OR UPDATE OR DELETE with `pg_trigger_depth() > 1` targets `shopcity_scheduler.queue_report_invalidation_nested()`. Exact table, name, function and PostgreSQL event mask are asserted; missing, duplicate, or unexpected inventory fails the test. This explains the 25-to-70 count without weakening financial checks.
- The migration's additional tenant initialization and recovery-audit triggers are outside the 45 financial-table invalidation inventory and remain separately covered by report-materialization tests.

Invalidation inserts are transaction-local and coalesced by `(txid_current(), tenantId)`. The deferred, initially-deferred `report_materialization_invalidation_commit` constraint trigger applies the generation increment and deletes the queued invalidation within the same source transaction; rollback must remove both source change and invalidation. Tenant IDs are selected from source rows, and the durable work key/FK is tenant-scoped. Disposable tests cover transactional invalidation and tenant isolation; they do not certify target RLS or privileged role behavior.

### Owner security checklist and required attestations

The migration revokes PUBLIC execution on helper functions. `SECURITY DEFINER` helpers pin `search_path=pg_catalog`. During migration, the executor's `current_user` and `postgres` are conditionally granted scheduler-schema USAGE and F7 function EXECUTE. PUBLIC/browser-role access to work, invalidation and recovery-audit relations/functions is revoked; `anon`, `authenticated`, and `service_role` are explicitly revoked where present. These are migration-file facts, **not proof of actual Preview ACLs**.

Before any Preview migration or activation, the database owner must inspect and record the actual target's:

1. Migration executor identity, function/table/schema owners, `prosecdef`, `proconfig`, function definitions, ACLs, inherited memberships, effective `USAGE`/`EXECUTE`/table privileges, and `has_function_privilege` results. Verify that runtime roles have only intended F7 calls and no direct mutation of work/audit state.
2. `rolsuper`, `rolbypassrls`, RLS policies and effective policy behavior for the app role and every `SECURITY DEFINER` owner; ensure cross-tenant access is impossible for ordinary app roles.
3. All API, service, admin, import, external integration, direct SQL, cascade, bulk, maintenance, replication, restore and migration writers. Document an owner and source for each. Confirm enabled trigger name/relation/function/event/arguments and definition against the migration.
4. `session_replication_role`, superuser/owner trigger disable/drop/replace, TRUNCATE, restore/replication and DDL bypass paths; define prevention, monitoring and recovery for privileged operations. Any unknown writer, grant, owner or bypass keeps F7 disabled.
5. No outbound provider/network operation or scheduler activation is performed by this migration; check `pg_net`, extensions, Cron and external writers read-only during authorized review.

A full repeated writer or trigger-inventory attestation does not replace review of the target's actual grants and role ownership. Unconditional processing remains the safe mode while these facts are unknown.

### Backup, isolated restore and sequential migration rehearsal

Required written database-owner and backup-owner authorization must name the Preview project, exact SHA, snapshot/restore point, isolated non-serving destination, operator, access restrictions and retention/destruction plan. Then:

1. Create and verify a provider-supported pre-change backup/restore point. Record backup ID/time/completion and confirm the restore itself—not merely its request—succeeds.
2. Restore to an isolated, outbound-disabled PostgreSQL clone; independently verify project/database identity and migration head. Never aim application, API, Cron, worker, SMS or financial processes at the clone.
3. Verify the frozen migration checksum above and sequentially apply the final approved migration chain **only to that isolated clone** with the lockfile-pinned Prisma CLI (`DATABASE_URL=<isolated-restore-url> npx prisma migrate deploy`). Capture migration status/checksum, pre/post row counts, all trigger/function/grant inventory, financial invariants, and report outputs. This must include representative tenant/branch volumes and migration lock/timing evidence.
4. Run protected-backup suites only after explicit approval and securely provisioned paths: `SHOPCITY_SHARED_SCHEMA_DUMP_PATH` and `SHOPCITY_SHARED_DATA_DUMP_PATH` for `test/financial-repair-restore.int-spec.ts` and `test/device-binding-shared-backup.int-spec.ts`. Without approved protected inputs, keep these cases skipped; do not fabricate paths or access protected contents.
5. Reconcile ledger aggregates and lot balances before/after; run the seven-family Lagos parity checks and zero-cross-tenant checks; verify recovery and restore behavior. Preserve only access-controlled evidence, no secrets/PII.

### Rollback and forward recovery

This is additive report-work schema/trigger infrastructure and must not edit or delete ledger history. Before a shared apply, if migration has not started, stop and retain the prior schema. If an isolated rehearsal fails, discard/retain the clone per owner instruction and keep the shared target untouched. If a shared apply is separately authorized and an application issue follows, keep `SCHEDULED_F7_ELIGIBILITY_ENABLED=false`, retain F8 unconditional and SMS disabled, stop new scheduled work through the approved scheduler-owner procedure, preserve audit/work evidence, and use an approved forward fix. Do not manually drop triggers/tables or reverse an applied shared migration. Restore from the approved backup only under a separate recovery authorization and only after confirming restore point, write-loss boundary and business-owner approval. Rehearse both forward recovery and restore/rollback decision tree on the isolated clone first.

### Lagos report parity and timezone configuration finding

The new disposable historical parity suite uses `Africa/Lagos`, Lagos local midnight, UTC database timestamps, integer-kobo expected totals and a Dec-31/Jan-1 month/year boundary. It covers a confirmed purchase/earn, redemption and later reversal/restoration, credit/debit adjustments, historical expiry, five SMS statuses and materialization state. The old UTC calendar cutoff returns **2,000 kobo** for the Jan-1 redemption-day ending balance; authoritative Lagos closing balance is **1,700 kobo**. The corrected local code uses the existing timezone-aware `endOfReportDate(reportDate, scope.timezone, asOf)` boundary and matches the independent total. No ledger records or persisted timezone settings are modified.

Configuration caveat: Prisma's branch timezone defaults to `Africa/Lagos`, and `SHOPCITY_TIMEZONE` defaults to Lagos. The report materializer uses persisted `Branch.timezone` for branch-scoped summaries; tenant scope uses the configured default. Existing Admin branch APIs can change the stored IANA timezone. Thus a non-Lagos branch value can override the owner directive. No Preview/Production records were queried, and actual target values are **unknown**. Before Preview, an authorized read-only check must establish all operating branches are configured as `Africa/Lagos`; report any differing values and obtain approval before a separate data/configuration correction. This package does not change branch/tenant configuration or remove the existing functionality.
