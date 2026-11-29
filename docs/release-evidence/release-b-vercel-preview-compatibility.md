# Release B — Vercel Preview compatibility and scheduler authority

**Status:** Local implementation/evidence only. No push, deployment, migration, remote Vercel setting change, secret rotation, Supabase schedule edit/activation, or Production action was performed. This document contains environment-variable names only; no secret values were fetched or recorded.

## Topology and release baseline

- Keep two standalone Vercel projects: API project root `./` using `api/index.ts` and `@vercel/node`; frontend project root `apps/web` using Next.js. Do not use Vercel Services, containers, or container bindings.
- Pin the root API package and `apps/web` package to Node.js `22.x`. Repository CI and Docker already use Node 22. The Vercel project runtime setting must also be verified/set to Node 22 by an owner; live project settings were not inspected in this task.
- `master` remains the Production branch unless separately authorized. The Release B branch is Preview-only. Do not change project Git linkage, Production branch, domains, or deployment protections as part of this local change.
- Keep Vercel Deployment Protection enabled for protected Preview projects. The frontend BFF calls the protected API server-to-server using the dedicated API-project bypass token; browser authentication to the frontend project remains a separate protection flow.
- The root source `vercel.json` no longer declares a Cron. `apps/web/vercel.json` has no Cron. The legacy report route responds `410 Gone`; the report materializer and Supabase internal scheduled-jobs route remain in source.

## BFF protection behavior

The frontend Preview runtime uses these two server-only variables:

- `SHOPCITY_API_PROTECTION_BYPASS_TOKEN` — a dedicated automation bypass token generated for the **API Vercel project** and copied to the frontend project's Preview environment through approved secret storage.
- `SHOPCITY_API_TRUSTED_ORIGIN` — the canonical HTTPS origin of that same protected API deployment, with no path, query, fragment, or trailing slash.

The BFF compares `SHOPCITY_API_TRUSTED_ORIGIN` with the resolved `SHOPCITY_BACKEND_URL` or `SHOPCITY_API_BASE_URL` origin and fails closed before network access if they differ. It adds `x-vercel-protection-bypass` from server configuration only. It rejects reserved Vercel bypass query parameters, ignores browser-supplied bypass headers, and does not follow upstream redirects. It does not set `x-vercel-set-bypass-cookie`. The API bypass token must be distinct from `SHOPCITY_BFF_SHARED_SECRET` and from the frontend project's own `VERCEL_AUTOMATION_BYPASS_SECRET` system variable. Vercel documents automation bypass secrets as project-scoped across deployments; the BFF's exact-origin pin limits where this application sends the token but does not narrow the token's Vercel-side scope if it is stolen. Use a dedicated revocable secret, keep it only in the Preview server environment, and rotate/revoke it on exposure. Do not use a `NEXT_PUBLIC_*` name or put a bypass value in a URL.

Local development uses the loopback API and does not need either protection variable. Production must not receive the Preview API bypass token. Existing BFF shared-secret, auth-origin, session, CSRF, cookie, CORS, tenant, and POS-device behavior remains unchanged.

## Supabase Cron authentication and secret handling

Supabase Cron remains the intended sole schedule authority for F0–F10. For dispatch to a protected Preview API, the HTTP request needs both independent layers:

- `x-vercel-protection-bypass` for Vercel Deployment Protection transport access; and
- `Authorization: Bearer <SCHEDULER_SECRET>` plus `x-shopcity-scheduler-environment` for Nest scheduler authentication/environment isolation.

Use a fixed owner-reviewed API URL and the existing `POST /api/v1/internal/scheduled-jobs` contract. Store the URL/configuration and credentials in Supabase Vault/approved secret storage; never embed credential values in SQL/migrations. Do not put secrets in query parameters. Keep the Vercel bypass token distinct from the scheduler and BFF secrets. A Vercel bypass token does not authorize a scheduled job at Nest, and `CRON_SECRET` is not the Supabase scheduler credential.

**pg_net credential visibility is a known risk:** Supabase documentation states queued request URLs, headers, and bodies are temporarily stored in `net.http_request_queue`; roles able to use pg_net can read those queued headers. Vault encrypts values at rest but the decrypted value is materialized in the request header. Review database-role access and queue/response retention against the live project, use dedicated revocable credentials, minimize queue/response exports, and rotate/revoke on exposure. This risk must be acknowledged; Vault alone does not make a pg_net request header unreadable to queue readers. Verify `ScheduledJobRun` and domain evidence for completion; `pg_cron` and pg_net status are transport evidence only.

Official guidance reviewed:

