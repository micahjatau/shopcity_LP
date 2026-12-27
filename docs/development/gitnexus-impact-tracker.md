# GitNexus impact tracker — sanitized integration snapshot

Last reviewed: 2026-12-24. Historical detailed evidence remains in the original integration worktree; this sanitized snapshot intentionally excludes raw local operational paths and environment identifiers.

## Manual WhatsApp webhook reconciliation

The index was refreshed in index-only mode before implementation and again after the route and service were added. Exact upstream findings after the implementation:

| Target                                 | Risk   | Direct / total | Finding                                                                                                                                  |
| -------------------------------------- | ------ | -------------: | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `processPendingBatch`                  | LOW    |          2 / 4 | Existing integration test and manual reconciliation service are direct callers; controller and governance integration test are indirect. |
| `reconcileUnmatchedBatch`              | LOW    |          2 / 4 | Existing integration test and manual reconciliation service are direct callers; controller and governance integration test are indirect. |
| `recordWorkerSignals`                  | LOW    |          2 / 6 | Called by both reconciliation batch methods and by the authorized manual service.                                                        |
| `WhatsAppWebhookReconciliationService` | LOW    |          4 / 6 | Imported by its controller, module, DTO, and governance integration test.                                                                |
| `WhatsAppOperationsController`         | LOW    |          1 / 3 | One direct module importer.                                                                                                              |
| `WhatsAppOperationsModule`             | LOW    |         1 / 11 | One direct application-module importer.                                                                                                  |
| `WhatsAppOperationsSignals`            | MEDIUM |        10 / 21 | Fixed-cardinality, process-local counters have a wider usage surface; MEDIUM is a review signal only.                                    |
| `buildOpenApiDocument`                 | LOW    |          1 / 1 | OpenAPI integration test is the direct caller.                                                                                           |

No targeted impact returned HIGH or CRITICAL. GitNexus classifications are evidence for review, not proof of safety or authorization. The route derives tenant identity from the authenticated session, checks tenant-scoped operator approval and integration ownership, uses bounded batch processing and transactional locking, and does not add a scheduler or queue activation.

Candidate-wide `detect_changes({ scope: 'all' })` on the final original integration worktree reported HIGH, 74 changed symbols, 28 changed files, and 9 affected flows. The broad risk is concentrated in shared `OutboxWorkerRuntime` SMS/fraud completion and dead-letter flows plus the manual route; HIGH is a review signal, not proof of a regression. Baseline comparison is unavailable: the direct MCP call closed and two local CLI attempts (including a 512 MiB Node-heap/120-second bounded attempt) exited 137 under kernel OOM; no comparison result exists. No further retry is planned under current host conditions. The index status is current but does not substitute for the comparison. The structured source-based fallback is recorded in `docs/release-evidence/whatsapp-optimization-source-impact-assessment-2026-12-24.md`.

Four independent reviewer agents ran sequentially across five review runs; none approved the whole pre-amendment candidate. Partial reviews reported two MEDIUM P8-04 gaps: `src/modules/notifications/whatsapp-webhook.routes.ts:49–64` enforces `maxConcurrentRequests` with an in-process counter, and `src/modules/notifications/whatsapp-capacity-alerts.ts:32–51` uses a log-only `Logger.warn` sink with process-local transition state. A worker/SMS/fraud review also raised a HIGH potential duplicate-submission risk: EbulkSMS, Arkesel and Africa's Talking do not use the local pre-send reservation; provider-side idempotency is unverified for the first two, and Africa's Talking has no idempotency header.

The operator explicitly authorized a narrow local correctness exception on 2026-12-24: durable SMS fencing and ambiguous-outcome protection across those three adapters, plus deployment-wide shared-Redis webhook concurrency and durable operator-readable capacity state. The code changes are limited to these paths and their tests; no code has changed in this exception yet. The structured source-based impact assessment is the required impact fallback; no further GitNexus retry is planned under current memory pressure. Review findings remain blockers until the implementation, affected regressions, and independent QA/Reviewer approval pass. Preview/Production remain NO-GO; no live provider, shared database, infrastructure, scheduler/queue, deployment or push action is authorized.

