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
