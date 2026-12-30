## ADDED Requirements

### Requirement: WA-01 Cover existing transactional notification types without backfill

The system MUST route only owner-approved existing transactional notice types through their existing SMS business triggers and timing. WhatsApp MUST NOT change transactions or create historical backfill; marketing, inbound processing, automated replies and chatbot behavior are out of scope.

#### Scenario: Existing transactional trigger fires

- **WHEN** an `earn-confirmed`, `redemption-confirmed`, `transaction-reversed`, `balance-adjusted`, `card-replaced` or `credit-expiry-reminder-v1` trigger fires
- **THEN** the shared routing policy evaluates the customer's selected channel and eligibility at the existing trigger/timing
- **AND** no historical notification is created by later enablement or consent capture

#### Scenario: Unsupported or non-transactional event

- **WHEN** an event is not in the approved transactional registry or is marketing/inbound content
- **THEN** no WhatsApp intent or Meta request is created

#### Scenario: Inbound content shares a webhook envelope

- **WHEN** a verified webhook contains inbound message content
- **THEN** ShopCity discards that content without persistence, logging, reply or chatbot behavior

### Requirement: WA-02 Keep WhatsApp dispatch independent and disabled by default

The system MUST default the `WHATSAPP_ENABLED` environment gate and every tenant dispatch control to disabled. WhatsApp dispatch MUST require both independent controls and valid WhatsApp-specific configuration. The dedicated F11 lane MUST process only `whatsapp.send` and MUST NOT change SMS F3/F10 processing, SMS provider selection, consent, delivery state or backlog.

#### Scenario: No explicit enablement

- **WHEN** configuration is absent or either control is disabled
- **THEN** no WhatsApp provider call or new WhatsApp intent occurs
- **AND** existing SMS-selected behavior remains unchanged

#### Scenario: WhatsApp-only processing

- **WHEN** F11 is invoked with both controls enabled
- **THEN** it processes only due `whatsapp.send` events
- **AND** SMS F3/F10 remains independent

### Requirement: WA-03 Require explicit preference and customer-attributable WhatsApp consent

The policy MUST require explicit customer channel selection. A WhatsApp preference update requires valid WhatsApp consent scoped to the matching tenant, customer, purpose, notification types, notice version and time. Preference is not consent; SMS or marketing consent does not qualify.

#### Scenario: Preference is missing or unsupported

- **WHEN** preference is unset or contains an unsupported channel
- **THEN** the policy returns selection-required or invalid-preference respectively
- **AND** it does not assign a default channel or auto-enroll a legacy customer

#### Scenario: WhatsApp preference lacks valid consent

- **WHEN** WhatsApp preference is proposed with missing, invalid, withdrawn, expired, wrong-tenant/customer/purpose, SMS-only, marketing-only or staff-only asserted consent
- **THEN** the preference update is rejected with a stable reason code

#### Scenario: Consent is attributable to customer

- **WHEN** direct customer evidence or a staff-assisted record containing customer-attributable affirmative evidence is valid
- **THEN** it may satisfy the pure validation contract for the matching scope
- **AND** a staff assertion without direct customer evidence is rejected
- **AND** this policy does not itself collect, verify identity, persist or legally approve that evidence

#### Scenario: Consent is withdrawn or superseded

- **WHEN** current WhatsApp consent is withdrawn or superseded
- **THEN** every new WhatsApp submission decision is rejected immediately
- **AND** in-flight, accepted, ambiguous or unresolved submission state returns reconciliation-required rather than implying recall

### Requirement: WA-04 Route by explicit preference and authorize fallback separately

The policy MUST return a stable tenant/customer/type/occurrence identity. Primary SMS is independent of WhatsApp-only and fallback evidence. WhatsApp requires explicit preference, applicable consent and known eligibility. SMS fallback requires separate customer authorization, SMS/operational eligibility and proven non-submission. Relevant unknown evidence fails closed; reverse fallback is forbidden. P1 never dispatches or guarantees durable deduplication.

#### Scenario: Customer selects SMS

- **WHEN** the current preference selects SMS and existing SMS eligibility, template and channel checks pass
- **THEN** the existing SMS trigger/timing/provider/state path is used without WhatsApp coupling
- **AND** unknown or disabled WhatsApp-only and fallback-only evidence does not block the primary SMS decision

#### Scenario: Customer selects WhatsApp

- **WHEN** the current preference selects WhatsApp and consent and all WhatsApp eligibility evidence are valid
- **THEN** the policy returns an eligible WhatsApp decision for the stable notification identity
- **AND** this pure result is not a persisted route or concurrency guarantee

#### Scenario: Authorized fallback with confirmed non-submission

- **WHEN** WhatsApp is unavailable/disabled, SMS is eligible, separate customer fallback authorization and operational permission are valid, and original non-submission is established
- **THEN** the policy may return an SMS fallback decision for the same stable identity

#### Scenario: Fallback evidence or authorization is missing

- **WHEN** fallback authorization, SMS eligibility, operational permission or non-submission evidence is absent/unknown, or an active/accepted submission conflicts
- **THEN** no fallback is allowed and the policy returns a stable suppression, pause or reconciliation decision

#### Scenario: Same notification is replayed or conflicting intent exists

- **WHEN** the supplied prior-intent evidence identifies a duplicate or conflicting decision
- **THEN** the policy returns a duplicate or reconciliation decision
- **AND** durable uniqueness/concurrency control is explicitly deferred to persistence

#### Scenario: Queued preference changes

- **WHEN** a queued intent proposes a new route after preference change
- **THEN** rerouting is allowed only with established non-submission and current evidence applicable to the selected route, including separate SMS fallback authorization when routing to SMS from WhatsApp
- **AND** `never-submitted` qualifies only when no reservation exists
- **AND** in-flight, accepted or ambiguous outcomes require reconciliation

### Requirement: WA-05 Use independent provider credentials and an approved template registry

Runtime MUST use a WhatsApp-specific provider, separate server credentials, unambiguous tenant mapping, and a registry of currently approved templates. Secrets MUST NOT be logged or persisted in message records. Meta administrative MCP is not a runtime dependency.

#### Scenario: Configuration or account mapping is invalid

- **WHEN** WhatsApp is enabled but required configuration, credentials, tenant/account mapping or template binding is missing or invalid
- **THEN** dispatch fails closed before network I/O
- **AND** the phone-number ID is tenant-unambiguous; the API version is pinned; access token, App Secret and verification token are distinct server-side secrets

#### Scenario: Template status is unknown or not sendable

- **WHEN** the exact registry entry is unapproved, stale, paused, rejected, disabled, mismatched or not confirmed sendable
- **THEN** no request is submitted and a safe operational outcome is recorded

#### Scenario: Template is approved and matches

- **WHEN** the current tenant mapping and approved template entry match the notification type, locale and payload
- **THEN** only the exact approved template name, locale, category, version and permitted variables are submitted

#### Scenario: Template mapping is stale or mismatched

- **WHEN** the enabled mapping is missing, duplicated, disabled, not `APPROVED`, outside the configured status-freshness window, or mismatches the code-reviewed content hash, version, parameter format or ordered expected parameters
- **THEN** no HTTP request is made
- **AND** the provider returns a safe confirmed-local-non-submission outcome

#### Scenario: P5 has no approved Meta status source or secret adapter

- **WHEN** no authorized source has populated a fresh tenant-scoped template status, approved content hash and credential reference resolution is unavailable
- **THEN** the provider fails closed without account discovery, secret retrieval or network access

### Requirement: WA-06 Reserve dispatch and preserve truthful outcomes

The policy MUST define a stable channel-neutral identity and distinguish duplicate, reserved, accepted, ambiguous and confirmed-non-submission evidence. P3-B MUST provide a durable atomic reservation/state service for that identity, but existing producers and dispatch paths remain unwired until P3-C. Callers must use the service before any future provider request. Neither local identity nor reservation provides provider idempotency or exactly-once delivery. Provider acceptance is not delivery.

#### Scenario: Duplicate worker claims one notification

- **WHEN** workers concurrently claim the same routing decision
- **THEN** uniqueness and conditional state transitions permit at most one `SUBMITTING` attempt
- **AND** the provider is not called twice for that reservation

#### Scenario: Ambiguous provider outcome or worker crash

- **WHEN** transmission may have begun but no definitive outcome is persisted, including a crash after `SUBMITTING`
- **THEN** the message becomes `OUTCOME_UNKNOWN` or `RECONCILIATION_REQUIRED`
- **AND** it is not automatically replayed

#### Scenario: Provider accepts a request

- **WHEN** Meta returns a successful response with exactly one valid `wamid` message ID
- **THEN** the provider reports provider acceptance, which P6 may record as `ACCEPTED`
- **AND** delivery/read is not claimed without webhook evidence

#### Scenario: P5 classifies provider outcomes without replay

- **WHEN** the provider receives a structured Graph API 4xx rejection
- **THEN** it reports confirmed non-submission with a safe classification and opaque proof reference
- **WHEN** the request times out, a transport error or 5xx occurs, or a successful response lacks a valid message ID
- **THEN** it reports an ambiguous outcome
- **AND** P5 performs no automatic retry, SMS fallback, or claim of provider idempotency

#### Scenario: Proven pre-acceptance failure

- **WHEN** official provider evidence proves a failure was rejected before acceptance
- **THEN** only a bounded configured retry policy may retry it
- **AND** unclassified post-transmission failures remain ambiguous

#### Scenario: Non-submission and ambiguity are distinct

