# WhatsApp Cloud API — P8 Local Operations Runbook

**State:** Local engineering aid only. No operational contacts, thresholds, retention periods, prices, spend limits, or P8 owner decisions are filled in. The 2026-12-25 release amendment conditionally authorizes a manually deployed, protected, default-off synthetic Preview only after hosted CI and isolation gates pass; Production and P8 live operations remain **NO-GO**. See the [P8 owner/DPO decision register](../release-evidence/p8-owner-decision-register-2026-12-24.md) and the existing [ShopCity troubleshooting runbook](../operations/ShopCity_Troubleshooting_Runbook.md) before any future incident work.

## Non-negotiable safety boundaries

- This runbook alone does not authorize shared, Preview, or Production changes. The separate 2026-12-25 release amendment is the sole narrow exception for owner-operated setup of a protected, default-off synthetic Preview after hosted CI and isolation gates pass. It never authorizes Production, Meta/provider traffic, real messages, real-user consent capture, or scheduler/queue activation.
- Preserve P1–P7 append-only route, consent, submission, audit, accepted-submission and webhook evidence. Do not delete, edit, flush, reset, backfill, or replay evidence to clear an alert.
- Never automatically retry or route an ambiguous WhatsApp result to SMS. Provider acceptance is not delivery; accepted messages cannot be recalled by a switch.
- Keep SMS, WhatsApp, Email and None options and staff-assisted consent/withdrawal behavior unchanged.
- Use task-owned disposable PostgreSQL/Redis, synthetic data and mocked providers for tests. Do not touch pre-existing application services/data. Stop at local verification.
- Named incident authority, escalation contacts, numeric thresholds, RTO/RPO, retention and pricing remain unapproved. If a step requires any of these, stop and request the decision; do not improvise.

## Readiness and status inspection

1. Use only a synthetic/local session in a separately authorized task-owned environment. The local API is `GET /api/v1/notifications/whatsapp/operations`; it requires `ADMIN`, an active database user, a currently valid tenant-scoped `OPERATIONS_ACCESS` approver grant, and an effective persisted operator policy containing that user. Environment allowlists or approval-shaped config do not grant access. Synthetic DB grants/policies are test fixtures, not owner approval. No deployment values are supplied or changed here.
2. Record `globalDispatchEnabled`, tenant integration/control/template blockers, webhook counts/ages, reconciliation and stale-reservation counts, and the `releaseAuthorization` value. The endpoint must report `NOT_GRANTED_BY_THIS_CHECK`; it is not a release gate or an external Meta status check.
3. Note that signal counters are `process-local` and reset on process restart. Do not use them as a durable total or cross-replica SLO. Database snapshots are tenant scoped; no customer, phone or payload labels are exposed.
4. A missing/invalid required webhook capacity limit is not a green state. Warning/critical thresholds come only from an effective tenant-scoped `CAPACITY` policy (`warningPercent` and `criticalPercent`); without it, capacity state is `UNKNOWN_UNCONFIGURED` and no threshold is guessed.
5. The readiness result remains `NOT_READY` without genuine owner evidence, secret resolution, approved retention/capacity/spend policy and incident decisions. Synthetic test policies do not change production readiness.

## Global or tenant dispatch disablement

1. For a local synthetic exercise, `WHATSAPP_ENABLED=false` is the independent global default-off gate. Do not change deployed environment values from this runbook. Any future global action must use the separately approved configuration owner/change process.
2. A tenant-local operator can use `PATCH /api/v1/notifications/whatsapp/operations/integrations/{integrationId}/dispatch-control` only in an explicitly authorized local test. Supply the `controlRevision` returned by the overview as `expectedRevision`; a conflicting stale revision returns 409. The operation must be scoped to the current session tenant, require approved operator-policy evidence and one of the safe reason codes, and write both the existing append-only control event and audit record.
3. Confirm an idempotent repeated desired-state request returns `changed=false`; a conflicting stale revision returns 409. The history endpoint is tenant-policy-authorized and reads control events with their matching audit correlation in a repeatable snapshot. Verify only with synthetic IDs; never use another tenant's identifier to probe scope.
4. P6's fenced transition to `IN_FLIGHT` is the submission boundary. A disable before that transition prevents a new submission; after that transition, preserve the submitting/unknown/accepted state for truthful reconciliation. Do not recall, retry, or SMS-fallback an accepted/ambiguous item.
5. Do not use tenant control as a substitute for the global gate or as permission to resume. The default global gate, unavailable credential resolver and absence of genuine approved spend policy/grant keep real dispatch unavailable. A synthetic persisted policy is only a local test fixture.

## Credential concern or suspected compromise

1. Do not print, copy, export, rotate, revoke, or test real credentials here. Keep token, App Secret and GET verification token distinct; database references are not secret values.
2. Preserve available audit/route/status evidence and contact the named security/credential owner once P8-02 is approved. No contact is presently named; until then, stop before a production action.
3. An approved incident operator would disable outbound dispatch through the approved global path, preserve P7 status intake if safe, and follow the credential provider's independently approved revocation/rotation procedure. No live resolver or rotation workflow is implemented here.
4. Resume only after secret custody, rotation, fresh template/account status and release prerequisites are verified by the authorized owner. Do not infer this from reference presence.