- Supabase Cron: https://supabase.com/docs/guides/cron
- Supabase Cron quickstart/HTTP calls: https://supabase.com/docs/guides/cron/quickstart
- Supabase pg_net request-header visibility: https://supabase.com/kb/troubleshooting/database-roles-can-read-request-headers-queued-by-pg_net-ad6357
- Vercel automation bypass header: https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation

## Names-only environment manifest

Names below are the code-level configuration surface and setup contract, **not proof that any variable is currently configured in Vercel or Supabase**. Configure each value only in the named environment/project, from an approved secret source. Never copy values from Production into Preview.

### API Vercel project — Production and Preview

Common runtime/application names:

`NODE_ENV`, `PORT`, `DATABASE_URL`, `REDIS_URL`, `SESSION_SECRET`, `CSRF_SECRET`, `DEVICE_ATTESTATION_KEK`, `DEVICE_ATTESTATION_KEK_VERSION`, `POS_DEVICE_TOKEN_HMAC_KEY`, `POS_DEVICE_TOKEN_HMAC_KEY_VERSION`, `POS_DEVICE_TOKEN_PAIRING_ORIGINS`, `SHOPCITY_DEPLOYMENT_ENV`, `SHOPCITY_BFF_SHARED_SECRET`, `CORS_ORIGIN_ALLOWLIST`, `SHOPCITY_TIMEZONE`, `RECEIPT_WEEK_START_DAY`, `DEFAULT_EARN_RATE_BPS`, `DEFAULT_PUBLIC_TENANT_ID`, `DEFAULT_PUBLIC_BRANCH_ID`, `MIN_REDEMPTION_KOBO`, `PURCHASE_FLAG_THRESHOLD_KOBO`, `PURCHASE_APPROVAL_THRESHOLD_KOBO`, `PURCHASE_AMOUNT_CEILING_KOBO`, `REDEMPTION_APPROVAL_THRESHOLD_KOBO`, `SWAGGER_ENABLED`, `LOG_LEVEL`, `SENTRY_DSN`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.

Scheduler names (Preview values only; all Preview schedules remain inactive):

`SCHEDULER_SECRET`, `SCHEDULER_ENVIRONMENT`, `SCHEDULED_SMS_NOT_BEFORE`, `SCHEDULED_F7_EXECUTION_BUDGET_MS`, `SCHEDULED_JOB_BATCH_SIZE`.

SMS/safety names (Preview MUST use `SMS_PROVIDER_MODE=disabled`; keep fake-SMS production override false):

`SMS_PROVIDER_MODE`, `SMS_PROVIDER_VENDOR`, `ALLOW_FAKE_SMS_IN_PRODUCTION`, `SMS_PROVIDER_API_KEY`, `SMS_PROVIDER_USERNAME`, `SMS_PROVIDER_URL`, `SMS_PROVIDER_SENDER_ID`, `SMS_PROVIDER_TIMEOUT_MS`, `SMS_DLR_POLL_INTERVAL_MS`, `SMS_DLR_POLL_BATCH_SIZE`, `AFRICASTALKING_LIVE_USERNAME`, `AFRICASTALKING_LIVE_API_KEY`, `AFRICASTALKING_SENDER_ID`, `AFRICASTALKING_SANDBOX`, `AFRICASTALKING_SANDBOX_API_KEY`, `ARKESEL_API_KEY`, `ARKESEL_SENDER_ID`, `ARKESEL_API_URL`, `ARKESEL_SANDBOX`, `TERMII_API_KEY`, `TERMII_SENDER_ID`, `TERMII_API_URL`, `TWILIO_ACCOUNT_SID`, `TWILIO_API_KEY`, `TWILIO_API_SECRET`, `TWILIO_FROM_NUMBER`, `TWILIO_MESSAGING_SERVICE_SID`.

Authentication/POS safety names:

`WEBAUTHN_RP_ID`, `WEBAUTHN_ALLOWED_ORIGINS`, `WEBAUTHN_DEVICE_QUALIFICATION_APPROVED`, `WEBAUTHN_DEV_ENROLLMENT_ENABLED`, `WEBAUTHN_PREVIEW_ENROLLMENT_ENABLED`, `DEV_CASHIER_TEST_SESSION_ENABLED`, `DEV_CASHIER_TEST_SESSION_TAILSCALE_ORIGIN`, `PILOT_CASHIER_DEVICE_TOKEN_ONLY`, `SMOKE_SESSION_BOOTSTRAP_SECRET`.

Other optional application settings accepted by the API configuration schema:

`ADJUSTMENT_AMOUNT_CEILING_KOBO`, `ADJUSTMENT_CREDIT_EXPIRY_MONTHS`, `CREDIT_EXPIRY_BATCH_SIZE`, `CREDIT_EXPIRY_REMINDER_BATCH_SIZE`, `CREDIT_EXPIRY_REMINDER_DAYS`, `CREDIT_EXPIRY_SWEEP_INTERVAL_MS`, `CRON_OUTBOX_BATCH_SIZE`, `FRAUD_AUTH_FAILURE_COUNT_THRESHOLD`, `FRAUD_AUTH_FAILURE_WINDOW_MINUTES`, `FRAUD_CARD_DAILY_COUNT_THRESHOLD`, `FRAUD_CARD_REPLACEMENT_COUNT_THRESHOLD`, `FRAUD_CARD_REPLACEMENT_WINDOW_DAYS`, `FRAUD_CASHIER_MIN_SAMPLE_SIZE`, `FRAUD_CASHIER_VALUE_RATIO_THRESHOLD_BPS`, `FRAUD_REVERSAL_COUNT_THRESHOLD`, `FRAUD_REVERSAL_WINDOW_HOURS`, `FRAUD_ROUNDED_VALUE_MIN_SAMPLE`, `FRAUD_ROUNDED_VALUE_UNIT_KOBO`, `MAX_REDEMPTION_BASKET_PERCENT`, `OFFLINE_EARN_MAX_AGE_HOURS`, `OFFLINE_SYNC_MAX_RECORDS`, `OUTBOX_PUBLISH_BATCH_SIZE`, `OUTBOX_PUBLISH_INTERVAL_MS`, `OUTBOX_RECOVERY_THRESHOLD_MS`, `OUTBOX_RETRY_DELAY_MS`, `OUTBOX_STALE_THRESHOLD_MINUTES`, `REPORT_EXPORT_MAX_ROWS`, `REPORT_EXPORT_RATE_LIMIT_PER_MINUTE`, `REPORT_STALENESS_THRESHOLD_MINUTES`, `SESSION_IDLE_ADMIN_MINUTES`, `SESSION_IDLE_CASHIER_MINUTES`, `SESSION_IDLE_SUPERVISOR_MINUTES`, `UPSTASH_KV_REST_API_TOKEN`, `UPSTASH_KV_REST_API_URL`, `UPSTASH_KV_URL`, `UPSTASH_REDIS_REST_API_TOKEN`, `UPSTASH_REDIS_REST_API_URL`, `UPSTASH_REDIS_REST_TOKEN`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_URL`.

Legacy/identity compatibility names to audit rather than copy blindly:

`CRON_SECRET` (still used by the separate legacy outbox Cron route; the report-materialization route is retired), `DEFAULT_ADMIN_PASSWORD`, `DIRECT_URL`, `POSTGRES_DATABASE`, `POSTGRES_HOST`, `POSTGRES_PASSWORD`, `POSTGRES_PRISMA_URL`, `POSTGRES_URL`, `POSTGRES_URL_NON_POOLING`, `POSTGRES_USER`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_DB_PASSWORD`, `SUPABASE_JWT_SECRET`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `KV_REST_API_READ_ONLY_TOKEN`, `KV_REST_API_TOKEN`, `KV_REST_API_URL`, `KV_URL`, `LOG_PRETTY`, `VERCEL`, `UPSTASH_KV_REST_API_READ_ONLY_TOKEN`, `RELEASE_SHA`, `RELEASE_VERSION`, `GITHUB_SHA`, `VERCEL_GIT_COMMIT_SHA`, `VERCEL_GIT_COMMIT_REF`, `VERCEL_TARGET_ENV`, `VERCEL_ENV`, `VERCEL_URL`, `VERCEL_BRANCH_URL`.

### Frontend Vercel project — Preview and Production

Server-only BFF names:

`SHOPCITY_DEPLOYMENT_ENV`, exactly one of `SHOPCITY_BACKEND_URL` or `SHOPCITY_API_BASE_URL`, `SHOPCITY_BFF_SHARED_SECRET`, `SHOPCITY_WEB_ORIGINS`, `SHOPCITY_API_PROTECTION_BYPASS_TOKEN` (Preview only), `SHOPCITY_API_TRUSTED_ORIGIN` (Preview only).

Frontend/public/test/build names that may be used by source or CI:

`NEXT_PUBLIC_DEV_CASHIER_TEST_SESSION_ENABLED`, `NEXT_PUBLIC_SHOPCITY_LEGACY_DEVICE_AUTH_ENABLED`, `NEXT_PUBLIC_RELEASE_SHA`, `PURCHASE_APPROVAL_THRESHOLD_KOBO`, `SHOPCITY_WEB_DIST_DIR`, `SHOPCITY_LIVE_E2E`, `SHOPCITY_LIVE_ADMIN_USERNAME`, `SHOPCITY_LIVE_CASHIER_USERNAME`, `SHOPCITY_LIVE_SUPERVISOR_USERNAME`, `SHOPCITY_LIVE_ADMIN_PASSWORD`, `PLAYWRIGHT_BASE_URL`, `PLAYWRIGHT_SKIP_WEBSERVER`, `PLAYWRIGHT_USE_PRODUCTION_SERVER`, `SMOKE_FRONTEND_URL`, `SMOKE_MIN_REDEMPTION_KOBO`, `SMOKE_SAFETY_LOCK_PATH`, `ADMIN_MOBILE_PARITY_ROUTE`, `CHROME_BIN`, `CI`, `RUNNER_TEMP`, `TZ`.

