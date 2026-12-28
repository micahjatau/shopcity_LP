# Tasks

- [x] Add authenticated Help Centre route and role-filtered article rendering.
- [x] Add responsive search, role filtering, article steps, and related article links.
- [x] Rename shell Help & Training entry to Help Centre.
- [x] Expand guide catalog against current cashier, supervisor, and administrator route inventory.
- [x] Add/execute unit regression tests for role visibility, restricted article lookup, and search.
- [x] Run web typecheck, targeted lint, and relevant unit tests.
- [x] Verify role-scoped index/search, allowed and restricted direct article paths, anonymous redirect, and desktop/mobile layouts with a local synthetic-session backend against the production build; capture six role/viewport screenshots.
- [x] Complete the web production build; `/help/[[...path]]` is dynamically rendered. One pre-existing `supervisor-flagged-activity.tsx` hook-dependency warning remains.
- [x] Record the approved Help Centre UI review and Preview infrastructure evidence; retain authenticated remote role-gate verification as pending manual acceptance.
- [x] Record route-to-guide coverage and the source-level behavior audit in `docs/development/help-centre-workflow-audit.md`.
- [x] Verify all seven existing Cashier guides against current application source and preserve every URL/title.
- [x] Refine the structured article schema to support ordered, optional workflow blocks and sections while retaining legacy rendering for non-Cashier guides.
- [x] Apply final content and visual refinements to Capture a purchase and migrate the remaining six Cashier guides without editing Supervisor or Administrator guide data.
- [x] Verify structured search, role filtering, related links, and responsive article rendering; run relevant web checks and capture desktop/mobile screenshots for review.

## Adopt the structured guide design across all roles

- [x] Audit all 30 guides against the actual UI routes/components, role permissions, validation, approval flow, outcomes, and consequential actions; mark claims as unverified when source evidence is unavailable.
- [x] Migrate the 9 Supervisor and 14 Administrator guides to structured content without changing any of the 30 guide categories, slugs, titles, permissions, or URLs.
- [x] Preserve the approved seven Cashier guides and refine any source-evidence gaps found in their outcome or consequence claims.
- [x] Add exhaustive guide/role direct-URL tests, search coverage for structured blocks, and regression coverage for role-scoped related navigation.
- [x] Update the workflow audit with per-guide evidence, validation results, and remaining external/API verification limits.
- [x] Run the relevant web tests, typecheck, lint, formatting, production build, and desktop/mobile browser checks.
- [x] Verify the latest Preview deployments and API readiness, record the SSO/manual-acceptance limitation and stale branch alias, and leave environment/auth/deployment settings unchanged.
- [x] Inspect and push verified Help Centre/OpenSpec implementation changes to the existing optimization branch without merging to master or deploying to Production.

## Post-implementation manual acceptance

- [ ] Verify authenticated `/help` and role-gated direct articles on the latest Preview deployment (`https://shopcity-4ye7h139x-shop-city.vercel.app`) with an authorized staff session. Do not use deployment-protection bypass credentials; the optimization-branch alias remains on the older `bfcffae6` deployment.
