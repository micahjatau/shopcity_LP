## ADDED Requirements

### Requirement: Advisory expiry-reminder eligibility

The scheduler MAY skip F2 dispatch only when an indexed read-only predicate confirms no candidate customer under the existing reminder service's UTC-day window. It MUST match positive remaining credit lots, tenant/customer aggregation, current reminder date, and existing `(tenantId, customerId, reminderDate)` deduplication. It MUST NOT create/discard/dispatch SMS or outbox rows, change suppression behavior, or replace the Nest transaction that revalidates lots and creates the reminder/event/message atomically.

#### Scenario: UTC reminder window boundaries

- **WHEN** a positive-balance credit lot expiry is at the inclusive start of the computed UTC reminder day
- **THEN** its customer may be eligible; expiry at the exclusive next-day boundary is not eligible for that day.

#### Scenario: Customer aggregation and deduplication

- **WHEN** multiple lots for one customer expire in the reminder window
- **THEN** eligibility is customer-level and the existing unique reminder date prevents duplicate reminders, including concurrent F2 invocations.

#### Scenario: Empty, expired, or already-reminded balance

- **WHEN** no positive eligible lot remains, the candidate has no valid customer row, or the customer/date reminder already exists
- **THEN** the helper reports no work for that candidate without creating or deleting reminder/SMS state.

#### Scenario: Missed execution window and SMS disabled

- **WHEN** a prior schedule was missed or SMS provider mode is disabled
- **THEN** the helper preserves the existing service's date-selection semantics; it does not invent historical reminders or invoke an SMS provider. Any catch-up policy requires separate approval.