- **WHEN** prior state is never-submitted, reserved, submitting, accepted, outcome-unknown or confirmed-non-submission
- **THEN** the policy preserves that exact distinction, with `never-submitted` accepted only when no reservation exists
- **AND** fallback/reroute requires reliable non-submission evidence and no conflicting active reservation

#### Scenario: Existing SMS record references the shared intent

- **WHEN** an existing `SmsMessage` row is associated with a `NotificationRoutingDecision`
- **THEN** the composite reference enforces matching tenant and customer identity, with both nullable identity fields absent or populated together
- **AND** the migration leaves historical SMS rows unlinked and adds no uniqueness-per-intent constraint
- **AND** this identity relation alone does not provide reservation, dispatch deduplication, or exactly-once delivery

### Requirement: WA-06A Persist atomic reservations without activating dispatch

P3-B MUST use the tenant/customer/type/occurrence identity for SMS/WhatsApp arbitration and atomically persist fenced reservations and immutable transitions. It MUST revalidate current preference, consent and fallback at submission authorization, and MUST NOT call providers or activate producers, dispatch or schedulers. Expiry before authorization may allow a new fence; expiry after authorization requires ambiguity/reconciliation, never presumed non-submission.

#### Scenario: Competing workers reserve one identity

- **WHEN** separate workers concurrently reserve the same tenant/customer/type/occurrence identity
- **THEN** PostgreSQL serialization/row locking permits one active owner and a monotonic fencing value
- **AND** a duplicate worker or a request for the non-selected channel is denied without creating a second route or reservation

#### Scenario: Stale owner presents an old fence or token

- **WHEN** a reservation is reassigned before submission with a higher fence
- **THEN** the prior owner's token/fence cannot begin submission or record an outcome
- **AND** only the current owner/fence may transition the row

#### Scenario: Lease expires before the submission boundary

- **WHEN** a lease expires while the route remains `NEVER_SUBMITTED` and the submission boundary was not crossed
- **THEN** a new owner may acquire a higher fence
- **AND** the prior lease is not treated as provider evidence

#### Scenario: Lease expires after submission authorization

- **WHEN** a lease expires while a route is `IN_FLIGHT`
- **THEN** it becomes `OUTCOME_UNKNOWN` with reconciliation required
- **AND** no automatic retry, fallback or second lease is permitted

#### Scenario: Preference or consent changes before submission authorization

- **WHEN** current preference changes, WhatsApp consent is withdrawn/superseded/expired, scoped evidence becomes stale, or required persisted evidence is absent before `beginSubmission`
- **THEN** the transaction rejects new authorization or records safe pre-submit suppression
- **AND** no provider request is made

#### Scenario: Consent withdrawal races submission authorization

- **WHEN** consent withdrawal and `beginSubmission` race
- **THEN** the projection-row lock/serializable transaction makes one ordering authoritative: withdrawal first rejects authorization; submission authorization first is already in flight and is not claimed recallable
- **AND** any unresolved outcome requires reconciliation

#### Scenario: Fallback is authorized only after proven non-submission

- **WHEN** a prior WhatsApp route has no reservation and is `NEVER_SUBMITTED` or `CONFIRMED_NON_SUBMISSION`, current preference is SMS, and a distinct current customer-attributable SMS fallback authorization covers the type/purpose
- **THEN** one transaction records the SMS route revision and acquires the reservation for the same stable identity
- **AND** missing/expired/revoked authorization, active/inconclusive/accepted/unknown submission, or cross-tenant evidence denies fallback

#### Scenario: Submission outcome is persisted

- **WHEN** the service records provider acceptance, proven non-submission, ambiguous outcome or pre-submit suppression
- **THEN** the corresponding current state and append-only event snapshot are committed atomically
- **AND** provider acceptance is terminal local submission completion, not delivered status
- **AND** ambiguous outcomes require reconciliation and cannot be replayed automatically

#### Scenario: Service has no provider or producer side effects

- **WHEN** service methods are exercised in persistence tests
- **THEN** they issue no HTTP/provider call, create no scheduler work and alter no existing producer/dispatch behavior
- **AND** operational protection is claimed only for future callers that use this service

### Requirement: WA-07 Authenticate and bound status webhooks

The application MUST authenticate, bind, bound, and durably accept WhatsApp status evidence without processing inbound messages or depending on outbound controls.

#### Scenario: GET verification uses a distinct bounded challenge

- **WHEN** a client requests verification at `/api/v1/webhooks/whatsapp/phone/:phoneNumberId`
- **THEN** the separate GET endpoint requires `hub.mode=subscribe` and a bounded challenge
- **AND** it validates a distinct per-integration verification token with constant-time comparison

#### Scenario: POST authenticates exact bytes and account binding

- **WHEN** a POST status request reaches `/api/v1/webhooks/whatsapp/phone/:phoneNumberId`
- **THEN** a route-scoped Fastify hook captures exact raw bytes and enforces a 3,000,000-byte limit
- **AND** strict `X-Hub-Signature-256` HMAC-SHA256 is checked with the integration App Secret using constant-time comparison before JSON parsing
- **AND** `object`, WABA ID, and phone-number ID are verified against the route-bound integration
- **AND** secrets are resolved only through references and unavailable references fail closed

#### Scenario: Ingress bounds and correlation are exact

- **WHEN** an authenticated status batch is admitted
- **THEN** only status evidence is processed, with finite configured ingress concurrency/rate, per-integration pending/unmatched queue capacity, total retained-inbox row capacity, and worker batch size
- **AND** at most 1,000 status updates are accepted per batch and correlation uses exact provider-message ID only
- **AND** pending, unmatched, quarantined, and processed evidence all count toward total retained capacity
- **AND** normalized evidence is durably persisted before HTTP 200

#### Scenario: Valid status batch is durably accepted

- **WHEN** a signed, account-bound payload contains supported status events and has sufficient queue capacity
- **THEN** normalized status evidence is committed before HTTP 200
- **AND** provider/raw payload/customer content is not persisted
- **AND** status projection occurs asynchronously and idempotently

#### Scenario: Duplicate event or full queue with only duplicates

- **WHEN** an authenticated status batch repeats already persisted deduplication keys
- **THEN** the endpoint returns HTTP 200 without repeating effects
- **AND** duplicate detection occurs before queue-capacity rejection

#### Scenario: Signed malformed or unsupported status

- **WHEN** a signed, account-bound JSON envelope contains an invalid status shape, unsupported status or more than 1,000 updates and both configured capacities allow the new evidence
- **THEN** one or more bounded quarantine records retain only normalized `UNSUPPORTED` evidence, safe identifiers, a digest-derived deduplication key and a safe reason category
- **AND** no message status is changed
- **AND** HTTP 200 is returned only after quarantine persistence commits

#### Scenario: Total retained inbox capacity is full

- **WHEN** a signed, account-bound request contains new deduplication keys and the per-integration retained-row cap is already full
- **THEN** no new inbox rows are committed and the endpoint returns non-2xx
- **AND** a duplicate-only request remains idempotently acknowledged
- **AND** P7 does not delete retained evidence to make room; an owner-approved P8 retention/capacity policy is required before activation

#### Scenario: Wrong signature or integration/account binding

- **WHEN** the signature is invalid, an integration/secret reference is missing, or route phone/WABA/metadata does not match exactly
- **THEN** no inbox or message state is changed
- **AND** the endpoint returns non-2xx without exposing secret or account details

#### Scenario: Oversized, overloaded, or persistence-failed request

- **WHEN** raw bytes exceed 3,000,000, configured rate/concurrency/queue/retained-row limits reject a new event, required limit configuration is missing/invalid, or durable persistence fails
- **THEN** business state is not falsely advanced
- **AND** the endpoint returns 413 or another non-2xx response; an unpersisted new status is never acknowledged as successful

#### Scenario: Inbound message content or a message-only payload is present

- **WHEN** a valid signed and account-bound payload includes inbound `messages` content with or without `statuses`
- **THEN** inbound content is discarded without persistence, logging, reply or chatbot behavior
- **AND** supported statuses alone may be persisted and a valid message-only payload is acknowledged after authentication/identity validation

#### Scenario: Outbound dispatch is disabled

- **WHEN** global, integration, tenant dispatch or template send controls are disabled after provider acceptance
- **THEN** the authenticated webhook still accepts and processes delivery evidence
- **AND** webhook intake performs no send, retry or fallback

### Requirement: WA-08 Reconcile delivery status monotonically

The system MUST retain immutable normalized status evidence and project `ACCEPTED`, `SENT`, `DELIVERED`, `READ`, `FAILED`, and reconciliation states monotonically, using exact tenant/integration/provider identity, provider event times, and bounded recoverable processing without resend.

#### Scenario: Projection uses exact identity and provider time

- **WHEN** a status event is projected
- **THEN** correlation uses exact tenant, integration, and provider message ID only
- **AND** stored status times use provider event timestamps rather than receipt time
- **AND** inbox-state and message-projection transitions are atomic and bounded
- **AND** unknown identifiers and conflicting evidence remain available for bounded reconciliation

#### Scenario: Authorized operator manually invokes a bounded reconciliation phase

- **WHEN** an authenticated active tenant admin with current tenant-scoped `OPERATIONS_ACCESS` approval posts one `PENDING` or `UNMATCHED` phase for an integration
- **THEN** the server derives tenant scope from the session, verifies that the integration belongs to that tenant, and processes no more than the configured finite worker batch size (at most 1,000)
- **AND** the request cannot supply a tenant ID or override the batch size
- **AND** the actor, request ID, phase, safe outcome counts, and bounded failure category are audit-recorded, with fixed-cardinality monitoring counters
- **AND** `FOR UPDATE SKIP LOCKED` and message-row locks protect concurrent invocations, and repeated invocation cannot apply the same inbox event twice
- **AND** unauthorized, inactive, unapproved, or cross-tenant requests do not process inbox rows
- **AND** no cron, scheduler, queue, provider send, retry, or SMS fallback is activated

