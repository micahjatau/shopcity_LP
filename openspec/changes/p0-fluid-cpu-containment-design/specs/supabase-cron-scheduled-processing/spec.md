## Status note

Local F0/F10 service and SQL-preflight implementation is authorized and tested on disposable Testcontainers only. The migration and helper functions are not deployed to Preview, and no Cron command currently invokes them. Actual Nest/Prisma model writes establish a local UTC-naive timestamp contract across five session zones; helpers and Nest raw SQL normalize reference instants using `AT TIME ZONE 'UTC'`, and before/at/after, DST, backlog, cutoff, and concurrency tests pass. Shared historical data and API/Cron role settings remain unverified and must be checked through a separately authorized read-only process before wiring. Preview schedules remain inactive; this specification does not authorize remote deployment or reactivation.

## MODIFIED Requirements

### Requirement: transactional and SMS safeguards are preserved

Scheduled work SHALL call existing Nest domain services for financial changes and SHALL preserve transactional outbox, append-only ledger/audit history, tenant scoping, credit/approval locks, SMS consent/suppression/template validation, message reservation CAS, provider status validation, and bounded retries. Scheduled jobs SHALL NOT create a path to replay historical SMS or directly trust client-supplied financial state. When SMS is disabled, the F10 SMS lane SHALL be skipped before any SMS event is claimed, retried, dead-lettered, or otherwise changed; non-SMS F10 processors SHALL remain independently eligible.

#### Scenario: due credit expiry is scheduled

- **WHEN** F1 processes due lots
- **THEN** it delegates to the existing serializable credit-expiry service and records the same immutable ledger, expiry, and audit rows as the existing flow

#### Scenario: credit-expiry reminder is due

- **WHEN** F2 processes eligible customers
- **THEN** it creates only the unique reminder and transactional outbox intent; delivery is handled separately under existing SMS safety rules

#### Scenario: SMS event is retried after timeout

- **WHEN** a send attempt may have reached the provider but the API lacks a definitive response
- **THEN** the system does not silently retry as if no send occurred; the attempt is retained for idempotent reconciliation/operator review

#### Scenario: pre-cutoff SMS intents exist

- **WHEN** an SMS lane is explicitly enabled by a separately approved environment policy
- **THEN** it requires a valid `SCHEDULED_SMS_NOT_BEFORE` cutoff and claims only `sms.send` intents created at or after that cutoff
- **AND** the application claim path rechecks the cutoff before any state transition

#### Scenario: SMS is disabled and an SMS-only backlog exists

- **WHEN** `SMS_PROVIDER_MODE=disabled` and only `sms.send` events are eligible
- **THEN** the scheduler preflight does not submit an HTTP request for F10
- **AND** the Nest F10 handler skips the SMS processor without claiming, incrementing attempts, retrying, dead-lettering, or changing any SMS/outbox row

#### Scenario: SMS is disabled but non-SMS work is eligible

- **WHEN** `SMS_PROVIDER_MODE=disabled` and due/retryable/stale `fraud.evaluate` or `report.refresh` work exists
- **THEN** F10 processes the eligible non-SMS lane through existing claims and business handlers
- **AND** the SMS lane remains untouched

#### Scenario: the SMS cutoff is absent or invalid

- **WHEN** SMS is not explicitly enabled or its cutoff is absent/invalid
- **THEN** no SMS event is claimed
- **AND** the missing SMS configuration does not block eligible fraud/report processing

#### Scenario: Preview SMS provider is disabled

- **WHEN** `SMS_PROVIDER_MODE=disabled` is configured
- **THEN** no provider call or delivery-report poll occurs from scheduled processing
- **AND** no historical SMS is replayed or terminally altered as a side effect of the disabled mode

## ADDED Requirements

### Requirement: scheduler eligibility preflight is advisory and indexed

F0 and F10 MAY use a read-only PostgreSQL eligibility preflight to avoid an HTTP invocation when no permitted work exists. The preflight SHALL use the same versioned predicates and explicit timestamp semantics as the application handlers, SHALL not claim, lock, mutate, or dead-letter work, and SHALL use supporting indexes validated with query plans. Relevant Nest/Prisma `DateTime` writes use a UTC-naive storage contract; every `timestamptz` reference MUST be converted with `AT TIME ZONE 'UTC'` before comparison to a `timestamp without time zone` value, and indexed columns MUST remain unwrapped. This contract and cross-timezone boundaries are tested locally; shared historical direct-SQL values and API/Cron session settings MUST be verified through a separately authorized read-only process before wiring or deployment. The application transaction and row-lock claim remain authoritative. A false positive may cause a no-op handler call; a false negative may defer work only until the next approved cadence and MUST NOT permanently skip durable work.

#### Scenario: F0 has no due approvals

- **WHEN** an authorized scheduler invocation evaluates `shopcity_scheduler.f0_has_eligible_work(now)` and no `Approval` row has `status = PENDING` and `expiresAt <= (now AT TIME ZONE 'UTC')`
- **THEN** the helper returns false and a future Cron integration may suppress the F0 HTTP request
- **AND** the helper performs no approval or audit mutation
- **AND** the current Preview Cron jobs remain unchanged and inactive until separately authorized

#### Scenario: F0 has due approvals

