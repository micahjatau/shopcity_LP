# F7 durable report freshness and fair materialization

## Why

Release B retires the Vercel report Cron but leaves F7's Nest materializer unconditional. Existing `ReportMaterializationState` records completion time and `asOf`, not source freshness. A freshness gate based on recent completion, an explicit `report.refresh` event, or the scheduler cursor can therefore skip stale reports. Existing cursor advances only after success, which preserves failed work but lets one permanently failing tenant starve later tenants.

## Scope

Specify and implement an opt-in F7 eligibility optimization backed by durable source-version invalidation and date-grained deterministic materialization. Cover every report dependency and every writer, including API, workers, callbacks, scripts, and database functions/triggers. Add durable retries and bounded fairness. Keep the Nest materializer authoritative and fail closed to unconditional F7 processing unless dependency coverage and freshness are proven.

## Non-goals

- No F8 eligibility gate; F8 remains unconditional.
- No changes to financial ledger/approval/settlement authority, confirmed financial history, SMS dispatch/provider policy, or disabled-SMS protections.
- No Preview/Production deployment, migration execution, Cron/schedule activation, secret change, SMS dispatch, or financial mutation in this proposal.
- No claim that local benchmarks prove hosted CPU or cost savings.

## Release state

This is a new, unimplemented reporting change. It is separate from and must not amend Release A (`591ff1251ff3960dd60d473698f0eb0a606cc993`) or Release B (`b6b6fc9cad65afcca6335edddddc891c194ef3ce`). Keep both commits intact. Candidate release remains NO-GO until all tasks and acceptance evidence pass.
