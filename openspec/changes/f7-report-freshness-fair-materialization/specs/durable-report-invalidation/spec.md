## ADDED Requirements

### Requirement: Durable report invalidation covers source mutations

The system MUST durably identify report scopes whose materialized outputs may have changed. Invalidation for a relevant source mutation MUST be atomic with that mutation and cover old and new scopes, relation changes, initialization, configuration, and date-driven changes. Completion time alone MUST NOT establish freshness.

#### Scenario: Source mutation commits or rolls back

- **WHEN** a transaction changes a report dependency
- **THEN** corresponding scope invalidation commits in the same transaction, or both the mutation and invalidation roll back.

#### Scenario: Scope or relationship moves

- **WHEN** a source row, branch, customer, card attribution, or other relationship moves between report scopes
- **THEN** both affected prior and new scopes remain eligible.

#### Scenario: Unknown or uncovered dependency

- **WHEN** a dependency, writer, or scope cannot be proven covered
- **THEN** F7 eligibility MUST fail open to authoritative full materialization and MUST NOT claim the scope is fresh.
