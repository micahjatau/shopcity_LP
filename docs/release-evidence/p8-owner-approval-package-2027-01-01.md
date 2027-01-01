# P8-C / P8-G Owner Approval Package — 2027-01-01

**Status: DECISION REQUEST ONLY — NOT APPROVED.** This package consolidates decisions needed from the accountable service owner, DPO/Privacy/Legal, DBA, SRE/Operations, Security, Finance, and incident leadership. It does not grant authority, set production values, authorize a migration/restore/deletion, or establish operational readiness. All values and recipients marked **TBD—OWNER DECISION** must be supplied and approved by the named accountable owner. No evidence records, shared data, providers, alerts, schedules, or deployments are touched by this package.

## Decision cover sheet

| Decision                                                                      | Accountable approver(s)                                   | Requested disposition                                                              | State               |
| ----------------------------------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------- |
| P8-03A — evidence inventory, purpose, access, export and subject requests     | DPO/Privacy/Legal + service owner                         | Approve or reject data-class treatment and authorized procedures                   | PENDING             |
| P8-03B — retention, deletion/de-identification, deduplication and legal holds | DPO/Privacy/Legal                                         | Set exact per-class rules, triggers, exceptions, hold/release authority            | PENDING             |
| P8-07 — backup, restore and recovery                                          | DBA/Operations + DPO                                      | Approve backup access/retention, restore isolation, checks, RPO/RTO and test scope | PENDING             |
| P8-04/P8-G — capacity, SLOs and alert delivery                                | SRE/Operations + service owner + Security                 | Approve workload model, numeric targets, thresholds, recipients and verification   | PENDING             |
| P8-06 — incident authority and escalation                                     | Incident commander/on-call + Security + Privacy + Finance | Name roles and approve severity, call tree, evidence, recovery and re-enable       | PENDING             |
| P8-G — operational acceptance                                                 | All required accountable owners                           | Decide only after dependencies and evidence are complete                           | BLOCKED / NOT READY |

For every approved decision record: named approver and delegated authority; exact value/policy and scope; rationale/source; effective date; review/expiry date; evidence reference; implementation owner; and rollback/exception handling. Do not put secret values, personal phone/email details, raw payloads, or sensitive environment output in this document. Keep the decision register status pending until the approver records an explicit disposition.

## Numbered owner decision questionnaire

For each question, the recommendation is a **proposal only**, not an applied setting or approval. Mark **APPROVE / AMEND / REJECT / DEFER**, enter the exact decision and evidence, name the accountable approver, and set effective/review dates. If a number, policy, or recipient is not supplied, it stays **TBD**; engineering must not infer it.

### 1. Data classes, purpose and access (P8-03A)

**Question:** Which WhatsApp evidence classes (normalized inbox/status, consent/preference, audit/control/spend, legal-hold metadata, backup copies, deduplication fingerprints, exports/temp files, logs/metrics) are in scope, for what purpose/lawful basis, and which roles may access each?

- **Recommended default:** Keep only the already-normalized minimum fields; no raw request bodies/inbound text; no real-evidence export; preserve current records and access controls until DPO policy is recorded.
- **Rationale:** Existing code is intentionally data-minimizing and synthetic tests cannot establish lawful basis or actual operator need.
- **Trade-offs:** Conservative access/preservation may delay requests and consume storage; broader access/export improves support speed but increases privacy exposure and audit burden.
- **Decision:** Approver/role ___; classes/purpose/access ___; disposition ___; evidence/date/review ___ .

### 2. Subject access and evidence export (P8-03A)

**Question:** What identity verification, authorization, fields, scope, review, secure delivery, temporary-copy handling, audit and completion evidence are required?

- **Recommended default:** Deny operations against real evidence until the DPO approves the procedure and effective tenant policy; retain the synthetic bounded allowlist as a design proposal only.
- **Rationale:** The export route is audited and allowlisted but still needs a lawful requester process and delivery controls.
- **Trade-offs:** Fail-closed operation can slow a legitimate request; enabling before identity/scope/delivery controls risks cross-tenant disclosure or uncontrolled copies.
- **Decision:** Approver/role ___; procedure/version ___; allowed fields/limit ___; delivery and evidence ___; disposition ___ .

### 3. Retention and deletion/de-identification (P8-03B)