## Webhook signature flood, webhook loss or saturation

1. Inspect only safe counts/statuses and bounded ages. Do not log, copy or replay raw payloads, recipient numbers, credentials or provider error bodies.
2. A signature rejection counter is process-local. A 503 may reflect missing bounds, dependency failure, or capacity rejection; use task-owned logs and database state without adding sensitive fields. Do not infer a provider/Meta outage from local evidence alone.
3. On pending/retained capacity saturation, preserve current inbox rows and reconciliation state. P7 rejects new events at configured capacity; never evict retained evidence or raise a limit without the P8-04 owner decision and measured test evidence.
4. Keep authenticated status intake operational if outbound is disabled and the required capacity controls are available. If database/Redis degradation makes authentication, durable acceptance, or rate/concurrency control unsafe, preserve the existing fail-closed rejection behavior and escalate; do not bypass the guard.
5. When an effective capacity policy exists, the current tenant/integration state and transition generation are persisted in PostgreSQL and serialized across replicas; the authenticated tenant operations overview is authoritative for the current state. A redacted structured-log write is supplementary best-effort output, not a durable alert-delivery mechanism: if it fails, that transition log can be permanently missed because unchanged-state observations do not emit it again. The fixed-cardinality `alert_log_written` / `alert_log_failed` counters are process-local diagnostics only. Intake is not blocked by a log-write failure. No external alert route has been configured or verified. No callback registration, Meta setup or production request is allowed.
6. Reconcile unmatched/conflicting statuses by explicit authorized evidence; never replay an outbound message to “test” webhook recovery.

## Database or Redis degradation

1. Do not restart, flush, migrate, restore over, or clean up any pre-existing/shared database or Redis. Preserve the command output and environment identity with secrets redacted.
2. If the task-owned service becomes unavailable, fail closed for operations, webhook durability/rate protection and spending authorization. Stop the test; do not disable limits to proceed.
3. For synthetic test failures, retain the exact task-owned evidence, check only the task-owned resource identity, and remove only resources created by that task after recording results. No credentials or customer data may be in the fixture.
4. Shared restore, recovery, RTO/RPO and backup treatment require P8-07 approval and a separate explicit authorization. Same-instance disposable restore is not independent disaster-recovery evidence.

## Spend guard or cost concern

1. Runtime authorization uses persisted tenant-scoped `SPEND` approval provenance and the atomic PostgreSQL ledger; absent, stale, invalid or out-of-period policy denies before provider invocation. No genuine price source/version, currency/period, FX or rounding rule, tenant/account mapping, hard/soft limit or owner approval exists here. Do not seed real policy or treat synthetic fixtures as approval.
2. Reservations use integer minor units, tenant row locks and unique message identity. Submission outcomes update spend state in the same transaction; ambiguous/accepted work remains reserved until actual-charge reconciliation with a distinct source reference. Actual charges are recorded even if they put the tenant over cap; the next authorization fails closed. No webhook status is a billing source.
3. The local operations snapshot reports exact reservation, reconciled actual and projected amounts for the active tenant policy period; it does not assert Meta billing, FX, actual invoice accuracy or release readiness. Budget exhaustion never triggers retry, fallback, deletion or accepted-message mutation.

## Privacy access/deletion request

1. No export or deletion endpoint is implemented. Do not send customer/message data to the operational snapshot or audit log.
2. Preserve the request's minimum necessary evidence under existing access controls and route it only through the named DPO/privacy process once approved. Do not promise deletion timing or act on a guessed retention period.
3. Legal hold, backups, audit/consent immutability, deduplication tombstones and post-expiry replay behavior must be resolved by P8-03 before any deletion implementation. Never purge evidence to relieve capacity.

## Backup/restore and reconciliation

1. P8 adds `20261222060000_p8_governance_spend_controls`; it was applied only to the exact task-owned disposable PostgreSQL recorded in the local P8 certification evidence. The later additive `20261224150000_p8_webhook_capacity_state` migration was applied only in a task-owned disposable PostgreSQL Testcontainer as the final migration in a fresh 75-migration deploy. Neither migration was applied to shared/Preview/Production. No backup/restore rehearsal has yet been performed for the capacity-state table.
2. This work does not certify backup/restore. Any future test-owned backup/restore must use synthetic fixtures, exact task-owned resources and recorded fingerprints; same-instance restore must be labeled as such.
3. After any separately authorized restore, verify migration status, tenant-scope invariants, append-only event continuity, control state, unmatched webhook/reconciliation state and synthetic usage ledger consistency before any future release review.
4. Never “repair” accepted/unknown, consent or audit data by editing rows or replaying a message.

## Preview infrastructure checklist — conditional synthetic deployment gate