#### Scenario: Duplicate, delayed, or skipped positive status

- **WHEN** duplicate/out-of-order `sent`, `delivered`, or `read` evidence arrives, including `read` with no separate `delivered` event
- **THEN** processing is idempotent and progression rank prevents downgrading the current state
- **AND** only observed provider milestone timestamps are recorded

#### Scenario: Failed status without prior positive evidence

- **WHEN** a failed status is correlated to an accepted message and no positive delivery status exists
- **THEN** the message delivery projection becomes `FAILED` with only a safe provider error category
- **AND** the system does not retry or fall back to SMS

#### Scenario: Conflicting terminal/failure evidence

- **WHEN** failure conflicts with positive evidence or distinct failure categories conflict
- **THEN** all normalized inbox evidence is retained and the message is marked `RECONCILIATION_REQUIRED`
- **AND** the existing projection is not silently downgraded or overwritten
- **AND** the system does not automatically resend

#### Scenario: Provider ID is unmatched or ambiguous

- **WHEN** the exact provider ID has no matching message or matches more than one message in the same tenant/integration
- **THEN** the event remains `RECONCILIATION_REQUIRED`
- **AND** no status is attached by recipient, time, content, or cross-tenant search
- **AND** a bounded manual recheck can process it after unique P6 acceptance evidence appears

#### Scenario: Worker interruption and recovery

- **WHEN** processing stops before its database transaction commits
- **THEN** both message projection and inbox processing state roll back
- **AND** a later bounded worker invocation can process the durable pending event

#### Scenario: Unsupported voice status

- **WHEN** `played` or another unsupported status is received for this template-only send lane
- **THEN** it is quarantined as normalized unsupported evidence and does not change delivery status

### Requirement: WA-09 Enforce emergency controls, withdrawal and safe recovery

Future dispatch MUST honor independent default-off controls, explicit withdrawal, safe recovery, and business-expiry boundaries; all unknown authorization conditions fail closed.

#### Scenario: Controls apply at claim and submission boundaries

- **WHEN** new work is created, claimed, or reaches the provider-submission boundary
- **THEN** independent environment and tenant/integration WhatsApp controls are checked at each applicable boundary
- **AND** a disabled control blocks new WhatsApp work but does not stop authenticated status webhooks or erase evidence
- **AND** an in-flight or accepted request is not recalled and an ambiguous request is never made retryable

#### Scenario: Withdrawal and fallback remain independent

- **WHEN** a customer withdraws WhatsApp consent or fallback is considered
- **THEN** withdrawal blocks new WhatsApp submissions
- **AND** SMS fallback requires separate customer authorization, SMS eligibility, explicit operational permission, and proven non-submission
- **AND** unresolved submissions require reconciliation and accepted messages are not recallable

#### Scenario: Credit-expiry eligibility uses the database clock

- **WHEN** a credit-expiry reminder is authorized for submission
- **THEN** `earliestExpiresAt` is compared with PostgreSQL `clock_timestamp()` before and after submission authorization
- **AND** work at or after the deadline is suppressed
- **AND** database-clock failure fails closed without provider I/O

#### Scenario: Control changes are authenticated and audited

- **WHEN** an operator requests a control change
- **THEN** the action is authenticated, scope-checked, and idempotent
- **AND** append-only audit evidence records trusted actor/time, prior/new state, safe reason, and correlation

#### Scenario: Disable with queued or reserved work

- **WHEN** either WhatsApp dispatch control is disabled before submission
- **THEN** a new WhatsApp submission is blocked and queued/pre-submit reserved work is paused or safely released
- **AND** SMS fallback is considered only when separate customer authorization, SMS eligibility, explicit operational permission and reliable non-submission evidence all pass
- **AND** unknown emergency fallback semantics fail closed

#### Scenario: Authorized operator changes a control

- **WHEN** an authenticated operator authorized for the exact global or tenant/integration scope requests a disable or enable
- **THEN** the control change is idempotent and the append-only audit records actor, scope, prior/new state, server time, safe reason and correlation
- **AND** the request cannot change another tenant's control or alter customer preference/consent

#### Scenario: Unauthorized, cross-tenant, stale or duplicate control request

- **WHEN** caller role/scope is unauthorized, tenant binding differs, expected state is stale, or an identical request is retried
- **THEN** no unauthorized state transition occurs and no other tenant's existence/control is disclosed
- **AND** permitted duplicate request semantics do not create duplicate state effects or erase prior audit evidence

#### Scenario: Disable during or after submission

- **WHEN** a request is already `SUBMITTING`, ambiguous, or `ACCEPTED`
- **THEN** it is treated as in-flight/non-recallable and never blindly replayed if ambiguous
- **AND** authenticated status webhooks continue to be processed while outgoing dispatch is disabled

#### Scenario: Re-enable after event eligibility expires

- **WHEN** paused work is revisited after its business eligibility window, including at/after `earliestExpiresAt` for credit expiry
- **THEN** it is suppressed without a provider call

### Requirement: WA-10 Minimize data and require approved retention and activation controls

The system MUST minimize operational data and retain evidence only under approved policy; retention, access, production secret resolution, and activation MUST fail closed until the required owners approve exact scope and values.

#### Scenario: Secret references and telemetry remain separated

- **WHEN** credentials or operational events are handled
- **THEN** access token, App Secret, and GET verification token remain distinct and reference-only in application persistence
- **AND** secret values never appear in logs, traces, metrics, or audit records
- **AND** recipient/customer data are masked or dropped and operational metrics use bounded labels
- **AND** raw webhook bodies and inbound message text are never persisted

#### Scenario: Evidence lifecycle and activation remain policy-gated

- **WHEN** consent, control/audit, inbox, status, deduplication, or backup evidence reaches a retention boundary
- **THEN** it is retained, de-identified, or deleted only under applicable owner/legal/privacy-approved policy
- **AND** P7 evidence is not silently evicted at capacity
- **AND** retention enforcement, operator access, production secret resolution, and activation fail closed without named policy/security approval
- **AND** production activation also requires Meta account readiness, approved templates, billing limits, monitoring, capacity, and incident-response ownership

#### Scenario: Webhook and delivery telemetry are processed

- **WHEN** status evidence or an operational event is accepted
- **THEN** only required normalized fields and a deduplication key are persisted
- **AND** raw payloads, inbound content, credentials, full recipients and unbounded customer/message identifiers are absent from logs/traces/metrics

#### Scenario: Retention policy is not approved

- **WHEN** the owner/legal/privacy retention and deletion treatment for each evidence class is unknown
- **THEN** no retention job deletes, expires, de-identifies or evicts that evidence
- **AND** new distinct webhook evidence at a full P7 retained-inbox cap is rejected without deleting existing evidence, while duplicate-only events remain idempotently acknowledged
- **AND** activation remains prohibited

#### Scenario: Approved retention is applied

- **WHEN** an authorized policy exists for normalized status, consent, audit, backup and deduplication evidence
- **THEN** only the approved bounded, auditable and retry-safe retention/de-identification/deletion action is applied to eligible records
- **AND** legal holds and required immutable consent/control evidence remain protected
- **AND** synthetic restore and duplicate-redelivery behavior are verified before any separate live authorization

#### Scenario: Required security/readiness evidence is missing

- **WHEN** secret-store/least-privilege/rotation ownership, existing Meta account investigation, approved templates, billing or capacity limits, monitoring or incident-response owners are not approved
- **THEN** local synthetic/mock implementation may remain disabled and report not-ready
- **AND** production activation, live secret resolution and external control-plane changes are prohibited

### Requirement: WA-11 Record staff-assisted customer authorization safely

Preference operations MUST use authenticated eligible same-tenant staff. Staff identity is not customer evidence: grants, refusals and fallback require verifier-confirmed customer-attributable evidence. Initial choice is explicit; refusal leaves loyalty registration intact. Existing-customer enrolment is one-time and never infers a channel. Unknown/stale eligibility fails closed. P4-B remains default-off; live capture is unavailable pending owner/DPO/security approval.

#### Scenario: Authorized staff records explicit initial WhatsApp authorization

- **WHEN** an authorized staff actor performs an initial-registration operation for a same-tenant customer and a trusted verifier supplies separate affirmative customer evidence, current policy/text version, applicable eligibility, and current recipient binding
- **THEN** the service records WhatsApp preference and consent atomically with distinct single-use customer evidence references, staff actor, capture method, recipient binding and server time
- **AND** consent refusal or absence does not prevent ordinary loyalty registration
- **AND** no externally reachable consent route or dispatchable work is created by P4-A

#### Scenario: Staff assertion alone or forged actor/tenant is supplied

- **WHEN** customer evidence is absent/invalid, or caller-supplied staff/tenant attribution conflicts with authenticated context
- **THEN** the grant is denied with no consent event or preference change
- **AND** cross-tenant customer access is denied without exposing customer existence

#### Scenario: Customer explicitly selects SMS

- **WHEN** authorized staff records the customer's explicit SMS choice with valid customer authorization evidence
- **THEN** an SMS preference event is written
- **AND** WhatsApp consent and SMS fallback remain independent and ungranted

#### Scenario: Existing customer uses one-time enrolment