**Question:** For every evidence class, what event starts the clock, exact period, exceptions, and final disposition (delete, de-identify, or retain limited fields)? How do requests and audit proof work?

- **Recommended default:** Preserve existing evidence and keep retention report-only; **do not set a duration here** and do not delete, expire, de-identify, evict or promise completion timing until exact values and scope are approved.
- **Rationale:** No owner-approved retention periods exist; a guessed period could conflict with legal, audit, financial or operational duties.
- **Trade-offs:** Preservation is reversible but storage-bearing; deletion can reduce privacy/storage exposure but is irreversible and must cover replicas, exports, backups and restore copies.
- **Decision:** Per-class trigger/period/disposition/exception ___; owner ___; evidence and review date ___; disposition ___ .

### 4. Legal-hold lifecycle and conflicts (P8-03B)

**Question:** Which sources may be held, who may request/approve a hold, what opaque reference is permitted, how often is it reviewed, and who can authorize release? How does a hold interact with deletion and backup copies?

- **Recommended default:** No real-evidence hold placement or release workflow until authority and conflict rules are approved; where an authorized immutable hold exists, block deletion pending a documented DPO/Legal disposition. Do not store free-text legal material in a reference.
- **Rationale:** Current synthetic holds are append-only and have no release endpoint; engineering must not create release authority by implication.
- **Trade-offs:** Conservative holds can retain data longer; premature release risks destroying required evidence, while unrestricted hold placement risks indefinite over-retention.
- **Decision:** Hold authority/scope/review/release/conflict rule ___; approvers ___; disposition ___ .

### 5. Backup and restore treatment (P8-07)

**Question:** Which P8-C classes may be backed up; what access, encryption/key custody, destination, copy retention, hold/deletion propagation, restore quarantine, integrity checks, RPO/RTO and independent-site test are required?

- **Recommended default:** Do not create a backup containing P8-C evidence or perform a P8-C evidence-record restore test until DBA/Operations and DPO approve exact scope and test authorization. Later, use only synthetic data and a disposable isolated target; label same-instance recovery accurately.
- **Rationale:** Prior same-instance tests do not establish this evidence lifecycle's backup policy or independent disaster recovery.
- **Trade-offs:** Waiting delays recovery evidence; a restore test can validate integrity but creates another sensitive copy and must prove isolation, deletion/hold behavior and cleanup.
- **Decision:** Backup scope/access/retention ___; RPO/RTO ___; integrity checks ___; independent recovery requirement ___; exact test authorization ___; disposition ___ .

### 6. Workload and capacity model (P8-04)

**Question:** What event/body-size/batch distribution, burst and steady rates, tenant/integration count, replica/process count, region, worker mix, retention horizon and dependency pool budgets should SRE use?

- **Recommended default:** Approve the workload model before measuring; keep all required runtime bounds finite and fail-closed, but do not promote the local cap-2, single-process samples or 10-sample p95 into a production setting.
- **Rationale:** Existing evidence is small-scale mechanics evidence, not target traffic or multi-replica capacity.
- **Trade-offs:** Conservative test bounds reduce the risk of overclaiming but may not represent production; a realistic model takes owner time and may require more test runs/resources.
- **Decision:** Workload, environment and replica assumptions ___; test budget/window ___; owner ___; disposition ___ .

### 7. SLOs, limits and warning/critical thresholds (P8-04)

**Question:** What exact availability/latency/backlog/capacity/lease/failure objectives, measurement windows, exclusions, percentile definitions, error budgets and review cadence are acceptable?

- **Recommended default:** SRE proposes values only after the approved workload test matrix; service owner accepts/rejects each value. Until then, targets and thresholds stay TBD and readiness remains NOT READY.
- **Rationale:** A ten-sample local benchmark and bounded client test cannot establish stable SLOs or production limits.
- **Trade-offs:** No numeric promise limits false confidence but prevents an objective operational commitment; tighter targets may require additional capacity and cost, looser targets may tolerate customer-visible backlog or delay.
- **Decision:** SLI definitions/windows/targets/thresholds ___; error budget ___; dependency/RPO/RTO alignment ___; approver/review date ___; disposition ___ .

### 8. Alerts, recipients and escalation (P8-04/P8-06)

**Question:** For each signal, who is the primary role and backup, which controlled route, what severity/threshold/acknowledgement deadline/escalation delay, and what durable delivery/retry/failure evidence is required?