The pre-amendment integration evidence covers all 332 unique cases (47 suite files; the two backup-dependent cases were separately run with task-owned synthetic fixtures). The historical 20/30-minute aggregate timeouts were not reproduced; their exact cause remains unconfirmed. Preserve this evidence separately; it does not cover the new concurrency/restart tests. The local commit remains blocked on affected-test verification, independent QA/Reviewer approval and the final sanitized-candidate audit. No remote commit, push, merge, or deployment is authorized by this tracker.

## ShopCity Help Centre — 2026-12-26

The active index is for `workflow-states-implementation`; it does not contain the target optimization branch. Upstream impact on the indexed source branch was LOW/exact for `AppShellContent` (2 symbols, 1 direct caller; `ShellLayout` process) and LOW/exact for `AppSidebar` (2 symbols, 1 direct caller; 2 shell flows). Target-worktree `detect_changes({scope: 'all'})` mapped the expected four existing-file changes and two symbols, but classified the result HIGH with six affected `ShellLayout` flows. This is a shared-shell review signal and is not dismissed as unrelated dirty-worktree noise. Source review confirms the code change is limited to the Help route allowance/breadcrumb and navigation link; server-side Help session/role checks remain independent. The optimization-branch web typecheck, targeted lint, production build, and 35 tests across shell, navigation, session bootstrap, and Help guides passed. Target branch-qualified impacts remain unavailable until its index is built.

## Authorized Preview secret resolver extension — 2026-12-26

Targeted upstream impact was run against the related integration-worktree index because the sanitized candidate has no registered GitNexus index. Do not treat this as an exact-candidate certificate.

| Target                                     | Risk   | Direct / total | Scope                                                                                                                         |
| ------------------------------------------ | ------ | -------------: | ----------------------------------------------------------------------------------------------------------------------------- |
| `UnavailableWhatsAppWebhookSecretResolver` | MEDIUM |         9 / 16 | Webhook module/routes, webhook service and reconciliation tests/services, operations, AppModule/bootstrap transitive imports. |
| `WhatsAppWebhookService`                   | MEDIUM |         9 / 16 | Same webhook ingress, operations, and integration/unit test surface.                                                          |
| `WhatsAppWebhookSecretResolver`            | MEDIUM |        10 / 17 | Direct dependents include webhook module/service/routes and tests; Notifications module affected.                             |
| `WhatsAppAccessTokenResolver`              | MEDIUM |         6 / 15 | Provider factory/spec, P6-B dispatch service and integration test, outbox module, scheduled/outbox paths transitively.        |
| `createWhatsAppProvider`                   | LOW    |          1 / 1 | Direct unit-spec caller.                                                                                                      |
| module-local `resolveAccessToken` stub     | LOW    |          0 / 0 | No indexed dependents beyond its use inside the provider factory.                                                             |

Implementation must therefore preserve default-off construction, exact P6-B no-send behavior, webhook failure semantics, all existing tests, and module startup. The sanitized-candidate index is absent; use source/tests and hosted CI as additional evidence, and report GitNexus limitations rather than claiming exact-candidate completeness.

### 2026-12-26 recheck (related integration index only)

The sanitized candidate still has no registered GitNexus repository, so these results are lower-scope evidence from `/mnt/HC_Volume_107432675/shopcity-whatsapp-optimization-preview`, not an exact-candidate certificate. Rechecking the same related index returned `WhatsAppWebhookService` MEDIUM (6 direct, 11 total: webhook route/module, reconciliation/operations, P7/P8 tests and transitive application/bootstrap imports) and `WhatsAppCloudApiProvider` MEDIUM, lower-bound (5 direct, 12 total: provider factory, P6-B integration test, dispatch service, outbox module, scheduled/outbox paths; one `useFactory` process affected and Jobs module hit). `WhatsAppProvider` interface was also MEDIUM lower-bound (6 direct, 14 total) because interface dispatch may not trace all implementations. The canonical checkout's `OutboxProcessingModule` result was LOW (2 direct, 12 total), but is not the sanitized-candidate index. No HIGH/CRITICAL result was returned. Rechecks do not replace exact-candidate analysis; no baseline comparison was attempted. Before any future commit, `detect_changes({scope:'all'})` was run with the canonical checkout's index and the exact sanitized linked worktree path: it reported 13 changed files, 6 mapped symbols, LOW risk, and no affected processes. Only `OutboxProcessingModule.useFactory` was mapped among current source symbols; the index is not candidate-current and did not map the new resolver or webhook/provider symbols, so this is not proof of zero source impact.

### 2026-12-26 reviewer finding: Preview outbound-dispatch denial

