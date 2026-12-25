# P3-B notification reservation migration backup/restore plan

Status: owner-authorized disposable verification completed; the P3-B migration was applied only to the task-owned PostgreSQL 17.6 rehearsal and restored to a second database on that same instance. No shared, Preview, or Production database is in scope or was accessed.

## Scope and target boundary

This plan is limited to the P3-B additive notification-reservation migration and synthetic data in a task-owned disposable PostgreSQL 17.6 instance. It does not authorize or describe a Preview, Production, shared, or provider operation. The instance must use an internal Docker network, no published database port, read-only container root, task-owned bind storage, bounded logs, one CPU, at most 768 MiB memory, no swap, and task-owned container/network/volume names. The guarded service spec accepts only database `shopcity_p3b` at `[redacted private address]:5432`; use that exact fixed internal address or do not run the suite. Preserve all unrelated containers, networks, volumes and databases.

Before creating the container, verify root free space is at least 2.25 GiB and stable, record root and task-volume free space, and verify exact task-owned names and empty target paths. If the threshold is not met or resource pressure approaches the stop boundary, do not start or retry the database. Do not remove `[redacted local path]`, the Prisma cache, or any unrelated cache to satisfy the gate.

## Before migration application

1. Record the worktree HEAD/status, P2/P3-A migration checksums, target container/network/storage identifiers, PostgreSQL version, image digest, resource limits and local-service status.
2. Create the disposable database only after confirming the internal-only network and connection target. Do not read or connect to any existing ShopCity/Supabase database.
3. Apply the 63 baseline migrations, P2, then the unchanged P3-A migration to the synthetic-only database. Verify migration status and compare P2/P3-A checksums to the recorded evidence.
4. Capture a custom-format `pg_dump` of the P3-A/pre-P3-B database before P3-B. Record archive size and SHA-256 outside the database container. This is a rollback/recovery point for the disposable rehearsal only.
5. Apply P3-B only after the tracker contains this planned entry and this plan has passed static review. Record migration status, SQL logs, catalog checks, constraints, FKs, triggers, and indexes. No historical SMS backfill is permitted.

## Synthetic behavior and post-migration backup

Seed only deterministic synthetic tenant/customer/preference/consent/fallback/route data. Run targeted PostgreSQL-backed service tests sequentially. Exercise concurrent reservations using separate database connections; do not launch the full backend or full integration suite. Only task-owned synthetic database credentials are permitted; real/provider credentials, real recipients, provider calls, scheduling, or live messages are out of scope.

After service tests, create a custom-format archive of the P3-B database and record its SHA-256. Restore it to a second task-owned database in the same disposable PostgreSQL instance. Compare normalized schema and synthetic data, verify all expected P3-B constraints/FKs/triggers/indexes and migration status, and rerun a read-only integrity query. This is a same-instance disposable restore rehearsal only, not independent-cluster disaster-recovery evidence.

## Failure and cleanup procedure

If migration, assertions, backup, restore, or resource monitoring fails, preserve logs and database artifacts until the failure is recorded. Do not apply a corrective migration to any non-task-owned target. Stop and remove only P3-B-labeled containers, network and storage after capturing evidence; verify unrelated service statuses are unchanged. Retain the report, SQL/test output, resource samples and checksums in the task checkpoint.

No destructive down migration is planned. For a populated shared system, rollback would require stopping new service calls and rolling forward; in-flight/ambiguous states must remain reconciliation-required. This P3-B plan provides no shared-environment authorization.

## Status/evidence table

| Evidence                                    | Status                                                                                                                                                                               |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Root-space threshold and resource preflight | Passed at two 5-second samples before DB creation: root 2,954,989,568 then 2,954,940,416 bytes free; task volume 6,493,130,752 bytes; 5-second runtime monitor stayed above 2.25 GiB |
| P3-A baseline checksum/status preflight     | Passed: 65/65 before P3-B; P2/P3-A checksums match recorded values                                                                                                                   |
| Pre-P3-B disposable backup                  | Complete: 356,498 bytes; SHA-256 `210c7f87616dffa87b88d8d93b62948412b66f8862ebb850e7183be4897e9a37`                                                                                  |
| P3-B migration apply/catalog assertions     | Passed: migration 66/66; 8 catalog assertions; P2/P3-A checksums unchanged                                                                                                           |
| Service concurrency/failure assertions      | Passed: P3-B 20/20, P2 49/49, P3-A 15/15, P1 33/33, two-session channel race                                                                                                         |
| Post-P3-B custom archive and restore        | Passed same-instance restore; 407,592 bytes; SHA-256 `4c6bbbfe172c28e4549a8c072add20ef8a05a07b898a0d1b85266a3eb7df0ee6`; normalized schema/data identical                            |
| Independent review                          | Completed read-only review; no code-level findings; caveats recorded in the P3-B checkpoint                                                                                          |
| Shared/Preview/Production apply             | Not authorized                                                                                                                                                                       |
