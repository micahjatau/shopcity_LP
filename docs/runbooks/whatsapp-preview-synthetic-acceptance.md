# Protected WhatsApp synthetic Preview setup

**Status: blocked pending owner/SRE evidence.** This guide describes a future configuration procedure; it does not provision resources, set environment variables, authorize external callbacks, or permit provider dispatch. Use only a protected Preview and synthetic database rows. Production remains NO-GO.

## Gate 0 — Preserve the boundary

Before any setup, confirm the exact candidate SHA is hosted-CI green, the release owner has approved the Preview resource plan/region/cost ceiling, and the owner-approved finite test limits below have passed unit/safety review. Obtain separate SRE approval too if release policy assigns that decision to a different authority. Recheck Vercel project linkage, Production branch, Vercel Authentication protection, and disabled Git automatic deployments in the Dashboard. Do not fetch, print, export, or paste environment values. Do not use `vercel env pull` or `vercel env list --json`. The owner enters values directly in provider dashboards and returns names/scopes and non-secret evidence only.

Keep `WHATSAPP_ENABLED=false`, `SMS_PROVIDER_MODE=disabled`, `PILOT_CASHIER_DEVICE_TOKEN_ONLY=false`, `P3D_TRANSACTIONAL_NOTIFICATION_ROUTING_ENABLED=false`, and worker/scheduler activity disabled. Keep `WEBAUTHN_DEVICE_QUALIFICATION_APPROVED=false`, `WEBAUTHN_DEV_ENROLLMENT_ENABLED=false`, `WEBAUTHN_PREVIEW_ENROLLMENT_ENABLED=false`, and `DEV_CASHIER_TEST_SESSION_ENABLED=false`. The API also enforces a code-level no-send guard whenever either `VERCEL_ENV` or `SHOPCITY_DEPLOYMENT_ENV` is exactly `preview`, even if the global gate is misconfigured; this is defense-in-depth, not permission to enable dispatch. Do not set Meta production credentials, real recipients, callback URLs, production data, or any secret used outside this synthetic Preview. No WhatsApp/SMS/Email dispatch is permitted.

## Cost and plan approval

Prefer existing dedicated Preview resources with verified capacity. No new resource, plan upgrade, region move, or paid add-on is authorized by this checklist. Before any provisioning, the owner must confirm the provider, plan, region, expected usage, and a cost ceiling. Potential incremental charges include Supabase project compute/storage/egress/backups, dedicated Redis capacity/commands/networking, Vercel builds and function execution/log retention, and any plan-required deployment protection. GitHub Actions may consume included minutes or incur overage depending on the account. Check current plan quotas and billing terms directly in each provider dashboard; this checklist makes no price estimate. No new paid resource has been created.

## Gate 1 — Supabase/PostgreSQL

1. First ask the owner to identify an **existing dedicated Preview-only** Supabase project. Prefer it over creating anything. The project must not share a database, credentials, backups, or access path with Production or shared development.
2. If access must be checked, the owner authenticates interactively from the sanitized candidate checkout (`npm exec -- supabase --help`, then `npm exec -- supabase login` at the interactive prompt and `npm exec -- supabase projects list`). Never pass a token or database password on a command line or shell assignment. Current remote access is unverified; stop if authentication or project ownership cannot be confirmed.
3. If no suitable project exists, stop until the owner explicitly approves organization, plan, region, and cost ceiling. Do not create a paid project as part of this task.
4. Verify the Preview project designation, region, TLS-capable connection method, least-privilege access, and isolation in the Supabase Dashboard. Choose a Prisma-compatible TLS connection/pooler configuration. Do not put project references, URLs, keys, or passwords in chat, logs, source control, or evidence.
5. The owner enters only this project's values directly into the API Vercel Preview environment: `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`. Keep the service-role key server-only; never use a `NEXT_PUBLIC_` name or expose it to the web project.
6. Before any Preview migration, obtain approved secret-managed backup evidence and rehearse restore into a separate disposable target. Verify `prisma migrate status` and restore invariants with an approved secret-managed runner; do not put credentials in CLI arguments, shell history, logs, artifacts, or this repository. No migration is authorized until this evidence and owner approval exist.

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
- Keep `PILOT_CASHIER_DEVICE_TOKEN_ONLY=false` for this WhatsApp-only synthetic acceptance. If a separate authorized cashier workflow later needs it enabled, it also needs its own Preview-only `POS_DEVICE_TOKEN_HMAC_KEY` and `POS_DEVICE_TOKEN_HMAC_KEY_VERSION`; do not enable that workflow here.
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

Do not deploy or run acceptance until exact-SHA hosted CI is green; dedicated Preview database and Redis isolation/TLS/ACL are verified; approved backup and disposable restore evidence exists; branch-scoped values are entered directly by the owner; Vercel Authentication and disabled automatic deployments are rechecked; the owner-approved limits pass the documented unit/safety checks (and distinct SRE approval is recorded if required); and the test identity/data are synthetic. Do not enable provider dispatch, external callbacks, schedules, queues, production, or customer data. If any gate is unknown, record it as blocked and stop.
