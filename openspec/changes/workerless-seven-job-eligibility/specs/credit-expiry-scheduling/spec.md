## ADDED Requirements

### Requirement: Advisory credit-expiry eligibility

The scheduler MAY skip F1 dispatch only when a read-only, indexed eligibility predicate confirms there is no credit lot selectable by the authoritative Nest expiry service at the supplied instant. Eligibility MUST use positive remaining kobo and inclusive `expiresAt <= now` semantics. The predicate MUST NOT claim or lock lots, write ledger/evidence/audit rows, or replace Nest's bounded serializable transaction, retry, tenant-scoped relations, duplicate protection, and atomic balance decrement.

#### Scenario: Expiry boundary

- **WHEN** a positive-balance lot expires before or exactly at the reference instant
- **THEN** F1 eligibility is true; a lot expiring after the instant does not make F1 eligible.

#### Scenario: Concurrent redemption and expiry

- **WHEN** redemption changes a lot concurrently with the advisory check or financial sweep
- **THEN** the helper performs no mutation and Nest's existing row locks, serializable retry, constraints, and transaction decide the single valid outcome.

#### Scenario: Missed daily run or partial failure

- **WHEN** a prior F1 invocation was missed or a bounded batch/transaction fails
- **THEN** legitimately due positive-balance lots remain eligible for a later invocation; the advisory gate cannot mark work complete or strand it.

#### Scenario: Tenant and duplicate safety

- **WHEN** multiple tenants have due lots or expiry evidence already exists
- **THEN** the helper cannot cause cross-tenant mutations or bypass existing per-lot duplicate constraints; Nest remains authoritative and all ledger amounts remain integer kobo.
