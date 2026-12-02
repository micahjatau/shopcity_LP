## Phase 1 — Specify and inventory

- [x] 1.1 Record the Release A base, preserve the original worktree, and create a separate Release B branch.
- [x] 1.2 Select the Supabase Cron and report-materialization scheduling specs; identify the historical Vercel and cron-job.org conflict.
- [x] 1.3 Run GitNexus impact analysis for the BFF URL resolver, proxy request path, and legacy report Cron controller; record risk before editing.
- [x] 1.4 Inventory source references to Vercel Cron, cron-job.org, legacy workers, and external scheduler configuration without inspecting or changing remote state; record historical/unknown states in the Release B evidence doc.

## Phase 2 — Implement local compatibility changes

- [x] 2.1 Add a Preview-only, server-side Vercel bypass resolver bound to an exact trusted HTTPS API origin; fail closed before network access on any mismatch.
- [x] 2.2 Add the bypass header only from server configuration; preserve existing auth/BFF/session/CSRF/cookie/CORS/POS behavior and do not follow redirects.
- [x] 2.3 Remove the root Vercel Cron and deprecate the legacy report-materialization endpoint with 410/no side effects; retain the F7 materializer and Supabase scheduler path.
- [x] 2.4 Reconcile the ADR/architecture deployment docs with the Supabase-only schedule baseline, retaining explicit unknowns for unverified external schedulers.
- [x] 2.5 Keep the Vercel topology standalone and Node 22.x; do not edit remote project settings or Production branch configuration.

## Phase 3 — Verification, environment manifest, owner rule

- [x] 3.1 Add focused security tests for origin pinning, missing/mismatched config, browser forgery, redirect non-following, and local behavior.
- [x] 3.2 Add scheduler ownership/deprecation, Preview/Production isolation, and Node 22 acceptance tests.
- [x] 3.3 Publish the names-only API/frontend/Supabase environment manifest and setup/rotation guidance; include pg_net request-queue credential visibility.
- [x] 3.4 Prepare a local exact-branch/exact-final-SHA Preview allow rule in the owner handoff artifact; keep it unapplied and do not push or deploy.
- [x] 3.5 Run focused tests, type/lint/build/OpenSpec checks and GitNexus change detection; verify A/B worktree isolation and no remote side effects. Targeted tests/build/typechecks pass, focused OpenSpec validation passes, repo-wide validation completes with existing warnings, and GitNexus staged scope is HIGH (33 files/99 symbols/14 BFF flows), reviewed and recorded.
