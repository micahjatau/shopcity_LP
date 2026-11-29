# Release B: Vercel Preview compatibility and scheduler authority

## Why

The standalone frontend BFF calls a separately deployed, deployment-protected API. A protected Preview API rejects BFF calls unless Vercel's automation bypass token is supplied. The token must remain server-only and must never be forwarded to a caller-controlled origin or across redirects. Separately, the frozen API Vercel configuration still declares a report-materialization Cron, while Supabase is the intended sole scheduler. Historical docs also describe a cron-job.org schedule and a public legacy report Cron endpoint.

## What changes

- Add a Preview-only Vercel protection bypass header to server-side BFF calls, bound to an exact trusted API origin and fail-closed on missing/mismatched configuration. Do not follow redirects or expose the token to browser code.
- Preserve BFF shared-secret behavior, auth-origin checks, sessions, CSRF, cookies, CORS, tenant isolation, POS device authentication, and local development.
- Remove the root Vercel Cron declaration and formally deprecate its report-materialization endpoint with `410 Gone`; retain the worker service used by Supabase F7.
- Document the remaining legacy worker/cron-job.org/outbox endpoint references and require owner verification of external scheduler state before any rollout.
- Record a complete names-only environment manifest, Preview/Production isolation and setup guidance, Supabase Cron authentication requirements, and an exact-branch/exact-SHA Preview deployment allow rule.
- Keep the two standalone Vercel projects, use Node.js 22.x, retain `master` as Production, keep deployment protection enabled, and leave all remote settings/schedules unchanged.

## Scope

Local code, tests, OpenSpec, and deployment documentation only. No push, deployment, secret rotation, migration, remote scheduler inspection/change, schedule activation, account transfer, or Production operation is included. Release A remains the parent commit and is not amended.

## Acceptance

- Preview bypass is attached only to an HTTPS API URL whose canonical origin exactly equals the separately configured trusted API origin; missing or inconsistent Preview config fails before network access.
- Browser-supplied bypass values are ignored; the secret is never placed in a URL, response, or log. A 3xx response is relayed without following it.
- Local development does not require a Vercel token and retains the existing BFF behavior.
- The root Vercel config has no `crons`; the report legacy route performs no work and returns 410. Supabase's authenticated internal scheduler route and F7 implementation remain unchanged.
- Tests cover security, scheduler ownership, environment isolation, and Node 22 project/build assumptions.
- No secret values or live environment values are committed or fetched.
