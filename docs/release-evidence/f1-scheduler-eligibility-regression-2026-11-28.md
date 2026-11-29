# F1 credit-expiry scheduler eligibility — local evidence

Date: 2026-11-28. Candidate branch/worktree: `optimization/workerless-seven-job-2026-11-28` at certified local base `a6b1a3ff` plus F0/F10 overlay. This is disposable-local evidence only; no shared database, migration, schedule, or remote system was accessed. Prior F1 recertification evidence remains untouched.

## Predicate and implementation

The authoritative `CreditExpiryService.lockDueLots` selection is global across tenant rows, bounded by caller batch size, ordered by `expiresAt`, `earnedAt`, and `id`, and filters exactly `remainingAmountKobo > 0 AND expiresAt <= input.now`. It uses `FOR UPDATE SKIP LOCKED` within the existing serializable transaction. Nest remains responsible for system actor resolution, confirmed integer-kobo expiry debit, immutable `CreditExpiry` evidence, balance decrement, audit, duplicate constraints, and bounded serialization retries. The advisory function does not read ledger state to mutate anything, lock/claim rows, or suppress inconsistent positive-balance due rows.

Added to the candidate's local scheduler-eligibility migration:

- `shopcity_scheduler.f1_has_eligible_work(p_now timestamptz)`, `STABLE SECURITY INVOKER`, fixed `search_path=pg_catalog`, fully qualified `public.CreditLot`, UTC-normalized parameter, and boolean `EXISTS` using the exact due predicate.
- `CreditLot_scheduler_expiry_due_idx` on `(expiresAt, earnedAt, id)` with `remainingAmountKobo > 0` partial predicate to support global bounded oldest-due scanning.
- Function `EXECUTE` is granted only to the existing Cron role `postgres`, revoked from `PUBLIC` and the non-owner app roles in the migration pattern. No Cron command was changed to call it.

Source review discovered F1's existing raw query compared a naive `expiresAt` to Prisma's `timestamptz` Date bind without the established UTC normalization. `lockDueLots` now normalizes only the reference value with `(${input.now}::timestamptz AT TIME ZONE 'UTC')`; the indexed column remains bare and the financial predicate/order/locks/transaction are unchanged.

## Validation performed

All database tests used disposable PostgreSQL 16 Testcontainers; the new migration was applied by the Prisma migration runner in those containers only.

- `jest src/modules/credit-expiry/credit-expiry.service.spec.ts --runInBand`: **14/14 passed**, including sanitized failure-stage behavior and bounded transaction conflict retries.
- `jest test/credit-expiry.int-spec.ts test/credit-expiry-invariants.int-spec.ts --config ./test/jest-int.json --runInBand` (test-only `TERMII_SENDER_ID=OEAlert`): **2 suites, 11/11 tests passed**.
- The added integration matrix ran UTC, Africa/Lagos, Europe/Berlin, Pacific/Auckland, and America/New_York against spring/fall DST transition instants. At each instant it verified helper false at `expiry-1ms`, true at the inclusive expiry boundary, Nest expiry of exactly one lot, and helper false at `expiry+1ms`. Database session timezone was asserted for each client.
- A missed daily run two days after a lot's expiry remained eligible and Nest caught it up. Duplicate execution found no eligibility after the first sweep. Existing concurrent redemption-vs-expiry Testcontainers coverage was extended to assert eligibility before and after; exactly one of redemption allocation or expiry evidence won, and remaining balance reached zero.
- Existing unit stage-failure tests and serializable retry test cover partial transaction failure/retry. Existing full/partial lot tests preserve remaining-balance amount. All financial effects remain in Nest's transaction.
- `EXPLAIN (ANALYZE, BUFFERS)` for the matching ordered query with `enable_seqscan=off` produced an `Index Only Scan` using `CreditLot_scheduler_expiry_due_idx`, 1 shared buffer hit, 0 heap fetches, planning time 1.525 ms and execution time 0.087 ms on the tiny synthetic fixture (0 rows returned). This is **forced index-usability evidence only**, not a natural-plan or representative-volume benchmark; planner/row-volume evidence on representative restored data remains outstanding.
- `prisma validate` passed; focused Prettier check on changed TypeScript passed; `git diff --check` passed.
- Post-change GitNexus `lockDueLots`: **LOW**, 10 impacted symbols, one direct caller, scheduled-job `execute` flow. Candidate-wide `detect-changes --scope all`: **HIGH**, 12 files, 48 symbols, 10 affected flows, largely due to the F0/F10 overlay relative to the certified base. It includes outbox/fraud and scheduler flows and must be reviewed as a broad baseline before further increments; no HIGH/CRITICAL symbol-specific F1 impact was reported.

## Limitations / disposition

- No large-table natural `EXPLAIN (ANALYZE, BUFFERS)` or runtime-cost benchmark is claimed.
- This integration run uses synthetic fixture data; it does not establish shared historical timestamp semantics, shared writer behavior, or shared migration safety.
- The function is advisory and unwired. It cannot be used to activate or alter any job. F1 Preview remains inactive and deployment remains NO-GO.