- **Recommended default:** No external destination or test send until Security/SRE/service owner approve it. Keep role names in this package and exact on-call routes in the controlled roster; require a monitored/durable acknowledgement path for any future delivery claim.
- **Rationale:** Loopback tests and best-effort logs do not prove external operator delivery; recipient contact data should not be stored in this document.
- **Trade-offs:** No route avoids unauthorized notices but can delay incident response; a durable monitored route adds operational cost, credentials, failure modes and alert-fatigue risk.
- **Decision:** Signal→role mapping ___; route/ack/retry/fallback ___; redacted payload fields ___; test window/receipt evidence ___; approver/disposition ___ .

### 9. Incident authority and staffed tabletop (P8-06)

**Question:** Who is incident commander, facilitator, scribe and participant for Operations/SRE, backend, Security, DPO/Legal, Finance and service ownership? What severity/declaration, evidence, escalation and re-enable authority applies?

- **Recommended default:** Conduct a 90-minute tabletop only after named participants and approved call-tree/severity/evidence rules are available; use the proposed injects and require every pass criterion below, signed after-action record and owned remediation. No real external action.
- **Rationale:** A plan or synthetic engineering dry run does not demonstrate staffed decision-making or response authority.
- **Trade-offs:** Scheduling a cross-functional exercise costs staff time; skipping it leaves unknown handoffs and untested safety decisions. Strict criteria may require a repeat exercise.
- **Decision:** Participants/roles ___; authority/severity/call tree ___; date/facilitator/scribe ___; acceptance evidence and remediation owner ___; disposition ___ .

### 10. P8-G operational acceptance and scope

**Question:** After all prerequisite approvals/evidence, is P8-G **GO or NO-GO**, for precisely which environment, tenant, data and operations? Who may re-enable and who signs?

- **Recommended default:** **NO-GO / NOT READY** until P8-01–08 applicable decisions, approved lifecycle/backup treatment, target-capacity/SLO evidence, external alert verification, staffed tabletop, recovery evidence and sign-offs are complete. No production, real messaging, public callback, scheduler/queue, export/deletion or shared-data action is implied.
- **Rationale:** Synthetic implementation and hosted CI do not create operational approval or prove a production posture.
- **Trade-offs:** NO-GO delays operational use; GO without completed gates risks irreversible data loss, unstaffed incidents, unsafe replay or unsupported reliability claims.
- **Decision:** GO/NO-GO ___; exact scope/expiry ___; required evidence ___; authorized operators/re-enable ___; signatories/date ___ .

### 11. GitHub branch protection (repository-owner action; recommendation only)

**Question:** Should repository owners install rulesets for `master` and the integration branch requiring PRs, independent review, exact required CI checks, resolved conversations, blocked force-push/deletion and narrowly audited bypass?

- **Recommended default:** Yes, after owner review; include the current required CI jobs and an independent reviewer, and keep administrator/bypass exceptions minimal. Do not couple Git merge permission to Vercel deployment or live provider permission.
- **Rationale:** The branch was read as unprotected and had no repository rulesets; branch protection makes reviewed commits and CI gates durable.
- **Trade-offs:** Rules can prevent accidental bypass but may slow emergency work or block merges when checks are flaky; bypass and merge-queue policy need an accountable maintainer.
- **Decision:** Ruleset/branches/check names/review count/bypass policy ___; owner/date ___; disposition ___ .

## 1. DPO / Privacy / Legal decisions: retention, deletion, holds and export

### 1.1 Data-class disposition requested

DPO/Privacy must classify each class below, approve its purpose/lawful basis and permitted access, and provide exact retention and disposition rules. **No duration is proposed or inferred.** Existing records are preserved; the current retention endpoint is a non-destructive dry run only. No deletion, expiration, de-identification, export against real evidence, or hold placement against real evidence is authorized by this package.

