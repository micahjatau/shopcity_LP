## Why

ShopCity should offer WhatsApp as a customer-selected channel for its existing transactional notifications while retaining SMS for customers who choose SMS. The current transactional SMS path already defines the business triggers and due times; WhatsApp should reuse those triggers without backfilling history or coupling its delivery state, consent, provider, or controls to SMS.

This proposal describes a disabled-by-default Cloud API integration. P1 policy work and the P2 schema-only persistence artifacts are separately authorized and completed. A separate P2-V authorization covered migration execution and synthetic database testing only in a newly created isolated disposable PostgreSQL environment; the authorized run completed on 2026-12-18. The migration was not applied to any shared, Preview, or Production database. See the run-specific evidence checkpoint for scope and results. This proposal does not authorize shared/live migration application, runtime implementation, Meta account changes, live configuration, schedules, or messages.

## What Changes

- Add a shared channel-routing decision for every existing transactional notification type, using existing SMS producer triggers/timing and one selected channel per notification identity.
- Capture explicit WhatsApp transactional consent through staff-assisted initial registration and one-time existing-customer enrolment; record the authenticated staff actor separately from customer authorization evidence. Provide dedicated withdrawal and formal re-enrolment operations; ordinary profile edits cannot reactivate withdrawn consent.
- Reuse one unselected-by-default radio selector in existing registration and customer-management interfaces for SMS, WhatsApp, Email, and explicit None. Email is preference-only/future-only and has no delivery infrastructure or routing fallback.
- Keep SMS delivery behavior and state independent for customers choosing SMS. Require explicit channel selection; allow WhatsApp-to-SMS fallback only with separate customer authorization, valid SMS eligibility and established non-submission. No preference alone authorizes fallback.
- Add separate WhatsApp persistence, `whatsapp.send` outbox handling, an F11 dispatch lane, a provider/configuration boundary, and a template registry covering all existing transactional notification types.
- Process authenticated delivery/status webhooks only. Do not process inbound messages, send automated replies, build a chatbot, or send marketing messages.
- Keep WhatsApp disabled by default behind independent environment and tenant controls. Investigate the existing Meta business account before selecting the final account/tenant structure. Keep the Meta administrative MCP disconnected and outside ShopCity runtime.

## Capabilities

### New Capabilities

- `meta-whatsapp-cloud-messaging`: consent- and preference-gated, template-only WhatsApp delivery for existing transactional notification types, with independent persistence and truthful status evidence.

### Unchanged Capabilities

- `sms-operations` and `sms-delivery-truthfulness`: existing SMS provider, message state, and dispatch lane remain separate; customers who continue to select SMS retain SMS delivery behavior. Any routing changes require regression proof and owner approval.
- Financial transactions, ledger records, existing notification triggers/timing, and historical notification evidence remain unchanged. No historical WhatsApp backfill is performed.

## Revised P4 authorization and boundary

P4-A backend preference/consent management, P4-B registration integration, and P4-C staff-managed withdrawal are complete in the isolated implementation worktree. P4-D is separately authorized by the current user request for local implementation and synthetic/disposable verification only. It reuses existing staff authentication, tenant-scoped customer management, registration transaction boundaries and P1–P4-A services; it adds no customer authentication, OTP infrastructure, portal, customer self-service interface, or new page. The registration capture gate remains default-off and every live evidence capture/verifier remains reject-by-default, so live customer consent collection is unavailable. P4-E is separately authorized by the current user for final local synthetic/non-dispatchable certification only; P5 and later phases remain separately gated. Live consent capture and all shared/Preview/Production operations remain unauthorized.

New and existing customers may use the same SMS/WhatsApp/Email/None selector in the existing workflows; the initial selection remains unset, and explicit None is distinct from an untouched choice. Email is only recorded as a future preference; no email delivery or fallback is built or activated. Refusing consent or leaving the preference unset does not block ordinary loyalty registration. P4-B's client payload expresses intent only and cannot supply tenant, staff actor or evidence references. Verified staff actor/tenant attribution is separate from affirmative customer authorization evidence; staff assertion alone never qualifies. SMS selection does not imply WhatsApp consent or SMS fallback. Fallback authorization is separate and must not be silently reinstated by WhatsApp re-enrolment. Withdrawal is a dedicated staff operation at the customer's request, immediately effective on persistence; fresh consent requires a dedicated re-enrolment operation and new append-only evidence. Ordinary profile toggles cannot reactivate withdrawn consent. P3-B handles any in-flight/ambiguous submission reconciliation; accepted external notices cannot be recalled. No automatic channel switch, historic backfill, route reopening, provider request, F11 or scheduler activation is authorized.

