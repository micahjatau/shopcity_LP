# Protected WhatsApp synthetic Preview setup

**Status: owner-authorized hosted synthetic acceptance is still blocked.** Existing WhatsApp routing/provider/F11/webhook/reconciliation code is present, but this environment has no connected authenticated browser session/secure credential-entry surface, and the deployed customer module uses reject-unconfigured evidence-capture adapters. This guide does not provision resources, set environment variables, authorize external callbacks, or permit provider dispatch. Use only protected Preview and synthetic database rows. Production remains NO-GO. See `../release-evidence/whatsapp-preview-deployed-acceptance-2026-12-27.md`; do not reimplement existing WhatsApp paths.

## Gate 0 — Preserve the boundary

Before any setup, confirm the exact candidate SHA is hosted-CI green, the release owner has approved the Preview resource plan/region/cost ceiling, and the owner-approved finite test limits below have passed unit/safety review. Obtain separate SRE approval too if release policy assigns that decision to a different authority. Recheck Vercel project linkage, Production branch, Vercel Authentication protection, and disabled Git automatic deployments in the Dashboard. Do not fetch, print, export, or paste environment values. Do not use `vercel env pull` or `vercel env list --json`. The owner enters values directly in provider dashboards and returns names/scopes and non-secret evidence only.

**Current deployment evidence (27 Dec 2026):** Vercel metadata previously listed READY API and web Preview deployments on SHA `10da68f7ab5e089dc1c0fbc6725cf28643603ab4`. Earlier unauthenticated probes returned HTTP 302; the latest no-session readiness request to the existing Preview backend origin returned HTTP 503. No protection bypass or browser session was used, and no protection/auth setting was changed. The 503 does not establish which database the deployed API uses. Local tests are not hosted acceptance; see the linked evidence report.

**Environment-query handling correction (27 Dec 2026):** a Vercel `env ls --json` command was accidentally run through a names/scope-only shell filter. Values may have been transiently available in the process pipeline, but none were printed, persisted, or used, and no setting changed. Do not repeat this query; the CLI JSON form is prohibited by this runbook. Follow the handling note in the evidence report.

**Owner-authorized test scope (27 Dec 2026):** the owner has authorized protected synthetic tests, but no feature flags were changed. `P3D_TRANSACTIONAL_NOTIFICATION_ROUTING_ENABLED`, `P4B_STAFF_REGISTRATION_CAPTURE_ENABLED`, and `P4D_STAFF_CUSTOMER_PREFERENCE_CAPTURE_ENABLED` remain separate candidate gates. The deployed `CustomersModule` at SHA `10da68f7ab5e089dc1c0fbc6725cf28643603ab4` binds reject-unconfigured registration, preference/re-enrolment, and withdrawal capture adapters (`isReady() === false`), so enabling P4B/P4D alone will not make these flows work. An uncommitted local P4-F implementation now exists in the candidate worktree, but is not deployed or configured. Isolated tests cover atomic synthetic SMS/email/decline preference reference reuse/concurrency and P6 final-submission denial with no provider start. The current service deliberately accepts synthetic evidence only for SMS, email, and decline preference actions. Their existing preference `source` value is durably prefixed `SYNTHETIC_PREVIEW:` and is surfaced by the profile UI even after capture is unavailable; HMAC references remain server-side. Existing consent checks permit SYSTEM evidence only for non-authorized supersession. The synthetic Preview adapter and issuer refuse to mint references for WhatsApp consent, withdrawal, re-enrolment, and SMS-fallback actions before recipient lookup, and isolated service tests verify these actions are rejected before writes. Any change to persist these synthetic consent events requires an owner-approved additive schema contract; no such migration is authorized. The nine pending migrations in the candidate at `10da68f7ab5e089dc1c0fbc6725cf28643603ab4` were applied in order to the verified Preview project on 2026-12-27 after the owner-authorized target and backup gates passed. Post-deploy status reports 75 successful, 3 rolled-back, and 0 unfinished migrations, matching all candidate checksums; the preference table is queryable. A read-only Prisma datamodel diff is non-empty and was not repaired. Fresh independent source assessments found no local blocker, but did not establish hosted runtime/database/tenant/protection readiness; the QA runner could not resolve `ts-jest`, while the local focused tests passed. Do not enable P4B/P4D or deploy this uncommitted implementation. Keep every provider/send gate disabled.