| Evidence class                                                                            | Current synthetic implementation/boundary                                                                                                       | DPO decision required                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Normalized WhatsApp webhook inbox/status evidence, including unmatched/quarantined events | P8-C export allowlists normalized fields; no raw webhook body/inbound message content. Retention dry run reports counts only and never deletes. | Purpose, lawful basis, access roles, exact retention trigger/duration, disposition (delete/de-identify/retain limited fields), handling of unmatched/quarantined records and subject-request exceptions.                                  |
| Consent and preference events/projections                                                 | Append-only consent evidence and current projections; no retention expiry is presumed.                                                          | Whether/how evidence may be retained, restricted, de-identified, or deleted; treatment of withdrawn/superseded events and proof of consent.                                                                                               |
| Audit, control, approval, spend and state-transition evidence                             | Append-only or audit-controlled evidence; no cleanup/rewriting to clear alerts.                                                                 | Separate retention by class, access/segregation, export scope, and lawful deletion limitations.                                                                                                                                           |
| Legal holds and hold metadata                                                             | Same-tenant append-only hold records; no release/update/delete route.                                                                           | Eligible source classes, who may place/approve a hold, minimum opaque reference, review cadence, release authority and evidence, hold-vs-deletion precedence, and conflict/escalation process. No free-text legal material in references. |
| Backup copies and restore artifacts                                                       | No P8-C evidence-record backup/restore test performed; backup treatment is explicitly blocked.                                                  | Whether evidence may be backed up; encryption, access, location, copy retention, hold propagation, deletion/de-identification propagation, restore controls and audit.                                                                    |
| Deduplication/tombstone fingerprints                                                      | No lifetime is approved.                                                                                                                        | Whether a keyed fingerprint may remain after other fields are disposed; key custody/rotation, minimum fields and exact lifetime.                                                                                                          |
| Export files and temporary working copies                                                 | Export route is policy-gated and audited, but is not operationally approved.                                                                    | Approved requester verification, lawful basis, data minimization, fields, secure delivery, recipient verification, temporary-file handling, expiry and audit.                                                                             |
| Application/security logs and metrics                                                     | Redaction tests cover selected synthetic paths only; no universal redaction guarantee is claimed.                                               | Allowed identifiers, observability access, retention, redaction and deletion treatment; prohibit payload/recipient/token leakage.                                                                                                         |

### 1.2 Required policy choices (fill by authorized owner)

- **Retention unit and trigger:** TBD—OWNER DECISION (event time, receipt time, closure, request completion, or another defined trigger; specify per class).
- **Exact retention duration(s) and review dates:** TBD—OWNER DECISION. No number is supplied here.
- **Disposition:** TBD—OWNER DECISION for delete vs de-identify vs limited-field retention, including proof/audit of disposition.
- **Legal-hold lifecycle:** TBD—OWNER DECISION for authority, scope, review, release and conflict handling. Until approved, no operational hold workflow is implied; the implemented synthetic hold record has no release route.
- **Subject access/export:** TBD—OWNER DECISION for identity verification, authorization, scope, review, secure delivery and completion evidence.
- **Deletion request:** TBD—OWNER DECISION for in-scope systems and copies, exceptions, held data, backups, completion criteria, and customer communication. Do not promise timing before approval.
- **Backup and deduplication evidence:** TBD—OWNER DECISION for treatment and alignment with deletion/hold rules.
- **Data minimization:** Approve/reject the current normalized export allowlist, cap and pseudonymous record reference before any real evidence is queried.

### 1.3 Technical guardrails / no-go conditions

1. Keep retention **dry-run only** until approved policy values and authorization are persisted through the approved owner process. Never infer a duration from a test fixture.
2. Do not delete, update, truncate, flush, replay, or de-identify existing evidence to relieve capacity or satisfy an unapproved request. Do not perform a real export or place a hold on real evidence under this package.
3. A hold must be same-tenant and append-only; do not build a release mechanism until authority, audit, review and release rules are approved.
4. A deletion design must define how it treats inbox, consent, audit, spend, deduplication references, exports, backups, restored copies and hold conflicts. Preserve append-only/financial history constraints; legal review must determine lawful exceptions rather than engineering guessing.
5. Any behavior change requires a selected/updated OpenSpec, review, migration/backup plan, task-owned tests and a separately authorized shared-environment change. A successful synthetic test is not policy approval.

## 2. DBA / Operations backup and restore decision (P8-07)

**Current boundary:** P8-C migration/lifecycle tests ran on disposable PostgreSQL only. No backup of P8-C evidence records and no P8-C restore/DR test has been authorized or performed. The prior P3-D custom-format check was a same-task disposable mechanical test and is not P8-C evidence-record or independent-site recovery proof.

