# F7 report parity and generation-safety review

Date: 2026-11-30. Candidate base: Release B `b6b6fc9cad65afcca6335edddddc891c194ef3ce`; F7 implementation remains uncommitted and local.

## Verification performed

- Compared `src/modules/reports/report-materializer.service.ts` against the Release B base. The F7 delta adds configuration fingerprinting, lease capture/acknowledgement, a Repeatable Read transaction, bounded serialization/deadlock retry, and reconciliation scheduling. The existing source projections, report-plan builders, delete/insert persistence helpers, and report formula bodies are not changed by this diff; tenant and branch direct refresh continue to use the same tenant-wide advisory lock.
- Earlier exact-lock focused unit tests passed: **4 suites / 57 tests**. After the closeout additions, `src/modules/reports/report-materializer.service.spec.ts` passed **12/12** tests, including deterministic timezone fingerprinting and a New York spring-DST reconciliation boundary check.
- Exact-lock PostgreSQL 16 integration passed: **7/7 tests** after applying all 65 current migrations to a fresh disposable database. It covers initial tenant work, source generation invalidation, UTC-naive timestamps in a non-UTC session, retry fairness/requeue, a stale generation CAS under concurrent committed source DML, and representative report outputs.
- Supplemental populated-rebuild assertions now exercise all seven persisted families in one simple earn fixture: daily financial, cashier daily, customer snapshot, liability bucket, redemption daily (asserted empty for this no-redemption fixture), SMS daily, and materialization state. A separate unit fixture covers populated redemption-summary behavior. `test/report-materialization.int-spec.ts` passed **7/7** after this extension.
- Exact-lock web BFF tests passed: **3 suites / 24 tests**. Root and web production builds passed.

## What this does and does not prove

The diff and tests support that this F7 change preserves the existing materialization formulas for the exercised cases and that a generation race cannot be acknowledged as clean. They do **not** constitute a historical-output golden comparison against the pre-F7 materializer for representative real tenant data.

The current populated integration fixture asserts `ReportDailyFinancialSummary`, `ReportCashierDailySummary`, `ReportCustomerSnapshot`, `ReportLiabilityBucket`, an empty `ReportRedemptionDailySummary`, `ReportSmsDailySummary`, and `ReportMaterializationState`. This is a small synthetic source fixture, not a populated historical-output golden comparison; populated redemption parity is covered only by focused unit scenarios. Not every source/output dependency and transition is represented by one end-to-end fixture. The stale-generation integration case exercises the database compare-and-set under concurrent committed source DML; it does not run the whole materializer while forcing a concurrent update and then prove every prior output row was preserved after rollback.

Still unproven: historical/golden parity against pre-F7 outputs; full redemption/approval/allocation/restoration/fraud/audit combinations across all six summary tables; branch/customer/card/receipt scope moves; source transaction rollback; materializer crash/replay and lease expiry across the full workflow; and all seven output families across date, configuration, and lifecycle boundaries. No production-like historical report data was read.

## Decision

**Parity and stale-generation safety: improved but still partial local evidence.** The current tests exercise every persisted family in a small scenario and the targeted generation-race case passes, but no historical/golden comparison or broad populated seven-family lifecycle matrix exists. Preserve the candidate and keep F7 eligibility/deployment off. Complete the owner-approved historical comparison and remaining rollback/scope-transition/replay cases before reconsidering activation.
