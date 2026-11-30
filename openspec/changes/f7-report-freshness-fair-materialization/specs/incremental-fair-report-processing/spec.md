## ADDED Requirements

### Requirement: Race-safe incremental report processing

The system MUST process report work in deterministic bounded units and advance each durable source watermark atomically with the corresponding report rows. Acknowledgement MUST be compare-and-set against the exact captured source version. Retries MUST be idempotent. Timezone, date, lifecycle, expiry, and configuration effects MUST remain correct.

#### Scenario: Concurrent source write

- **WHEN** a source mutation commits during a materialization batch
- **THEN** acknowledgement of the earlier version MUST NOT clear the newer invalidation, and the scope remains eligible.

#### Scenario: Retry after failure or crash

- **WHEN** a batch fails or the process crashes before durable acknowledgement
- **THEN** retry may repeat the deterministic unit but cannot lose work or advance its watermark prematurely.

#### Scenario: Calendar/configuration-only change

- **WHEN** outputs become stale due to a business-day transition, timezone, dormancy configuration, expiry age, or lifecycle time without a source-row write
- **THEN** bounded reconciliation makes the affected scope eligible.

### Requirement: Fair, durable recovery

F7 MUST retain failed scope work durably while allowing healthy scopes to progress. Retry/backoff, lease expiry, bounded scans, exhaustion/alerting, and operator recovery MUST be observable and tested. F7 eligibility is advisory; Nest processing remains authoritative and fail-closed to full processing.

#### Scenario: One scope fails repeatedly

- **WHEN** a scope repeatedly fails while other scopes are healthy
- **THEN** the failed scope remains durably retryable and healthy scopes receive bounded service; no scope is silently skipped.

#### Scenario: Eligibility unavailable or uncertain

- **WHEN** the SQL helper errors, schema version is unknown, or coverage is incomplete
- **THEN** the Nest full materializer remains authoritative and F7 does not skip work.

### Requirement: F8 and financial/SMS behavior remain unchanged

F8 capture MUST remain unconditional. Report optimization MUST NOT mutate authoritative financial source records or dispatch SMS and MUST preserve existing disabled-SMS safeguards.

#### Scenario: F8 scheduling

- **WHEN** scheduled processing runs
- **THEN** F8 eligibility remains unconditional.

#### Scenario: Report processing

- **WHEN** report rows are rebuilt or reconciled
- **THEN** source ledger and other financial records remain unchanged, and no SMS is dispatched by report materialization.