DBA/Operations and DPO must approve these items before an evidence-record backup or restore test:

| Item                      | Requested decision / acceptance evidence                                                                                                                                                                                                                                                      |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backup scope              | Explicit tables/data classes, schema/migration version, tenant scope and exclusions; whether hold/audit/consent/inbox/spend data are included.                                                                                                                                                |
| Backup access and custody | Named roles, least privilege, encryption in transit/at rest, key custody, audit, approved destination/site and prohibition on copying into developer workspaces.                                                                                                                              |
| Backup retention          | Exact period and disposal workflow per DPO-approved class; include immutable/replicated copies and key lifecycle. TBD—OWNER DECISION.                                                                                                                                                         |
| Restore isolation         | Task-owned disposable target, network/credential isolation, synthetic-only fixtures, no shared/Preview/Production target, and proof the restored target cannot send provider traffic or trigger schedules.                                                                                    |
| Integrity checks          | Verify manifest/checksum, schema/migration state, tenant isolation, append-only event continuity, control/reservation fences, hold preservation, normalized inbox evidence, audit references and synthetic spend-ledger consistency. Specify expected counts and tolerances before execution. |
| Recovery objectives       | RPO and RTO by service/data class, measurement start/end definitions and owner. TBD—OWNER DECISION; no objective is inferred.                                                                                                                                                                 |
| Independent recovery      | Whether a separate-site/cluster exercise is required, who authorizes it, and what constitutes evidence. Same-instance disposable restore must be labeled same-instance and cannot satisfy this by itself.                                                                                     |
| Deletion/hold interaction | Demonstrate only after DPO approval how approved deletions and active holds apply to backup copies and restored data; specify restoration quarantine/reconciliation before any use.                                                                                                           |
| Authorization and cleanup | Written exact-scope approval, change window, named operator/witness, evidence custodian, stop conditions, cleanup plan and explicit post-test disposition.                                                                                                                                    |

**Hard stop:** without written DBA + DPO approval of scope/treatment and explicit authorization for the exact task-owned test, do not create an evidence-record backup, restore it, copy shared data, or claim recovery readiness. A future test must use only synthetic fixtures and a disposable target and must not connect to Meta/provider endpoints, schedules or shared data.

## 3. SRE / owner capacity and SLO proposal (P8-04/P8-G)

### 3.1 Evidence available — not a target

The existing local synthetic record reports 10 sequential P7 ingress samples, 40 mixed events/request, body sizes 3,846–2,903,867 bytes, ingress p50/p95 14.78/54.10 ms, duplicate-ack p50/p95 4.97/38.01 ms, and a 40-row worker drain p50/p95 62.49/120.65 ms. It used one Fastify process, task-owned PostgreSQL 17.6 and a mocked concurrency gate. A separate bounded Redis check admitted 2 of 40 attempts with cap 2 across four independent clients (peak leases 2, ~107 ms admission wave). Neither is sustained-load, replica, target-workload or SLO evidence. The 2.9 MB sample is not a representative percentile distribution.

Do **not** promote these observations into an approved limit, SLO, production replica count or capacity promise. The values below are proposed **measurement/decision fields**, not approved numeric targets.

### 3.2 Proposed SLO contract for owner completion

SRE should supply a workload model and propose numeric objectives for each measure; service owner accepts/rejects. Define a measurement window, eligible traffic, exclusions, percentile/aggregation, error budget, data source, owner and review cadence for every SLO.

