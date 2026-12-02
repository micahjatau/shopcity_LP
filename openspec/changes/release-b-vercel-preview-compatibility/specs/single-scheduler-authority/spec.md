# single-scheduler-authority Specification

## ADDED Requirements

### Requirement: Supabase is the only configured background schedule authority

The application release configuration MUST NOT declare a Vercel Cron for report materialization. The legacy report-materialization Cron endpoint MUST be formally deprecated and MUST NOT perform work. Supabase's authenticated internal scheduled-jobs contract and report-materialization service MUST remain available for the intended F0–F10 schedule path.

#### Scenario: Inspect Vercel project config

- **WHEN** the root API or frontend Vercel configuration is checked
- **THEN** neither configuration declares a Cron schedule

#### Scenario: Call deprecated legacy report endpoint

- **WHEN** any caller requests the legacy report-materialization route
- **THEN** it receives `410 Gone` and no database lookup or materialization is performed, regardless of `CRON_SECRET`

#### Scenario: Supabase scheduler contract remains intact

- **WHEN** Supabase Cron dispatches an approved job to the internal scheduled-jobs endpoint
- **THEN** the existing environment-specific scheduler bearer and environment headers remain required; Vercel bypass transport authentication is separate and does not replace them

#### Scenario: Verify historical/external scheduler state

- **WHEN** a release owner prepares any environment rollout
- **THEN** they inventory Vercel, cron-job.org, legacy outbox Cron, worker hosts, and other external schedules and verify each active owner before claiming Supabase is the live sole scheduler

### Requirement: Schedule requests do not disclose credentials through configuration artifacts

Vercel bypass and scheduler secrets MUST be stored as environment/Vault secrets and MUST NOT appear as literals in migration files, schedule SQL, browser-visible settings, or deployment evidence. Operators MUST account for pg_net's temporary request-queue visibility when assessing secret exposure.

#### Scenario: Protected Preview API dispatch

- **WHEN** Supabase Cron dispatches to a deployment-protected Preview API
- **THEN** it supplies a Vault-backed Vercel bypass header and separate scheduler Authorization/environment headers to the fixed trusted API origin