- **WHEN** an existing customer is enrolled with an explicit choice or refusal through the one-time operation
- **THEN** only that existing customer record and notification preference/consent evidence are affected
- **AND** retries/concurrent requests produce one durable enrolment outcome without recreating a customer, card, loyalty account or historical notice

#### Scenario: Eligibility or recipient evidence is missing

- **WHEN** applicable WhatsApp eligibility, customer authorization evidence, current policy version or recipient-binding evidence is absent, invalid or stale
- **THEN** WhatsApp consent is not granted and no channel is inferred
- **AND** eligibility evidence must include verifier-issued checked/valid-until timestamps and fail closed when missing, future-dated, expired or invalid; no fixed age threshold is invented by P4-A
- **AND** the service does not collect real evidence or contact a provider

### Requirement: WA-12 Withdraw and re-enrol through explicit append-only transitions

WhatsApp consent MUST use append-only ABSENT/ACTIVE/WITHDRAWN/SUPERSEDED transitions. Dedicated withdrawal immediately blocks new submissions. Formal re-enrolment requires fresh unused evidence, current policy, eligibility and recipient binding; profile changes cannot reactivate consent. Preserve prior evidence; re-enrolment never restores SMS fallback. Recipient changes supersede consent and revoke fallback without selecting SMS. Serialize transitions with P3-B's consent boundary.

#### Scenario: Withdrawal persists

- **WHEN** authorized staff records the customer's withdrawal with valid request evidence
- **THEN** a new append-only WITHDRAW event and current projection commit atomically
- **AND** subsequent P3-B `beginSubmission` cannot authorize a route against the withdrawn/stale consent pointer
- **AND** the primary channel is not silently switched and fallback is not granted

#### Scenario: Withdrawal races submission authorization

- **WHEN** withdrawal and P3-B `beginSubmission` race on the same consent projection
- **THEN** withdrawal-first makes the new current pointer/status visible and submission authorization is denied
- **AND** if `IN_FLIGHT` commits first, withdrawal remains effective for future submissions but does not claim recall; the existing request is retained for outcome/reconciliation
- **AND** in-flight monitoring is counted for follow-up, while the route remains `IN_FLIGHT`; the persisted reconciliation flag is set only after an outcome is ambiguous

#### Scenario: Repeated withdrawal

- **WHEN** the same effective withdrawal is retried or the consent is already withdrawn
- **THEN** the service returns an idempotent withdrawn result without duplicating a withdrawal event

#### Scenario: Formal re-enrolment after withdrawal

- **WHEN** authorized staff invokes the dedicated re-enrolment operation with fresh customer evidence, current policy/text version, eligibility and current recipient binding
- **THEN** the service appends a new GRANT event and atomically updates the current projection and WhatsApp preference
- **AND** the previous WITHDRAW event remains immutable and fallback remains ungranted unless separately authorized

#### Scenario: Re-enrolment is stale, replayed or ineligible

- **WHEN** re-enrolment reuses old evidence, supplies a stale expected current event, has an obsolete policy version, active consent, missing/unknown eligibility, or invalid recipient binding
- **THEN** the request is denied without changing withdrawn/superseded evidence or restoring consent

#### Scenario: Concurrent re-enrolment and withdrawal

- **WHEN** re-enrolment and withdrawal requests contend for the current projection
- **THEN** transaction locking/serialization orders the state transitions; an operation based on stale evidence/pointer is denied, and the final current projection never points to a withdrawn grant as ACTIVE

#### Scenario: Recipient binding changes

- **WHEN** the trusted customer-management transaction changes the customer's recipient phone
- **THEN** recipient-binding invalidation runs in the same transaction, appends consent supersession and fallback revocation evidence, and clears a WhatsApp preference to unselected
- **AND** prior consent is not transferred to the changed recipient

### Requirement: WA-13 Preserve preference separation and non-dispatch boundary

P4 MUST keep explicit SMS preference, WhatsApp consent and per-type SMS fallback independent; none may be inferred or preselected. P4-A MUST preserve F0–F10 and legacy SMS while P3-C/P3-D remain default-off and non-dispatchable. It MUST create no route, dispatch record, provider call, schedule activation or historical backfill.

#### Scenario: Fallback is separately granted or withdrawn

- **WHEN** a valid customer-authorized per-type fallback grant/revocation is recorded
- **THEN** the evidence verifier confirms the exact transactional purpose and notification type, and only the matching SMS fallback projection/event changes
- **AND** evidence references are single-use across preference, consent, and fallback actions; each reference belongs to one event, and replayed or cross-type evidence is denied
- **AND** primary SMS selection, WhatsApp consent, and fallback remain separate states

#### Scenario: Re-enrolment after withdrawal

- **WHEN** WhatsApp consent is freshly re-enrolled
- **THEN** previously withdrawn fallback remains unauthorized until a separate fresh authorization is captured

#### Scenario: Service operations run under P4-A

- **WHEN** registration, enrolment, read, preference, consent, fallback, supersession, withdrawal, re-enrolment or recipient-invalidation operations are exercised
- **THEN** they change only scoped preference/consent evidence and any same-transaction customer phone update
- **AND** existing legacy SMS execution and P3-B reservation semantics remain intact, with no route/outbox/message/provider/scheduler side effect

#### Scenario: Retention or live evidence procedure remains unapproved

- **WHEN** the actual evidence procedure or retention schedule has not been approved by the owner/DPO
- **THEN** only synthetic evidence may be used in tests and externally reachable live consent capture remains unavailable
- **AND** no retention duration or live procedure is invented

### Requirement: WA-14 Integrate initial registration with default-off, atomic evidence handling

P4-B MUST integrate optional notification intent into the existing staff registration transaction using P4-A. The server capture gate defaults false and the production evidence capture/verifier rejects by default. Client intent is not evidence; omitted intent leaves preference unset. P4-A writes share the customer transaction and fail closed atomically. Refusal/unset does not block registration; marketing remains independent. No dispatch or backfill is permitted.

#### Scenario: Capture gate is disabled

- **WHEN** notification intent is omitted or `P4B_STAFF_REGISTRATION_CAPTURE_ENABLED` is false/unset
- **THEN** existing registration behavior and marketing consent persist unchanged and the UI hides capture controls
- **AND** if an intent is nevertheless supplied, the API rejects before opening the customer transaction and creates no customer/card/consent/idempotency/notification evidence

#### Scenario: Server capability is fail-closed

- **WHEN** the flag is true but no approved evidence-capture implementation is wired and ready
- **THEN** capability remains false and capture is unavailable
- **AND** no runtime env option, client field or ordinary user/staff request can activate a synthetic verifier

#### Scenario: Explicit SMS, WhatsApp and no-channel choices

- **WHEN** an eligible supervisor/admin registration includes valid verified SMS choice evidence, or distinct verified WhatsApp-choice and WhatsApp-consent evidence with current eligibility/recipient binding, or valid refusal evidence
- **THEN** the P4-A service records only the corresponding preference/consent/fallback state in the caller's existing transaction
- **AND** omitting the notification intent leaves preference unset; WhatsApp selection without valid affirmative consent cannot create active consent
- **AND** refusal/unset does not prevent ordinary customer registration and marketing consent remains independent

#### Scenario: WhatsApp evidence is missing, forged, stale or ineligible

- **WHEN** preference and consent references are missing/equal/reused, eligibility is missing/unknown/stale, recipient binding mismatches, or client-supplied actor/tenant/evidence assertions are forged
- **THEN** the request is rejected and no active WhatsApp consent or preference is committed
- **AND** an in-transaction failure rolls back customer, CustomerConsent, card, audit/idempotency and all P4 evidence

#### Scenario: SMS fallback is separate and per type

- **WHEN** fallback is selected for one or more transactional notification types
- **THEN** each type requires separate verifier-issued affirmative customer evidence and only those types are authorized
- **AND** primary SMS selection, WhatsApp consent, or marketing opt-in does not authorize fallback

#### Scenario: Repeated request or partial failure

- **WHEN** an identical registration request is retried or any registration/P4 persistence step fails after earlier writes in the transaction
- **THEN** the same idempotency key returns the one complete response or the whole transaction rolls back
- **AND** no duplicate customer, card, consent or preference event is committed

#### Scenario: No dispatch or backfill is created

- **WHEN** registration preference/consent capture is exercised with synthetic evidence
- **THEN** no route, `OutboxEvent`, `SmsMessage`, `WhatsAppMessage`, provider call, scheduler work or historical backfill is created
- **AND** existing P4-A operations remain compatible

### Requirement: WA-15 Show and perform one-way staff-managed consent withdrawal

The supervisor/admin workflow MUST show tenant-scoped consent state and permit one-way, customer-requested withdrawal only through the approved server evidence path. P4-A MUST atomically record withdrawal with server-derived staff attribution and time. Withdrawal blocks new WhatsApp authorization but does not recall in-flight, accepted or ambiguous work. It MUST NOT switch to SMS, grant fallback, replay notices or reactivate through ordinary profile controls; formal re-enrollment is P4-D only.

#### Scenario: Authorized staff sees current scoped state

- **WHEN** an authorized supervisor/admin loads a customer in the staff tenant
- **THEN** the UI displays the current preference and WhatsApp status (`ABSENT`, `ACTIVE`, `WITHDRAWN` or `SUPERSEDED`) from the server with the current event pointer
- **AND** unauthorized roles and cross-tenant customer IDs cannot read or change that state

#### Scenario: Confirmed withdrawal is attributed and appended atomically

- **WHEN** authorized staff confirms a customer-requested withdrawal and P4-A verifies trusted evidence for the current event pointer
- **THEN** the existing P4-A service atomically appends one immutable WITHDRAW event with authenticated staff attribution and server time and updates the scoped current projection
- **AND** future WhatsApp submission authorization is rejected, the selected channel is not silently switched, no fallback is granted, and no notification/dispatch record is created