**Current status: conditional GO for a protected, default-off synthetic Preview only.** No deployment until hosted CI passes on the exact candidate SHA and the owner establishes dedicated Preview PostgreSQL/Supabase and Redis, approved TLS/ACL, migration backup/restore, and secure branch-scoped configuration. This does not resolve P8-01 through P8-08 or authorize operational alerting, external webhooks, provider traffic, Production, real data, real messages, or schedulers/queues. If any isolation or credential boundary is unknown, stop.

- [ ] **Branch and project isolation:** identify the exact non-production branch and Preview projects; verify Production remains bound only to its existing production branch. Do not relink projects or change the production-branch setting as part of this checklist.
- [ ] **Dedicated PostgreSQL/Supabase:** provision or identify a Preview-only project/database and credentials. Prove it is not Production or a shared development database. Verify tenant/RLS expectations, migration inventory, backup creation, and a disposable restore rehearsal before any authorized Preview migration.
- [ ] **Dedicated Redis:** provision or identify Preview-only Redis credentials and endpoint; verify no Production/shared endpoint, apply the approved network/TLS/ACL posture, and prove the app uses only this instance.
- [ ] **Supabase identity:** verify the Preview `SUPABASE_URL`, anon key, and service-role key all belong to the isolated Preview project. Keep service-role material server-only; do not copy Production credentials or expose values in logs, tickets, or evidence.
- [ ] **Web/API BFF:** configure matching Preview-only `SHOPCITY_BFF_SHARED_SECRET` values on the web and API projects through the approved secret store. Verify exact trusted web origins and that the web backend destination resolves only to the API Preview deployment.
- [ ] **Deployment protection:** keep Vercel protection enabled on both Preview projects. Verify the intended protection flow end-to-end; only if that flow requires a bypass token, use a Preview-only token. Never disable protection or reuse a Production token.
- [ ] **Session and CSRF:** verify Preview-only `SESSION_SECRET` and `CSRF_SECRET` values and secure cookie/origin behavior; do not reuse Production secrets.
- [ ] **Cashier device-auth posture:** confirm Preview's device-token-only mode is intended and compatible with the isolated web/API flow; preserve existing device binding and do not weaken or bypass it.
- [ ] **Notification and worker gates:** keep WhatsApp default-off, provider credentials/resolvers absent, SMS and Email providers disabled, and no cron, scheduler, queue, or automatic reconciliation activation. Use synthetic data and mocked providers only.
- [ ] **Replica-aware webhook concurrency:** the local implementation uses a shared Redis lease with a deployment-wide cap, token-scoped renewal/release, and fail-closed dependency/configuration checks. Before any synthetic webhook test, verify isolated Preview Redis and replica-wide consistent finite test-only limits approved for this protected Preview; local integration evidence is not production capacity sign-off. Do not accept external provider callbacks.
- [ ] **Capacity alert delivery:** PostgreSQL now persists transition state/generation and deduplicates across replicas/restarts. The current `Logger.warn` sink is best-effort only; a failed log can be permanently missed and is not an operator-delivery guarantee. The tenant-scoped operations overview shows current state, but keep operator-alerting NO-GO until an authorized monitored/durable sink is designed and verified.
- [ ] **Preflight evidence:** record only redacted project/environment identity, isolation checks, migration/backup evidence, exact web-to-API linkage, protection results, and disabled-channel checks. Do not publish raw environment values or operational evidence before disposition.
- [ ] **Release boundary:** the current operator's instruction authorizes only this protected, default-off synthetic Preview after CI/isolation gates. P8-01 through P8-08 remain pending and are required before live operational use, external webhooks, provider dispatch, real-user consent capture, or operator-alert claims. A successful Preview build does not grant Production or live-message authorization.

Stop before any configuration, migration, or deployment action until the owner completes the authorized Preview resource/secret steps and the exact-SHA hosted CI and isolation gates pass. Stop unconditionally before Production, shared resources, external provider traffic, real messages, real-user consent collection, scheduler/queue activation, or operational alerting; these remain unauthorized.

## Tabletop and unfilled contacts

The synthetic tabletop is recorded in [`p8-synthetic-tabletop-2026-12-22.md`](../release-evidence/p8-synthetic-tabletop-2026-12-22.md). It exercises disable/submission race, webhook capacity, ambiguous outcome, provider outage, spend exhaustion, credential concern, and recovery/re-enable boundaries using synthetic state only. It is not a live incident or operational sign-off. Local tests verify task-owned Redis lease behavior and PostgreSQL transition-state deduplication, but do not prove external alert delivery, production multi-replica sizing, database/Redis degradation recovery, retention/export/hold lifecycle, measured capacity/SLO, or backup/restore for the new state table. Before operational use, name an incident commander/on-call contact, Security/Privacy/Finance participants, escalation path, severity criteria, evidence owner, response/recovery objectives and re-enable authority (P8-06). Do not contact customers, Meta, providers or external responders as part of a tabletop.
