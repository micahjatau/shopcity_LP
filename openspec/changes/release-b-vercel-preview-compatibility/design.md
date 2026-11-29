# Design: Release B Vercel Preview compatibility

## BFF to protected Preview API

The API and web app remain independent Vercel projects. The frontend server-side catch-all BFF is the only place that sends Vercel's `x-vercel-protection-bypass` header. The server-side environment names are `SHOPCITY_API_PROTECTION_BYPASS_TOKEN` and `SHOPCITY_API_TRUSTED_ORIGIN`; the latter is a canonical HTTPS origin and must exactly match the resolved API origin (`SHOPCITY_BACKEND_URL` or `SHOPCITY_API_BASE_URL`). A Preview call fails closed before opening a socket if the Vercel deployment environment is not Preview, either setting is absent/invalid, or the origins differ. The token is not a `NEXT_PUBLIC_*` value and is never selected from request headers, query parameters, paths, cookies, or browser input.

Local and test deployments do not require or send this token. Production does not use the Preview bypass token; deployment protection remains enabled for Preview deployments. Existing BFF shared identity headers are constructed independently and unchanged. The browser request header allowlist remains explicit and does not allow the Vercel bypass header. The current native HTTP(S) transport does not follow redirects; this is made an explicit tested invariant. Do not add redirect-follow behavior or `x-vercel-set-bypass-cookie`.

The BFF's existing base URL resolver continues to reject non-HTTPS remote targets, URL credentials, paths, query strings, fragments, and local deployed targets. The exact trusted-origin equality adds protection against leaking the bypass token if the configured backend target is changed to another HTTPS host.

## Scheduler ownership and legacy report endpoint

Supabase `pg_cron` remains the intended sole scheduler for F0–F10 and dispatches to `POST /api/v1/internal/scheduled-jobs`. The root Vercel `crons` entry for `GET /api/v1/cron/report-materialization` is removed in this code baseline. The legacy report endpoint returns `410 Gone` without reading `CRON_SECRET`, querying tenant rows, or invoking the sweep. Keep `src/jobs/report-materialization.worker.ts` and `ReportMaterializerService` because Supabase F7 uses the materializer; do not remove the worker as rollback code in this change.

Historical source docs record a cron-job.org five-minute schedule, and the legacy outbox Cron endpoint `/api/v1/cron/process-outbox` remains in source. Neither external scheduler state nor remote Vercel Cron state is freshly inspected here. The API endpoint removal/root config change is not proof that external jobs were disabled. Owner verification and retirement of every external/non-Supabase scheduler is a rollout prerequisite; do not claim Supabase is the live sole scheduler until verified. No schedules are created, edited, or activated.

The legacy `CRON_SECRET` remains in the environment manifest for the separate outbox Cron endpoint. New Supabase scheduler calls use the existing environment-specific `SCHEDULER_SECRET` and `SCHEDULER_ENVIRONMENT` contract and do not reuse `CRON_SECRET`.

## Supabase Cron transport authentication

For Supabase Cron HTTP calls to a deployment-protected Preview API, send both:

1. `x-vercel-protection-bypass` with a dedicated API-project automation token, so Vercel admits the transport; and
2. `Authorization: Bearer <SCHEDULER_SECRET>` plus the exact `x-shopcity-scheduler-environment` value, so Nest authenticates the job and environment.

These credentials have distinct purposes, are unique per environment, and must be stored in Supabase Vault, never in migrations or schedule SQL literals. The scheduled URL is a fixed, owner-reviewed API origin and path, not caller-supplied input. The Vercel bypass value is not a substitute for Nest scheduler authorization. Vercel automation bypass tokens are project-scoped across deployments, so exact-origin pinning restricts where this code sends the token but does not narrow Vercel's token scope if it is stolen; use a dedicated revocable secret and rotate/revoke on exposure. Do not put credentials in query parameters.

Supabase's current pg_net security guidance states that queued request URLs, headers, and bodies are temporarily stored in `net.http_request_queue`, and any database role able to use pg_net can read queued headers; Vault encrypts at rest but not after the value is materialized as a request header. Review project role access and request/response retention, restrict operational visibility as far as the platform permits, use dedicated revocable credentials, avoid unnecessary queue/response exports, and rotate/revoke immediately on exposure. This risk is a deployment gate, not a claim that Vault alone hides pg_net request headers. `net._http_response` is transport evidence only; verify Nest `ScheduledJobRun` and domain evidence for completion.

## Vercel topology, environment isolation, and Node

Retain two standalone projects: API root `./` using the existing Node function configuration, and frontend root `apps/web` using Next.js. Do not adopt Vercel Services, containers, or a shared deployment. Set both projects to Node.js 22.x. `master` remains the Production branch unless separately authorized; the Release B candidate branch is Preview-only. Keep Vercel Deployment Protection enabled.

Preview and Production each require separate API databases, Redis/session/CSRF/POS keys, BFF shared secrets, scheduler secrets, SMS configuration, and (for Preview BFF calls) API protection bypass token. Preview SMS must be explicitly `disabled`; development cashier/session, WebAuthn development enrollment, preview enrollment, and fake-SMS production overrides must be false or absent. Never copy Production credentials or data into Preview. Do not expose any server-only setting through `NEXT_PUBLIC_*`.

`docs/release-evidence/release-b-vercel-preview-compatibility.md` records the full names-only manifest, exact-branch/exact-SHA gate, safe setup steps, historical scheduler inventory, and evidence limits. The rule is a local owner-run artifact only; it does not change Vercel Git settings or deploy.

## Test approach

Use deterministic test-only tokens and mocked HTTP(S) transports. Verify valid Preview header construction and exact destination, pre-network fail-closed behavior, browser forgery resistance, no redirect forwarding, local no-token operation, legacy report 410/no side effects, absence of root and frontend Cron declarations, Preview/Production environment mismatch rejection, and Node 22 declarations/build assumptions. Existing session, CSRF, cookies, CORS, tenant/POS behavior remains covered by the unchanged focused proxy tests.