#### Scenario: Capture/evidence is unavailable, forged, or stale

- **WHEN** the production capture/verifier is unready, customer-request evidence is missing/invalid, or the expected consent event pointer is stale
- **THEN** the request fails closed or returns the documented stale-state conflict without accepting a staff assertion as customer evidence
- **AND** no partial consent/event, preference, audit or dispatch write occurs; the UI keeps withdrawal unavailable when capture is not ready and exposes an accessible unavailable/failure/refresh message

#### Scenario: Client assertions cannot authorize withdrawal

- **WHEN** the request includes client-supplied actor, tenant, evidence reference, time, eligibility or recipient-binding assertions
- **THEN** the server ignores or rejects those assertions and derives staff identity from authenticated context and time from the server
- **AND** the withdrawal is accepted only after explicit confirmation and trusted customer-request evidence passes the server-owned P4-C/P4-A boundary
- **AND** live capture remains unavailable while the evidence procedure is unapproved; synthetic evidence is test-only

#### Scenario: Withdrawal repeats or races submission authorization

- **WHEN** an effective withdrawal is retried or races P3-B `beginSubmission`
- **THEN** repeat withdrawal is idempotent without a duplicate event; withdrawal-first blocks new authorization, while an already `IN_FLIGHT` request is not recalled
- **AND** reconciliation counts/guidance are displayed and ambiguous outcomes remain subject to reconciliation
- **AND** accepted/in-flight/ambiguous work is not recalled; the UI explains reconciliation for ambiguous work
- **AND** the selected channel and append-only consent history are preserved with no SMS switch, fallback grant or historical replay

#### Scenario: Staff cannot reactivate consent or cause fallback

- **WHEN** staff toggles the withdrawn control or changes a profile preference after withdrawal
- **THEN** no GRANT/ACTIVE transition occurs; the withdrawn control remains one-way and disabled, and only the separate P4-D formal re-enrolment flow may reactivate with fresh evidence
- **AND** no automatic SMS switch, fallback grant, historical replay or external message occurs

### Requirement: WA-16 Reuse one explicit channel selector for registration and staff-managed profiles

Registration and existing customer workflows MUST reuse one accessible, unset-by-default channel selector for SMS, WhatsApp, Email and explicit None. Email and None are preference-only/suppressed and MUST NOT fall through. WhatsApp requires separate consent evidence; marketing remains separate. Actor/tenant remain server-derived, cashier permissions stay unchanged, and no Email delivery infrastructure or work is added.

#### Scenario: New registration starts unset and explicit None remains available

- **WHEN** an authorized staff member opens registration or a customer preference with no saved choice
- **THEN** no radio is preselected and the choices include SMS, WhatsApp, Email, and None
- **AND** choosing None persists a distinct no-transactional-channel value while leaving every option blank remains unset
- **AND** both choices create no message, route, fallback or delivery work; loyalty registration and marketing consent remain independent

#### Scenario: Email is stored without delivery capability

- **WHEN** an authorized, evidence-verified preference selects Email
- **THEN** the preference is persisted as Email and the routing policy returns a stable unsupported/suppressed decision
- **AND** no SMS/WhatsApp fallback, route/outbox/message/provider/scheduler work, or Email infrastructure is created

#### Scenario: WhatsApp choice does not assert WhatsApp consent

- **WHEN** a staff member selects WhatsApp in registration or a profile
- **THEN** the server requires separate valid customer-attributable affirmative WhatsApp evidence, current eligibility and recipient binding through the P4-A verifier/service
- **AND** a missing/unready verifier, staff-only assertion, client-supplied evidence reference or invalid/stale evidence fails closed

#### Scenario: Shared selector preserves accessibility and permission boundaries

- **WHEN** registration and existing-customer profile workflows render the channel choice
- **THEN** both reuse the same accessible radio-group component, while staff actor and tenant remain server-derived and existing cashier permissions remain unchanged
- **AND** customer/card/loyalty data and financial behavior are unaffected; marketing consent remains separate

### Requirement: WA-17 Enroll existing customers and formally re-enroll WhatsApp only with fresh evidence

P4-D MUST provide idempotent one-time existing-customer preference enrollment and a separate formal WhatsApp re-enrollment flow. Re-enrollment requires fresh customer-attributable evidence, the current consent pointer/policy, eligibility and recipient binding. It cannot restore fallback or replay history. Production evidence remains reject-by-default; neither operation may create dispatch work or call a provider.

#### Scenario: One-time existing-customer enrollment

- **WHEN** authenticated supervisor/admin staff records a first notification choice for an existing same-tenant customer through the existing customer-management workflow
- **THEN** the operation records that choice (or explicit None) against that existing customer ID only
- **AND** repeated/concurrent attempts are idempotent or conflict without creating duplicate customers, cards, loyalty accounts, consent events or preference events
- **AND** marketing consent, financial transaction behavior, append-only consent/preference history, tenant isolation and P3-B authorization semantics remain unchanged

#### Scenario: Fresh formal re-enrollment after withdrawal

- **WHEN** authenticated supervisor/admin staff invokes the dedicated operation in the existing customer-management workflow for the existing customer ID with the current consent pointer and fresh unused customer evidence, current policy/version, eligibility and recipient binding
- **THEN** P4-A appends a new GRANT event and updates current consent/preference atomically, with actor/tenant/time derived by the server
- **AND** prior withdrawal evidence remains immutable and prior SMS fallback remains unauthorized

#### Scenario: Re-enrollment evidence or pointer is stale, reused or unavailable

- **WHEN** capture is unready, evidence was reused or is not customer-attributable, the expected pointer is stale, eligibility/binding is unknown or invalid, or the request races withdrawal
- **THEN** the request fails closed without partial preference/consent/audit/dispatch writes and cannot resurrect prior evidence
- **AND** actor, tenant and time are derived by the server; normal preference updates cannot reactivate withdrawn/superseded consent
- **AND** only the dedicated formal re-enrollment flow with fresh evidence can reactivate consent

#### Scenario: Email, enrollment and re-enrollment remain non-dispatchable

- **WHEN** P4-D operations are exercised with synthetic evidence
- **THEN** no `OutboxEvent`, `SmsMessage`, `WhatsAppMessage`, provider call, scheduler work, Email send or historical replay is created
- **AND** no cashier permission is added and the existing P1–P4-C/SMS contracts remain covered by regressions

### Requirement: Persistence model inventory and P2 boundary

The P2 persistence contract MUST retain its tenant-safe, append-only model inventory and no-backfill boundary. Persistence does not activate runtime paths; any shared, Preview or Production apply requires separate authorization and environment-specific backup/restore evidence.

#### Scenario: Model inventory and tenant-scoped projection keys are enforced

- **WHEN** the declared P2 schema and migration are validated and focused PostgreSQL assertions run
- **THEN** the model inventory includes `CustomerNotificationPreference`, `CustomerNotificationPreferenceEvent`, `WhatsAppConsentState`, `WhatsAppConsentEvent`, `SmsFallbackAuthorization`, `SmsFallbackAuthorizationEvent`, `NotificationRoutingDecision`, `NotificationRouteRevision`, `WhatsAppTenantIntegration`, `WhatsAppDispatchControl`, `WhatsAppDispatchControlEvent`, `WhatsAppTemplateBinding`, `WhatsAppMessage`, `WhatsAppSubmissionAttempt`, and `WhatsAppWebhookInbox`
- **AND** current projection keys are tenant/customer; tenant/customer/purpose; tenant/customer/type/purpose; integration per explicit row; and control tenant/integration
- **AND** routing identity is tenant/customer/notification-type/occurrence; WhatsApp linkage is unique by tenant/routing-decision and tenant/outbox-event; webhook deduplication is unique by tenant/deterministic key; provider phone ID is globally unique
- **AND** preference channel/event channel are nullable and absent/null means selection required; preference events contain source/actor reference, trusted change time, integer version and opaque evidence reference; the current projection/event pointer is tenant/customer scoped
- **AND** WhatsApp consent is independent of marketing/SMS consent and stores WhatsApp channel, DB-constrained transactional purpose, applicable notification types, integer notice version, validity interval, capture method/direct-customer-evidence flag, time, optional actor and opaque reference; the projection distinguishes ACTIVE/WITHDRAWN/SUPERSEDED and points to immutable evidence through a tenant/customer/purpose-scoped FK
- **AND** SMS fallback stores SMS channel, DB-constrained transactional purpose, exact notification type and a scoped current-event FK; it is not inferred from another permission
- **AND** route/revision evidence IDs are real tenant/customer/type/purpose-scoped FKs; routing identity channel may be null; identity/message persist six P1 submission states plus reservation NONE/ACTIVE/CONFLICT/UNKNOWN; WhatsApp message has typed delivery/reconciliation states; message-to-identity and template-binding relations enforce customer/integration scope
- **AND** append-only evidence tables deny SQL mutation; webhook normalized event fields are immutable while processing fields may change, and webhook inbox deletion is denied

#### Scenario: Scoped relations, bounded fields and disabled defaults are enforced