Vercel's `VERCEL_AUTOMATION_BYPASS_SECRET` is a project-specific system variable for the project that owns that secret. Do not assume the frontend project's system variable bypasses the separate API project's protection; use the explicitly provisioned `SHOPCITY_API_PROTECTION_BYPASS_TOKEN` for the API target only.

### Supabase Vault dispatch names

Use distinct Preview and Production values/entries for `shopcity_scheduler_api_url`, `shopcity_scheduler_secret`, `shopcity_vercel_protection_bypass`, and `shopcity_scheduler_environment`. The names are proposed configuration keys only; no Vault entry was read or written. The seven existing Preview schedules remain inactive and no schedule was activated by this task.

## Setup and release gates

1. Owner verifies the exact API/frontend Vercel projects, project roots, deployment-protection settings, Node 22.x settings, `master` Production branch, branch Git linkage, domains, and Preview/Production database mapping. Values remain uninspected in this work.
2. Owner/security administrator creates a dedicated API-project automation bypass secret and provisions it only to the frontend Preview server environment with the exact API trusted origin. Rotate/revoke any exposed bypass credential through a separately authorized security action; no rotation occurred here.
3. Configure distinct Preview values; keep `SMS_PROVIDER_MODE=disabled`, `ALLOW_FAKE_SMS_IN_PRODUCTION=false`, `DEV_CASHIER_TEST_SESSION_ENABLED=false`, `NEXT_PUBLIC_DEV_CASHIER_TEST_SESSION_ENABLED=false`, `WEBAUTHN_DEV_ENROLLMENT_ENABLED=false`, and `WEBAUTHN_PREVIEW_ENROLLMENT_ENABLED=false` (or absent where false is the default). Production values must be separate.
4. Keep all seven Preview Supabase schedules inactive. Do not run schema migration, retrieve shared database rows, invoke job endpoints, or send SMS under this addendum.
5. Inventory owner, environment, target, cadence, and last business evidence for Vercel Cron, cron-job.org, `/api/v1/cron/process-outbox`, `src/worker.ts` hosts, and all other schedulers. The source Cron removal/410 does not disable already deployed or external schedules. The report legacy endpoint is retired by code; its Vercel declaration removal only takes effect after an authorized deployment.
6. Verify the API project's Preview access path with the BFF using test-only credentials in local tests; then perform any Preview build/deploy only after separate authorization and exact-SHA gating. Keep `master` as Production.
7. Before Supabase Cron is ever activated against protected Preview, review pg_net request-queue role visibility and response retention and prove transport → `ScheduledJobRun` → domain correlation. No actual Supabase Cron auth values or requests were created here.

## Local exact-branch/exact-SHA Preview allow rule

The local owner-run allow rule must contain exactly:

- Branch: `optimization/release-b-vercel-bff-2026-11-29`
- Commit SHA: to be filled with the final local Release B combined commit after verification
- Target: Preview only
- Production branch: `master` (unchanged)

No wildcard branch, moving branch tip, alternate SHA, Preview schedule activation, or Production target is authorized by this rule. This is a local checklist artifact only; it is not applied to Vercel Git settings. The final SHA is recorded in the separate owner handoff artifact created after the local commit.

## Evidence and blockers

- GitNexus impact before editing: `resolveShopcityBackendBaseUrl` CRITICAL (2 direct callers; 7 affected processes); `proxyRequest` CRITICAL (7 direct method callers; 7 affected processes); `ReportMaterializationCronController` LOW (2 direct callers, no affected process). Security path tests cover all seven methods.
- Focused tests, formatting/build/typecheck, OpenSpec, and local exact-SHA allow-rule checks are reported in the task handoff. This evidence does not establish hosted savings or actual Vercel/Supabase settings.
- The project account, deployed Preview mapping, current bypass credential status, live Vercel Cron state, cron-job.org status, legacy worker-host state, and remote Preview schema/schedules are not freshly verified.
- **Deployment GO/NO-GO: NO-GO** until owner settings and scheduler inventory are verified, the bypass credential is safely provisioned/rotated, the exact-SHA Preview test is authorized, and migration/backup/auth/POS/scheduler acceptance is complete. No remote action was performed.
