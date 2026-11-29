## ADDED Requirements

### Requirement: Preserve hourly operations snapshots

F8 MUST preserve its existing hourly, per-tenant operational snapshot contract. It MUST NOT be suppressed merely because user-facing application activity is idle. A gate is permitted only when bounded, indexed evidence proves every required tenant snapshot exists for the exact current UTC bucket and skipping cannot suppress a required metric refresh or recovery.

#### Scenario: Missing tenant/bucket snapshot

- **WHEN** any required tenant lacks the current bucket snapshot or a new tenant appears
- **THEN** F8 remains eligible and existing cursor processing eventually captures the tenant without starvation.

#### Scenario: Existing complete bucket

- **WHEN** every required snapshot for the exact current bucket is proven complete and a gate is approved
- **THEN** a duplicate invocation may be skipped only if this preserves metric refresh and partial-failure recovery semantics.

#### Scenario: Idle application with operational changes

- **WHEN** user activity is idle but outbox, SMS, offline sync, fraud, reports, or reconciliation metrics may have changed
- **THEN** the hourly snapshot remains scheduled unless complete current-bucket evidence proves no required update.

### Requirement: Exact bounded operations-history retention

F9 MUST retain the existing rule: only `PilotOperationsSnapshot` records with `capturedAt` strictly older than 30 days are eligible, deleted in bounded batches with overlap-safe locking. A database-native function MAY replace Nest deletion only if it is behaviorally equivalent, restricted, non-public, tenant-safe, recoverable, and returns structured counts.

#### Scenario: Retention cutoff

- **WHEN** a snapshot is exactly at the 30-day cutoff
- **THEN** it is retained; only records strictly before the cutoff are eligible.

#### Scenario: Bounded concurrent cleanup

- **WHEN** multiple cleanup invocations overlap
- **THEN** each deletes no more than the existing batch bound and locking prevents duplicate/conflicting work; no other model/category is deleted.

#### Scenario: Migration or cleanup failure

- **WHEN** the database-native path fails or is rolled back
- **THEN** prior Nest behavior remains available and no additional history is lost.