- **WHEN** P2 relational constraints, indexes and catalog state are checked
- **THEN** tenant/customer/linkage relations use tenant-scoped composite foreign keys with RESTRICT; the optional webhook/message FK is `(tenantId, integrationId, messageId) -> WhatsAppMessage(tenantId, integrationId, id)`
- **AND** preference-event version is unique per tenant/customer; submission-attempt number is unique per tenant/message; indexes support preference/consent/fallback lookup, stable identity, due WhatsApp work and pending inbox work
- **AND** there is no cascade, raw body/text, raw message content, credential value or full recipient; dispatch controls default disabled; template bindings are unpopulated/UNKNOWN (typed states also include UNAPPROVED, APPROVED, PAUSED, REJECTED and DISABLED)
- **AND** account mapping cardinality remains unresolved; multiple explicit mappings are permitted but phone ID remains globally unambiguous and no account is configured

#### Scenario: P2 persistence remains separate from runtime dispatch

- **WHEN** P2 persistence is applied for verification
- **THEN** P1 policy remains distinct from persistence, reservation, atomicity or concurrency proof; P2 itself does not connect existing SMS records to routing identity (P3-A later added that optional tenant-safe link)
- **AND** P2-V evidence is limited to `[private-local-path-omitted]` and the task-owned disposable PostgreSQL environment; it is not a shared/Preview/Production apply
- **AND** the three pre-existing Prisma-declared supporting indexes absent from the baseline remain unresolved; the full restore was a second database on the same isolated instance, not independent-cluster DR
- **AND** migration is additive/no-backfill and rollback is disable/roll-forward rather than destructive drop; retention, legal basis, notice wording, evidence storage, age expiry and final account cardinality remain undecided
- **AND** provider, dispatch, scheduler, F11, shared/Preview/Production and live-message behavior remain outside P2

### Requirement: WA-06B Integrate credit-expiry routing atomically without dispatch

P3-C MUST preserve legacy credit-expiry behavior when its gate is false. When enabled in an authorized environment, it MUST atomically persist the stable UTC-reminder-date route, revision, fenced reservation history and reminder link using P1/P3-B. The reminder links to exactly one outbox event or scoped route. The enabled path creates no legacy-dispatchable SMS work, provider call or scheduler work and does not authorize other producers or P3-D.

#### Scenario: P3-C gate is absent or false

- **WHEN** the credit-expiry routing gate is not explicitly true
- **THEN** the existing F2 reminder timing, amount calculation, outbox event, queued SMS row, reminder row and `nextAttemptAt` behavior remain unchanged
- **AND** P1/P3-B are not used to change the legacy SMS lane

#### Scenario: Explicit preference routes an enabled isolated reminder

- **WHEN** the gate is true and an eligible credit-expiry candidate has current persisted preference and applicable evidence
- **THEN** the route uses occurrence `credit-expiry-reminder.v1:<UTC YYYY-MM-DD>` and one tenant/customer/type identity
- **AND** the route/revision, fenced reservation/release evidence and credit-reminder link are committed in one serializable transaction
- **AND** no `sms.send`, `SmsMessage`, WhatsApp message, provider request or scheduler task is created

#### Scenario: Preference is missing or WhatsApp evidence is not eligible

- **WHEN** no channel preference exists, or WhatsApp preference lacks current attributable consent or known channel eligibility
- **THEN** the durable decision is selection-required or fails closed with a stable policy reason
- **AND** no channel is inferred and no provider-dispatchable work is created

#### Scenario: Concurrent/repeated sweep or transaction failure

- **WHEN** duplicate sweeps race on one tenant/customer/reminder date, or any insertion/reservation step fails
- **THEN** the unique route and reminder identities yield at most one complete committed unit
- **AND** rollback leaves no orphan route, reservation event, or business reminder
- **AND** distinct UTC reminder dates remain distinct occurrences

#### Scenario: Tenant boundary is crossed

- **WHEN** the route association references a different tenant/customer identity
- **THEN** composite foreign keys reject the transaction without partial persistence

#### Scenario: P3-C remains non-dispatchable

- **WHEN** P3-C intent records exist
- **THEN** legacy F3/F10 cannot observe them because no outbox/SMS record exists
- **AND** provider, F11, scheduler activation and P3-D behavior remain outside this requirement

### Requirement: WA-18 Dispatch WhatsApp through a fenced default-off outbox lane

P6 MUST use a dedicated `whatsapp.send` outbox consumer and F11 lane, with independent default-off/fail-closed gates, P3-B authorization, truthful durable outcomes, and no automatic retry or SMS fallback.

#### Scenario: Final authorization revalidates the complete route

- **WHEN** a claimed WhatsApp message is about to cross the provider boundary
- **THEN** the worker uses P3-B's transaction-aware authorization boundary to revalidate stable tenant/customer/type/occurrence and route revision, reservation owner/token/fence/lease, one-channel preference, current transactional WhatsApp consent, current recipient/customer binding and withdrawal state, notification eligibility, configuration, and the exact fresh approved template binding
- **AND** provider I/O occurs outside the database transaction

#### Scenario: F11 remains default-off and separate from SMS

- **WHEN** any global environment, tenant integration, tenant dispatch-control, or exact template gate is false, missing, malformed, stale, or unknown
- **THEN** the dedicated `whatsapp.send` consumer remains suppressed or deferred and makes no provider request
- **AND** a WhatsApp route is never sent by legacy `sms.send`/F3/F10 workers while SMS-routed notices and existing SMS behavior remain unchanged

#### Scenario: Fencing preserves truthful outcomes without replay

- **WHEN** duplicate claims race, a stale worker resumes, or provider outcome is ambiguous
- **THEN** P3-B fencing prevents duplicate authorization/submission and a stale worker cannot send or overwrite a newer route
- **AND** accepted, confirmed non-submission, suppression/deferral, and ambiguous outcomes are persisted truthfully
- **AND** any outcome after possible transmission that is not durably known is quarantined for reconciliation and never automatically replayed
- **AND** P6 performs no retry or SMS fallback, even when separate fallback authorization exists

#### Scenario: No live or exactly-once claim

- **WHEN** this local lane is implemented or verified
- **THEN** no scheduler is activated and no live provider call is made
- **AND** exactly-once delivery is not claimed

#### Scenario: Any independent gate is off or unknown

- **WHEN** the global, tenant integration, tenant dispatch control, or exact template gate is false, missing, malformed, stale, or unknown
- **THEN** no provider request is made and durable work is safely suppressed or deferred
- **AND** no SMS fallback is attempted

#### Scenario: Current authorization changes before submission

- **WHEN** preference, applicable consent, recipient binding, withdrawal state, eligibility, route revision, reservation fence, configuration, or template readiness changes before the P3-B submission boundary
- **THEN** atomic authorization rejects the stale worker and records a safe durable disposition
- **AND** the worker makes no provider request

#### Scenario: Competing, duplicate, or stale worker

- **WHEN** duplicate claims race or a worker presents an old owner, token, or fence
- **THEN** at most one current reservation can cross the submission boundary
- **AND** a stale worker cannot send or overwrite newer route state

#### Scenario: Provider accepts or confirms non-submission

- **WHEN** the provider returns one valid acceptance identifier or a definitive non-submission result
- **THEN** P6 durably records acceptance (not delivery) or the safe confirmed non-submission disposition
- **AND** it does not retry or fall back to SMS

#### Scenario: Provider outcome is ambiguous or persistence fails

- **WHEN** timeout, transport failure, 5xx, malformed response, worker crash, or persistence failure occurs after possible transmission
- **THEN** the route is durably marked `OUTCOME_UNKNOWN`/reconciliation-required when possible
- **AND** restart/recovery does not automatically resubmit the message

#### Scenario: Legacy SMS consumer sees a WhatsApp-routed intent

- **WHEN** a queued `sms.send` item refers to a current WhatsApp route or reservation
- **THEN** the SMS boundary rejects/suppresses it without calling the SMS provider
- **AND** normal SMS-routed F3/F10 eligibility, provider routing, retry keys, rate limits and definitive 429 retry contract remain unchanged, while ambiguous outcomes are fenced and never replayed automatically

### Requirement: SMS-01 Durably fence external provider submissions

Every network-backed SMS provider submission MUST acquire a durable, provider-independent reservation before external I/O. Concurrent invocations, queue redelivery, worker restart, or a stale result MUST NOT cause the same SMS intent to be submitted again while an earlier outcome is in progress or ambiguous. Provider-side idempotency headers MAY remain where already used, but the system MUST NOT rely on undocumented or unverified provider guarantees.

#### Scenario: Concurrent workers contend for one SMS intent

- **WHEN** separate workers process the same tenant-scoped `SmsMessage` and outbox event concurrently
- **THEN** one durable compare-and-set reservation succeeds before provider I/O
- **AND** every losing or redelivered worker discards without calling the provider
- **AND** the existing route, consent, template, recipient and channel eligibility checks remain authoritative

#### Scenario: Worker restarts with a submission reservation

- **WHEN** a process stops after persisting the reservation and before durably recording a definitive provider outcome
- **THEN** a restarted worker observes the persisted reservation and MUST NOT submit again
- **AND** if the reservation window elapses without a definitive result, the message becomes provider-outcome-unknown/reconciliation-required and is not automatically retried

#### Scenario: Provider response is ambiguous

- **WHEN** transmission may have begun and the adapter observes a timeout, transport failure, HTTP 5xx, malformed success response, or accepted response that lacks required tracking evidence
- **THEN** the adapter marks the outcome unknown and the worker durably quarantines it without automatic retry
- **AND** a provider-supplied idempotency header is not treated as proof that a retry is safe

#### Scenario: Definitive non-submission is retryable

- **WHEN** an adapter receives a response that establishes non-submission and is explicitly classified as retryable, including the existing HTTP 429 behavior
- **THEN** the existing retry budget and delay remain in force
- **AND** a redelivered job before `nextAttemptAt` does not bypass that delay
- **AND** a new provider attempt is reserved only after the retry is due