Exact-candidate impact is unavailable. `npm run proposal:impact -- --file src/jobs/whatsapp.provider.factory.ts createWhatsAppProvider` failed because multiple registered `shopcity_LP` repositories made the configured short name ambiguous; retrying with the sanitized candidate's absolute path reported that this candidate has no registered GitNexus repository. Do not claim exact-candidate impact certification.

Lower-scope upstream impact was run against the related integration index at `/mnt/HC_Volume_107432675/shopcity-whatsapp-optimization-preview` before editing the active OpenSpec or source:

| Target                     | Risk                 | Direct / total | Scope                                                                                                         |
| -------------------------- | -------------------- | -------------: | ------------------------------------------------------------------------------------------------------------- |
| `createWhatsAppProvider`   | LOW                  |          2 / 2 | One affected `OutboxProcessingModule.useFactory` process; Jobs module.                                        |
| `WhatsAppCloudApiProvider` | MEDIUM (lower-bound) |         7 / 17 | `useFactory` process; Jobs module. The interface/dynamic-dispatch boundary means actual impact may be higher. |
| `OutboxProcessingModule`   | LOW                  |         2 / 12 | Two direct callers; 12 total mapped dependents.                                                               |

These results inform focused tests but are not an exact-candidate certificate. Independent Reviewer found a HIGH security issue: with Preview and `WHATSAPP_ENABLED=true`, a scoped token could reach provider submission because the runbook's `false` setting was not enforced in code. The active WA-26 requirement/design now specify an unconditional code-level Preview denial before tenant/credential resolution and HTTP submission. The source now marks Preview when either exact deployment marker is `preview`; the factory returns local confirmed-non-submission before resolver calls, and `WhatsAppCloudApiProvider.sendTemplate` has a defense-in-depth early guard. Four focused provider/resolver/webhook suites passed 65/65, including no resolver/fetch assertions for both factory and direct-provider paths. Prettier and change-specific non-strict OpenSpec validation passed; OpenSpec reports its existing WA-22 long-requirement warning. Targeted ESLint at 512/768 MiB and `tsc --noEmit -p tsconfig.typecheck.json` at 768 MiB hit the V8 heap limit; targeted ESLint and typecheck both passed when rerun individually at a 1,536 MiB heap cap. Hosted CI run `52021884485` passed all six jobs on parent SHA `de946f4f50457b2d08e187ff65f519b09ea355c1` before this working-tree change; hosted verification and fresh sequential QA/Reviewer on the fix are still pending.

A pre-commit `detect_changes({scope:'unstaged'})` against the canonical index and exact sanitized linked worktree reported LOW risk, 9 changed files, 4 mapped symbols, and no affected processes; all four mapped symbols were documentation sections in the impact tracker. The candidate-source index is unavailable and the canonical index did not map the changed source files, so this is not proof of no code impact. QA/Reviewer operational NO-GO and all Preview resource/protection gates remain in force.

## ShopCity Help Centre structured-guide expansion — 2026-12-27

Exact isolated-worktree GitNexus index rebuilt with the CLI (21,640 nodes, 36,011 edges, 300 flows). The first worker-pool attempt timed out; a single-worker retry succeeded. The index is registered as `shopcity-help-structured`.

| Target         | Risk        |           Direct / total | Finding                                                            |
| -------------- | ----------- | -----------------------: | ------------------------------------------------------------------ |
| `guides`       | LOW / exact | 0 graph-reported callers | Content constant; GitNexus does not model its consumer/data edges. |
| `guideForPath` | LOW / exact |                 1 direct | `HelpPage` is the direct caller; five indexed HelpPage flows.      |
| `searchGuides` | LOW / exact |                 1 direct | Help viewer is the direct caller.                                  |

Scope is guide data and Help tests; no auth, renderer, or workflow function changes are planned. Final `detect_changes({scope: 'all'})` returned MEDIUM overall: 45 changed symbols across 10 tracked files, one affected process (`HelpPage → GuidesVisibleTo`), with `guideForPath` / `guidesVisibleTo` mapped because `guides.ts` changed. The access logic is unchanged and the 90-case role/path test matrix passed. `article-renderer.tsx` is untracked and therefore omitted from the diff mapper; its direct impact was LOW with no graph-reported dependents, and source/browser tests confirm its use from the Help viewer. No HIGH/CRITICAL result was returned.