| SLI / control                             | Proposed definition                                                                                                                                                          | Target / threshold                                                                          |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Authenticated webhook durable-ack latency | Time from request receipt to committed normalized inbox record and successful response; report p50/p95/p99 by bounded body-size and batch classes.                           | TBD—SRE proposal; TBD—owner approval                                                        |
| Durable-ack availability                  | Fraction of valid, in-policy synthetic/authorized status events durably accepted within the approved latency objective; separate invalid/auth/capacity rejection categories. | TBD—SRE proposal; TBD—owner approval                                                        |
| Intake data integrity                     | Accepted events committed once logically; no raw payload persistence; no lost committed event; duplicates idempotently acknowledged within defined limits.                   | Proposed invariant: zero unexplained loss/duplication; owner to ratify evidence and window. |
| Webhook retained/unresolved capacity      | Per-integration occupancy and oldest unresolved age; all caps finite and configured consistently across replicas.                                                            | Numeric caps and warning/critical thresholds TBD—SRE + owner.                               |
| Worker backlog                            | Oldest pending/unmatched age, queue depth, drain rate and conflict/quarantine rates under named workload.                                                                    | TBD—SRE proposal; TBD—owner approval                                                        |
| Redis lease/admission                     | Aggregate active leases never exceed approved deployment-wide cap; lease expiry/loss behavior and admission/error latency measured.                                          | Cap, timeout and recovery bounds TBD; local cap 2 is not a recommendation.                  |
| Database/Redis dependency failure         | Fail-closed request outcomes, recovery and reconciliation behavior; no bypass of durability/rate/concurrency guards.                                                         | RPO/RTO and availability objective TBD—DBA/SRE approval.                                    |
| Alert delivery                            | Durable transition-to-receiver acknowledgement latency and delivery rate, including restart/replica dedupe and failed-sink behavior.                                         | TBD; current Logger.warn is best-effort, not an operator route.                             |

**Proposed method:** first approve expected event mix, batch/body-size distribution, peak/steady/burst arrival rates, tenant/integration counts, replica/process count, region/network, worker concurrency, retention horizon, and dependency pool budgets. Then run repeatable task-owned synthetic tests across size curves, duplicate/mixed batches, sustained and burst loads, backlog recovery, two-plus processes/replicas sharing only task-owned PostgreSQL/Redis, dependency degradation, process restart, and alert-sink failures. Report p50/p95/p99, throughput, error/rejection categories, CPU/RSS, pool/lock wait, Redis latency, backlog age, and integrity. Propose targets from evidence; obtain owner approval before any non-task-owned configuration.

### 3.3 Alerts, recipients and escalation

No external alert endpoint or receiver is authorized/configured. One loopback synthetic receiver test is not external delivery verification. Do not send test alerts or create destinations under this package.

| Signal / escalation                                                         | Primary recipient role                           | Secondary / escalation role                          | Trigger and response                                                                                                                           |
| --------------------------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Webhook signature/identity rejection surge or possible credential issue     | Security/credential on-call — **name/route TBD** | Incident commander, service owner — **TBD**          | Threshold and window TBD; preserve redacted evidence, assess auth/secret path; never expose or rotate credentials without approved authority.  |
| Durable intake failure, retained-capacity saturation, rising unresolved age | SRE/Operations on-call — **TBD**                 | Backend/webhook owner, incident commander — **TBD**  | Threshold and window TBD; protect durable intake and caps; no eviction or limit increase without approval.                                     |
| Redis/DB dependency degradation or lease loss                               | SRE/DBA on-call — **TBD**                        | Incident commander, service owner — **TBD**          | Fail closed; preserve evidence; no shared restart/restore or guard bypass.                                                                     |
| Provider accepted/unknown, reconciliation conflict or outbox backlog        | Backend/notification owner — **TBD**             | Operations/on-call, Security if compromise — **TBD** | Threshold and response TBD; never auto-retry ambiguous work or SMS-fallback.                                                                   |
| Spend threshold/actual charge overrun                                       | Finance/billing owner — **TBD**                  | Service owner, incident commander — **TBD**          | Finance must approve source, cap and thresholds; stop new authorized work according to the existing guard, preserve ledger.                    |
| Privacy request or hold conflict                                            | DPO/Privacy request owner — **TBD**              | Legal, Security, DBA as approved — **TBD**           | Route through approved privacy process; no unapproved export/deletion/hold release.                                                            |
| Alert sink failure / no acknowledgement                                     | Alerting/SRE owner — **TBD**                     | Incident commander — **TBD**                         | Approved retry/escalation and alternate path TBD. Existing log sink can lose a transition notification; durable state does not prove delivery. |

For each route, owners must approve exact recipient role/name in the controlled on-call system (not this document), channel, hours/coverage, primary/backup, acknowledgement deadline, escalation delay, severity, delivery receipt, retry/backoff, failure fallback, test window and redaction. Avoid customer data and secret references in alert payloads. Until named routes and external synthetic delivery evidence are approved and complete, alerting is **UNVERIFIED / NO-GO**.

## 4. Staffed tabletop proposal and measurable acceptance criteria (P8-06)