Keep `WHATSAPP_ENABLED=false`, `SMS_PROVIDER_MODE=disabled`, preserve the existing working `PILOT_CASHIER_DEVICE_TOKEN_ONLY` Preview setting, `P3D_TRANSACTIONAL_NOTIFICATION_ROUTING_ENABLED=false`, and worker/scheduler activity disabled. Keep `WEBAUTHN_DEVICE_QUALIFICATION_APPROVED=false`, `WEBAUTHN_DEV_ENROLLMENT_ENABLED=false`, `WEBAUTHN_PREVIEW_ENROLLMENT_ENABLED=false`, and `DEV_CASHIER_TEST_SESSION_ENABLED=false`. The API also enforces a code-level no-send guard whenever either `VERCEL_ENV` or `SHOPCITY_DEPLOYMENT_ENV` is exactly `preview`, even if the global gate is misconfigured; this is defense-in-depth, not permission to enable dispatch. Do not set Meta production credentials, real recipients, callback URLs, production data, or any secret used outside this synthetic Preview. No WhatsApp/SMS/Email dispatch is permitted.

## Cost and plan approval

Prefer existing dedicated Preview resources with verified capacity. No new resource, plan upgrade, region move, or paid add-on is authorized by this checklist. Before any provisioning, the owner must confirm the provider, plan, region, expected usage, and a cost ceiling. Potential incremental charges include Supabase project compute/storage/egress/backups, dedicated Redis capacity/commands/networking, Vercel builds and function execution/log retention, and any plan-required deployment protection. GitHub Actions may consume included minutes or incur overage depending on the account. Check current plan quotas and billing terms directly in each provider dashboard; this checklist makes no price estimate. No new paid resource has been created.

## Gate 1 — Supabase/PostgreSQL

1. First ask the owner to identify an **existing dedicated Preview-only** Supabase project. Prefer it over creating anything. The project must not share a database, credentials, backups, or access path with Production or shared development.
2. If access must be checked, the owner authenticates interactively from the sanitized candidate checkout (`npm exec -- supabase --help`, then `npm exec -- supabase login` at the interactive prompt and `npm exec -- supabase projects list`). Never pass a token or database password on a command line or shell assignment. Current remote access is unverified; stop if authentication or project ownership cannot be confirmed.
3. If no suitable project exists, stop until the owner explicitly approves organization, plan, region, and cost ceiling. Do not create a paid project as part of this task.
4. Verify the Preview project designation, region, TLS-capable connection method, least-privilege access, and isolation in the Supabase Dashboard. Choose a Prisma-compatible TLS connection/pooler configuration. Do not put project references, URLs, keys, or passwords in chat, logs, source control, or evidence.
5. The owner enters only this project's values directly into the API Vercel Preview environment: `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`. Keep the service-role key server-only; never use a `NEXT_PUBLIC_` name or expose it to the web project.
6. Before any future Preview migration, obtain approved secret-managed backup evidence and rehearse restore into a separate disposable target. For the nine migrations in the 75-migration candidate, the authorized ordered deploy completed on 2026-12-27 after the Preview project and encrypted-backup/restore gates passed. All 75 successful checksums match the candidate; the preference table is queryable. A read-only Prisma diff still reports legacy tables and index/default/foreign-key differences. Do not repair drift with `db push`, destructive DDL, or an unapproved migration. Do not put credentials in CLI arguments, shell history, logs, artifacts, or this repository.

## Gate 2 — Redis

1. Prefer an already-existing dedicated Preview-only Redis database. No resource is considered dedicated until the owner/SRE verifies its identity and confirms it is not shared with Production or development.
2. If none exists, stop pending owner approval of provider, plan, region, and cost ceiling. Do not create or upgrade a paid resource.
3. Require TLS (`rediss://` where the approved provider uses a Redis URL), an isolated ACL/user with only required application commands, and a Preview-only credential. Verify isolation, TLS, ACL, and any network restrictions in the provider dashboard without displaying secret values.
4. The owner enters `REDIS_URL` directly in the API Vercel Preview scope only. Do not put Redis credentials in the web project, `.env.example`, source control, evidence, or chat. Do not flush, scan, or repurpose shared Redis.

