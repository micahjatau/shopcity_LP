# F7 calendar and timezone review

Date: 2026-11-30. Candidate base: Release B `b6b6fc9cad65afcca6335edddddc891c194ef3ce`; F7 changes remain uncommitted/local.

## Local checks

- The focused PostgreSQL 16 integration suite passed **7/7**. It explicitly sets a transaction session timezone to `America/New_York` while claiming/reconciling F7 timestamps, verifies UTC-naive lease/attempt fields, and updates a branch timezone to verify source invalidation.
- Report-materializer unit coverage verifies business-date bucketing with branch timezone and expiry evidence across a business-date boundary. The main integration scenario also checks Lagos business-date grouping.
- A no-database local probe at `/tmp/f7-dst-probe.cjs` invoked the existing `ReportMaterializerService.rebuildTenant` path with a mocked transaction and captured its computed next-reconciliation timestamp for `America/New_York`. In all cases it was within one second of the expected local midnight and the formatted local date changed across the scheduled boundary:

| Transition             | Observed UTC schedule      | Expected UTC boundary      | Result    |
| ---------------------- | -------------------------- | -------------------------- | --------- |
| Spring forward, before | `2026-03-08T05:00:00.878Z` | `2026-03-08T05:00:00.000Z` | Pass, <1s |
| Spring forward, after  | `2026-03-09T04:00:00.768Z` | `2026-03-09T04:00:00.000Z` | Pass, <1s |
| Fall back, before      | `2026-11-01T04:00:00.768Z` | `2026-11-01T04:00:00.000Z` | Pass, <1s |
| Fall back, after       | `2026-11-02T05:00:00.878Z` | `2026-11-02T05:00:00.000Z` | Pass, <1s |

The sub-second offsets are consistent with the helper's binary search stopping once the remaining interval is at most one second; the check verified the local date changed at the returned time. This probe did not access a database or alter candidate source.

## Supplemental deterministic unit evidence

`ReportMaterializerService` now has exact-lock unit coverage for (a) a stable 64-character F7 configuration fingerprint that changes when `SHOPCITY_TIMEZONE` changes, and (b) scheduling the next New York local midnight from `2026-03-08T06:30Z` across the spring-forward transition. The computed timestamp is asserted within one second of `2026-03-09T04:00:00Z`. The focused report-materializer unit suite passed **12/12**; `test/report-materialization.int-spec.ts` passed **7/7** on disposable PostgreSQL 16 after all 65 migrations. The integration suite also exercises a non-UTC database session and a next-local-day liability boundary.

## Remaining calendar evidence

No leap-day/month-end matrix, arbitrary configured timezone inventory, DST-sensitive populated report-output golden comparison, tenant/branch lifecycle move test, or all-seven-output date/configuration matrix was run. These tests establish a local fingerprint and New York next-midnight boundary, not a complete transition matrix, business-calendar policy, or freshness SLA.

**Assessment: improved but partial local timezone/DST evidence; full calendar acceptance remains open.** Keep F7 eligibility disabled and deployment NO-GO pending the broader date/configuration/output-family matrix.
