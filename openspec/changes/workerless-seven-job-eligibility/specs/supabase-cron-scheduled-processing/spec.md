## ADDED Requirements

### Requirement: Seven-job conditional dispatch

The existing seven Supabase Cron identities MUST remain the sole scheduling authority. A command MAY skip its existing HTTP invocation only on an exact positive proof of no eligible work from a reviewed helper. Helper errors, permission errors, target mismatches, fingerprint mismatches, or unrecognized command shapes MUST fail closed. A true gate MUST invoke exactly the preserved original request expression and return/correlate its request ID.

#### Scenario: Exact safe transform

- **WHEN** a separately authorized operator reviews a current inactive job with matching exact ID/name/schedule/target/fingerprint and one recognized original dispatch expression
- **THEN** only the approved condition may be inserted; auth, payload, target, cadence, and dispatch expression are unchanged.

#### Scenario: Double wrap or command drift

- **WHEN** a helper wrapper already exists, the command is nested/double-wrapped, has multiple dispatches, or any expected metadata differs
- **THEN** transformation refuses to proceed and requires manual review.

#### Scenario: False/true/error gate

- **WHEN** eligibility is false, true, or errors
- **THEN** false yields no HTTP call; true invokes one original call and preserves its request ID; error yields no HTTP call and surfaces failure.

#### Scenario: Request completion evidence

- **WHEN** Cron submits a request or a request is dropped
- **THEN** evidence distinguishes Cron run, pg_net request/response, application `ScheduledJobRun`, and business-domain result; subsequent eligibility/recovery handles durable missed work. Transport success alone is not business success.

#### Scenario: Emergency disable and rollback

- **WHEN** separate owner authorization permits future rollout
- **THEN** jobs remain inactive through migration/deployment, are reactivated progressively one at a time, can be emergency-deactivated, and can be restored to securely retained prior definitions. This requirement grants no operational authority.