## Gate 3 — Vercel branch-scoped Preview configuration

Use each project's Vercel Dashboard → Settings → Environment Variables. Select **Preview** and scope values to the exact pushed candidate branch `optimization/release-b-vercel-bff-2026-11-29`; do not select Production or Development. Reconfirm this branch name against the candidate SHA before entry. Do not retrieve values after entry. Configure only after Gates 0–2 are proven.

### API project (repository root)

- Dedicated Preview-only `DATABASE_URL`, `REDIS_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and server-only `SUPABASE_SERVICE_ROLE_KEY` from Gates 1–2.
- Independently generated Preview-only `SESSION_SECRET`, `CSRF_SECRET`, and `DEVICE_ATTESTATION_KEK`; do not reuse values across purposes. Keep `DEVICE_ATTESTATION_KEK_VERSION=1` unless a separately approved key-version plan requires otherwise.
- `SHOPCITY_DEPLOYMENT_ENV=preview`. Vercel supplies `VERCEL_ENV=preview`; do not try to override the Vercel-managed variable.
- Preserve the existing working Preview value of `PILOT_CASHIER_DEVICE_TOKEN_ONLY`; do not force `false` or toggle it for WhatsApp acceptance. The Preview-prefixed local reference used during auth recovery is `true`; the remote effective value was not verified in this pass. This cashier-auth flag is independent of the WhatsApp provider's code-level Preview no-send guard. Any separately authorized cashier-auth change must review its Preview-only `POS_DEVICE_TOKEN_HMAC_KEY` and `POS_DEVICE_TOKEN_HMAC_KEY_VERSION` together.
- `WHATSAPP_ENABLED=false` and `SMS_PROVIDER_MODE=disabled`. Keep provider credentials absent. `ALLOW_FAKE_SMS_IN_PRODUCTION=false` remains unchanged.
- `P3D_TRANSACTIONAL_NOTIFICATION_ROUTING_ENABLED=false`, `P4B_STAFF_REGISTRATION_CAPTURE_ENABLED=false`, and `P4D_STAFF_CUSTOMER_PREFERENCE_CAPTURE_ENABLED=false`. Do not enable consent capture for this resolver/webhook task. No real user may access synthetic routes.
- Keep `SCHEDULER_SECRET` and `SCHEDULER_ENVIRONMENT` absent, do not deploy `src/worker.ts` as a service, and verify no Vercel Cron or recurring job is configured.
- After the exact protected API Preview origin is known, set `CORS_ORIGIN_ALLOWLIST` to only that HTTPS web origin.
- `SHOPCITY_BFF_SHARED_SECRET`: generate one independent 32-byte random value, base64url without padding, and enter the same value directly in the API and web Preview settings. Do not reuse any other secret.

### Web project (`apps/web`)

- `SHOPCITY_DEPLOYMENT_ENV=preview`.
- `SHOPCITY_BACKEND_URL` and `SHOPCITY_API_TRUSTED_ORIGIN`: exact HTTPS origin of the protected API Preview deployment.
- `SHOPCITY_BFF_SHARED_SECRET`: the same one-time Preview-only BFF value entered in the API project.
- `SHOPCITY_API_PROTECTION_BYPASS_TOKEN`: only if the protected API-to-web BFF flow requires one. Generate it in the API project's Deployment Protection settings, store only in the web project's encrypted Preview environment, and never expose it client-side. Never reuse Production bypass material.
- No database, Redis, Supabase service-role, Meta, or provider credentials belong in the web project.

Deploy API first only after all resource, backup, CI, branch-scope, and protection checks pass. Then set exact API/web origins and manually deploy the web project. Git automatic deployments must remain disabled. Confirm Vercel Authentication blocks unauthenticated access before any acceptance request.

## Synthetic secret reference configuration

The resolver reads only the server-side `WHATSAPP_SECRET_REFERENCE_ALLOWLIST_JSON` and fixed-format `WHATSAPP_SECRET_<32 uppercase hex characters>` variables. The allowlist must be a JSON array with **one** entry per tenant/integration/purpose, with exactly these five properties:

```json
[
  {
    "reference": "<opaque reference already stored on the synthetic integration row>",
    "tenantId": "<synthetic tenant ID>",
    "integrationId": "<synthetic integration ID>",
    "purpose": "APP_SECRET",
    "envName": "WHATSAPP_SECRET_<32 uppercase hex characters>"
  },
  {
    "reference": "<opaque verification-token reference on the same synthetic row>",
    "tenantId": "<same synthetic tenant ID>",
    "integrationId": "<same synthetic integration ID>",
    "purpose": "VERIFICATION_TOKEN",
    "envName": "WHATSAPP_SECRET_<a different 32 uppercase hex name>"
  }
]
```

This is a shape only; replace every placeholder with the exact synthetic database binding and a unique valid environment name. Never add real or Production Meta credentials. Add an `ACCESS_TOKEN` entry only if an authorized synthetic resolver test specifically needs it; do not configure a real access token. Each bound test value must be at least 32 printable ASCII characters with no whitespace. The application rejects duplicate references, names, or tenant/integration/purpose bindings and returns no secret for malformed configuration. A missing/invalid webhook secret makes the route fail closed; it does not authorize an external callback.

For synthetic webhook acceptance, use only a synthetic integration and synthetic HMAC/signature generated from the matching synthetic App Secret. Do not register a Meta callback or accept external traffic. Keep outbound dispatch disabled even when the secret resolver is configured.

## Finite webhook test limits — owner-approved for synthetic Preview only

The owner approved these values for a synthetic Preview window, subject to the unit and safety checks below. Keep them out of Production and do not treat them as production sizing. Enter them only after isolated resources and branch protection are confirmed; preserve any distinct SRE approval requirement if the release policy assigns one.

| Variable                                                   | Owner-approved Preview value |
| ---------------------------------------------------------- | ---------------------------: |
| `WHATSAPP_WEBHOOK_RATE_LIMIT`                              |                          `6` |
| `WHATSAPP_WEBHOOK_RATE_WINDOW_MS`                          |                      `60000` |
| `WHATSAPP_WEBHOOK_MAX_CONCURRENT_REQUESTS`                 |                          `2` |
| `WHATSAPP_WEBHOOK_CONCURRENCY_LEASE_MS`                    |                      `30000` |
| `WHATSAPP_WEBHOOK_MAX_PENDING_PER_INTEGRATION`             |                         `25` |
| `WHATSAPP_WEBHOOK_MAX_RETAINED_INBOX_ROWS_PER_INTEGRATION` |                        `100` |
| `WHATSAPP_WEBHOOK_WORKER_BATCH_SIZE`                       |                         `10` |

Validation: all seven values are positive safe integers in the units encoded by their variable names; the rate window and lease are milliseconds. The service caps worker batch size at 1,000; batch 10 is below that cap. Pending capacity 25 is below retained capacity 100, and concurrency 2 is below the request ceiling of 6 per minute. The code does not enforce these cross-setting relationships, so keep this reviewed combination intact. The 30-second lease is renewed during request handling, but Redis lease validity is not atomic with the PostgreSQL commit; the final in-transaction check narrows but cannot eliminate that cross-store race. This is suitable only as a bounded synthetic Preview guard, not a strict concurrency proof. If any required setting is absent/invalid, do not send a webhook request; the endpoint intentionally fails closed.

## Final no-go checklist

Do not deploy or run acceptance until the synthetic-consent persistence contract is resolved without weakening existing consent invariants; exact-SHA hosted CI is green; dedicated Preview database and Redis isolation/TLS/ACL are verified; approved backup and disposable restore evidence exists; branch-scoped values are entered directly by the owner; Vercel Authentication and disabled automatic deployments are rechecked; the owner-approved limits pass the documented unit/safety checks (and distinct SRE approval is recorded if required); and the test identity/data are synthetic. Do not enable provider dispatch, external callbacks, schedules, queues, production, or customer data. If any gate is unknown, record it as blocked and stop.
