# Tasks

- [x] Add authenticated Help Centre route and role-filtered article rendering.
- [x] Add responsive search, role filtering, article steps, and related article links.
- [x] Rename shell Help & Training entry to Help Centre.
- [x] Expand guide catalog against current cashier, supervisor, and administrator route inventory.
- [x] Add/execute unit regression tests for role visibility, restricted article lookup, and search.
- [x] Run web typecheck, targeted lint, and relevant unit tests.
- [x] Verify role-scoped index/search, allowed and restricted direct article paths, anonymous redirect, and desktop/mobile layouts with a local synthetic-session backend against the production build; capture six role/viewport screenshots.
- [x] Complete the web production build; `/help/[[...path]]` is dynamically rendered. One pre-existing `supervisor-flagged-activity.tsx` hook-dependency warning remains.
- [x] Record manual UI acceptance of the GitHub-triggered Vercel Preview; retain the limitation that authenticated remote role-gate checks were not run because the deployment is SSO-protected.
- [x] Record route-to-guide coverage and the source-level behavior audit in `docs/development/help-centre-workflow-audit.md`.
