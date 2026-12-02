## Discovery and specification

- [x] Audit Release B, existing F7 source, report dependencies/outputs, callers, scheduler semantics, prior evidence, and current tests.
- [x] Record fresh GitNexus impact and current architecture gaps.
- [x] Specify transactional invalidation, race-safe watermarks, bounded incremental processing, date/config reconciliation, fairness/recovery, and fail-closed F7 behavior.
- [x] Record the known relation/field-to-output dependencies and application writer families, including the limitations for external/privileged writers.
- [ ] Complete an exhaustive owner-reviewed relation/field-to-output and writer-path matrix including raw SQL, scripts, callbacks, triggers/functions, external sources, trigger bypass, and restore/DDL paths.
- [ ] Review migration/trigger design, role/security exposure, lock behavior, and write amplification with the database owner.

## Implementation

- [x] Add durable tenant generations, transaction-coalesced invalidation triggers for enumerated source relations, and atomic old/new-scope invalidation for known DB DML; exhaustive writer proof remains open.
- [x] Add tenant-level full rebuild with atomic report-output/generation CAS acknowledgement. This is not row/date-bounded incremental report math; representative large-tenant bounds/benchmarks remain open.
- [x] Add configuration fingerprinting and next-local-date/24-hour reconciliation; full DST/date/lifecycle parity remains open.
- [x] Add durable leases, fair claims, exponential retry/backoff, safe failure categories, threshold logging, audited owner requeue, and fallback-cursor advancement.
- [x] Add default-off advisory F7 eligibility and authoritative full-materializer fallback on helper/claim uncertainty; keep the eligibility flag disabled until owner review.
- [x] Keep F8 unconditional and leave financial source, audit, and SMS dispatch logic unchanged.

## Verification and release evidence

- [x] Add focused unit and Postgres integration coverage for transaction-coalesced source invalidation, concurrent invalidation/CAS, UTC timestamps under a non-UTC session, fair retries, and owner recovery.
- [ ] Add explicit rollback, tenant/branch/customer/card scope-move, replay/crash-recovery, and exhaustive trigger-bypass integration cases.
- [ ] Prove report-output parity and date/DST/config boundary correctness for all seven output families.
- [ ] Add F7-specific comparative benchmarks with realistic source cardinalities, cold/warm/dirty/no-work paths, SQL plans, write amplification, and failure/recovery cases.
- [ ] Run report, scheduler, outbox, financial, SMS-disabled, F8, build/typecheck/lint, and full integration regressions.
- [x] Record local migration/tracker evidence and explicit no-shared-apply status; preserve the combined Release A/B manifest and Preview NO-GO handoff.
- [ ] Complete backup/restore rehearsal, refresh final migration checksum, obtain owner-only Preview plan, and run `detect_changes` before any later commit.
- [ ] Obtain required source-coverage and database security review before considering any F7 gate enablement.