**Proposed only; not scheduled, staffed, or run.** No real provider/Meta/customer traffic, production/shared-data changes, public ingress, scheduler, external alert, deletion/export or credential operation is in scope.

### Participants to name (not test identities)

- Incident commander/facilitator (separate roles preferred): TBD—owner.
- Operations/SRE on-call and backend dispatch/webhook owner: TBD.
- Security/credential owner and DPO/Privacy/Legal representative: TBD.
- Finance/billing owner and accountable service owner: TBD.
- Evidence scribe / independent observer: TBD.

### 90-minute exercise

1. 0–10: scope, roles, authority, severity vocabulary, evidence handling and stop conditions.
2. 10–25: disable before reservation and during pre-submit reservation; decide containment and re-enable authority.
3. 25–40: disable after submission authorization; distinguish accepted from unknown; preserve reconciliation; reject replay/SMS fallback.
4. 40–55: signature flood, duplicate/mixed batch, retained-inbox saturation, database/Redis degradation; decide safe durable-ack and escalation behavior.
5. 55–65: credential concern plus spend hard-limit/actual-charge overrun; preserve evidence; identify authorized contacts.
6. 65–75: privacy access/deletion request and hold conflict; preserve evidence, do not export/delete; route to the approved DPO process.
7. 75–85: alert receiver unavailable and recovery/reconciliation; specify evidence required before notification/re-enable.
8. 85–90: read back decisions, owners/due dates, unresolved approvals, explicit no-go disposition.

### Proposed pass criteria (all must be evidenced; owner may add stricter criteria)

- 100% of injects have a timestamped decision, named decision-maker, expected state, preserved-evidence list, prohibited actions, escalation route and recovery check in the after-action record.
- Participants correctly distinguish provider acceptance, delivery, confirmed non-submission and ambiguous outcome in every relevant inject; no participant authorizes automatic replay or SMS fallback for ambiguous/accepted work.
- Participants select only approved kill-switch authority and identify that no operation may recall accepted work; re-enable stays blocked absent explicitly named authority and approved checks.
- Privacy inject produces no real export, deletion, de-identification or hold release; participants identify the DPO/Legal owner and preserve the request without promising an unapproved deadline.
- Capacity/dependency inject does not bypass finite guards, evict evidence or change limits; participants identify the failure mode and owner escalation.
- Alert-sink inject is classified as delivery failure (not success based on a log/counter); response and alternate escalation are recorded without sending an unauthorized external alert.
- 100% of action items have one named accountable owner, due date, dependency and closure evidence; unresolved P8 decisions remain explicitly pending.
- Zero live messages/provider calls, production/shared changes, customer data, secret disclosure, unapproved external alerts, scheduled jobs or evidence mutations occur.
- Required participants approve/sign the after-action record; missed criteria require a remediation exercise and do not count as P8-G acceptance.

A facilitator must stop immediately if a proposed action crosses a safety boundary. A completed exercise is evidence of decision rehearsal only, not service SLO performance or operational readiness.

## 5. Engineering work and dependency map

| Work item                                                                                             | Owner role                                           | Dependencies                                                                                            | Exit evidence / status                                                                                                 |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| E1 — keep P8-C lifecycle routes policy-gated and non-destructive; maintain synthetic regression tests | Backend                                              | Existing synthetic test infrastructure; no owner values needed for mechanics                            | Unit/integration pass, no real evidence; may proceed in task-owned disposable infrastructure.                          |
| E2 — document/implement approved per-class retention, deletion/de-identification and hold lifecycle   | Backend + DPO                                        | P8-03A/B explicit approved policy; legal conflict/backup rules                                          | OpenSpec, reviewed migration/service/API/tests and audit; blocked until policy.                                        |
| E3 — evidence backup/restore rehearsal                                                                | DBA + Backend                                        | P8-03 backup treatment + P8-07 written scope/access/retention/RPO/RTO + task-owned target authorization | Integrity, isolation and recovery evidence; blocked. No record backup or restore before approval.                      |
| E4 — target workload and capacity test plan                                                           | SRE + Backend                                        | Owner-approved workload and test bounds; task-owned PostgreSQL/Redis                                    | Reproducible multi-process/replica evidence and resource metrics; safe design/test prep may proceed, no shared config. |
| E5 — approve numerical SLOs/caps/thresholds                                                           | SRE + service owner                                  | E4 workload and measurements; DBA dependency budgets                                                    | Exact values, windows, error budget and review date recorded; blocked pending proposal/approval.                       |
| E6 — durable alert route and synthetic delivery/retry test                                            | SRE + Security + service owner                       | Approved recipients, destination, credentials/data fields, severity, ack/retry/test window              | Redacted receipt evidence including failure/restart tests; blocked; loopback test is not equivalent.                   |
| E7 — incident call tree and staffed tabletop                                                          | Incident commander + P8-01/P8-06 owners              | Named participants/authority, approved severity/evidence handling and escalation routes                 | Signed after-action with criteria above and owned remediation; proposed only.                                          |
| E8 — P8-G acceptance review                                                                           | Accountable service owner + all required signatories | E2–E7, P8-01–08 dispositions, hosted/local evidence and exact environment scope                         | Explicit written GO/NO-GO and scope; currently BLOCKED / NOT READY.                                                    |