The existing age eligibility policy remains fail-closed and its evidence method, exact consent wording/purpose/lawful basis and evidence-retention schedule remain subject to owner/DPO approval. Synthetic customer-authorization and eligibility evidence is confined to tests and cannot be selected through a runtime flag or ordinary request. The P4-B UI may render only when both the server gate and an approved capture implementation report ready; with the current reject-by-default provider, it remains unavailable. No unapproved wording is represented as valid live consent.

## Impact

- P4-A/P4-B authorized source surface: the P4-A service and tests; existing staff-assisted customer-registration API/transaction and UI; an optional registration-intent DTO; a default-off server gate and reject-by-default evidence-capture boundary; generated API artifacts; and P4 OpenSpec/evidence. P4-B adds no migration, provider/configuration, `whatsapp.send`/F11, schedule or webhook behavior. Live capture is unavailable; P4-C–E remain separately gated.
- Source-reviewed SMS vocabulary is six template types—earn-confirmed, redemption-confirmed, transaction-reversed, balance-adjusted, card-replaced, and credit-expiry-reminder-v1—with eight producer locations. See the design inventory; this is a focused source inventory, not a proof that no other notification mechanism exists.
- P1 authorized a pure TypeScript routing policy, contracts, preference validation, synthetic unit tests and OpenSpec updates; that slice is complete. Separate P2 authorization covers only the Prisma schema, one additive migration, and the four WhatsApp OpenSpec artifacts. It does not authorize migration application, producer/dispatch integration, environment, schedule, credentials, Meta account operations or deployment.
- Production activation is a separate, explicitly authorized decision after legal, account, template, billing, privacy, security, capacity, monitoring, and release evidence is approved.

## P2 persistence authorization and boundary

P2 schema and one additive migration artifact are complete. P2-V separately authorized application/testing only in a task-owned disposable PostgreSQL 17.6 database and completed on 2026-12-18 (run `20261218T223619Z`); the exact P2 migration applied there, 49 focused database assertions and concurrent uniqueness/reservation checks passed, and a synthetic full-dump restore rehearsal passed in a second database on the same isolated instance. P2-V does not authorize or evidence a shared, Preview, or Production apply. P3-A subsequently added and tested the tenant-safe optional `SmsMessage` routing-identity link; P3-B/C/D and P3-E are separately recorded as locally verified, default-off/non-dispatchable work. P2 uniqueness is not an exactly-once or provider guarantee. Any P4 migration execution is confined to a fresh task-owned disposable database; never alter a verified migration or touch shared, Preview or Production databases. See `[private-local-path-omitted]`.

## Authorized local release-stabilization amendment — 2026-12-24

The operator authorized a narrow correctness/readiness extension after independent review found a potential duplicate-SMS submission race and P8-04 replica/alert reliability gaps. Implement durable application-level SMS submission fencing for eBulkSMS, Arkesel, and Africa's Talking without assuming vendor idempotency; quarantine ambiguous outcomes and preserve the existing provider selection, consent, route, template, timing, retry delay/budget and 429 contract. Also replace webhook process-local concurrency with a shared Redis lease and make capacity-transition state durable and readable through the existing tenant-scoped operations overview. This is local implementation/test authorization only: no live provider call, production or shared database change, infrastructure reconfiguration, scheduler/queue activation, Preview/Production operation, push, or deployment.

## Authorized Preview secret-resolution extension — 2026-12-26

The owner separately authorizes implementing the server-side Vercel Preview secret resolver, synthetic tests, bounded Preview-only webhook test-limit proposal, hosted CI, and a protected Preview deployment only after resource isolation, backup/restore, secure branch configuration, and Vercel protection are verified. The resolver is constrained to exact tenant/integration/purpose allowlist entries and server-only Preview variables. This does not authorize real Meta credentials, outbound WhatsApp dispatch, external callbacks, test-recipient messaging, Production changes, shared migration execution, schedules, or new paid resource provisioning. Prefer existing dedicated Preview Supabase/PostgreSQL and Redis; added cost requires separate explicit approval.
