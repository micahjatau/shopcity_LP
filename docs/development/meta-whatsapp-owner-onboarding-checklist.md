# Meta WhatsApp owner onboarding checklist

**Status:** preparation checklist only. This document does not authorize Meta account changes, callback registration, credential creation, message sends, infrastructure provisioning, scheduler activation, or Production changes. Complete decisions through owner-approved channels; never put secrets or full recipient numbers in this repository.

## 1. Account ownership and access

- [ ] Name the accountable business owner and backup owner for the Meta Business Portfolio.
- [ ] Identify the legal business/entity represented by the Portfolio and confirm it is the intended ShopCity business.
- [ ] Confirm Portfolio ID and display/business identity in an approved internal record (non-secret metadata only).
- [ ] List current Portfolio admins and remove/avoid unnecessary access using the owner's access-review process.
- [ ] Confirm who owns the Meta app, who can approve app changes, and who is authorized to create/test assets.
- [ ] Confirm tenant/account mapping for this isolated test. Do not infer a tenant from a recipient number or use an ambiguous shared asset mapping.
- [ ] Record access approval and review date without copying login details, cookies, recovery codes, or tokens.

## 2. WhatsApp Business Account (WABA)

- [ ] Identify the exact WABA and confirm that the owner can administer it.
- [ ] Confirm the WABA belongs to, or is explicitly authorized for, the intended Portfolio and business.
- [ ] Record the WABA ID and owner-approved tenant mapping as non-secret metadata.
- [ ] Confirm the WABA is a test/sandbox asset for this phase, or obtain written approval for the exact non-production asset and its limits.
- [ ] Confirm the app is attached to only the approved WABA/assets needed for this phase.
- [ ] Confirm no Production or unrelated tenant WABA/phone-number ID is included in configuration.

## 3. Test phone number

- [ ] Identify the exact Cloud API test phone-number ID and confirm it is the intended Meta test resource.
- [ ] Record the phone-number ID and display number only in the approved restricted record; do not put a recipient's full number in source control or chat.
- [ ] Verify the WABA/phone-number relationship in the owner-controlled Meta console/API evidence.
- [ ] Confirm the allowed send destination rules for the test resource and the maximum test attempts.
- [ ] Confirm there is no production number, customer list, campaign, or bulk-send capability in the test setup.
- [ ] Verify the phone ID-to-tenant mapping is unique and matches the ShopCity integration record before any callback registration.

## 4. App and credentials

- [ ] Select/create the dedicated development/test Meta app under owner control; record its non-secret App ID and ownership.
- [ ] Assign an owner for secret creation, storage, access review, rotation and revocation.
- [ ] Use an approved secret manager and record secret _references/metadata only_ where necessary. Never write secret values to `.env`, source control, command arguments, URLs, CI output, logs, screenshots, evidence docs or chat.
- [ ] Keep these credentials distinct:
  - [ ] Meta App Secret: used only to validate webhook HMAC signatures.
  - [ ] Webhook verification token: high-entropy challenge secret, separate from the App Secret.
  - [ ] System-user access token: server-side API credential, not an App Secret or verification token.
- [ ] Confirm the access token has only the currently required permissions/assets for the approved task; re-check current Meta documentation and avoid management scopes unless an approved operation needs them.
- [ ] Set token expiry, storage location, workload access role, rotation interval/trigger, emergency revocation procedure and owner.
- [ ] Confirm ingress does not receive or need the outbound messaging access token for status-only intake.
- [ ] Confirm credentials are not copied from another environment and that Preview/test/Production secret namespaces are separate.
- [ ] Do not retrieve a secret value merely to prove configuration; use non-secret metadata and owner attestation.

## 5. Template and message readiness (only if an outbound test is separately authorized)

- [ ] Product/legal owner approves the exact message purpose and content.
- [ ] Identify the exact template name, language/locale, category, immutable version/content and placeholder contract.
- [ ] Verify current Meta status is `APPROVED` and sendable in the exact WABA immediately before the authorized test; record source and timestamp, not credentials.
- [ ] Confirm the template matches the permitted test purpose and has no unapproved or ambiguous variable values.
- [ ] Confirm the intended recipient is an explicitly consented, owner-approved test recipient permitted by Meta's test environment. Keep the actual number in the approved secret/input channel.
- [ ] Obtain separate, written, time-bounded authorization naming exact environment/source SHA, test phone, recipient, template/version, max attempt count, operators, monitoring window and stop conditions. A checklist completion or P7 synthetic pass is not send authorization.
- [ ] Keep global provider enablement, tenant integration and dispatch controls disabled until all relevant gates pass. No automatic retries/fallback for ambiguous outcomes.

