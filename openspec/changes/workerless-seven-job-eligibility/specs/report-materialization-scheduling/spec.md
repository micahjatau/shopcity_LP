## ADDED Requirements

### Requirement: Version-safe report invalidation

F7 MAY skip API dispatch only when durable state proves there is no eligible report work and every report source dependency is covered by a transactional invalidation path. Invalidations MUST be coalesced, tenant/scope-safe, and versioned. Materialization MUST acknowledge only the exact generation it consumed; a newer invalidation arriving during materialization MUST remain pending. A `COMPLETED` materialization record alone MUST NOT be treated as current.

#### Scenario: Source mutation and rollback

- **WHEN** a transaction changes any source relation or scope dependency used by full materialization
- **THEN** its dirty generation is updated in the same transaction and rolls back with the business mutation.

#### Scenario: Invalidation during materialization

- **WHEN** a newer source mutation arrives before, during, or after a rebuild
- **THEN** compare-and-set acknowledgement cannot clear the newer generation; the tenant remains eligible for another rebuild.

#### Scenario: Date transition and initial scope

- **WHEN** a report becomes stale due to date/timezone transition without a business write, or a tenant/scope is newly created
- **THEN** bounded reconciliation or initial invalidation marks it eligible without relying on user activity.

#### Scenario: Failure and cursor fairness

- **WHEN** materialization fails or the process restarts
- **THEN** the cursor does not skip failed work, the tenant remains eligible, and existing lease/fairness rules prevent starvation.

#### Scenario: Incomplete dependency coverage

- **WHEN** any report data dependency or writer is not covered by proven invalidation
- **THEN** F7 dispatch remains unconditional and existing Nest full materialization/reconciliation continues.
