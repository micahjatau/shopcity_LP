# P8 Local Capacity, Alert, and Tabletop Plan — 2027-01-01

**Status:** Local synthetic engineering evidence plus a plan for separately authorized work. This is not a capacity approval, staffed exercise, external alert-delivery verification, or operational-readiness sign-off. Production, live provider traffic, public ingress, scheduler activation, external alert sends, operational evidence export, and deletion remain out of scope.

## Local synthetic measurement

The P7 webhook persistence integration now includes a bounded, repeatable benchmark: `test/p7-whatsapp-webhook.int-spec.ts` — “measures task-owned synthetic raw ingress, duplicate batches, and bounded worker backlog.” It sends authenticated Fastify requests through the real route, signature verification, normalization, and PostgreSQL inbox persistence. Its concurrency gate and credentials are synthetic/mocked; no provider is called.

| Measurement                     |                                                                                                                         Result from this run |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------: |
| Samples                         |                                                                                                                        10 sequential samples |
| Mixed status events per request |                                                                                                   40 (`sent`, `delivered`, `read`, `failed`) |
| Raw request-body sizes          |                                                                                3,846–2,903,867 bytes; configured route limit 3,000,000 bytes |
| Ingestion latency               |                                                                                                                   p50 14.78 ms; p95 54.10 ms |
| Derived batch rate              |                                                           2,707 events/s from 40 events divided by p50 latency; **not sustained throughput** |
| Exact duplicate acknowledgement |                                                                                                                    p50 4.97 ms; p95 38.01 ms |
| Inbox worker drain              |                                                              p50 62.49 ms; p95 120.65 ms for two sequential 20-row batches (40 events total) |
| Runtime under test              | One Fastify process; task-owned PostgreSQL 17.6; mocked concurrency gate; no Redis, replicas, outbound provider, Meta, or real customer data |

One of the ten requests carried a 2.9 MB synthetic padding field and was accepted below the 3,000,000-byte cap. A persisted-inbox assertion confirmed that the padding field was not stored. The adjacent redaction test asserts that a synthetic inbound message body and E.164 recipient are absent from the normalized inbox row; existing P7 coverage also asserts unsafe provider text is absent from persisted status evidence. These tests do **not** prove that every log, trace, metric, audit, backup, or export path is free of sensitive data, and they do not imply that legitimate customer contact data is absent from the customer database.

These are ten local samples, not a statistically stable load test or a deployment SLO. The p95 is especially sensitive to the single near-limit request. The result is not representative of multi-process/multi-replica concurrency, TLS/network latency, production configuration, sustained backlog, or outbound sending. Keep P8-D blocked pending SRE/owner-approved workload and replica assumptions.

## Follow-up capacity test matrix (task-owned local infrastructure only)

Before running a broader test, record the exact disposable PostgreSQL/Redis identities, image versions, network isolation, schema source, connection-pool settings, and cleanup plan. Use synthetic status records and mocked providers; do not activate any shared scheduler, callback, or queue.

| Workload                    | Test shape                                                                                                      | Evidence to record                                                                                                           | Current status                                                                                                                |
| --------------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Raw ingress                 | Signed body sizes across small, median, near-3 MB, and over-limit cases; valid and invalid signatures           | Accepted/rejected counts, p50/p95/p99 latency, bytes, RSS, CPU, DB pool/wait, and response correctness                       | One near-limit accepted case measured; over-limit and sustained body-size curve remain open                                   |
| Duplicate and mixed batches | Repeated identical batches plus distinct mixed statuses at approved bounded event counts                        | Dedup count, durable row count, latency, no eviction, no raw-body persistence                                                | Synthetic 40-event/duplicate case measured; larger sizes remain open                                                          |
| Inbox worker backlog        | Bounded pending rows at increasing depths with fixed worker batch size                                          | Drain rate, oldest-age evolution, lock waits, unresolved/conflict counts, and no mutation of ambiguous evidence              | 40 events / two batches measured; larger backlogs remain open                                                                 |
| Outbound worker backlog     | Synthetic `whatsapp.send` outbox rows with the provider mocked and all authorization gates explicitly synthetic | Claim/drain rate, provider-mock call count, retries/dead letters, spend reservations, and no replay of accepted/unknown work | Not measured in this run                                                                                                      |
| Per-process concurrency     | Multiple local workers contending through the real Redis lease/semaphore                                        | Effective concurrency ceiling, rejection/lease-expiry behavior, Redis latency/errors, DB pool pressure                       | New 40-attempt/four-client stress confirms the configured cap; operating-system process/replica throughput remains unmeasured |
| Replica assumptions         | Two or more local worker/API processes sharing only task-owned PostgreSQL/Redis                                 | Aggregate cap, duplicate idempotency, state convergence, alert transition deduplication, and recovery after process restart  | Not measured; no production replica count is approved                                                                         |