## 6. Webhook and security readiness

- [ ] Approve the dedicated public ingress architecture in `docs/architecture/meta-whatsapp-public-webhook-ingress-proposal.md` with owner, security and SRE sign-off.
- [ ] Prove the existing protected ShopCity UI/API deployment retains Vercel Authentication unchanged. Do not use deployment bypass values or query-string secrets.
- [ ] Confirm the dedicated callback hostname/project exposes only the intended GET verification and POST callback routes.
- [ ] Validate exact-raw-byte `X-Hub-Signature-256` HMAC using the App Secret and constant-time comparison before trusting/parsing POST data.
- [ ] Validate WABA and phone-number IDs against explicit unique mapping. Reject mismatches without mutating status state.
- [ ] Require distinct authenticated service-to-service identity for forwarding; scope it to the single inbox-write operation and expected audience/route.
- [ ] Verify replay/idempotency at the durable API inbox boundary, bounded timestamps/request IDs for internal forwarding, duplicate handling, and safe lost-response-after-commit behavior.
- [ ] Confirm API returns committed acknowledgement only after the durable inbox transaction. Persistence/overload failures must return non-2xx to Meta.
- [ ] Confirm bounded body size, concurrency, rate, forward timeout and durable inbox capacity from synthetic load tests and explicit SRE approval. P7 test values are not capacity approval.
- [ ] Confirm inbound text/raw payloads, recipient numbers, signatures, tokens and unsafe errors are not logged or persisted.
- [ ] Confirm redacted alerts, pending-age/capacity monitoring, incident response and callback rollback owner.

## 7. Privacy, legal, billing and operations

- [ ] Legal/privacy reviewer approves consent wording, purpose, evidence, actor attribution, withdrawal, lawful basis and retention/deletion treatment.
- [ ] Confirm this is transactional notification consent, distinct from marketing/SMS consent; no consent is inferred from another channel.
- [ ] Approve minimal event fields, inbox/consent/status retention, backups, deletion/de-identification process and access audit.
- [ ] Name the billing owner and verify current applicable Meta pricing, currency, billing conditions and any test-resource limits from official/current account evidence.
- [ ] Set an explicit spend ceiling, alert thresholds, account funding/authorization and who can stop spending.
- [ ] Name the monitoring, support, on-call, credential-rotation, kill-switch and rollback operators.
- [ ] Confirm status-only callback processing can remain available when outbound dispatch is disabled, so accepted-message evidence can still reconcile.
- [ ] Confirm no scheduler/recurring worker is enabled and no pending SMS event is replayed as part of this onboarding.

## 8. Exact-source go/no-go record

Before any callback registration or send, the owner must record (in the approved internal evidence system):

- [ ] Exact source SHA and isolated environment/deployment identity, verified without assuming that evidence from another checkout applies.
- [ ] Exact approved Portfolio/WABA/test-phone and tenant mapping (non-secret IDs only).
- [ ] Current hosted CI evidence for that exact SHA and independent review.
- [ ] Secret-store reference/permissions/rotation attestation, with values omitted.
- [ ] Approved template status evidence if sending is in scope.
- [ ] Ingress/security/SRE sign-off, finite tested limits, monitoring and rollback details.
- [ ] Privacy/legal, billing/spend and support approvals.
- [ ] Explicit allowed operations and time window. Keep callback registration and a one-message send as separate permissions; a send requires its own separate, narrowly scoped authorization.
- [ ] Stop conditions and post-test verification. Confirm no unintended send attempts, active schedulers, changed pending SMS, Production/master changes or lingering access.

## Stop conditions

Stop without proceeding if any owner, asset, mapping, recipient authorization, credential custody, approved template, source identity, service-auth boundary, capacity limit, privacy/billing decision or rollback owner is missing or ambiguous. Do not resolve an unknown by guessing or by weakening the existing Vercel protection. The verified P7 report remains synthetic-only evidence and is not changed by completing this checklist.