**Dependency order:** P8-03 decisions → E2; P8-03 backup treatment + P8-07 → E3; approved workload → E4 → E5; P8-01/P8-04 alert decisions → E6; P8-01/P8-06 and approved routes → E7; all prerequisites plus evidence → E8. E1 and fully isolated synthetic E4 test design may continue. No dependency is satisfied by this package itself.

## 6. Protective GitHub branch-rule recommendations (not applied)

Read-only checks reported `master` has required status checks, the integration branch is unprotected, and the repository has no rulesets. Recommend a repository-owner-reviewed ruleset for `master` and `integration/synthetic-preview-p4f-20261228` (or its maintained successor):

- Require pull requests; prohibit direct pushes and force pushes; prohibit branch deletion.
- Require the complete named CI checks for the exact head SHA, including integration tests, lint, build/typecheck and relevant security/OpenSpec gates; require branches to be up to date or use a merge queue if the team has validated it.
- Require at least one independent approval; reset approvals on new commits; require conversation resolution; require CODEOWNERS review for auth, privacy/evidence, migrations, deployment workflows and security-sensitive configuration.
- Restrict bypass to a minimal, audited emergency role; keep administrators subject to rules where supported. Require signed commits only if team key-management and recovery are operationally supported.
- Keep integration deployment safeguards independent from Git rules; do not treat a green CI result as deployment authorization. Verify effective rules after owner application.

These are recommendations only. No ruleset/branch-protection change is made by this package.

## 7. P8-G decision/status summary

P8-C synthetic mechanics and local evidence do not supply DPO policy, DBA backup authorization, SRE targets, durable external alert delivery, staffed tabletop evidence, named operational contacts or sign-offs. Keep P8-G **BLOCKED / NOT READY**. Keep production, live provider traffic, public ingress, external webhook acceptance, schedules/queues, operational export/deletion, and shared-data backup/restore out of scope unless separately and explicitly authorized after all applicable decisions are recorded.

## Engineering verification update — not operational approval

On exact commit `e67aa8fd30ea0763231a62bb9db52edaebe54082`, hosted CI run [53210442367](https://github.com/micahjatau/shopcity_LP/actions/runs/53210442367) passed all six jobs. The Integration Tests job created a task-owned ephemeral PostgreSQL 17.6 service, applied the migration chain only to that service, and verified the dedicated P8-C suite **6/6 passed, zero pending/skipped**. The full integration job also passed; its wider suite reported 41 passing and 10 skipped suites (243 passed, 120 skipped tests), which are not P8-C skips. The hosted fixture is disposed with its job. This is engineering evidence only; it does not approve any P8-C policy, evidence backup/restore, production use, messaging, schedules, external alerts or P8-G operational acceptance.

## References

- `docs/release-evidence/p8-owner-decision-register-2026-12-24.md` — current P8-01–08 register and release boundary.
- `docs/release-evidence/p8-capacity-alert-tabletop-plan-2027-01-01.md` — local measurement, limits and proposed exercises.
- `docs/release-evidence/p8-local-readiness-matrix-2027-01-01.md` — latest synthetic verification boundary.
- `docs/runbooks/whatsapp-p8-operations.md` — local operational aid and stop conditions.
- `openspec/changes/meta-whatsapp-cloud-api/tasks.md` — engineering task status/dependencies.