#### Scenario: Existing SMS business behavior remains unchanged

- **WHEN** a customer selects SMS and the existing transactional trigger fires
- **THEN** notification selection, consent, template, recipient, producer timing, retry budget, retry delay and rate-limit contract remain unchanged except that ambiguous provider submissions are never blindly replayed
- **AND** no undocumented provider fields or live provider calls are introduced

### Requirement: WA-19 Record versioned, scoped and verifiable operational-policy provenance

P8 operational policy approval MUST be tenant-scoped, versioned, persisted as auditable decision history, and evaluated with trusted database time; invalid or absent evidence fails closed.

#### Scenario: Approval evidence is complete and transactionally audited

- **WHEN** synthetic approval or revocation evidence is recorded
- **THEN** append-only evidence includes policy/version/scope, authenticated approver identity, matching separately provisioned authority, trusted database timestamp, and effective interval
- **AND** approval and revocation writes are audited in the same transaction
- **AND** later revocation or supersession disables that version without editing prior history
- **AND** global and integration scopes are rejected until separately designed and authorized
- **AND** local engineering creates no genuine owner/DPO approvals and tests use synthetic grants/history only

#### Scenario: Ordinary configuration cannot manufacture approval

- **WHEN** a process environment or ordinary configuration claims a policy is approved without a current, scope-matching persisted decision event and authorized approver grant
- **THEN** the policy remains unapproved and all dependent operations fail closed
- **AND** no effective status, approver, or approval timestamp is inferred from configuration

#### Scenario: Synthetic approval, supersession and revocation are evaluated

- **WHEN** a test fixture supplies a valid synthetic tenant-scoped approver grant and append-only approval event for one policy version
- **THEN** the policy is effective only within its persisted interval and exact tenant scope
- **AND** a later revocation or supersession disables that version without editing its prior history
- **AND** global/integration policy scope, missing/expired/revoked/other-tenant grants, stale versions, future-dated approval events and unavailable trusted database time deny the operation
- **AND** effective start is inclusive and expiry is exclusive at the trusted database-time boundary

### Requirement: WA-20 Keep control, approval, spend and audit reads transactionally consistent

P8 control, approval, spend, and audit decisions MUST use transactionally consistent reads and compatible locking; external provider I/O MUST occur outside database transactions.

#### Scenario: Policy, budget, control and audit snapshots are compatible

- **WHEN** control state, current approval, policy history, budget, or applicable audit history is read or changed
- **THEN** reads use one repeatable database snapshot or a version-checked equivalent
- **AND** control changes serialize with P6 authorization using integration → dispatch-control → template → message lock order
- **AND** policy changes and budget reservations use a documented compatible lock order or explicit revision check
- **AND** P6's database transaction ends before external HTTP
- **AND** a confirmed disable wins against not-yet-authorized work, while in-flight/accepted work remains non-recallable and ambiguous work is never replayed

#### Scenario: Control and audit histories are read consistently

- **WHEN** a control transition commits concurrently with an operational-history read
- **THEN** the response reflects one database snapshot with correlated control and audit transitions
- **AND** rollback or failed audit append leaves neither a partial control transition nor a partial audit record

#### Scenario: Emergency disable races submission authorization

- **WHEN** disablement and P6 authorization contend for the same integration/control rows
- **THEN** compatible locks/version checks yield one linearized result, with no provider call if disablement commits first
- **AND** no DB transaction is held across mocked provider HTTP

### Requirement: WA-21 Reserve tenant spend atomically and preserve actual-charge provenance

Spend authorization MUST use an effective approved tenant-scoped budget/price policy, exact integer minor-unit accounting, atomic reservations, and append-only usage events; uncertainty fails closed.

#### Scenario: Invalid policy or unavailable ledger blocks spending

- **WHEN** policy is missing, stale, unapproved, invalid, outside its effective interval, or the ledger/database clock is unavailable
- **THEN** authorization fails closed without provider I/O, retry, SMS fallback, or accepted-state mutation
- **AND** hard-cap exhaustion is confirmed non-submission
- **AND** live provider dispatch remains independently disabled

#### Scenario: Concurrent reservation at the hard cap

- **WHEN** concurrent messages attempt to reserve synthetic estimated cost near or at a tenant hard cap
- **THEN** account/policy locking or optimistic versioning permits only reservations that fit the exact remaining capacity
- **AND** all other work is confirmed non-submission with no provider call

#### Scenario: Confirmed non-submission releases and ambiguous outcome holds

- **WHEN** P6 durably records confirmed non-submission for a reservation
- **THEN** the route transition releases only that reservation through an append-only event, atomically and only once
- **AND WHEN** the provider outcome is ambiguous or accepted without actual billing evidence
- **THEN** its reservation remains held until actual-charge or safe reconciliation evidence, and no charge is fabricated or automatically released

#### Scenario: Actual charge is reconciled

- **WHEN** a separately identified synthetic billing source submits an idempotent actual charge for a tenant reservation
- **THEN** the ledger records exact currency/minor units, source reference, source version, event identity and trusted time
- **AND** estimated/reserved amounts remain distinguishable from actual provider charges
- **AND** actual charges are not inferred from status webhooks or invented prices

### Requirement: WA-22 Enforce deployment-wide webhook concurrency and durable capacity state

Webhook ingress MUST preserve bounded backpressure and evidence. The configured concurrency limit MUST be enforced deployment-wide through a shared Redis lease, not an in-process counter; lease ownership and release MUST be token-safe, lease loss MUST fail closed before webhook persistence, and Redis/configuration failure MUST NOT fall back to a per-process limit. Capacity transitions MUST be durably deduplicated across replicas and process restarts and exposed through the existing authenticated, tenant-scoped operations overview. Logging is supplementary and MUST NOT be claimed as durable operator delivery. Capacity-alert persistence failure MUST NOT undo already committed webhook evidence or block intake.

#### Scenario: Missing thresholds report unknown

- **WHEN** warning or critical occupancy thresholds are absent or unapproved
- **THEN** readiness reports the threshold state as unknown rather than inventing a value

#### Scenario: Capacity recovery admits new evidence safely

- **WHEN** capacity has safely recovered and a valid distinct event arrives
- **THEN** the event may be durably accepted without deleting or mutating retained evidence
- **AND** the current state/generation is durably stored in one current-state row per tenant integration, including the active policy version, and is readable through the authorized operations overview
- **AND** duplicate observations across replicas/restarts do not advance the generation or publish another transition
- **AND** alert-state persistence or supplemental log failure does not block authenticated ingress or change webhook evidence

#### Scenario: Warning, critical and recovery thresholds

- **WHEN** synthetic pending/retained occupancy crosses warning, critical, and recovery boundaries
- **THEN** the durable state and authorized operations overview expose the correct bounded state and monotonic generation once per transition
- **AND** no customer, phone, message payload or unbounded identifier is included

#### Scenario: Shared webhook concurrency across replicas

- **WHEN** concurrent webhook requests arrive at multiple application instances sharing the configured Redis service
- **THEN** no more than the configured deployment-wide number holds an active lease
- **AND** completion/abort releases only the owning token, while process loss is recovered by bounded lease expiry
- **AND** lease loss, incompatible replica configuration, or Redis unavailability fails closed before evidence persistence
- **AND** no local-counter fallback, scheduler, queue, or provider call is introduced

#### Scenario: Duplicate and distinct webhook at saturation

- **WHEN** a valid duplicate and then a new distinct status event arrive at the retained-inbox cap
- **THEN** the duplicate remains idempotently acknowledged, the new event is rejected safely, and existing evidence is unchanged
- **AND** alert-sink failure does not alter either outcome

### Requirement: WA-23 Assess retention and privacy without destructive action

Retention eligibility MUST be a tenant-scoped, authorized, auditable report; local certification MUST remain non-destructive and must not invent retention periods.

#### Scenario: Local privacy assessment is non-destructive and redacted

- **WHEN** retention eligibility is assessed or operational reports/alerts are produced
- **THEN** eligibility uses only the current persisted policy version and trusted time, and absent/unapproved/revoked policy grants no candidate authorization
- **AND** credentials, customer identifiers, and webhook payloads remain redacted
- **AND** destructive deletion, eviction, de-identification, and automatic expiry remain disabled in P8 local certification
- **AND** a DPO-reviewable procedure describes decisions, legal holds, evidence classes, backups, audit, and recovery without inventing periods

#### Scenario: Report retention eligibility under a synthetic policy

- **WHEN** an authorized test operator queries synthetic evidence for an effective synthetic retention policy
- **THEN** only tenant-scoped eligible counts and policy provenance are reported
- **AND** no row is deleted or modified

#### Scenario: Policy is absent, revoked or cross-tenant

- **WHEN** no effective policy exists or the requesting actor/scope is wrong
- **THEN** candidate counts do not grant deletion and no other tenant's evidence is disclosed

### Requirement: WA-24 Exercise P8 incidents synthetically and stop before live operations

The P8 local tabletop MUST exercise required incidents synthetically, capture auditable outcomes and deficiencies, and stop before live operations.

#### Scenario: Required incident set is rehearsed with synthetic adapters

- **WHEN** the local tabletop exercises emergency disablement, inbox saturation, ambiguous submission, provider outage, spend exhaustion, credential compromise, and recovery/re-enablement
- **THEN** it uses synthetic state and mocked HTTP, secret, and alert adapters
- **AND** evidence captures expected/actual response, state changes, alerts, prohibited actions, and unresolved deficiencies
- **AND** no real credentials, Meta calls, customer consent, live messages, scheduler activation, shared database, deployment, push, or merge is permitted

