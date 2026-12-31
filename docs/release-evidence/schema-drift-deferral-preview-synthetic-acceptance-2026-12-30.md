# Preview synthetic acceptance schema-drift deferral

**Date:** 2026-12-30

**Scope:** Synthetic notification-preference acceptance for the existing ShopCity Preview test tenant only.

## Owner-approved disposition

The owner approved deferring the previously observed non-empty Prisma schema diff for this bounded Preview acceptance. The diff remains unresolved; this record does not claim that Prisma and the deployed database schema are equivalent. The deferral authorizes no migration, DDL, `prisma db push`, destructive seed, or Production operation.

No migration was rerun for this task. Preference persistence uses the existing notification-preference schema. The synthetic adapter remains restricted to SMS, Email, and None, with `SYNTHETIC_PREVIEW:` provenance. Synthetic evidence cannot create WhatsApp consent, withdrawal, re-enrollment, SMS-fallback authorization, or P6 authorization.

## Safety conditions retained

- Exact Preview environment, Optimization branch, candidate SHA, effective Preview database identity, and authenticated tenant equality remain mandatory adapter gates.
- P4B/P4D and synthetic evidence flags are Preview-branch scoped only.
- Messaging providers remain disabled; no provider request is made.
- All Preview schedulers remain inactive; the 31 pending SMS events are preserved.
- Production and `master` are untouched.

Hosted CI, Redis isolation evidence, and Preview deployment details are recorded only after their corresponding checks complete.

## Verification status (2026-12-31)

- Code commit `997a155d9b73d31696b02bbf1a33c017023ef6a5` is present on both `integration/synthetic-preview-p4f-20261228` and `optimization/release-b-vercel-bff-2026-11-29`.
- Codespace checks passed: 58 focused Jest tests, targeted ESLint, TypeScript typecheck, and formatting.
- Exact-SHA hosted CI passed on both branches: Integration run `52865356477`; Optimization run `52870491952`. Frontend visual tests had unrelated flaky failures on earlier attempts and passed on reruns; all jobs are green for the candidate SHA.
- Vercel's read-only inventory confirms the Preview API has a branch-scoped `DATABASE_URL` and a Preview-scoped `REDIS_URL`; values are marked sensitive and were not printed. The new synthetic evidence allowlist variables are not present in the current Preview inventory. No deployment exists for this candidate SHA.
- The effective database project, actual Redis endpoint isolation, and current values of the P4B/P4D gates remain unverified because Vercel withholds their values and no authenticated runtime attestation was available. Vercel Authentication remains enabled. No synthetic config was added, no Preview deployment was attempted, and no preference writes were made.

**Release gate:** do not deploy or enable synthetic capture until the owner provides non-secret proof of the effective Preview database identity and dedicated Redis isolation, or authorizes an existing protected, read-only runtime verification path.
