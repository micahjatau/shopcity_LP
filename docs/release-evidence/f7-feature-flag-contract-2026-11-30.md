# F7/F8 feature-flag contract check

Date: 2026-11-30. Candidate base: Release B `b6b6fc9cad65afcca6335edddddc891c194ef3ce`; local candidate only.

## Observed contract

- `SCHEDULED_F7_ELIGIBILITY_ENABLED` is a Joi boolean with explicit string `true`/`false` parsing and default `false` (`src/config/env.validation.ts`). Invalid values fail validation; `src/config/env.validation.spec.ts` also bounds the F7 execution budget to 240,000 ms.
- When the flag is off, `ScheduledJobsService` does not call the advisory eligibility helper. It attempts one durable tenant claim; if no tenant is claimable, it uses the unconditional tenant fallback cursor. A safety deadline may defer work when less than the minimum safe transaction/finalization budget remains; that is not a no-work eligibility skip.
- When the flag is on, the scheduler skips only when the SQL helper returns no eligible work. A helper error falls back to unconditional processing. A claim or coverage uncertainty also falls back rather than treating the tenant as clean.
- F8 is a separate switch branch to `captureNextPilotSnapshot`; it does not use the F7 eligibility flag/helper.

## Exact-lock test evidence

- `src/config/env.validation.spec.ts`: default-off, explicit true, invalid boolean, and budget bounds are asserted.
- `src/modules/scheduled-jobs/scheduled-jobs.f7-deadline.spec.ts`: default-off claim, no-claim full fallback, enabled clean skip, helper-error fallback, tenant-failure cursor advance, retry category, and alert threshold are asserted.
- `src/modules/scheduled-jobs/scheduled-jobs.service.spec.ts`: F7 claim and distinct F8 flow are covered.
- The exact-lock focused root run passed **4 suites / 57 tests**. No Preview/Vercel environment variable was read or changed.

## Decision

The code contract and local tests match the required default-off/unconditional-F8 behavior. **Do not enable F7 eligibility**: the database trigger-attestation/privilege blockers in `f7-db-security-concurrency-review-2026-11-30.md` remain, and local flag tests do not establish safe hosted role coverage. Keep all Preview schedules inactive and F8 unconditional.