### Additional bounded Redis admission check — 2027-01-01

`test/whatsapp-webhook-semaphore-capacity.int-spec.ts` exercised the production Redis lease implementation against a task-owned internal Redis 7.4 container. Forty simultaneous synthetic admission attempts used four independent Redis clients with a configured cap of two; exactly two were admitted, 38 received 503, and the observed peak lease count was two. The latest test run completed the admission wave in 107.1 ms. This is a bounded client-level correctness/capacity sample, not a multi-process/replica or sustained-throughput test, not a service SLO, and not an approved production cap. The Redis container had no published host port and was removed after testing.

Do not promote any local measurement into a production limit, SLO, or replica count. SRE/owner approval is required for the target workload, thresholds, connection/concurrency settings, and interpretation.

## External alert verification plan — not executed

No authorized external alert endpoint or receiver is configured. A test-only `WhatsAppCapacityAlertSink` sent one redacted synthetic warning over HTTP to a receiver bound exclusively to `127.0.0.1`; the local receiver returned 202 and the unit test passed. This validates only the test adapter and redacted synthetic payload shape. It does not exercise a production HTTP sink, external route, credentials, durable delivery, process restart, or alerting SLO. The existing production sink remains a best-effort structured log, not durable operator delivery. Do not send a test alert or create an endpoint until the owner/SRE/security decision register names an authorized receiver and approves the destination, credentials, data fields, severity, retry/ack behavior, and test window.

When separately authorized, capture evidence for:

1. A synthetic warning, critical, and recovery transition, with a unique test correlation ID and no customer, phone, message, provider-body, or credential data.
2. Authenticated delivery, receiver acknowledgement, event-to-receipt latency, tenant/integration scope, and deduplication across process restart/replicas.
3. Receiver timeout, 4xx/5xx, credential rejection, and dependency outage behavior; verify bounded retry/backoff, no alert storm, and no loss of the durable transition record.
4. Redaction in the transmitted payload and all receiving logs; ensure no secret references are serialized as values.
5. A recorded authorized operator, endpoint owner, exact test timestamp, redacted request/response evidence, expected/observed result, cleanup, and explicit disposition.

Until that evidence exists, alert delivery remains **UNVERIFIED / NO-GO**. A local log entry or counter is not external delivery evidence.

## Staffed tabletop plan — proposed, not scheduled or run

**Required participants:** named incident commander/on-call (Operations/SRE), backend dispatcher/webhook owner, Security/credential owner, Privacy/DPO, Finance/billing owner, and the accountable service owner. A facilitator and evidence scribe should be named separately. Do not substitute synthetic test identities for real decision-makers.

**Pre-brief:** confirm approved scope, authority, call tree, severity definitions, evidence-handling location, stop conditions, and recovery/re-enable owner. Use a tabletop-only environment; no provider, Meta, customer, production, public-ingress, scheduler, or external-alert action.

**90-minute agenda:**

1. 0–10 min — roles, scope, safety boundaries, and state vocabulary.
2. 10–25 min — disable before reservation and during pre-submit reservation; decide containment and who may re-enable.
3. 25–40 min — disable after submission authorization; distinguish accepted from ambiguous; preserve reconciliation and prohibit replay/SMS fallback.
4. 40–55 min — signature flood, duplicate/mixed batch, retained-inbox saturation, and database/Redis degradation; identify safe intake/ack behavior and escalation.
5. 55–65 min — credential concern and spend hard-limit/actual-charge overrun; preserve evidence and identify authorized contacts.
6. 65–75 min — privacy access/deletion request; preserve evidence, do not export/delete, route to DPO/approved hold process.
7. 75–85 min — alert sink unavailable and recovery/reconciliation; identify evidence needed before any external notification or re-enable.
8. 85–90 min — action items, owners, due dates, unresolved decisions, and explicit no-go disposition.

For each inject, record the time, expected state, decision-maker, evidence to preserve, containment choice, prohibited action, escalation, recovery check, and whether the group had enough approved authority to act. A facilitator must stop the exercise if a participant proposes a live send, shared/production change, evidence deletion, bypassed control, or unapproved alert. No tabletop is complete until the named participants approve the after-action record and unresolved P8-A/P8-C/P8-D/P8-F decisions remain visible.

**Current status:** no participants, schedule, or owner approvals are recorded; this is a facilitation plan, not a staffed tabletop or operational-readiness evidence.