#### Scenario: Synthetic tabletop incident reaches an unresolved authority decision

- **WHEN** recovery requires an unapproved real operator/policy value
- **THEN** the exercise stops at the local fail-closed boundary and records the blocker without inventing approval or performing an operational action

### Requirement: WA-25 Resolve WhatsApp secrets only from scoped Preview allowlists

The runtime MUST resolve WhatsApp tokens and webhook secrets only from a server-side Vercel Preview allowlist. Each reference MUST match one tenant, integration, and purpose. Environment names MUST follow the fixed WhatsApp secret-name policy; database data MUST NOT select arbitrary names.

#### Scenario: Exact scope resolves the intended secret

- **WHEN** both Preview markers are exact and one valid entry matches the database integration's tenant, integration, reference, and purpose
- **THEN** the secret is returned only to the server-side provider or webhook verifier
- **AND** token, App Secret, and verification token remain distinct entries

#### Scenario: Scope substitution is attempted

- **WHEN** a reference is unknown, duplicated, cross-tenant, cross-integration, or requested for another purpose
- **THEN** resolution returns no secret and does not try another environment variable

### Requirement: WA-26 Fail closed on Preview secret configuration

Missing, malformed, ambiguous, or invalid secret configuration MUST resolve to no secret. Secret values, references, and raw errors MUST NOT appear in logs or client responses. Resolver success MUST NOT enable outbound dispatch.

#### Scenario: Required setting or bound value is invalid

- **WHEN** an allowlist, environment name, or bound value is absent or invalid, or the runtime is not exact Preview
- **THEN** resolution returns no secret without blocking unrelated API startup or exposing secret material

#### Scenario: Outbound dispatch remains disabled

- **WHEN** `WHATSAPP_ENABLED` is unset or false
- **THEN** no access token is resolved and no provider request is made
- **AND** secret resolution does not authorize an external webhook callback

#### Scenario: Preview cannot dispatch even when send gates are enabled

- **WHEN** either `VERCEL_ENV=preview` or `SHOPCITY_DEPLOYMENT_ENV=preview`, even if `WHATSAPP_ENABLED`, tenant dispatch controls, and a scoped access-token reference are otherwise valid
- **THEN** the provider returns confirmed local non-submission before resolving an access token
- **AND** no Meta HTTP request is made
- **AND** no configuration or secret-resolution result can override this Preview denial

### Requirement: WA-27 Limit synthetic customer-evidence capture to one attested Preview tenant

The system MUST permit synthetic customer-notification evidence only in the exact owner-authorized Preview deployment and one exact synthetic tenant. The path MUST fail closed unless a separate explicit enable gate, exact Vercel Preview environment markers, exact configured commit-ref and commit-SHA matches, and the effective Preview database project identity are all verified. Production, local, unknown or mismatched contexts MUST reject capture and verification. Existing P4-B/P4-D feature gates remain independently required. Tenant-ID validation MUST accept normal RFC UUIDs and only the exact legacy Preview fixture `00000000-0000-0000-0000-000000000001`; this exception MUST be confined to this synthetic Preview tenant allowlist and MUST NOT relax other UUID validation.

Synthetic references MUST be server-minted, short-lived, authenticated, and bound to the exact action, decision, tenant, customer, purpose, notification type, recipient binding and issue time. References MUST NOT be accepted from or returned to the client. The serializable P4-A evidence-reuse check MUST provide atomic single-use semantics. Synthetic verification MUST report `SYNTHETIC_PREVIEW`, `SYSTEM`, and `directCustomerEvidence=false`. The P4 service MUST accept synthetic evidence only through the gated verifier and only for SMS, email, or decline-preference actions. Persisted synthetic preference `source` values MUST be prefixed `SYNTHETIC_PREVIEW:` in the existing text field, exposed through the existing profile API source field, and shown as an accessible persistent UI marker even after capture is unavailable; the HMAC reference MUST remain server-side and MUST NOT be returned to the client. The synthetic Preview capture adapter and issuer MUST NOT mint references for WhatsApp consent, withdrawal, re-enrolment, or SMS-fallback actions, and MUST refuse those actions before recipient lookup. The P4 service MUST independently reject them before any write because current consent constraints allow SYSTEM attribution only for non-authorized supersession; no schema migration is authorized in this amendment. Synthetic consent MUST NOT authorize P6 submission. The UI MUST display an accessible, persistent test-only warning whenever this adapter is available. The feature MUST NOT send provider messages, activate F11/schedulers, process real-customer evidence, or alter Production.

#### Scenario: All Preview guards match for the allowlisted tenant

- **WHEN** the server verifies the explicit synthetic-capture gate, all exact Vercel Preview markers, configured commit-ref and commit-SHA, the known Preview database project, the single configured synthetic tenant, and the relevant P4 feature flag
- **AND** an authenticated staff action occurs within that tenant
- **THEN** the server may mint short-lived synthetic evidence bound to that exact operation
- **AND** the preference service records only supported channel/decline choices with `captureMethod=SYSTEM` evidence and no real-customer consent claim
- **AND** the evidence reference is consumed once within the existing database transaction and is never exposed to the client

#### Scenario: Exact legacy Preview tenant ID is the only UUID-format exception

- **WHEN** the configured tenant ID is exactly `00000000-0000-0000-0000-000000000001` and every existing Preview, branch, SHA, database, feature-flag, and actor-tenant check passes
- **THEN** the synthetic Preview adapter may report ready for that exact tenant
- **AND** other non-RFC UUID tenant IDs remain rejected
- **AND** evidence-reference, customer-ID, authentication, and non-synthetic UUID validation remain unchanged

#### Scenario: Environment, deployment, database, or tenant attestation is absent or mismatched

- **WHEN** any required marker/allowlist is missing, invalid, inconsistent, local, Production, or points to a different branch/SHA/database/tenant
- **THEN** capture readiness is false and all capture/verification operations fail closed
- **AND** no customer preference, consent, fallback, or notification event is written

#### Scenario: Synthetic consent reaches a dispatch authorization boundary

- **WHEN** SYSTEM/non-direct consent reaches P6 final submission authorization
- **THEN** P6 rejects it as non-customer evidence
- **AND** no provider request or outbox dispatch is started

#### Scenario: Staff uses the synthetic Preview interface

- **WHEN** synthetic evidence capture is available in registration or customer-preference/withdrawal/re-enrollment UI
- **THEN** the interface displays a persistent accessible disclosure that records are disposable test data, the flow does not capture valid real-customer consent, and no messaging is sent
- **AND** server-side exact-tenant checks remain authoritative regardless of UI state

#### Scenario: Preview provider or scheduler remains disabled

- **WHEN** synthetic customer evidence is enabled for an authorized test window
- **THEN** `WHATSAPP_ENABLED` remains false, tenant dispatch controls remain disabled, and F11/scheduler/queue jobs remain inactive
- **AND** no Meta/provider request, external callback, real recipient, backfill, Production change or paid resource provisioning occurs

### Requirement: WA-28 Keep synthetic preference acceptance separate from customer consent

The system MUST retain the SMS, WhatsApp, Email, and None radio choices while treating synthetic Preview evidence as preference testing only. Synthetic preference persistence MUST be limited to SMS, Email, and None, retain `SYNTHETIC_PREVIEW:` provenance, and be verifiable by tenant-scoped read-back. Repeated existing-customer enrollment MUST not create duplicate evidence. Synthetic evidence MUST NOT create or reactivate WhatsApp consent, authorize SMS fallback, or authorize P6 submission. Staff-recorded withdrawal MUST fail closed until an approved customer-attributable evidence and persistence contract is available. Hosted Preview use MUST remain behind exact-SHA CI, deployment, database, tenant, recovery, isolation, protection, and schema-drift disposition gates; an owner-approved deferral MUST be recorded without claiming schema equivalence or authorizing DDL; provider dispatch and schedulers remain disabled.

#### Scenario: Synthetic SMS, Email, or None preference is saved

- **WHEN** an authorized synthetic Preview staff action selects SMS, Email, or None for the allowlisted disposable customer
- **THEN** the preference is persisted with the `SYNTHETIC_PREVIEW:` source marker and no valid-consent claim
- **AND** a tenant-scoped read-back returns the same choice and provenance
- **AND** no provider request or scheduler action occurs

#### Scenario: Synthetic WhatsApp choice does not create consent

- **WHEN** a synthetic Preview user selects WhatsApp or requests WhatsApp consent without genuine customer-attributable evidence
- **THEN** the service rejects the operation before preference or consent writes
- **AND** no consent, fallback authorization, P6 authorization, or provider request is created

#### Scenario: Existing-customer enrollment is repeated

- **WHEN** the same existing-customer enrollment is submitted again after its first successful synthetic preference write
- **THEN** the existing evidence-reuse/atomicity rules prevent duplicate preference evidence
- **AND** the persisted preference remains tenant/customer scoped

#### Scenario: Staff withdrawal lacks approved customer evidence

- **WHEN** staff attempts to withdraw WhatsApp consent through the synthetic Preview adapter without an approved customer-attributable evidence source
- **THEN** the operation fails closed before any consent-state write
- **AND** the UI reports that withdrawal was not recorded

#### Scenario: Preview release gates are incomplete

- **WHEN** hosted CI for the exact SHA, owner attestation of the deployed Preview database and synthetic tenant, recovery/isolation evidence, protection, or schema-drift disposition is missing
- **THEN** no Preview deployment or hosted acceptance is claimed
- **AND** Production, provider sends, scheduler activation, and pending outbox work remain unchanged
