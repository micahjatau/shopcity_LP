# P8 webhook capacity state backup and restore plan

Status: migration deploy and state-transition integration test passed on task-owned disposable PostgreSQL; no backup/restore rehearsal has been performed, and the migration has not been applied to any shared environment.

## Scope

`WhatsAppCapacityAlertState` stores one current tenant/integration capacity snapshot: policy version, alert state, transition generation, pending/retained counts and limits, and transition/observation timestamps. It contains no customer, message, phone, payload, or credential data. The state is operationally useful for the authorized tenant-scoped operations overview; losing it does not authorize or disable dispatch, but restores should preserve it when present.

## Backup

Before any separately authorized shared-environment migration, take and validate the normal database backup using the environment's approved procedure. Confirm the backup includes `WhatsAppCapacityAlertState` when the table exists and record the backup identity and timestamp in the local migration tracker without including paths or credentials. Do not copy production data into local or Preview test databases.

## Restore verification

On task-owned disposable PostgreSQL only, a restore check should confirm:

- the table and `WhatsAppCapacityAlertLevel` enum restore with tenant/integration foreign keys and uniqueness intact;
- a synthetic state row retains its policy version, generation, counts/limits, and timestamps;
- repeated observations after restore do not advance generation when the state is unchanged;
- concurrent observations serialize through the row lock and emit at most one transition per generation;
- the tenant-scoped operations overview cannot read another tenant's row.

No existing rows or logs are deleted by this migration. No retention or deletion policy is implied. A failed migration or missing table must fail the capacity-state write; do not bypass it or fall back to process-local dedupe. Already-committed webhook evidence remains acknowledged, and a later authenticated request may retry the state observation. Shared/Preview/Production migration, backup, restore, or configuration work requires separate authorization.