- **WHEN** at least one pending approval is due, including exactly at `expiresAt` after the supplied instant is normalized to UTC-naive
- **THEN** the read-only helper returns true
- **AND** `expireOverdueApprovals` rechecks eligibility under its existing transaction, deterministic order, batch cap, `FOR UPDATE SKIP LOCKED`, and audit behavior

#### Scenario: F10 has no permitted non-SMS work

- **WHEN** `shopcity_scheduler.f10_has_eligible_non_sms_work(now, threshold)` finds no eligible `fraud.evaluate` or `report.refresh` event and SMS is disabled
- **THEN** the helper returns false even if `sms.send` backlog exists
- **AND** a future Cron integration may suppress F10; the helper is not currently wired into Preview Cron

#### Scenario: preflight database error

- **WHEN** the read-only eligibility function cannot be evaluated
- **THEN** any future Cron caller fails closed for dispatch and leaves all work unchanged
- **AND** operational error reporting must not expose credentials, request bodies, or SMS data

#### Scenario: missed F0 ticks and overlapping sweeps

- **WHEN** one or more F0 ticks are missed and due approvals remain durable, or multiple application sweeps overlap
- **THEN** a later normal F0 invocation catches up through bounded `FOR UPDATE SKIP LOCKED` transactions
- **AND** each approval and corresponding audit effect is applied at most once
- **AND** no per-minute HTTP replay is required

#### Scenario: F10 retries and stale recovery remain eligible

- **WHEN** nonterminal fraud/report work is due, retryable, exhausted at the retry ceiling, or stale in `QUEUED`/`PUBLISHED`
- **THEN** the F10 helper and Nest claim query compare UTC-naive `nextAttemptAt`, `updatedAt`, and `publishedAt` against the same UTC-normalized instant/cutoff
- **AND** before/at/after boundaries are invariant across the tested UTC, Africa/Lagos, Europe/Berlin, Pacific/Auckland, and America/New_York sessions
- **AND** terminal, future-retry, and recent queued/published rows do not cause eligibility

### Requirement: scheduler transport outcomes are correlated to business runs

The system SHALL distinguish `pg_cron` execution, pg_net request submission, HTTP response, Nest `ScheduledJobRun`, and domain-processing outcome. Per-job delivery claims SHALL use an explicit request-ID mapping or equivalent durable correlation key; timestamps and aggregate counts alone are insufficient. Correlation evidence SHALL exclude credentials, request bodies, SMS content, phone numbers, and secret-bearing headers.

#### Scenario: aggregate Cron and HTTP counts differ

- **WHEN** a monitoring window contains unequal counts of Cron executions and HTTP responses
- **THEN** the operator does not assign statuses to individual flows without a request-ID mapping
- **AND** checks `ScheduledJobRun` and flow-specific domain counters before asserting processing success

### Requirement: lightweight scheduler runtime preserves application boundaries

A scheduler-specific NestJS entrypoint MAY omit unrelated application modules but SHALL reuse the existing scheduled-job, approval, credit-expiry, outbox, fraud, report, audit, and Prisma services. It SHALL preserve constant-time scheduler-secret comparison, exact environment checks, bounded request parsing and batches, structured redacted logging, HTTP exception behavior, and Prisma connection reuse/lifecycle. It SHALL not expose unrelated controllers or duplicate domain/financial/SMS business logic.

#### Scenario: scheduler-only function starts

- **WHEN** the scheduler function initializes
- **THEN** it loads only approved scheduler dependencies and one scheduler HTTP surface
- **AND** it does not initialize unrelated session, Supabase client, Redis worker, or customer-facing controllers unless a specific provider is proven necessary

### Requirement: report reconciliation is persistent and starvation-free

Scheduled report reconciliation SHALL use a durable cursor/lease and bounded processing, advance only after successful work, wrap fairly, and recover after lease expiry. A `ReportMaterializationState.status` value alone SHALL NOT be treated as a dirty marker. F7 dirty-state gating SHALL not be enabled until source mutations atomically maintain a versioned dirty marker or equivalent durable work queue. Incremental scope/date refresh SHALL preserve authoritative source data and the existing report calculations.

#### Scenario: legacy report route has more tenants than its batch

- **WHEN** a report sweep has more tenants than the current 10-tenant batch limit
- **THEN** successive calls make bounded forward progress through a persistent cursor
- **AND** no fixed first page is repeatedly rebuilt while later tenants starve

#### Scenario: report rebuild fails

- **WHEN** a tenant rebuild fails
- **THEN** the cursor does not advance past that tenant and a later invocation retries safely

#### Scenario: no reliable dirty marker exists

- **WHEN** the system has only `ReportMaterializationState` status and no atomically maintained dirty version
- **THEN** F7 continues bounded reconciliation without dirty-state skipping

### Requirement: scheduler retirement is evidence-gated

A Vercel Cron, cron-job.org schedule, or worker host SHALL not be removed until its owner, environment, target, cadence, last successful processing evidence, and tested replacement are verified. Preview and Production ownership SHALL be evaluated independently. The intended Supabase-only scheduler state does not itself prove that a legacy owner is redundant.

#### Scenario: duplicate report schedule is discovered

- **WHEN** multiple projects or providers target report materialization
- **THEN** each registration is inventoried by exact environment and owner
- **AND** removal is deferred until a separately approved replacement has completed and its durable cursor/freshness is verified
