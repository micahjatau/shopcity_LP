# GitNexus Impact Tracker

Use this tracker when preparing a spec proposal. Run `npm run proposal:impact -- --file <path> <symbol>` for the planned change surface, then record the symbol-level blast radius here.

## Rules

- Run impact analysis before drafting a spec proposal.
- Record the exact symbol, risk, and impacted count.
- Call out HIGH or CRITICAL results explicitly.
- Update the tracker whenever proposal scope changes.

## Findings

### 2026-11-30 — F7 certification follow-up (manual fallback; graph unavailable)

On the dirty Release B candidate at `b6b6fc9`, the exact-lock GitNexus CLI could not load LadybugDB native bindings. The global 1.6.9 CLI resolved a native binary and the registered index, but the candidate index remained at the base commit; FTS repair succeeded, while `impact`/`context` could not resolve `ScheduledJobsService`. A bounded forced reindex timed out after six minutes and the previous index was restored. `gitnexus detect-changes --scope all --repo /tmp/shopcity-release-b-vercel-bff` returned “No changes detected” despite the dirty worktree, so this is not a valid clean-scope result. No `impact()` or `detect_changes()` result is claimed for this closeout, and no HIGH/CRITICAL graph score is substantiated. A manual changed-symbol/caller/flow inventory is recorded in `docs/release-evidence/f7-gitnexus-manual-impact-inventory-2026-11-30.md`; it classifies database/report blast radius as HIGH and explicitly does not replace a current graph. Do not commit on the assumption that GitNexus reported zero changes. Do not start another open-ended index-repair effort. The owner subsequently authorized the exact 32-path manifest (SHA-256 `364fceec524ac1c61c321a0423fb73312c698ec6c9ba354828f4ff840c8c3ba2`) and accepted the unavailable graph/manual-inventory residual for local preservation only. This does not authorize Preview/Production deployment or F7 activation and does not waive any outstanding release requirement.

### 2026-11-29 — F7 report freshness and fairness proposal

Before drafting `f7-report-freshness-fair-materialization`, GitNexus was refreshed for the isolated Release B checkout (19,968 nodes, 31,808 edges, 610 clusters, 300 flows). `ReportMaterializerService.materialize` impact was LOW/exact (7 impacted, 3 direct; two affected scheduled execution/materialization processes and Reports/Scheduled-jobs modules). `materializeNextTenant` was LOW/exact (5 impacted, 1 direct; one scheduled execution process/module). `ReportMaterializerService` class impact was MEDIUM/exact (17 impacted, 8 direct callers/files including report integration tests, outbox runtime, worker, scheduled service, controller, and module). `ReportsController.refreshSupervisorDashboard` was LOW/exact with 0 indexed upstream dependants. These are source graph results only; they cannot prove coverage of raw SQL, scripts, database triggers/functions, external writers, or time/config dependencies. The proposal keeps the F7 eligibility flag default-off until exhaustive coverage and owner approval; F8 remains unconditional. Graphiti read/search returned HTTP 404 and is unavailable for this session; no historical facts were ingested or inferred.

Follow-up impact before implementation edits: `envValidationSchema` was LOW/exact with 0 indexed upstream dependants. Candidate `materializeNextTenant` remained LOW/exact (5 impacted, one direct caller and one scheduled execution process) from the pre-edit candidate graph. `materializeTenantUnconditionally` was not present in that graph; a candidate refresh attempt failed because GitNexus reported an inconsistent `file_fts` index (missing document offset 2093). The analogous Release A `materializeNextTenant` impact was LOW/exact (5 impacted, 1 direct caller, 1 scheduled execution process), but is not an exact candidate result. Therefore the fallback-cursor adjustment has no fresh candidate-specific symbol impact; source/unit review is not a substitute for the graph. Candidate-wide `detect_changes` was not available after the failed refresh. No HIGH/CRITICAL result was returned for the available exact candidate impacts; keep the candidate NO-GO and do not commit until the graph is repaired/reviewed.

```text
node scripts/gitnexus.cjs analyze . --index-only
npm run proposal:impact -- --file src/modules/reports/report-materializer.service.ts materialize
node scripts/gitnexus.cjs impact --repo /tmp/shopcity-release-b-vercel-bff --file src/modules/scheduled-jobs/scheduled-jobs.service.ts materializeNextTenant
node scripts/gitnexus.cjs impact --repo /tmp/shopcity-release-b-vercel-bff --file src/modules/reports/report-materializer.service.ts ReportMaterializerService
node scripts/gitnexus.cjs impact --repo /tmp/shopcity-release-b-vercel-bff --file src/modules/reports/reports.controller.ts refreshSupervisorDashboard
```

### 2026-11-28 — Worker bootstrap overlay build follow-up

After the local build exposed a dependency mismatch between the certified base's `worker.ts`/`worker.spec.ts` and the F0/F10 runtime overlay, pre-change `bootstrapWorker` impact was LOW/exact (1 direct caller in `worker.spec.ts`, 0 affected processes/modules). The two files were aligned to the `e0d48a6` tree's constructor contract; the runtime constructs its existing `FraudService` internally, with no processing behavior change. Candidate overlay scope is 24 paths (the original 21 plus the two worker bootstrap files and the aligned runtime spec). A successful candidate-worktree analysis then reported `bootstrapWorker` LOW/exact (1 direct test caller, 0 processes/modules); build and focused test passed.

### 2026-11-28 — Final candidate-wide detect-changes (refreshed candidate graph)

A full candidate-worktree GitNexus analysis completed successfully at 15:47 local time: 19,850 nodes, 31,668 edges, 604 clusters and 300 flows. `node .gitnexus/run.cjs detect-changes --scope all --repo /tmp/shopcity-workerless-seven-job` then reported **CRITICAL** aggregate risk: 19 files, 59 symbols and 20 affected flows. `gitnexus status` reports the index current for this checkout (commit `a6b1a3f`; uncommitted changes are mapped by `detect-changes`). Example mapped flows include worker bootstrap/publish recovery, fraud processing, scheduled `execute`, and cron SMS gating. Exact upstream results after refresh: `lockDueLots` LOW/exact (10 symbols, 1 direct caller, 1 process); `buildRevalidatedReminderCandidate` HIGH/exact (8 symbols, 1 direct caller, 1 process, 3 modules); scheduled `execute` LOW/exact (6 symbols, 1 direct caller); `OutboxWorkerRuntime` MEDIUM/exact (24 symbols, 10 direct callers, 1 bootstrap process); `recoverAndPublishOnce` LOW/exact (5 symbols, 1 direct caller, bootstrap process); `bootstrapWorker` LOW/exact (1 direct test caller). The HIGH F2 and CRITICAL aggregate results were disclosed. Treat CRITICAL as a blocking human-review finding, not a pass. No commit, remote operation, schedule wiring or activation until every affected flow is independently reviewed.

#### Refreshed symbol/flow review for the CRITICAL aggregate

A direct `LocalBackend.detect_changes(scope: all)` read returned the complete 20-flow list (the CLI formatter displays only 10). Grouped by changed entry point: worker bootstrap `proc_29_bootstrap` (fraud findings) and `proc_31_bootstrap` (publish recovery); fraud-policy handling `proc_33_handlejob`, `proc_34_handlejob`, `proc_64_handlejob`; scheduled `execute` flows `proc_71`, `proc_136`, `proc_137`, `proc_138`, `proc_242`, `proc_243`, `proc_244`, `proc_245`, `proc_246`, `proc_247`, `proc_248`; and cron `run` flows `proc_171`, `proc_293`, `proc_294`, `proc_295` (SMS cutoff/disabled, batch sizing, and claim). The 20 names and each step's symbol/file are in `/tmp/shopcity-detect-all.json`; the graph query confirmed full step sequences.

Fresh individual impacts: `buildRevalidatedReminderCandidate` HIGH/exact (8 impacted, 1 direct, 1 affected top-level process, 3 modules; the direct mapped trace is F2 `proc_247_execute`); `processBatch` MEDIUM/exact (9, 5 direct, 2 processes/modules); `OutboxWorkerRuntime` MEDIUM/exact (24, 10 direct; worker bootstrap); `lockDueLots`, `expireOverdueApprovals`, `processAllBatches`, `captureNextPilotSnapshot`, `execute`, `processFraudEvaluationEvent`, `recoverAndPublishOnce`, `smsIsDisabled`, and `readSmsNotBeforeCutoff` LOW/exact. Constructor lookup was LOW with 0 graph references; that is not a safety proof. Aggregate risk remains **CRITICAL** and is not waived.

Manual review found the F1/F2 and recovery SQL changes are UTC timestamp-bind normalization, with existing business predicates, Nest transactions/locks, and bounded writes retained; integration tests cover timezone/DST and F2 revalidation. The three fraud traces still lead through the same `FraudService` processing/policy paths. Production `src/worker.ts` and `OutboxProcessingModule` explicitly inject `FraudService`; `src/jobs/worker.ts` has only a spec caller in this checkout. Candidate history included a temporary no-processor default-construction regression; the final candidate restores fail-closed injection, and production construction explicitly injects `FraudService`. No unexplained critical production-path business change was found in this review. Release remains blocked on outstanding representative-volume evidence and separate deployment approval.

#### 2026-11-29 — Staged owner-approved manifest

`gitnexus detect-changes --scope staged --repo /tmp/shopcity-workerless-seven-job` on the exact staged manifest (17 modified tracked paths plus 31 added content paths) reported **CRITICAL**, 48 changed files, 281 changed symbols, and 17 affected processes. The larger file/symbol totals include GitNexus-mapped documentation and OpenSpec sections; they do not represent 48 runtime files. The CLI displayed 10 affected processes, with seven omitted by its formatter. The total remains 17, matching the previously reviewed candidate-wide flow count; the displayed paths include the already reviewed publish recovery, delivery-report polling, scheduled execute/retry/financial, SMS-cutoff, and F1 selection flows. No new process count or unexplained execution impact was identified. Owner acceptance of the CRITICAL aggregate and F2 HIGH residual risk applies to this exact local-commit scope; it does not authorize deployment or remote changes. The stage passed `git diff --cached --check` and focused strict OpenSpec validation. The completed full integration suite was not rerun.

### 2026-11-28 — Seven-job local candidate F1/F2 increments

Pre-change candidate graph results: `CreditExpiryService.lockDueLots` LOW/exact (10 impacted, 1 direct; scheduled `execute` flow); `ExpiryReminderService.enqueueDueReminders` LOW/exact (13 impacted, 4 direct, 2 processes: scheduled `execute` and worker `bootstrap`); `buildRevalidatedReminderCandidate` HIGH/exact (8 impacted, 1 direct; scheduled `execute`, 3 modules). The HIGH result was disclosed before editing. F1/F2 edits were constrained to UTC-normalizing timestamp bind parameters in the existing Nest raw queries; no business selection, transaction, lock, financial/SMS write, or downstream policy changed. The new SQL helper symbols do not exist in the indexed graph and were reviewed directly in migration/source/tests.

Post-edit `gitnexus detect-changes --scope all` reported HIGH aggregate risk (14 files, 55 symbols, 14 flows). Visible flows include the existing F0/F10 worker bootstrap/publish recovery, fraud policy handling and SMS cutoff/claim flows, plus F1 `LockDueLots` and F2 `StartOfUtcDay`, `AddDaysUtc`, and `BuildRevalidatedReminderCandidate`. This aggregate spans the F0/F10 overlay and F1/F2 candidate; it is not a symbol-specific F2 risk. The refresh attempt first repaired the FTS indexes, then `gitnexus analyze --force --index-only --skip-agents-md --skip-skills` timed out after 240 seconds; `gitnexus status` still showed the index at base `a6b1a3f`. Therefore the above exact impacts remain pre-change graph results, and detect-changes mapping is a lower-confidence stale-index review, not a refreshed post-change graph. A focused F7 graph impact for `ReportMaterializerService.materialize` was LOW/exact (9 impacted, 3 direct; scheduled `execute` and `materializeNextTenant` flows), while the proposal-level class impact is MEDIUM (29, 12 direct); both are stale-graph context only. The F7 source/writer assessment is recorded separately and retains unconditional materialization. F8 pre-change graph impacts were LOW/exact for `captureNextPilotSnapshot` (6 impacted, 1 direct; `execute`) and `recordPilotOperationsSnapshot` (4 impacted, 2 direct; `execute`). The F8 evidence documents current-bucket upsert refresh semantics and retains unconditional hourly capture; no F8 code changed. F9 pre-change `ScheduledJobsService.execute` impact was LOW/exact (6 impacted symbols, 1 direct caller, no affected processes). The F9 helper remains unindexed as a SQL function; its source behavior, strict-boundary tests, and existing-index evidence are recorded separately, and the Nest bounded delete remains authoritative. The successful 15:37 candidate-worktree analysis and the fresh results in the preceding section supersede this earlier stale-index statement. The candidate remains uncommitted, unwired, local-only, and Preview NO-GO.

```text
gitnexus impact lockDueLots -r /tmp/shopcity-workerless-seven-job --file src/modules/credit-expiry/credit-expiry.service.ts --direction upstream --include-tests --summary-only
gitnexus impact enqueueDueReminders -r /tmp/shopcity-workerless-seven-job --file src/modules/credit-expiry/expiry-reminder.service.ts --direction upstream --include-tests --summary-only
gitnexus impact buildRevalidatedReminderCandidate -r /tmp/shopcity-workerless-seven-job --file src/modules/credit-expiry/expiry-reminder.service.ts --direction upstream --include-tests --summary-only
gitnexus analyze --repair-fts --index-only --skip-agents-md --skip-skills /tmp/shopcity-workerless-seven-job
gitnexus analyze --force --index-only --skip-agents-md --skip-skills /tmp/shopcity-workerless-seven-job
gitnexus detect-changes --scope all -r /tmp/shopcity-workerless-seven-job
```

### 2026-11-27 — P0 local F0/F10 eligibility and SMS lane

Before the local F10 service change, GitNexus was refreshed and matched the current source HEAD. `processAllBatches` impact was LOW; `ScheduledJobsService.execute` is the direct production caller, while the outbox service also has legacy cron-controller and test callers. No HIGH/CRITICAL risk was reported. The service change keeps the legacy single-lane `processBatch` API intact, skips SMS before claims when disabled, and runs fraud/report lanes independently. F0/F10 SQL helpers and migration are additive and read-only for business rows. The migration does not edit Cron definitions or call the helpers from Preview. Local focused unit/Testcontainers tests cover expiry boundaries, missed F0 recovery, overlapping SKIP LOCKED sweeps, due/retryable/exhausted/stale F10 states, disabled SMS-only backlog, and unchanged SMS rows. Shared migration/index lock review and Preview authorization remain outstanding.

#### Post-change timezone impact review — 2026-11-27

After the UTC-naive timestamp corrections, the GitNexus index was refreshed. Exact upstream results: `expireOverdueApprovals` LOW/exact (12 impacted, 4 direct; `execute` and worker `bootstrap` flows); `claimBatch` LOW/exact (7 impacted, 1 direct; scheduled-job `execute` and cron-controller `run` flows); `recoverAndPublishOnce` LOW/exact (5 impacted, 1 direct; worker `bootstrap` flow); and `processBatch` MEDIUM/exact (9 impacted, 5 direct; scheduled-job `execute` and cron-controller `run` flows across Scheduled-jobs and Outbox-processing). The MEDIUM `processBatch` result is the broadest indexed source impact. No HIGH/CRITICAL result was returned. The newly added SQL helper names are not indexed (`f0_has_eligible_work` lookup returned not found), so their migration/security/query behavior was reviewed manually. After the owner-authorized manifest was staged, `node .gitnexus/run.cjs detect-changes --scope staged --repo shopcity_LP` reported 21 files, 122 symbols, and 5 affected execution flows, MEDIUM risk. Those flows are worker bootstrap/publish recovery, cron SMS cutoff/disabled gating, batch sizing, and claims. The complete staged diff was reviewed; the source changes remain within the reviewed F0/F10/UTC/SMS-safeguard surfaces, and the 21 paths match the approved manifest. No HIGH/CRITICAL result was returned; rerun the staged check if any file changes before commit.

```text
node .gitnexus/run.cjs impact expireOverdueApprovals --repo shopcity_LP --file src/jobs/approval-expiry.worker.ts --direction upstream --include-tests --summary-only
node .gitnexus/run.cjs impact claimBatch --repo shopcity_LP --file src/modules/outbox-processing/outbox-processing.service.ts --direction upstream --include-tests --summary-only
node .gitnexus/run.cjs impact recoverAndPublishOnce --repo shopcity_LP --file src/jobs/outbox-worker.runtime.ts --direction upstream --include-tests --summary-only
node .gitnexus/run.cjs impact processBatch --repo shopcity_LP --file src/modules/outbox-processing/outbox-processing.service.ts --direction upstream --include-tests --summary-only
node .gitnexus/run.cjs detect-changes --scope staged --repo shopcity_LP
```

```text
node .gitnexus/run.cjs impact processAllBatches --direction upstream --file src/modules/outbox-processing/outbox-processing.service.ts --repo shopcity_LP --include-tests
```

### 2026-11-24 — Report lifecycle transition tie-break

Before extending the active `atomic-redeem-settlement` report semantics, `redemptionStatusAt` impact is LOW/exact with 6 impacted symbols (3 direct: `report-snapshot.spec.ts`, `buildDailyFinancialSummaries`, and `buildRedemptionSummaries`), 0 affected execution processes, and the Reports module only. No HIGH/CRITICAL risk. Source and local F7 evidence show a confirmed redemption can set `requestedAt === confirmedAt`; stable sorting then incorrectly selects the earlier pending transition and reports the settlement as pending. The bounded fix makes the later lifecycle transition win equal timestamps and adds a regression test. Preserve the current workerless, tenant/branch-scoped report materialization behavior.

```text
npm run proposal:impact -- --file src/modules/reports/report-snapshot.ts redemptionStatusAt
node .gitnexus/run.cjs impact redemptionStatusAt --direction upstream --file src/modules/reports/report-snapshot.ts --repo shopcity_LP --include-tests
```

### 2026-11-15 — Supabase Cron workerless processing proposal

Pre-proposal GitNexus impacts (index at `e84f393a`, stale relative to the current dirty tree) were LOW for `OutboxProcessingService` (exact), MEDIUM for `OutboxWorkerRuntime` (exact), MEDIUM for `ReportMaterializerService`, and LOW for `ReportMaterializationWorkerRuntime`. The previously recorded fraud/outbox slice found `FraudService` LOW/exact and the new `OutboxProcessingService` absent from the index; report sweep impact was LOW with 6 symbols/2 direct callers. These are lower-bound context, not proof of no risk. This change also touches `ApprovalExpiryWorkerRuntime`, `CreditExpiryWorkerRuntime`, `ExpiryReminderService`, `runReportMaterializationSweep`, `runPilotOperationsHistorySweep`, scheduler controllers/modules, and Prisma schema; no reliable graph results are available for all of these targets in the current stale index. Source review required before editing each handler. No HIGH/CRITICAL impact was reported in the available indexed findings. Blast radius includes approvals/credit expiration and financial audit transactions, SMS reminder intents and provider delivery state, fraud/report outbox processing, all tenant report snapshots, and pilot-history retention. Preserve existing fraud/outbox modifications and all unrelated worktree artifacts. Refresh the index before further changes to newly added symbols; run detect_changes before completion. Supabase/Vercel access is currently insufficient to inspect Preview/Production schedules, and this proposal authorizes neither remote changes nor Production cutover.

```text
npm run proposal:impact -- --file src/modules/outbox-processing/outbox-processing.service.ts OutboxProcessingService
npm run proposal:impact -- --file src/jobs/outbox-worker.runtime.ts OutboxWorkerRuntime
npm run proposal:impact -- --file src/modules/reports/report-materializer.service.ts ReportMaterializerService
npm run proposal:impact -- --file src/jobs/report-materialization.worker.ts ReportMaterializationWorkerRuntime
npm run proposal:impact -- --file src/jobs/report-materialization.worker.ts runReportMaterializationSweep
npm run proposal:impact -- --file src/jobs/approval-expiry.worker.ts ApprovalExpiryWorkerRuntime
npm run proposal:impact -- --file src/jobs/credit-expiry.worker.ts CreditExpiryWorkerRuntime
npm run proposal:impact -- --file src/modules/credit-expiry/expiry-reminder.service.ts ExpiryReminderService
npm run proposal:impact -- --file src/jobs/pilot-operations-history.worker.ts runPilotOperationsHistorySweep
```

### 2026-11-13 — Admin mobile table and filter parity

Before extending `admin-supervisor-common-page-style-parity`, GitNexus upstream impacts resolved the planned component owners as LOW/exact: `SupervisorTransactionsDashboard` 5 impacted symbols (3 direct); `AdminTransactionsDashboard` 2; `SupervisorCustomerWorkflows` 4; `SupervisorCardWorkflows` 4; `SupervisorIssuedCardDirectory` 5 (1 direct); `FraudFlagsPanel` 3; and `AdminStaffDirectory`, `AdminBranchDirectory`, and `AdminDeviceDirectory` 2 each. All reported 0 affected processes/modules and no HIGH/CRITICAL findings. The local index is stale at `0d281bc` versus current HEAD `dd70a2c3`, so these graph counts are limited to the indexed surface; source/test review remains required. Planned scope is Admin-only responsive presentation: retain desktop table headers/cells and desktop visual styling on mobile with contained horizontal scrolling where needed, and align responsive filter-control styling. Preserve data, role authorization, filter behavior, pagination, actions, and Supervisor presentation.

```text
npm run proposal:impact -- --file apps/web/components/workflows/supervisor-transactions-dashboard.tsx AdminTransactionsDashboard
npm run proposal:impact -- --file apps/web/components/workflows/supervisor-transactions-dashboard.tsx SupervisorTransactionsDashboard
npm run proposal:impact -- --file apps/web/components/workflows/supervisor-customer-workflows.tsx SupervisorCustomerWorkflows
npm run proposal:impact -- --file apps/web/components/workflows/supervisor-card-workflows.tsx SupervisorCardWorkflows
npm run proposal:impact -- --file apps/web/components/workflows/supervisor-issued-card-directory.tsx SupervisorIssuedCardDirectory
npm run proposal:impact -- --file apps/web/components/workflows/fraud-flags-panel.tsx FraudFlagsPanel
npm run proposal:impact -- --file apps/web/components/workflows/admin-staff-management.tsx AdminStaffDirectory
npm run proposal:impact -- --file apps/web/components/workflows/admin-branch-management.tsx AdminBranchDirectory
npm run proposal:impact -- --file apps/web/components/devices/admin-device-workflows.tsx AdminDeviceDirectory
```

### 2026-11-12 — Admin device and branch workflow implementation

GitNexus impact was attempted before editing the Admin device and branch surfaces. `DeviceManagement` was reported with 0 impacted symbols/LOW and a corrupted symbol UID, while `AdminBranchesPage` resolved to an unrelated `Folder:prisma/migrations/20260802_financial_guardrail_repair` instead of its source definition. These results cannot establish an implementation blast radius and must not be treated as valid zero-impact assessments. `npm run gitnexus:analyze` could not refresh the index: GitNexus reported an inconsistent `file_fts` index (document offset 2276 missing during delete; drop and recreate the index). No HIGH/CRITICAL result can be substantiated by this broken index. Source/test review confirms `DeviceManagement` serves both Admin and Supervisor routes; the Admin profile changes are confined to an opt-in profile prop, and the existing Supervisor presentation and security flows remain in place. Backend APIs, tenant/branch authorization, and database schemas are unchanged.

```text
npm run proposal:impact -- --file 'apps/web/app/(shell)/admin/branches/page.tsx' AdminBranchesPage
npm run proposal:impact -- --file apps/web/components/devices/device-management.tsx DeviceManagement
node .gitnexus/run.cjs context DeviceManagement --repo shopcity_LP
npm run gitnexus:analyze
```

### 2026-11-12 — Admin device and branch workflow proposal

Pre-proposal impacts were attempted for `DeviceManagement` and `AdminBranchesPage`. The stale GitNexus index returned CRITICAL for `DeviceManagement` (145 impacted, 2 direct, 33 processes, 20 modules) and LOW/0 for `AdminBranchesPage`; however, both targets resolved to unrelated `Folder:` nodes rather than the requested source symbols (`openspec/changes/approval-review-queue` and `prisma/migrations/20260802_financial_guardrail_repair`). Treat these counts as unreliable, not as a valid component blast radius. No implementation symbol is being changed in this proposal. Source review confirms the device UI is used on Admin and Supervisor routes and invokes security-sensitive pairing/credential/status flows; the proposal explicitly preserves those flows, backend tenant/branch scope, and existing APIs. No usable symbol-level risk assessment or HIGH/CRITICAL code-change warning can be derived from this index state.

```text
node .gitnexus/run.cjs impact --repo shopcity_LP --file apps/web/components/devices/device-management.tsx --direction upstream --include-tests DeviceManagement
node .gitnexus/run.cjs impact --repo shopcity_LP --file 'apps/web/app/(shell)/admin/branches/page.tsx' --direction upstream --include-tests AdminBranchesPage
```

### 2026-11-12 — Keep Admin Operations Control routes authorized

GitNexus impact for `shellNavigationByRole` is LOW/exact with 0 indexed dependants; `AppShellContent` is LOW/exact with 3 impacted symbols (1 direct), the ShellLayout process, and Components module. No HIGH/CRITICAL risk. The shell uses visible navigation routes as its route allowlist, so removing Control links from the Admin sidebar caused direct Control destinations to fall back to `/admin`. Add the five Controls paths as aliases on the Operations navigation item; this keeps them off the sidebar, authorizes them for Admin only, and makes Operations the active navigation item without changing route implementations.

```text
npm run proposal:impact -- --file apps/web/components/shell-navigation.ts shellNavigationByRole
npm run proposal:impact -- --file apps/web/components/app-shell.tsx AppShellContent
```

### 2026-11-12 — Align Admin Operations and Policies presentation

Before drafting the visual-parity change, GitNexus impacts were LOW/exact: `AdminOperationsPage` affects 0 symbols/processes; `AdminOperationsTabs` has 2 direct dependants, 1 affected AdminOperationsPage process, and the Workflows module; `AdminPoliciesPage` affects 0 symbols/processes. Follow-up impacts for `PilotHealthPanel`, `summarizeOperationalAttention`, `getReleaseMetadata`, and `AdminOperationsHealthTrend` are LOW/exact and affect the AdminOperationsPage process only. No HIGH/CRITICAL risk. Scope is the two Admin page presentations and tab-menu overflow behavior, including Operations-only plain-language health labels; preserve other health-panel callers, routes, tab semantics, policy values, API interactions, authorization, and save behavior.

```text
npm run proposal:impact -- --file 'apps/web/app/(shell)/admin/operations/page.tsx' AdminOperationsPage
npm run proposal:impact -- --file apps/web/components/workflows/admin-operations-tabs.tsx AdminOperationsTabs
npm run proposal:impact -- --file 'apps/web/app/(shell)/admin/policies/page.tsx' AdminPoliciesPage
npm run proposal:impact -- --file apps/web/components/workflows/pilot-health-panel.tsx PilotHealthPanel
npm run proposal:impact -- --file apps/web/components/workflows/pilot-health-panel.tsx summarizeOperationalAttention
npm run proposal:impact -- --file apps/web/components/workflows/pilot-health-panel.tsx getReleaseMetadata
npm run proposal:impact -- --file apps/web/components/workflows/admin-operations-health-trend.tsx AdminOperationsHealthTrend
```

### 2026-11-12 — Hide the sidebar scrollbar and restore compact logo size

Before extending `collapsible-sidebar-repair`, fresh GitNexus impact for `AppSidebar` was LOW/exact: 4 impacted symbols (1 direct, 1 at depth 2, 2 at depth 3), affecting ShellLayout and AppShellContent. No HIGH/CRITICAL risk. Scope is CSS/test/spec only: preserve the 100dvh sidebar and overflow accessibility, hide the visible scrollbar track, and verify the collapsed rail restores the existing 52×52 compact brand mark after hover.

```text
npm run proposal:impact -- --file apps/web/components/app-sidebar.tsx AppSidebar
```

### 2026-11-12 — Hover-expandable shared shell sidebar

Before extending `collapsible-sidebar-repair`, fresh GitNexus impacts were LOW/exact: `AppSidebar` affects 4 symbols (1 direct, 1 at depth 2, 2 at depth 3) across ShellLayout and AppShellContent; `AppShellContent` affects 3 symbols (1 direct, 2 at depth 2) in the ShellLayout process; `toggleSidebar` has no indexed callers/processes. No HIGH/CRITICAL risk. Scope removes the manual collapse control and saved preference, uses a 76px resting rail with temporary hover/focus expansion over the main column, keeps touch-only tablet navigation expanded, and leaves the mobile drawer and role route authority unchanged.

```text
npm run proposal:impact -- --file apps/web/components/app-sidebar.tsx AppSidebar
npm run proposal:impact -- --file apps/web/components/app-shell.tsx AppShellContent
npm run proposal:impact -- --file apps/web/components/app-shell.tsx toggleSidebar
```

### 2026-11-12 — Fixed-height shared shell sidebar

Before extending `collapsible-sidebar-repair`, fresh GitNexus impacts were LOW/exact: `AppShellContent` has 3 impacted symbols (1 direct, 2 at depth 2), the ShellLayout process and Components module; `AppSidebar` has 4 impacted symbols (1 direct, 1 at depth 2, 2 at depth 3), the ShellLayout and AppShellContent processes, and Components module. No HIGH/CRITICAL risk. Scope is CSS geometry only: give the sticky desktop/tablet sidebar a viewport-fixed height with internal vertical overflow while the main shell remains natural-height and page content determines document scrolling. Preserve the mobile drawer, state-driven widths, role navigation, and footer actions.

```text
npm run proposal:impact -- --file apps/web/components/app-shell.tsx AppShellContent
npm run proposal:impact -- --file apps/web/components/app-sidebar.tsx AppSidebar
```

### 2026-11-12 — Admin transaction workspace replication

Before drafting `admin-transaction-workspace-parity`, the GitNexus index was refreshed successfully (18,726 nodes, 29,905 edges, 300 flows). Fresh impacts: `AdminTransactionsPage` LOW/exact (0 upstream callers/processes); `SupervisorTransactionsDashboard` LOW/exact (2 direct dependants, its Supervisor page process, Workflows module); controller `searchTransactionsByReceipt` LOW/exact (0 upstream callers/processes); service `searchTransactionsByReceipt` LOW/exact (1 direct dependant, Loyalty module); `LoyaltyController` LOW/exact (6 impacted symbols: 1 direct); `LoyaltyModule` LOW/exact (14 impacted symbols: 4 direct); and `LoyaltyService` MEDIUM/exact (24 impacted symbols: 14 direct, 8 at depth 2, 2 at depth 3, Loyalty module). No HIGH/CRITICAL risk was reported. Source review confirms the existing `GET /api/v1/transactions` list is Supervisor-only and branch-scoped, whereas transaction-detail reads and reversals permit Admin. To contain the MEDIUM service blast radius, add a separate Admin-only tenant-scoped list controller/provider and leave the existing Supervisor endpoint/service untouched. No database/schema migration is planned.

```text
npm run proposal:impact -- --file 'apps/web/app/(shell)/admin/transactions/page.tsx' AdminTransactionsPage
npm run proposal:impact -- --file apps/web/components/workflows/supervisor-transactions-dashboard.tsx SupervisorTransactionsDashboard
npm run proposal:impact -- --file src/modules/loyalty/loyalty.controller.ts searchTransactionsByReceipt
npm run proposal:impact -- --file src/modules/loyalty/loyalty.service.ts searchTransactionsByReceipt
```

### 2026-11-11 — Remove Admin overview self-links

GitNexus impact is LOW/exact for the planned Admin route surfaces: `AdminTransactionsPage`, `AdminApprovalsPage`, `AdminFraudPage`, `AdminPoliciesPage`, `AdminAuditPage`, `AdminUsersPage`, `AdminAdjustmentsPage`, and `AdminBranchesPage` each report 0 indexed callers/processes. `SupervisorCardWorkflows` reports 1 direct caller (`SupervisorCardsPage`); `OperationalReportsDashboard` reports 2 direct callers and 1 depth-2 route caller; neither has affected processes. No HIGH/CRITICAL risk. The index is stale at the preceding commit, so coverage is incomplete and counts are lower-bound context. Scope removes only the Admin overview self-links from all Admin shell pages; preserve Admin/Operations navigation, report/card workflows, profile `Back to customers`, and non-Admin behavior.

```text
npm run proposal:impact -- --file apps/web/components/workflows/supervisor-card-workflows.tsx SupervisorCardWorkflows
npm run proposal:impact -- --file apps/web/components/workflows/supervisor-operational-reports.tsx OperationalReportsDashboard
npm run proposal:impact -- --file 'apps/web/app/(shell)/admin/transactions/page.tsx' AdminTransactionsPage
npm run proposal:impact -- --file 'apps/web/app/(shell)/admin/policies/page.tsx' AdminPoliciesPage
npm run proposal:impact -- --file 'apps/web/app/(shell)/admin/users/page.tsx' AdminUsersPage
```

### 2026-11-12 — Admin/Supervisor common-page style parity

`npm run proposal:impact` returned **LOW/exact with 0 impacted symbols and 0 affected processes** for each Admin route entrypoint: `AdminPage`, `AdminTransactionsPage`, `AdminApprovalsPage`, `AdminFraudPage`, `AdminCustomersPage`, `AdminCardsPage`, and `AdminReportsPage`. Follow-up impact for the corrected Admin Customers implementation: `CustomerWorkspace` is LOW/exact with 3 direct callers (Admin Cards, Admin Customers, Cashier Customers); `SupervisorCustomerWorkflows` is LOW/exact with 1 direct caller (Supervisor Customers); `CustomerDirectory` is LOW/exact with 2 affected symbols (direct caller `SupervisorCustomerWorkflows` and its route caller). No affected processes or HIGH/CRITICAL risk. The Admin route will reuse the Supervisor customer directory and profile presentation with Admin-specific registration/profile/card destinations and retain profile editing, status, and card-management actions and authorization. Profile impact: `ManageCustomers` is LOW/exact with 4 impacted symbols (2 direct callers: Supervisor and Cashier profile wrappers; 2 route callers), and `CustomerDetailsDialog` is LOW/exact with 3 impacted symbols (ManageCustomers plus both profile wrappers). `SupervisorCustomerProfile` remains LOW/exact with its existing route caller. The adjacent lint-only event handlers `loadOlderEntries` and `submitProfile` are also LOW/exact with 0 impacted callers/processes. For the follow-up Admin Approvals presentation, `AdminApprovalsPage` is LOW/exact with 0 impacted callers/processes; `ApprovalsPanel` is LOW/exact with 2 direct callers (Admin and Supervisor), and `SupervisorApprovalCenter` is LOW/exact with 1 direct caller and 2 transitive route callers. No affected processes or HIGH/CRITICAL risk. The approval work must decouple presentation from workflow variant so Admin request scope and decision behavior remain unchanged. For the Admin Cards follow-up, `AdminCardsPage` is LOW/exact with 0 impacted callers/processes; `SupervisorIssuedCardDirectory` is LOW/exact with 2 impacted symbols (1 direct caller, `SupervisorCardWorkflows`, plus its route caller); `SupervisorCardWorkflows` was LOW/exact with 1 direct caller (`SupervisorCardsPage`) before adding Admin as a second audience; `SupervisorCustomerWorkflows` is LOW/exact with 1 direct caller; `AdminCustomersPage` is LOW/exact with 0 impacted callers/processes; and `SupervisorCardManagement` is LOW/exact with 2 impacted symbols (1 direct caller in the shared profile dialog). No affected processes or HIGH/CRITICAL risk. The initial Admin-only card-surface adaptation was superseded and its `CustomerWorkspace`/test edits restored to their pre-task clean state. The revised design reuses the issued-card directory and assignment dialog under an Admin audience and routes card links to the Admin customer's Virtual Card profile tab; Admin API scope is session-derived. The `SupervisorCardAssignment` symbol query was ambiguous between the source function and its test, with both candidates LOW risk and the source candidate reporting 2 affected symbols / 1 direct caller.

```text
npm run proposal:impact -- --file 'apps/web/app/(shell)/admin/page.tsx' AdminPage
npm run proposal:impact -- --file 'apps/web/app/(shell)/admin/transactions/page.tsx' AdminTransactionsPage
npm run proposal:impact -- --file 'apps/web/app/(shell)/admin/approvals/page.tsx' AdminApprovalsPage
npm run proposal:impact -- --file 'apps/web/app/(shell)/admin/fraud/page.tsx' AdminFraudPage
npm run proposal:impact -- --file 'apps/web/app/(shell)/admin/customers/page.tsx' AdminCustomersPage
npm run proposal:impact -- --file 'apps/web/app/(shell)/admin/cards/page.tsx' AdminCardsPage
npm run proposal:impact -- --file 'apps/web/app/(shell)/admin/reports/page.tsx' AdminReportsPage
node .gitnexus/run.cjs impact --repo shopcity_LP --depth 2 CustomerWorkspace
node .gitnexus/run.cjs impact --repo shopcity_LP --depth 2 SupervisorCustomerWorkflows
node .gitnexus/run.cjs impact --repo shopcity_LP --depth 2 CustomerDirectory
node .gitnexus/run.cjs impact --repo shopcity_LP --depth 2 ManageCustomers
node .gitnexus/run.cjs impact --repo shopcity_LP --depth 2 CustomerDetailsDialog
node .gitnexus/run.cjs impact --repo shopcity_LP --depth 2 SupervisorCustomerProfile
node .gitnexus/run.cjs impact --repo shopcity_LP --depth 2 loadOlderEntries
node .gitnexus/run.cjs impact --repo shopcity_LP --depth 2 submitProfile
node .gitnexus/run.cjs impact --repo shopcity_LP --depth 2 AdminApprovalsPage
node .gitnexus/run.cjs impact --repo shopcity_LP --depth 2 ApprovalsPanel
node .gitnexus/run.cjs impact --repo shopcity_LP --depth 2 SupervisorApprovalCenter
node .gitnexus/run.cjs impact --repo shopcity_LP --depth 2 AdminCardsPage
node .gitnexus/run.cjs impact --repo shopcity_LP --depth 2 CustomerWorkspace
node .gitnexus/run.cjs impact --repo shopcity_LP --depth 2 SupervisorCardWorkflows
node .gitnexus/run.cjs impact --repo shopcity_LP --depth 2 SupervisorIssuedCardDirectory
node .gitnexus/run.cjs impact --repo shopcity_LP --depth 2 SupervisorCardAssignment
node .gitnexus/run.cjs impact --repo shopcity_LP --depth 2 SupervisorCardManagement
node .gitnexus/run.cjs impact --repo shopcity_LP --depth 2 SupervisorCustomerWorkflows
node .gitnexus/run.cjs impact --repo shopcity_LP --depth 2 AdminCustomersPage
```

### 2026-11-11 — Admin Controls sidebar consolidation

GitNexus reports `shellNavigationByRole` LOW/exact with 0 impacted symbols and 0 affected processes. `getShellNavigationSections` was not indexed; the local index refresh is still blocked by an inconsistent FTS index, so graph coverage is incomplete. Source review and focused tests cover the Admin sidebar configuration and the existing Operations → Controls destinations. The change removes only the Users, Devices, Branches, Audit, and Adjustments sidebar links; their routes and Controls links remain.

```text
node .gitnexus/run.cjs impact --repo shopcity_LP --depth 2 shellNavigationByRole
node .gitnexus/run.cjs impact --repo shopcity_LP --depth 2 getShellNavigationSections
```

### 2026-11-11 — Cashier Find Customer pagination

GitNexus upstream impact is HIGH/exact for both `FindCustomerView` and `useCashierLookupController`: 5 impacted symbols each (1 direct, 4 at depth 2), three affected Cashier route processes (Lookup, Earn, and Redeem), and the Workflows module. No HIGH finding is being hidden; the lookup hook is shared with financial workflow routes. The planned change keeps cursor navigation confined to Find Customer presentation and preserves the existing exact-card verification boundary. The index was refreshed to current commit `799e4f6`.

```text
npm run proposal:impact -- --file apps/web/components/workflows/cashier-transaction-route.tsx FindCustomerView
npm run proposal:impact -- --file apps/web/components/workflows/use-cashier-lookup-controller.ts useCashierLookupController
```

### 2026-11-11 — Automatic sidebar collapse at tablet widths

GitNexus upstream impact was LOW/exact. `AppShellContent` has 3 impacted symbols (1 direct, 2 at depth 2), affecting the `ShellLayout` process (6 affected process count) and Components module. `toggleSidebar` has 0 upstream dependants. `AppSidebar` has 4 impacted symbols (1 direct, 1 at depth 2, 2 at depth 3), affecting `ShellLayout` and `AppShellContent` processes and the Components module. No HIGH/CRITICAL result. The index was refreshed successfully to current commit `db56e95`. Planned change: at the established 621–920px tablet range, set the real collapse state to the same 76px icon rail as the manual control, restore the explicit user preference when leaving that range, and leave the mobile drawer unchanged.

```text
npm run proposal:impact -- --file apps/web/components/app-shell.tsx AppShellContent
npm run proposal:impact -- --file apps/web/components/app-shell.tsx toggleSidebar
npm run proposal:impact -- --file apps/web/components/app-sidebar.tsx AppSidebar
```

### 2026-11-11 — Supabase password recovery

Before refining the existing `simplify-staff-authentication-and-authorization` OpenSpec task, `npm run proposal:impact` reported `AuthController` LOW/exact (6 impacted symbols; 4 direct; Auth module affected), `AuthService` MEDIUM/exact (11 impacted symbols; 9 direct and 2 at depth 2), and `LoginForm` LOW/exact (1 direct dependant). No HIGH/CRITICAL result was returned. The index is stale at `78339bf` versus current HEAD `db56e95`; a refresh attempt failed because the local GitNexus `file_fts` index is inconsistent (missing document during delete), so these graph counts are lower-bound/context-limited. Source review confirms AuthController delegates login to AuthService, LoginForm owns the existing help action, SupabaseService has server-side public and service-role clients, and the current API's configured Supabase URL is local. The operator confirms SMTP is configured on both local and hosted Supabase projects. The repository's `[auth.email.smtp]` stanza remains commented, so keep the existing SMTP settings out of this code change and inspect the hosted config diff carefully before pushing redirect allowlist changes. Do not send test/recovery email during implementation verification. Expanded impact review adds `proxyRequest` MEDIUM/exact (7 direct HTTP-method callers), `requiresShopcityBffIdentity` LOW/exact (9 impacted, 2 direct and 7 at depth 2), `SupabaseService` MEDIUM/exact (21 impacted, 9 direct), `assertPublicLoginOrigin` LOW/exact (3 direct dependants, 1 process/module), and `RequestThrottleService` LOW/exact (14 impacted, 3 direct), and `AppModule` LOW/exact (10 impacted, 1 direct). No HIGH/CRITICAL result was returned. Planned bounded scope: use Supabase Auth recovery email and one-time recovery verification/password update, keep tokens transient and secrets server-side, preserve ShopCity-owned sessions/RBAC and revoke active ShopCity sessions after a successful password change, generic responses and throttling, and avoid trusting any recovery token as a ShopCity session. BFF-required paths expand only to the two new password-recovery POST routes; all seven proxy HTTP methods must retain current behavior.

```text
npm run proposal:impact -- --file src/modules/auth/auth.controller.ts AuthController
npm run proposal:impact -- --file src/modules/auth/auth.service.ts AuthService
npm run proposal:impact -- --file apps/web/components/auth/login-form.tsx LoginForm
npm run proposal:impact -- --file apps/web/app/api/v1/[...path]/route.ts proxyRequest
npm run proposal:impact -- --file apps/web/lib/api-proxy-security.ts requiresShopcityBffIdentity
npm run proposal:impact -- --file src/supabase/supabase.service.ts SupabaseService
npm run proposal:impact -- --file src/modules/auth/auth.service.ts assertPublicLoginOrigin
npm run proposal:impact -- --file src/common/throttle/request-throttle.service.ts RequestThrottleService
npm run proposal:impact -- --file src/app.module.ts AppModule
node .gitnexus/run.cjs analyze  # failed: inconsistent file_fts index
```

### 2026-11-11 — Immediate Supervisor overview refresh

GitNexus upstream impact is LOW/exact for all planned symbols. `SupervisorPage` has 0 impacted symbols/callers; `ReportsController` has 4 impacted symbols (2 direct, 1 at depth 2, 1 at depth 3); its `refreshSupervisorDashboard` method has 1 direct dependant. `ReportExportService.refreshSupervisorDashboard` has 3 impacted symbols (2 direct) and the Reports module; `enqueueRefresh` has 6 impacted symbols (2 direct) and the Reports module. `ReportMaterializerService.materializeBranch` has 2 direct dependants. No indexed execution processes were affected, and no HIGH/CRITICAL risk was reported. Plan: connect the button to the existing Supervisor-only, branch-scoped refresh request, synchronously materialize only the authenticated branch after committing its audit/idempotency/outbox intent, then reload the snapshot/approvals. Preserve the cron-secret boundary and existing five-minute cron/daily fallback.

```text
npm run proposal:impact -- --file 'apps/web/app/(shell)/supervisor/page.tsx' SupervisorPage
npm run proposal:impact -- --file src/modules/reports/reports.controller.ts ReportsController
npm run proposal:impact -- --file src/modules/reports/reports.controller.ts refreshSupervisorDashboard
npm run proposal:impact -- --file src/modules/reports/report-export.service.ts refreshSupervisorDashboard
npm run proposal:impact -- --file src/modules/reports/report-export.service.ts enqueueRefresh
npm run proposal:impact -- --file src/modules/reports/report-materializer.service.ts materializeBranch
```

### 2026-11-09 — Vercel Cron for report materialization

`ReportsModule` upstream impact is **LOW/exact** with 11 impacted symbols, 1 direct dependant, and no indexed processes/modules. `runReportMaterializationSweep` impact is **LOW/exact** with 6 impacted symbols, 2 direct dependants, and the Jobs module affected. No HIGH/CRITICAL risk was reported. Vercel CLI confirms neither ShopCity production project currently has Cron jobs configured; the API project deploys only `api/index.ts`. Change adds a secret-protected API cron endpoint, a daily Vercel Cron fallback, and an external cron-job.org schedule every five minutes that invokes the existing report sweep. The first external execution returned HTTP 200 and advanced production report state. It does not start BullMQ/outbox/other persistent worker loops in the Vercel function.

```text
npm run proposal:impact -- --file src/modules/reports/reports.module.ts ReportsModule
npm run proposal:impact -- --file src/jobs/report-materialization.worker.ts runReportMaterializationSweep
```

### 2026-11-02 — Operations date presets, controls, and summary columns

Fresh `ReportsWorkspace` upstream impact returned LOW/exact with 6 impacted symbols, 2 direct dependants, and no indexed processes/modules. `AdminOperationsTabs` remains unindexed (UNKNOWN), and prior Operations-route analysis recorded HIGH, so graph coverage is incomplete. The extension remains behind the existing Operations-only `table-dialog` opt-in: add date presets using the selected branch timezone, Supervisor pill controls, and populated report-field columns with pagination/alignment. The Load report gradient and other callers' date/filter behavior remain unchanged; no API/data/role changes.

```text
npm run proposal:impact -- --file apps/web/components/workflows/reports-workspace.tsx ReportsWorkspace
```

### 2026-11-02 — Operations report button and filter-copy refinement

A fresh `ReportsWorkspace` upstream query returned LOW/exact with 6 impacted symbols and 2 direct dependants; no indexed processes/modules were affected. `AdminOperationsTabs` remains unindexed (UNKNOWN), and previous analysis recorded HIGH when the Operations route was included, so coverage remains incomplete. Changes remain opt-in: Operations will inherit the existing Supervisor Reports button treatment, keep its standard dropdown control override, and present truthful filter text as subtext in the combined summary surface. No report data, API, or role behavior changes.

```text
npm run proposal:impact -- --file apps/web/components/workflows/reports-workspace.tsx ReportsWorkspace
npm run proposal:impact -- --file apps/web/components/workflows/admin-operations-tabs.tsx AdminOperationsTabs
```

### 2026-11-02 — Operations report summary table/dialog and controls (scope update)

A fresh `ReportsWorkspace` upstream query returned LOW/exact with 6 impacted symbols, 2 direct dependants, and no indexed processes/modules. `AdminOperationsTabs` remains unindexed (UNKNOWN); a previous badge-removal analysis recorded HIGH with the Operations route included, so index coverage remains incomplete. The new result-table/dialog presentation and sidebar/control styling are enabled only through an explicit Operations prop and wrapper class; shared card-based callers and dedicated Admin/Supervisor Reports routes retain their current presentation. No API, data, or role behavior changes are planned.

```text
npm run proposal:impact -- --file apps/web/components/workflows/reports-workspace.tsx ReportsWorkspace
npm run proposal:impact -- --file apps/web/components/workflows/admin-operations-tabs.tsx AdminOperationsTabs
```

### 2026-11-02 — Tenant branch selector for Operations Reports (scope update)

A fresh `ReportsWorkspace` upstream query returned LOW/exact with 6 impacted symbols and 2 direct dependants; deeper indexed results include the dedicated Admin/Supervisor Reports callers. `AdminOperationsTabs` remains unindexed (UNKNOWN). As recorded below, the lower count does not include the Operations caller, so coverage is incomplete. The Operations-only opt-in uses the existing Admin-only `GET /api/v1/branches` endpoint, which scopes results by the authenticated tenant and returns each Branch's persisted timezone. No endpoint, contract, role, database, or migration changes are planned; date filters and default behavior on other Reports callers remain unchanged.

```text
npm run proposal:impact -- --file apps/web/components/workflows/reports-workspace.tsx ReportsWorkspace
npm run proposal:impact -- --file apps/web/components/workflows/admin-operations-tabs.tsx AdminOperationsTabs
```

### 2026-11-02 — Operations Reports typography alignment (scope update)

A fresh `ReportsWorkspace` upstream query returned LOW/exact with 6 impacted symbols, 2 direct dependants, and no indexed processes/modules. The direct indexed dependants are `reports-workspace.spec.tsx` and `OperationalReportsDashboard`; deeper results include the dedicated Admin and Supervisor reports callers. `AdminOperationsTabs` is still not indexed, so its target impact is UNKNOWN. The prior badge-removal finding also recorded a HIGH result with the Operations route included; treat the current lower count as incomplete rather than a reduced real blast radius. The change keeps the existing ReportsWorkspace layout and data/action behavior, adds the established report style wrapper only in Operations, and scopes typography rules to the current report, summary-item, and selected-item cards. Dedicated Admin/Supervisor callers remain unmodified.

```text
node scripts/gitnexus.cjs impact --repo shopcity_LP --file apps/web/components/workflows/reports-workspace.tsx --direction upstream --include-tests ReportsWorkspace
npm run proposal:impact -- --file apps/web/components/workflows/admin-operations-tabs.tsx AdminOperationsTabs
```

### 2026-11-02 — Remove badges from Operations Reports tab (scope update)

`npm run proposal:impact -- --file apps/web/components/workflows/reports-workspace.tsx ReportsWorkspace` returned **HIGH/exact**: 7 impacted symbols, 3 direct dependants, 3 affected route processes (`SupervisorReportsPage`, `AdminReportsPage`, and `AdminOperationsPage`), and 1 module. The Operations caller will opt out via a new prop whose default remains enabled, so the dedicated Admin and Supervisor routes keep their current badges. The `AdminOperationsTabs` target was not present in the index. `node .gitnexus/run.cjs analyze` was attempted, but refresh failed because the local `file_fts` index is inconsistent (`document for node offset 2029 is missing during delete`). Source search confirms `AdminOperationsTabs` is only rendered by `AdminOperationsPage`; treat its GitNexus risk as unknown.

```text
npm run proposal:impact -- --file apps/web/components/workflows/reports-workspace.tsx ReportsWorkspace
npm run proposal:impact -- --file apps/web/components/workflows/admin-operations-tabs.tsx AdminOperationsTabs
node .gitnexus/run.cjs analyze
```

### 2026-11-01 — Pilot Operations health-history chart (pre-proposal impact)

Before proposing `pilot-operations-health-trends`, GitNexus returned LOW/exact for all existing changed symbols; no HIGH/CRITICAL risk was reported. `ReportsService.getPilotOperationsSummary` has 3 impacted symbols (2 direct dependants and 1 at depth 2), 0 affected processes, and 1 module. `ReportsController` has 4 impacted symbols (2 direct and 2 at deeper levels), with 0 affected processes/modules. Worker `bootstrap` has 2 direct dependants and 0 affected processes/modules. `PilotHealthPanel` has 2 direct callers (`AdminOperationsPage` and `CriticalFlowsPage`); one Admin Operations flow is affected (9 flow hits) in 1 module. The plan adds a separate history API and new worker/model; the current summary contract and non-Operations callers remain unchanged.

```text
npm run proposal:impact -- --file src/modules/reports/reports.service.ts getPilotOperationsSummary
npm run proposal:impact -- --file src/modules/reports/reports.controller.ts ReportsController
npm run proposal:impact -- --file src/worker.ts bootstrap
npm run proposal:impact -- --file apps/web/components/workflows/pilot-health-panel.tsx PilotHealthPanel
```

### 2026-11-01 — Admin Operations Overview card surfaces (scope update)

`npm run proposal:impact -- --file apps/web/components/workflows/pilot-health-panel.tsx PilotHealthPanel` returned LOW/exact with 2 direct dependants (`AdminOperationsPage` and `CriticalFlowsPage`), 1 affected process (AdminOperationsPage, 9 flow hits), and 1 affected module. No HIGH/CRITICAL risk was reported. Add an opt-in Admin Overview card-surface variant to `PilotHealthPanel`; only the Operations Overview opts in. `CriticalFlowsPage` keeps the default style. The visual copy matches the existing Admin Overview `.panel`/`.metric` surfaces; no behavior, data, routes, or shared navigation change.

```text
npm run proposal:impact -- --file apps/web/components/workflows/pilot-health-panel.tsx PilotHealthPanel
```

### 2026-11-01 — Operations Overview status pills (scope update)

`npm run proposal:impact -- --file apps/web/components/workflows/pilot-health-panel.tsx PilotHealthPanel` returned LOW/exact with 2 direct dependants (`AdminOperationsPage` and `CriticalFlowsPage`), 1 affected process (AdminOperationsPage, 9 flow hits), and 1 affected module. No HIGH/CRITICAL risk was reported. Hide only the header and per-signal `StatusBadge` pills when the Operations Overview card variant is selected; preserve the default presentation and pills at `CriticalFlowsPage`. No API, data, route, or shell changes.

```text
npm run proposal:impact -- --file apps/web/components/workflows/pilot-health-panel.tsx PilotHealthPanel
```

### 2026-11-01 — Operations health-card subtext typography (scope update)

`npm run proposal:impact -- --file apps/web/components/workflows/pilot-health-panel.tsx PilotHealthPanel` returned LOW/exact with 2 direct dependants (`AdminOperationsPage` and `CriticalFlowsPage`), 1 affected process (AdminOperationsPage, 9 flow hits), and 1 affected module. No HIGH/CRITICAL risk was reported. Set a readable 12px/1.45 secondary-text style for Operations Overview signal details and its panel subtitle only; the opt-in variant keeps other callers unchanged. No API or data changes.

```text
npm run proposal:impact -- --file apps/web/components/workflows/pilot-health-panel.tsx PilotHealthPanel
```

### 2026-11-01 — Operations snapshot attention and metadata (scope update)

`npm run proposal:impact -- --file apps/web/components/workflows/pilot-health-panel.tsx PilotHealthPanel` returned LOW/exact with 2 direct dependants (`AdminOperationsPage` and `CriticalFlowsPage`), 1 affected process (AdminOperationsPage, 9 flow hits), and 1 affected module. No HIGH/CRITICAL risk was reported. Add attention summary, `generatedAt`, and release metadata only to the Admin Overview variant, using the existing point-in-time endpoint response. No new requests or backend/API contract changes. Trend visualization is deferred: the endpoint has no historical observations.

```text
npm run proposal:impact -- --file apps/web/components/workflows/pilot-health-panel.tsx PilotHealthPanel
```

### 2026-10-31 — Admin Operations tabs (pre-edit impact)

Before creating `admin-operations-tab-workspace`, `npm run proposal:impact -- --file 'apps/web/app/(shell)/admin/operations/page.tsx' AdminOperationsPage` returned LOW/exact with 0 upstream dependants, processes, or modules. `routeLinks` and `workspaceNotes` in the same page are also LOW/exact with 0 upstream dependants. No HIGH/CRITICAL risk was reported. Planned scope is only the `/admin/operations` body: remove specified static labels/copy; add Overview, Reports, and Controls tabs; keep existing pilot-health data in Overview, use the existing Admin operational reports dashboard in Reports, and link Controls to `/admin/users`, `/admin/devices`, `/admin/branches`, `/admin/audit`, and `/admin/adjustments`. No shell/navigation, route, API, authorization, backend, or financial changes are planned.

```text
npm run proposal:impact -- --file 'apps/web/app/(shell)/admin/operations/page.tsx' AdminOperationsPage
node .gitnexus/run.cjs impact --repo shopcity_LP --file 'apps/web/app/(shell)/admin/operations/page.tsx' routeLinks --direction upstream
node .gitnexus/run.cjs impact --repo shopcity_LP --file 'apps/web/app/(shell)/admin/operations/page.tsx' workspaceNotes --direction upstream
```

### 2026-10-29 — Admin Overview data/freshness and sidebar transparent corners (scope update)

Before extending the active Admin Overview OpenSpec, upstream impact was rerun on current indexed symbols. `AdminPage` is LOW/exact with 0 impacted symbols/direct dependants/processes. `AppSidebar` is LOW/exact with 3 impacted symbols (direct caller `AppShellContent`, then `AppShell`), 2 affected shell processes (`ShellLayout` and `AppShellContent` flows), and 1 affected module. `AppShellContent` is LOW/exact with 2 impacted symbols (direct caller `AppShell`, then `ShellLayout`) and 1 affected shell process. After an index-only refresh (18,165 nodes, 28,727 edges; 5 changed and 10 added files), `AdminOverview` is LOW/exact with 0 upstream dependants; `ReportLineChart` and `RegistrationChart` are LOW/exact, each with one direct dependant (`AdminOverview`) in the AdminPage flow (5 associated flow hits). No HIGH/CRITICAL risk was returned. No shell component will be modified; the corner correction is constrained to CSS background painting.

Planned extension: add tenant materialization-state data, runtime validation, typed endpoint failures, in-flight request sharing within the mounted hook (no completed-response cache), bounded status-aware retry behavior, source-time/incomplete-state messaging, true date-window chart gaps, accessible keyboard chart tooltips, and focused tests. Read endpoints remain existing report/materialization, approvals, and audit endpoints. The report materialization API exposes `status`, `materializedAt`, and `updatedAt` but no report-specific stale boolean/threshold. Audit OpenAPI/generated client still marks backend-optional `actorId` required; keep existing empty-filter workaround. Active virtual cards and server-supplied period totals remain API gaps. No HIGH/CRITICAL result; no backend/schema/contracts/role/routes/financial calculations will be changed.

```text
node .gitnexus/run.cjs impact --repo shopcity_LP --file apps/web/components/app-sidebar.tsx AppSidebar --direction upstream
node .gitnexus/run.cjs impact --repo shopcity_LP --file apps/web/components/app-shell.tsx AppShellContent --direction upstream
node .gitnexus/run.cjs impact --repo shopcity_LP --file 'apps/web/app/(shell)/admin/page.tsx' AdminPage --direction upstream
```

### 2026-10-29 — Admin Overview Figma redesign (pre-edit impact)

Before drafting `admin-overview-figma-redesign`, upstream impact for `AdminPage` was LOW/exact with 0 impacted symbols, direct dependants, or affected processes. GitNexus context shows the route calls `ScannerContextScope`, `WorkflowSection`, and `AdminOperationsPanel`, and participates in existing Admin page flows; implementation will remove the current overview-only content while retaining the same route and shell. No HIGH/CRITICAL symbol-level impact was reported. The index was up-to-date at commit `139f0e9`.

```text
node .gitnexus/run.cjs impact --repo shopcity_LP --file 'apps/web/app/(shell)/admin/page.tsx' AdminPage --direction upstream
node .gitnexus/run.cjs context AdminPage --repo shopcity_LP --file 'apps/web/app/(shell)/admin/page.tsx'
```

Planned scope: replace only `/admin` page content, using existing report/approval/audit read endpoints. No backend, API contract, schema, auth, shell, route, or financial calculation changes. Audit and Figma review also identified an unavailable tenant-wide active-card count and a generated audit-client actorId-required mismatch; see `docs/development/admin-overview-figma-implementation.md`.

### 2026-10-28 — Termii transactional SMS provider (pre-draft impact)

`npm run proposal:impact` was attempted for `createSmsProvider` and `envValidationSchema`, but its npm-installed GitNexus path failed because the local LadybugDB native binary (`lbugjs.node`) is missing. The repo-local `node .gitnexus/run.cjs impact` fallback returned the following results. The index is stale at `df42d4d` versus current HEAD `139f0e9`; treat graph coverage as limited. No HIGH/CRITICAL result was reported.

| Symbol                                                | Risk                | Impacted symbols | Direct dependants | Affected processes                                                                       |
| ----------------------------------------------------- | ------------------- | ---------------: | ----------------: | ---------------------------------------------------------------------------------------- |
| `SmsProvider`                                         | MEDIUM, lower-bound |               19 |                12 | 0; seven implementations and interface-bound callers are not fully traced                |
| `createSmsProvider`                                   | LOW, exact          |                3 |                 2 | 0; `bootstrapWorker` and `bootstrap`, plus one depth-2 worker file                       |
| `envValidationSchema`                                 | LOW, exact          |                0 |                 0 | 0                                                                                        |
| `OutboxWorkerRuntime.markSmsSubmissionOutcomeUnknown` | LOW, exact          |                4 |                 1 | 0; direct caller `handleJob`, depth-2 `start`, and depth-3 recovery/bootstrap dependants |
| Provider/config/outbox test files                     | LOW, exact          |                0 |                 0 | 0                                                                                        |

The planned change adds a Termii adapter without changing the `SmsProvider` interface. An implementation-time status-propagation review found that the worker also needs an optional `SmsSendResult.outcomeUnknown` marker to distinguish ambiguous submissions from ordinary terminal rejections. Upstream impact for `SmsSendResult` was MEDIUM (7 impacted symbols: 5 direct dependants and 2 at depth 2; no affected processes); `OutboxWorkerRuntime.handleJob` was LOW (4 impacted symbols: 1 direct caller and 3 at deeper levels; no affected processes). The index remains stale, so these are lower-bound/context-limited findings; no HIGH/CRITICAL result was reported. Existing outbox templates are transactional notifications, so use only Termii's DND route; do not expose the generic promotional, WhatsApp, voice, or bulk routes in this change. Map provider acceptance only to `SENT`, retain the provider message ID if present, do not add unverified DLR support, and avoid automatic replay for ambiguous outcomes. Termii documents no request idempotency field, so use the worker's existing local submission reservation and its `provider-outcome-unknown` path. Production requires a registered sender ID and account-level DND activation; no live send or credential is authorized by this change.

```text
npm run proposal:impact -- --file src/jobs/sms.provider.factory.ts createSmsProvider
npm run proposal:impact -- --file src/config/env.validation.ts envValidationSchema
node .gitnexus/run.cjs impact --repo shopcity_LP --file src/jobs/sms.provider.ts SmsProvider
node .gitnexus/run.cjs impact --repo shopcity_LP --file src/jobs/outbox-worker.runtime.ts markSmsSubmissionOutcomeUnknown
```

### 2026-10-28 — Background worker config without API-only KEK (pre-draft impact)

GitNexus CLI impact analysis was run against the stale `df42d4d` index (current HEAD `139f0e9`), so coverage is limited. No HIGH/CRITICAL results were reported.

| Symbol                         | Risk       | Impacted symbols | Direct dependants |                                                          Affected processes |
| ------------------------------ | ---------- | ---------------: | ----------------: | --------------------------------------------------------------------------: |
| `envValidationSchema`          | LOW, exact |                0 |                 0 |                                 0; no dependants visible in the stale index |
| `loadWorkerConfig`             | LOW, exact |                5 |                 4 | 0; direct callers `bootstrapWorker`, `bootstrap`, and two integration specs |
| `createSmsProvider`            | LOW, exact |                3 |                 2 |                         0; direct callers `bootstrapWorker` and `bootstrap` |
| `loadCreditExpiryWorkerConfig` | LOW, exact |                2 |                 1 |                                                0; direct caller `bootstrap` |

The planned change adds a worker-scoped environment schema that does not require `DEVICE_ATTESTATION_KEK`, while preserving all existing SMS/provider validation and the API's full `envValidationSchema` requirement. This does not remove the KEK from auth, change device-attestation behavior, or alter the Termii provider contract.

```text
node .gitnexus/run.cjs impact --repo shopcity_LP --file src/jobs/outbox-worker.runtime.ts loadWorkerConfig --direction upstream
node .gitnexus/run.cjs impact --repo shopcity_LP --file src/jobs/sms.provider.factory.ts createSmsProvider --direction upstream
node .gitnexus/run.cjs impact --repo shopcity_LP --file src/jobs/credit-expiry.worker.ts loadCreditExpiryWorkerConfig --direction upstream
```

### 2026-10-22 — In-store marketing-consent withdrawal proposal (pre-draft impact)

Ran proposal-time upstream impact after rebuilding the stale/corrupted GitNexus index to current HEAD `25218da`. The first rebuild attempt hit a corrupted FTS index; the generated `.gitnexus` index was safely recreated. GitNexus regenerated `AGENTS.md` and `CLAUDE.md`; their original dirty worktree contents were backed up and restored byte-for-byte. `CustomerConsent` is not indexed as a symbol, so its schema blast radius remains unknown and is covered by direct schema/migration review.

| Symbol                          | Risk          | Impacted symbols | Direct dependants | Affected processes                                                                        |
| ------------------------------- | ------------- | ---------------: | ----------------: | ----------------------------------------------------------------------------------------- |
| `CustomersService`              | MEDIUM, exact |                8 |                 5 | 0 indexed; customer controller/module and service/integration tests are direct dependants |
| `CustomersController`           | LOW, exact    |                4 |                 2 | 0                                                                                         |
| `CashierCustomerProfileActions` | LOW, exact    |                1 |                 1 | `CashierCustomersPage`                                                                    |
| `CustomerDetailsDialog`         | LOW, exact    |                7 |                 1 | `CashierCustomersPage`, `SupervisorCustomerProfilePage`                                   |

No HIGH/CRITICAL findings. Planned scope: record an authenticated, tenant/customer/branch-scoped in-store request to withdraw optional direct-marketing consent as an append-only event; make the current effective marketing preference opted-out without mutating the registration snapshot; leave account deletion, purchase/wallet records, and transactional messages unchanged. No marketing delivery pipeline was found in the indexed repository search, so the spec must identify that future/external campaign senders must consult the effective preference before sending.

```text
npm run proposal:impact -- --file src/modules/customers/customers.service.ts CustomersService
npm run proposal:impact -- --file src/modules/customers/customers.controller.ts CustomersController
npm run proposal:impact -- --file apps/web/components/workflows/cashier-customer-profile-actions.tsx CashierCustomerProfileActions
npm run proposal:impact -- --file apps/web/components/workflows/customer-details-dialog.tsx CustomerDetailsDialog
```

### 2026-10-22 — Responsive topbar action alignment (scope update)

Before updating the active frontend-shell OpenSpec, upstream impact for `AppTopbar` was LOW/exact with 3 impacted symbols: 1 direct caller (`AppShellContent`), then `AppShell` and `ShellLayout`; no affected processes/modules or HIGH/CRITICAL results. The index is stale at `f99f79e` versus current HEAD `340c0ab`, so graph coverage may be incomplete. Planned change is presentation-only: prevent the notification/avatar action group from wrapping independently at tablet widths, preserve the existing mobile notification visibility rule, and verify responsive geometry without shell/auth behavior changes.

```text
npm run proposal:impact -- --file apps/web/components/app-topbar.tsx AppTopbar
node .gitnexus/run.cjs context AppTopbar --repo shopcity_LP --file apps/web/components/app-topbar.tsx --content
node .gitnexus/run.cjs impact AppTopbar --repo shopcity_LP --file apps/web/components/app-topbar.tsx --direction upstream
```

### 2026-10-21 — Supervisor profile lifetime counts (scope update)

Before updating the active profile OpenSpec, upstream impact for `CustomersService.getCustomerProfileProjection` was LOW/exact with 1 impacted symbol (the direct `CustomersController.getCustomerProfileProjection` caller); the controller method had 0 upstream dependants. `CustomerDetailsDialog` was LOW/exact with 5 impacted symbols: 1 direct caller (`ManageCustomers`), 2 depth-2 profile components, and 2 depth-3 route pages. No affected processes/modules or HIGH/CRITICAL results were reported. The index is stale at `f99f79e` versus current HEAD `340c0ab`, so graph coverage may be incomplete. Planned change is additive, read-only, tenant/customer-scoped counts of persisted Receipt and Redemption rows, independently of bounded profile lists; no schema or financial behavior changes.

```text
npm run proposal:impact -- --file src/modules/customers/customers.service.ts getCustomerProfileProjection
node .gitnexus/run.cjs impact --repo shopcity_LP --file src/modules/customers/customers.service.ts --kind Method getCustomerProfileProjection --direction upstream
node .gitnexus/run.cjs impact --repo shopcity_LP --file src/modules/customers/customers.controller.ts --kind Method getCustomerProfileProjection --direction upstream
node .gitnexus/run.cjs impact --repo shopcity_LP --file apps/web/components/workflows/customer-details-dialog.tsx CustomerDetailsDialog --direction upstream
```

### 2026-10-21 — Supervisor profile Redemptions table (scope update)

Before updating `supervisor-customer-table-profile-workflow`, upstream GitNexus results were LOW/exact for `CustomerDetailsDialog` (5 impacted, 1 direct caller) and `ProfileTransactions` (4 impacted, 1 direct caller). `ProfileRows` was LOW/exact with 4 impacted symbols and 1 direct caller (`CustomerDetailsDialog`). No affected processes/modules or HIGH/CRITICAL findings were reported. The index is stale at `f99f79e` versus current HEAD `340c0ab`, so graph coverage may be incomplete. The requested table will use only existing profile-projection redemption records; no API, data, or financial behavior changes are planned.

```text
npm run proposal:impact -- --file apps/web/components/workflows/customer-details-dialog.tsx ProfileRows
node .gitnexus/run.cjs impact 'CustomerDetailsDialog' --repo shopcity_LP
node .gitnexus/run.cjs impact 'ProfileTransactions' --repo shopcity_LP
```

### 2026-10-21 — Reuse Capture Purchase card artwork in Redeem (scope update)

Before updating the active cashier-layout spec, upstream impact for `RedeemTransactionForm` was LOW/exact with 4 impacted symbols (1 direct caller, `CashierWorkflowRoute`, plus 3 depth-2 route callers), and no affected processes/modules. `SupervisorVirtualCardPreview` was LOW/exact with 9 impacted symbols and 2 direct callers; its implementation will remain unchanged while Redeem becomes an additional consumer. The index is stale at `f99f79e` versus current HEAD `340c0ab`, so graph coverage may be incomplete. No HIGH/CRITICAL risk was reported. The change is presentation-only: use the existing branded virtual-card preview in Redeem with the same verified customer/card identity and status outside the artwork; transaction, approval, and financial behavior remain unchanged.

```text
npm run proposal:impact -- --file apps/web/components/workflows/redeem-transaction-form.tsx RedeemTransactionForm
node .gitnexus/run.cjs impact 'SupervisorVirtualCardPreview' --repo shopcity_LP
```

### 2026-10-21 — Cashier recent-redemptions table (pre-draft impact)

Proposal-time impact ran with `npm run proposal:impact -- --file apps/web/components/workflows/cashier-transaction-route.tsx CashierWorkflowRoute`. GitNexus reports LOW risk with 3 impacted symbols, all 3 direct dependants, and no affected processes/modules; no HIGH/CRITICAL result. The result comes from an index at `f99f79e` while HEAD is `daf7b21`. Refresh was attempted, but analysis failed because the local `file_fts` index is inconsistent (`document for node offset 1933 is missing during delete`). Preserve the stale index and treat this result as limited until it can be repaired. Planned scope is a Redeem-only presentation component using the existing cashier-today report; no backend, schema, or financial-write changes.

```text
npm run proposal:impact -- --file apps/web/components/workflows/cashier-transaction-route.tsx CashierWorkflowRoute
node .gitnexus/run.cjs impact --repo shopcity_LP --file apps/web/components/workflows/cashier-transaction-route.tsx CashierWorkflowRoute --summary-only
```

### 2026-10-21 — Supervisor sidebar-aligned action colors (pre-draft impact)

Before drafting `supervisor-sidebar-action-colors`, upstream impact for `AppShellContent` was LOW, exact, with 3 impacted symbols: 1 direct caller (`AppShell`) and 2 depth-2 dependants (`ShellLayout` and `app-shell.spec.tsx`). No affected processes/modules or HIGH/CRITICAL result. The index is stale at `f99f79e` versus current HEAD `dbb8e0c`, so graph coverage may be incomplete. The implementation adds only a Supervisor role class; the shared `Button` component remains unchanged. A separate alternative-scope query for `SupervisorOperationalReports` returned LOW, 2 direct dependants (route and test), and no processes/modules; that component was not modified.

```text
gitnexus impact AppShellContent --file apps/web/components/app-shell.tsx --repo shopcity_LP --direction upstream --include-tests
gitnexus impact SupervisorOperationalReports --file apps/web/components/workflows/supervisor-operational-reports.tsx --repo shopcity_LP --direction upstream --include-tests
```

### 2026-10-20 — POS pairing Preview-only origin allowlist

GitNexus was refreshed at commit `29ceddc` before impact analysis. Upstream results were exact and LOW risk: `BranchesService.assertDeviceTokenBrowserOrigin` has 2 direct callers (pair and reset) in the Branches module; `BranchesController.pairDeviceToken` and `envValidationSchema` each have 0 upstream dependants. No affected processes, modules beyond Branches, or HIGH/CRITICAL findings were reported. Implementation adds a separate pair-only assertion and leaves the reset assertion and global CORS allowlist unchanged.

```text
node .gitnexus/run.cjs impact --repo shopcity_LP --file src/modules/branches/branches.service.ts --kind Method assertDeviceTokenBrowserOrigin --direction upstream
node .gitnexus/run.cjs impact --repo shopcity_LP --file src/modules/branches/branches.controller.ts --kind Method pairDeviceToken --direction upstream
node .gitnexus/run.cjs impact --repo shopcity_LP --file src/config/env.validation.ts envValidationSchema --direction upstream
```

### 2026-10-18 — Staff-authentication simplification proposal (pre-draft impact)

GitNexus index status was up-to-date at HEAD `9ae97bc` (indexed 2026-10-17 16:12 UTC). Proposal-time upstream findings, including tests:

| Symbol                                                         |   Risk | Impacted | Direct | Affected processes/modules                                               |
| -------------------------------------------------------------- | -----: | -------: | -----: | ------------------------------------------------------------------------ |
| `AuthController.login` (`src/modules/auth/auth.controller.ts`) |    LOW |        1 |      1 | none reported                                                            |
| `AuthService.login` (`src/modules/auth/auth.service.ts`)       |    LOW |        4 |      4 | none reported                                                            |
| `LoginForm` (`apps/web/components/auth/login-form.tsx`)        |    LOW |        1 |      1 | none reported                                                            |
| `proxyRequest` (`apps/web/app/api/v1/[...path]/route.ts`)      | MEDIUM |        7 |      7 | none reported; direct callers are GET/POST/PUT/PATCH/DELETE/OPTIONS/HEAD |

The `proxyRequest` MEDIUM result is the broadest surface because a BFF credential/forwarding change can affect every API method; the proposed change must preserve or explicitly test unaffected proxy behavior. No HIGH/CRITICAL symbol-level result was reported, but authentication/origin trust remains security-critical. These are graph results at indexed HEAD; the checkout is dirty and dirty-file changes may not be represented. No application implementation changes are authorized by this proposal alone.

```text
npm run proposal:impact -- --file src/modules/auth/auth.controller.ts login
npm run proposal:impact -- --uid 'Method:src/modules/auth/auth.service.ts:AuthService.login#5'
npm run proposal:impact -- --file apps/web/components/auth/login-form.tsx LoginForm
npm run proposal:impact -- --file 'apps/web/app/api/v1/[...path]/route.ts' proxyRequest
```

### 2026-10-19 — Staff-auth deployment-validation lint follow-up

Before narrowing deployment identity values in `envValidationSchema`, direct upstream impact returned `epistemic: exact`, LOW risk, 0 impacted symbols, callers, processes, or modules:

```text
node scripts/gitnexus.cjs impact envValidationSchema --file src/config/env.validation.ts --repo shopcity_LP --direction upstream --include-tests --summary-only
```

The follow-up uses string-only environment reads and reuses the normalized Vercel environment for preview-enrollment validation. This is a configuration-validation fix only; it is not deployment or runtime acceptance.

### 2026-10-18 — PostgreSQL serialization retry and grouped-reversal acceptance

Before changing `isTransactionConflict`, GitNexus returned an exact upstream impact of LOW risk, 4 impacted symbols, 1 direct caller (`runReverseTransaction`), 1 depth-2 dependant (`ReversalsService.reverse`), and 2 depth-3 dependants (`ReversalsService.reverse` spec file and `ReversalsController.reverse`). No affected process or module was reported. The fix is limited to recognizing Prisma raw-query SQLSTATE `40001` (including metadata) as a transaction conflict; retry count/transaction structure and ledger behavior are unchanged. `LotAllocationService` was not modified.

The test-only helpers `expectSingleGroupedReversal` and `groupedSettlementSnapshot` were not found in the index (UNKNOWN, zero indexed impact); they are newly added local integration-spec helpers. The disposable Testcontainers reversal suite passed all 10 tests, including distinct-key concurrency with one `TRANSACTION_ALREADY_REVERSED` loser and exact grouped ledger/outbox assertions. Independent review found no remaining issues after one outbox-assertion coverage note was addressed.

### 2026-10-18 — Grouped reversal review follow-up (pre-fix impact limitation)

Independent review blocked acceptance on completed-history validation and missing grouped-reversal tests. `npm run gitnexus:analyze` was attempted after the first implementation but failed because the local FTS index is inconsistent (`document for node offset 2098 is missing during delete`); the index was not cleaned or rebuilt to preserve local artifacts. Existing-symbol impact queries still returned LOW for `ReversalsService.reverse` (3 impacted, 2 direct) and `runReverseTransaction` (4 impacted, 1 direct) against that index; the newly added `reversePairedSettlement` symbol returned UNKNOWN/not found. These are limited/stale results, not a full current blast-radius assessment. No HIGH/CRITICAL result was available. Record this limitation and re-run impact after the index is repaired with authorization.

### 2026-10-17 — Approved grouped settlement reversal (pre-edit impact)

Product/Finance approved atomic grouped reversal. Before editing, refreshed GitNexus impacts are LOW/exact for `ReversalsService.reverse` (3 impacted, 2 direct, Reversals module), `runReverseTransaction` (4 impacted, 1 direct, Reversals module), `ReversalsController.reverse` (1 direct), `reverseTransaction` (`AdminTransactionsPage` process; 3 impacted, 1 direct, Workflows module), and `submitReversal` (0). The existing `LotAllocationService` is MEDIUM with 52 impacted symbols/11 direct; the planned implementation reuses its existing allocation/restoration methods and must not edit this shared service without renewed impact review.

GitNexus query found the existing reversal guard in `ReversalsService.reverse`, settlement source in `executeRedemptionSettlement`, and receipt-level reversal consumers. The change is limited to grouped reversal, API response, and the two existing reversal UI flows; no schema migration or general lot allocator change is planned. Re-run impact on any additional symbols discovered during implementation.

### 2026-10-17 — Refreshed impact and full working-tree change detection

The GitNexus index was refreshed with `npm run gitnexus:analyze` and then reported up-to-date at commit `9ae97bc`. Refreshed upstream impacts were LOW/exact for `AdminAdjustmentsPage` (0), `AdminPoliciesPage` (0), `LoginForm` (0), `CustomerRegistrationReviewDialog` (0), `SupervisorCustomerWorkflows` (0), `getAdjustmentOperationIdentity` (0), `clearAdjustmentOperationIdentity` (0), `formatBasisPointsAsPercent` (0), `parsePercentAsBasisPoints` (0), and `metadata` (0; exact UID `Const:apps/web/app/layout.tsx:metadata`). `registerZapFriendlyUtilityRoutes` is LOW/exact with 6 impacted symbols, 1 direct dependant, and 2 affected modules (`Api`, `Errors`). These are post-change graph checks, not pre-edit impact evidence.

`node scripts/gitnexus.cjs detect-changes --scope all --repo shopcity_LP` reports **CRITICAL** for the complete unstaged tracked working tree: 20 files, 47 symbols, and 19 affected processes. The scope includes both the closure implementation and pre-existing dirty work; no files were staged or committed. This broad result is a final review gate, not a claim that an isolated closure slice has critical product risk. Preserve all unrelated work and do not treat this as a clean exact-candidate or staged-scope result.

### 2026-10-17 — Registration consent-choice review preview

| Symbol                             | Risk | Impacted | Direct | Processes | Notes                                                                                                      |
| ---------------------------------- | ---: | -------: | -----: | --------: | ---------------------------------------------------------------------------------------------------------- |
| `CustomerRegistrationReviewDialog` |  LOW |        3 |      1 |         1 | Exact pre-edit result supplied by scout; affected process: `SupervisorCustomersPage`, module: `Workflows`. |
| `SupervisorCustomerWorkflows`      |  LOW |        1 |      1 |         1 | Exact pre-edit result supplied by scout; affected process/module: `Workflows`.                             |

No HIGH/CRITICAL risk was reported. The GitNexus index is stale at `ed97bfd` versus HEAD `9ae97bc`; current callers may not be fully represented. The display-only preview passes through the existing form values and makes no changes to consent semantics, API payload, versions, or wording approval.

### 2026-10-17 — Admin financial-unit presentation

```text
node .gitnexus/run.cjs impact AdminAdjustmentsPage --file 'apps/web/app/(shell)/admin/adjustments/page.tsx' --kind Function --repo shopcity_LP --direction upstream --summary-only
node .gitnexus/run.cjs impact AdminPoliciesPage --file 'apps/web/app/(shell)/admin/policies/page.tsx' --kind Function --repo shopcity_LP --direction upstream --summary-only
```

The index reports stale coverage (indexed revision `ed97bfd`, HEAD `9ae97bc`); results may miss current callers.

| Symbol                 | Risk | Impacted | Direct | Processes | Notes                                                                             |
| ---------------------- | ---: | -------: | -----: | --------: | --------------------------------------------------------------------------------- |
| `AdminAdjustmentsPage` |  LOW |        0 |      0 |         0 | Exact upstream result from stale index; presentation-only update at amount input. |
| `AdminPoliciesPage`    |  LOW |        0 |      0 |         0 | Exact upstream result from stale index; presentation-only policy inputs.          |

No HIGH/CRITICAL risk was reported.

### 2026-10-17 — Repo review closure: internal-app crawler hygiene

```text
node .gitnexus/run.cjs impact metadata --file apps/web/app/layout.tsx --kind Variable --repo shopcity_LP --direction upstream --summary-only
node .gitnexus/run.cjs impact registerZapFriendlyUtilityRoutes --file src/bootstrap.ts --kind Function --repo shopcity_LP --direction upstream --summary-only
```

The index was stale at `ed97bfd` versus HEAD `9ae97bc`; these results reflect the existing index and are not proof of complete graph coverage.

| Symbol                                                  | Risk | Impacted | Direct | Processes | Notes                                                                                                                                                                      |
| ------------------------------------------------------- | ---: | -------: | -----: | --------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `metadata` (`apps/web/app/layout.tsx`)                  |  LOW |        0 |      0 |         0 | Exact upstream result from stale index; adds root-level noindex/nofollow metadata.                                                                                         |
| `registerZapFriendlyUtilityRoutes` (`src/bootstrap.ts`) |  LOW |        6 |      1 |         0 | Exact upstream result from stale index; affected modules: Api (3 indirect hits), Errors (1 direct hit). `/robots.txt` changes from empty Disallow to global `Disallow: /`. |

No HIGH/CRITICAL risk was reported by these queries. The change is crawler hygiene only and is not an access-control boundary.

### 2026-10-17 — Repo review closure: adjustment retry identity

```text
npm run proposal:impact -- --file 'apps/web/app/(shell)/admin/adjustments/page.tsx' AdminAdjustmentsPage
```

| Symbol                                           | Risk | Impacted | Direct | Processes | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------ | ---: | -------: | -----: | --------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AdminAdjustmentsPage`                           |  LOW |        0 |      0 |         0 | Immediate pre-edit rerun: `node .gitnexus/run.cjs impact AdminAdjustmentsPage --file 'apps/web/app/(shell)/admin/adjustments/page.tsx' --kind Function --repo shopcity_LP --direction upstream --summary-only`; output `epistemic: exact`, `impactedCount: 0`, `direct: 0`, `processes_affected: 0`, `modules_affected: 0`. Index remains stale at indexed revision `ed97bfd` versus HEAD `9ae97bc`; graph completeness is limited. Change confined to the admin adjustment route, focused UI tests, and this task evidence. |
| `createAdjustment` (`AdjustmentsService`)        |  LOW |        2 |      2 |         0 | Exact upstream result provided at handoff; affected module: Adjustments. Test-only service-spec coverage exercises existing replay, payload conflict, and expiration behavior; production service is unchanged.                                                                                                                                                                                                                                                                                                              |
| `createService` (adjustment service-spec helper) |  LOW |        0 |      0 |         0 | Exact upstream result provided at handoff; test fixture-only change.                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

No HIGH/CRITICAL risk was reported. The GitNexus index is stale at `ed97bfd` versus HEAD `9ae97bc`; impact results should be read with that caveat.

### 2026-10-13 — Keep Supervisor report snapshots current on quiet days

| Symbol                                  | Risk | Impacted | Direct | Processes | Notes                                                                                                                                                                              |
| --------------------------------------- | ---: | -------: | -----: | --------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `buildDailyFinancialSummaries`          |  LOW |        6 |      2 |         0 | Called by tenant and branch planning; include the as-of business date so closing balances do not stop on the last transaction/expiry date. Flow totals remain zero on quiet dates. |
| `ReportMaterializerService.materialize` |  LOW |        4 |      3 |         0 | Shared by tenant, branch, and rebuild entrypoints; keep source calculation and scope authorization unchanged.                                                                      |

```text
npm run proposal:impact -- --file src/modules/reports/report-materializer.service.ts buildDailyFinancialSummaries
gitnexus impact materialize --direction upstream --repo shopcity_LP --file src/modules/reports/report-materializer.service.ts
```

Both symbol-level results are LOW; no HIGH/CRITICAL risk was reported. The existing five-minute materialization worker remains responsible for producing refreshed snapshots; Supervisor dashboard refresh remains a read-only reload.

### 2026-10-13 — Supervisor flagged-activity review redesign

Proposal-time upstream impact with tests included:

```text
npm run proposal:impact -- --file apps/web/components/workflows/fraud-flags-panel.tsx FraudFlagsPanel
npm run proposal:impact -- --file 'apps/web/app/(shell)/supervisor/fraud/page.tsx' SupervisorFraudPage
npm run proposal:impact -- --file src/modules/fraud/fraud-review.service.ts FraudReviewService.listFraudFlags
npm run proposal:impact -- --file src/modules/fraud/fraud.controller.ts listFraudFlags
```

| Symbol                              | Risk | Impacted symbols | Direct dependants | Affected processes                   |
| ----------------------------------- | ---: | ---------------: | ----------------: | ------------------------------------ |
| `FraudFlagsPanel`                   |  LOW |                3 |                 3 | SupervisorFraudPage, AdminFraudPage  |
| `SupervisorFraudPage`               |  LOW |                0 |                 0 | 0                                    |
| `FraudReviewService.listFraudFlags` |  LOW |                2 |                 2 | 1 (`FraudController.listFraudFlags`) |
| `FraudController.listFraudFlags`    |  LOW |                0 |                 0 | 0                                    |

No HIGH/CRITICAL result. Keep the neutral redesign isolated to the Supervisor variant; Admin presentation and behavior remain unchanged. The list-read additions are tenant/branch-scoped and additive; authorization and decision writes remain unchanged. `FR-HV-003` remains the canonical runtime/persisted redemption code; `FR-RED-001` is retained only as a presentation alias. Existing dirty worktree changes are preserved.

### 2026-10-13 — Server-side pagination for Cashier Transactions

| Symbol                               | Risk | Impacted | Direct | Processes | Notes                                                                                                                                             |
| ------------------------------------ | ---: | -------: | -----: | --------: | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ReportsService.listCashierToday`    |  LOW |        1 |      1 |         1 | The controller is the direct caller; preserve the existing cashier/tenant/branch/current-day bounds while adding page slicing and a scoped count. |
| `ReportsController.listCashierToday` |  LOW |        0 |      0 |         0 | Query parsing and response schema are confined to this endpoint.                                                                                  |
| `TransactionDashboard`               |  LOW |        1 |      1 |         1 | Used by `CashierTransactionsPage`; other Cashier Today consumers keep their existing default page and limit behavior.                             |

```text
gitnexus impact listCashierToday --direction upstream --repo shopcity_LP --file src/modules/reports/reports.service.ts
gitnexus impact listCashierToday --direction upstream --repo shopcity_LP --file src/modules/reports/reports.controller.ts
gitnexus impact TransactionDashboard --direction upstream --repo shopcity_LP
```

All results are LOW; no HIGH/CRITICAL risk was reported. Pagination remains within the authenticated cashier's branch-local current-day scope.

### 2026-10-13 — Atomic redemption settlement

| Symbol                                    |     Risk | Impacted | Direct | Processes | Notes                                                                                                                                                                                       |
| ----------------------------------------- | -------: | -------: | -----: | --------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RedemptionsService.redeem`               |      LOW |        2 |      2 |         0 | Creates the immediate settlement; request/controller and integration test are direct dependants.                                                                                            |
| `LoyaltyService.decideRedemptionApproval` | **HIGH** |       10 |      1 |         3 | Approval execution path; the affected approval flows include decision, approve-receipt, and reject-receipt. Keep pending effects absent and execute debit+earn atomically only on approval. |
| `LoyaltyService.earn`                     |   MEDIUM |       12 |      8 |         1 | Shared earn calculation has many callers, including offline sync. Preserve normal Earn/offline behavior; reuse only the existing integer formula/policy semantics.                          |
| `calculateCreditKobo`                     | **HIGH** |       19 |      2 |         4 | Direct callers span Earn, approvals, receipts, and offline sync; arithmetic reuse must preserve exact integer rounding and legacy behavior.                                                 |
| `addMonths`                               | **HIGH** |       19 |      2 |         4 | UTC expiry month-clamp feeds Earn, approvals, and offline sync; shared extraction must preserve leap-day/month-end behavior exactly.                                                        |
| `resolveCaptureStatus`                    | **HIGH** |       16 |      2 |         4 | Used by Earn approval/capture and offline sync; settlement-specific policy decisions must not change those existing paths.                                                                  |
| `getApprovalPolicyVersion`                | **HIGH** |       16 |      2 |         4 | Approval policy version reaches approval, receipt, and offline-sync execution; preserve existing fingerprint semantics.                                                                     |
| `buildRedemptionConfirmedSmsPayload`      | **HIGH** |       10 |      3 |         3 | Used by immediate redemption and redemption approval plus provider tests. Preserve legacy queued payload compatibility while sending one settlement notification for new confirmations.     |
| `ReversalsService.reverse`                |      LOW |        3 |      2 |         0 | Inspect paired-effect reversal safety; never allow one settlement leg to be reversed silently.                                                                                              |
| `ReportsService.listCashierToday`         |      LOW |        2 |      2 |         1 | Cashier report row is receipt-based today; must represent both settlement effects without losing cashier scope/bounds.                                                                      |
| `LoyaltyService.getTransaction`           |      LOW |        4 |      4 |         0 | Transaction detail should expose both effects for the shared receipt while preserving each ledger entry's identity.                                                                         |

```text
npm run proposal:impact -- --file src/modules/redemptions/redemptions.service.ts redeem
npm run proposal:impact -- --file src/modules/loyalty/loyalty.service.ts decideRedemptionApproval
npm run proposal:impact -- --file src/modules/loyalty/loyalty.service.ts earn
npm run proposal:impact -- --file src/jobs/sms.templates.ts buildRedemptionConfirmedSmsPayload
node scripts/gitnexus.cjs impact -r shopcity_LP --file src/modules/reversals/reversals.service.ts --include-tests reverse --summary-only
node scripts/gitnexus.cjs impact -r shopcity_LP --file src/modules/reports/reports.service.ts --include-tests listCashierToday --summary-only
node scripts/gitnexus.cjs impact -r shopcity_LP --file src/modules/loyalty/loyalty.service.ts --include-tests getTransaction --summary-only
```

The HIGH results are acknowledged. Keep the change bounded to redemption settlement/approval, its truthful transaction read models and SMS, with normal Earn and offline sync semantics unchanged. No remote database mutation is in scope.

### 2026-10-13 — Figma Redeem workflow redesign

| Symbol                         |         Risk | Impacted | Direct | Processes | Notes                                                                                                                                      |
| ------------------------------ | -----------: | -------: | -----: | --------: | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `CashierWorkflowRoute`         |     **HIGH** |        4 |      4 |         3 | Shared by Earn, Lookup, and Redeem. Only Redeem presentation and transitions will change; validate all three route consumers.              |
| `RedeemTransactionForm`        |          LOW |        2 |      2 |         0 | Exact form callers only; controller, request payload, and server authority remain unchanged.                                               |
| `CustomerConfirmationSummary`  |     **HIGH** |        4 |      1 |         3 | Redeem-only use in the route; removing the redundant stage still touches the shared route.                                                 |
| `RedeemLookupContext`          |      UNKNOWN |        0 |      0 |         0 | Type symbol is not indexed; direct usages will be inspected and covered by TypeScript/unit tests.                                          |
| `SupervisorVirtualCardPreview` | **CRITICAL** |       11 |      3 |         6 | Shared by Cashier/Supervisor profiles and workflow consumers. Do not modify this component; any Redeem card composition must remain local. |

```text
npm run proposal:impact -- --file apps/web/components/workflows/cashier-transaction-route.tsx CashierWorkflowRoute
npm run proposal:impact -- --file apps/web/components/workflows/redeem-transaction-form.tsx RedeemTransactionForm
node .gitnexus/run.cjs impact CustomerConfirmationSummary --repo shopcity_LP --file apps/web/components/workflows/cashier-transaction-route.tsx --direction upstream --summary-only
node .gitnexus/run.cjs impact RedeemLookupContext --repo shopcity_LP --file apps/web/components/workflows/use-redeem-transaction-controller.ts --direction upstream --summary-only
node .gitnexus/run.cjs impact SupervisorVirtualCardPreview --repo shopcity_LP --file apps/web/components/workflows/supervisor-virtual-card-preview.tsx --direction upstream --summary-only
```

HIGH/CRITICAL findings are acknowledged. Do not edit `SupervisorVirtualCardPreview`; keep all changed markup and styles Redeem-scoped and retain regression coverage for Earn and Lookup.

### 2026-10-13 — Align Earn amount semantics and TRD default rate

| Symbol                   |     Risk | Impacted | Direct | Processes | Notes                                                                                                                                                                                                                                              |
| ------------------------ | -------: | -------: | -----: | --------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EarnTransactionForm`    | **HIGH** |        4 |      1 |         3 | Review display remains Earn-scoped, uses server policy context (TRD default 200 bps / 2%), and treats the recorded full purchase amount as eligible because the API has no item-level eligible field. No payload or calculation authority changes. |
| `EarnTransactionSuccess` |  UNKNOWN |        0 |      0 |         0 | New symbol is not yet indexed. Source confirms it is rendered only by the confirmed Earn branch in `EarnTransactionForm`; the success receipt/eligible values both use authoritative `purchaseAmountKobo`.                                         |

```text
node .gitnexus/run.cjs impact EarnTransactionForm --file apps/web/components/workflows/earn-transaction-form.tsx --kind Function --repo shopcity_LP --direction upstream --summary-only
node .gitnexus/run.cjs impact EarnTransactionSuccess --file apps/web/components/workflows/earn-transaction-success.tsx --kind Function --repo shopcity_LP --direction upstream --summary-only
```

The HIGH result is acknowledged; changes are limited to Earn presentation and tests. Shared Lookup/Redeem behavior and financial/API contracts are unchanged.

### 2026-10-13 — Figma Capture Purchase confirmed Earn success result

| Symbol                 |     Risk | Impacted | Direct | Processes | Notes                                                                                                                                                                  |
| ---------------------- | -------: | -------: | -----: | --------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EarnTransactionForm`  | **HIGH** |        7 |      3 |         3 | The confirmed-result branch is replaced with an Earn-only card; pending approval and receipt/review stages remain separate. API and financial authority are unchanged. |
| `CashierWorkflowRoute` | **HIGH** |        4 |      4 |         3 | Passes the session display label and completes the final step only after confirmed Earn; Lookup and Redeem composition/step mapping are preserved.                     |

```text
npm run proposal:impact -- --file apps/web/components/workflows/earn-transaction-form.tsx EarnTransactionForm
npm run proposal:impact -- --file apps/web/components/workflows/cashier-transaction-route.tsx CashierWorkflowRoute
```

GitNexus reports affected processes for Cashier Earn, Redeem, and Lookup because these route consumers share workflow symbols. The implementation remains restricted to the Earn success branch and confirmed-state step completion.

### 2026-10-13 — Figma Step 2 Capture Purchase confirmation card

| Symbol                 |    Risk | Impacted | Direct | Processes | Notes                                                                                                                       |
| ---------------------- | ------: | -------: | -----: | --------: | --------------------------------------------------------------------------------------------------------------------------- |
| `CashierWorkflowRoute` | **LOW** |        3 |      3 |         0 | Step 2 markup is in the Earn branch and its styles are Earn-scoped; Lookup and Redeem presentation/behavior stay unchanged. |

```text
node .gitnexus/run.cjs impact CashierWorkflowRoute --file apps/web/components/workflows/cashier-transaction-route.tsx --kind Function --repo shopcity_LP --direction upstream --summary-only
```

The index was stale at `b2603c2` against current commit `600317e`; refresh failed with an inconsistent FTS index, so the LOW result uses the existing index. The change was also checked directly for Earn-only markup/CSS scope. No API calls, eligibility rules, or financial workflow behavior are changed.

### 2026-10-12 — Populate Cashier Overview recent-transactions columns

`CashierOverviewLookup` has LOW upstream risk: no indexed callers. `ReportsService.listCashierToday` has LOW risk with one direct controller caller and one affected process; `ReportsController.listCashierToday` has LOW risk and no indexed dependants. The change adds read-only customer-name and receipt purchase-amount projections to the existing cashier/branch/tenant-scoped endpoint; role and scope enforcement remain unchanged.

```text
npm run proposal:impact -- --file openspec/changes/align-cashier-layouts-to-prototype/proposal.md CashierOverviewLookup
node .gitnexus/run.cjs impact listCashierToday --file src/modules/reports/reports.service.ts --kind Method --repo shopcity_LP --direction upstream
node .gitnexus/run.cjs impact listCashierToday --file src/modules/reports/reports.controller.ts --kind Method --repo shopcity_LP --direction upstream
```

No HIGH/CRITICAL symbol-level impact was reported.

### 2026-10-12 — Supervisor and Admin Operational Reports presentation and role controls

| Symbol                                                                                              |     Risk | Impacted | Direct | Processes | Notes                                                                                                                          |
| --------------------------------------------------------------------------------------------------- | -------: | -------: | -----: | --------: | ------------------------------------------------------------------------------------------------------------------------------ |
| `SupervisorOperationalReports` (`apps/web/components/workflows/supervisor-operational-reports.tsx`) |      LOW |        2 |      2 |         1 | Existing Supervisor wrapper remains unchanged; the added Admin audience is served by the shared dashboard implementation.      |
| `OperationalReportsDashboard` (`apps/web/components/workflows/supervisor-operational-reports.tsx`)  |  UNKNOWN |        0 |      0 |         0 | New symbol was not present in the index; its route callers were verified directly in source.                                   |
| `AdminReportsPage` (`apps/web/app/(shell)/admin/reports/page.tsx`)                                  |      LOW |        0 |      0 |         0 | Admin route maps to the shared presentation; Admin shell authorization remains unchanged.                                      |
| `ReportsWorkspace` (`apps/web/components/workflows/reports-workspace.tsx`)                          | **HIGH** |        6 |      4 |         3 | Shared by Supervisor Reports, Admin Reports, and Admin Operations; role flags are opt-in and Admin Operations remains default. |
| `formatReportMoney` (`apps/web/lib/reports/supervisor-report-metrics.ts`)                           |      LOW |        7 |      4 |         2 | Display-only conversion to exact integer/decimal formatting; API values and calculations are unchanged.                        |

The reports controller exposes most report reads to both `SUPERVISOR` and `ADMIN`; audit, pilot operations, and materialization refresh are Admin-only. Audit and pilot operations are tenant-wide under their existing API contracts. The TRD role table/RBAC matrix does not consistently match controller declarations. The export path is rate limited to 10 requests per minute per actor/report; report-list reads and refresh do not declare that throttle in the inspected controller. The backend emits its existing `success/error/meta.requestId` envelope rather than RFC 7807. This change preserves those contracts and authorization; it does not grant a role access the backend does not already permit. GitNexus did not resolve `formatReportBusinessDate` or `formatReportTimestamp` (UNKNOWN, 0 indexed impacts); their direct call sites and usages were inspected in source.

### 2026-10-12 — Add persisted late-claim approvals and server-side category counts

GitNexus reports `LoyaltyService.earn` at MEDIUM risk (7 direct callers, 9 total impacts), `listApprovals` LOW (4), `decideApproval` LOW (8), `ApprovalsController` LOW (4), and `buildApprovalListWhere` LOW (5). The index is stale and reported no execution processes for these symbols; tests and source were separately traced. Earn changes remain constrained to receipt age >7 days, pending approval, and no financial effect until existing audited decision execution. No HIGH/CRITICAL result was reported.

```text
node .gitnexus/run.cjs impact earn --file src/modules/loyalty/loyalty.service.ts --kind Method --repo shopcity_LP --direction upstream
node .gitnexus/run.cjs impact listApprovals --file src/modules/loyalty/loyalty.service.ts --kind Method --repo shopcity_LP --direction upstream
node .gitnexus/run.cjs impact decideApproval --file src/modules/loyalty/loyalty.service.ts --kind Method --repo shopcity_LP --direction upstream
node .gitnexus/run.cjs impact ApprovalsController --file src/modules/approvals/approvals.controller.ts --kind Class --repo shopcity_LP --direction upstream
node .gitnexus/run.cjs impact buildApprovalListWhere --file src/modules/loyalty/loyalty.service.ts --kind Function --repo shopcity_LP --direction upstream
```

### 2026-10-12 — Restrict Supervisor approval categories and define late receipt claims

`ApprovalsPanel` has LOW upstream risk: two direct dependants, no affected processes or modules. `categoryForApproval` and `SupervisorApprovalCenter` were not individually resolvable in the stale index, so the containing exported panel was used as the impact target. The category presentation remains Supervisor-only; Admin behavior and decision/API workflows are unchanged.

```text
node .gitnexus/run.cjs impact ApprovalsPanel --file apps/web/components/workflows/approvals-panel.tsx --kind Function --repo shopcity_LP --direction upstream --summary-only
```

No HIGH/CRITICAL symbol-level impact was reported.

### 2026-10-12 — Require the cashier Earn occurrence timestamp

GitNexus reports HIGH upstream risk for `EarnTransactionForm` (7 impacted symbols, 3 direct dependants) and `useEarnTransactionController` (8 impacted symbols, 1 direct dependant); each is associated with the `CashierEarnPage`, `CashierLookupPage`, and `CashierRedeemPage` processes in the Shopcity module. The change is limited to cashier Earn client-side required/validity checks and preserving the empty state safely; the backend contract and financial/late-claim rules are unchanged.

```text
npm run proposal:impact -- --file apps/web/components/workflows/earn-transaction-form.tsx EarnTransactionForm
npm run proposal:impact -- --file apps/web/components/workflows/use-earn-transaction-controller.ts useEarnTransactionController
```

No HIGH/CRITICAL result is ignored; the reported HIGH risk is contained to UI form validation.

### 2026-10-12 — Add category-specific approval columns and Card-style filter menus

After refreshing the stale index, `SupervisorApprovalCenter` reports LOW upstream risk: 4 impacted symbols (1 direct dependant), two indexed approval processes (`SupervisorApprovalsPage` and `AdminApprovalsPage`), and the Workflows module. The changed table headers/cells and custom filter menus remain confined to the Supervisor approval presentation branch; the Admin presentation and audited decision handlers are unchanged.

```text
npm run proposal:impact -- --file apps/web/components/workflows/approvals-panel.tsx SupervisorApprovalCenter
```

No HIGH/CRITICAL symbol-level impact was reported.

### 2026-10-11 — Align Supervisor Transactions table and filters to Customers directory

`SupervisorTransactionsDashboard` has LOW upstream risk: zero direct dependants, affected processes, or modules. The presentation changes preserve branch scope, explicit filter submission, pagination, transaction detail, and reversal safeguards; Refresh now uses the bordered Customers table action-pill treatment, and the amount field's label/placeholder use `Minimum amount (₦)` with a consistent 12px placeholder size throughout the route.

```text
node .gitnexus/run.cjs impact --repo shopcity_LP --direction upstream --file apps/web/components/workflows/supervisor-transactions-dashboard.tsx SupervisorTransactionsDashboard
```

No HIGH/CRITICAL symbol-level impact was reported.

### 2026-10-11 — Match issued-card table and controls to Customers directory

`SupervisorIssuedCardDirectory` has LOW upstream risk: one direct dependant (`SupervisorCardWorkflows`), no affected processes or modules. The directory now reuses the Customers table action/toolbar/filter/primary-button styles, with card-specific column widths; API and lifecycle behavior are unchanged.

```text
node .gitnexus/run.cjs impact --repo shopcity_LP --direction upstream --file apps/web/components/workflows/supervisor-issued-card-directory.tsx SupervisorIssuedCardDirectory
```

No HIGH/CRITICAL symbol-level impact was reported.

### 2026-10-11 — Match the Supervisor Customers status dropdown to the filter button

`SupervisorCustomerWorkflows` has LOW upstream risk: zero direct dependants, affected processes, or modules. The status menu is scoped to the customer directory; no shared UI primitive or customer filtering semantics are changed.

```text
node .gitnexus/run.cjs impact --repo shopcity_LP --direction upstream --file apps/web/components/workflows/supervisor-customer-workflows.tsx SupervisorCustomerWorkflows
```

No HIGH/CRITICAL symbol-level impact was reported.

### 2026-10-11 — Replace the temporary issue-date picker with the authorized SOM component

`SupervisorIssuedCardDirectory` has LOW upstream risk: one direct dependant (`SupervisorCardWorkflows`), no affected processes or modules. The local index is stale; the attempted re-index failed because its FTS index is inconsistent, but the existing index resolved the symbol and direct caller.

```text
node .gitnexus/run.cjs impact --repo shopcity_LP --direction upstream --file apps/web/components/workflows/supervisor-issued-card-directory.tsx SupervisorIssuedCardDirectory
```

No HIGH/CRITICAL symbol-level impact was reported. The change is confined to date-picker presentation/event mapping; the issued-card endpoint, tenant/date filtering semantics, and lifecycle protections remain unchanged.

### 2026-10-11 — Refine issue-date and assignment controls

`SupervisorIssuedCardDirectory` has LOW upstream risk: one direct dependant (`SupervisorCardWorkflows`), no affected processes or modules. This refinement changes the date trigger, popup presentation, selected-range field, and toolbar button sizing only; API filters and card workflows are unchanged.

```text
node .gitnexus/run.cjs impact --repo shopcity_LP --direction upstream --file apps/web/components/workflows/supervisor-issued-card-directory.tsx SupervisorIssuedCardDirectory
```

No HIGH/CRITICAL symbol-level impact was reported.

### 2026-10-11 — Style Supervisor issued-card status options

`SupervisorIssuedCardDirectory` has LOW upstream risk: one direct dependant (`SupervisorCardWorkflows`), no affected processes or modules. The native select is replaced locally by an accessible styled listbox; shared Select behavior remains untouched.

```text
node .gitnexus/run.cjs impact --repo shopcity_LP --direction upstream --file apps/web/components/workflows/supervisor-issued-card-directory.tsx SupervisorIssuedCardDirectory
```

No HIGH/CRITICAL symbol-level impact was reported.

### 2026-10-10 — Polish Supervisor issued-card controls

Upstream GitNexus impact is LOW for each edited UI symbol: `SupervisorIssuedCardDirectory` (1 impacted symbol; 1 `SupervisorCardsPage` process), `SupervisorCardWorkflows` (0), `SupervisorCardsPage` (0), and `SupervisorCardAssignment` (1 impacted symbol; 1 `SupervisorCardsPage` process). `SupervisorVirtualCardPreview` is LOW (3 impacted symbols across 2 processes: `SupervisorCustomerProfilePage` and `CustomerDetailsDialog`), and the UI `Popover` primitive is LOW (1 direct dependant, no indexed process). No HIGH/CRITICAL impact was reported. The work is scoped to presentation and UI orchestration; API filtering, tenant scope, stable customer identity, and lifecycle protections remain unchanged.

```text
node .gitnexus/run.cjs impact SupervisorIssuedCardDirectory --file apps/web/components/workflows/supervisor-issued-card-directory.tsx --kind Function --repo shopcity_LP --direction upstream --summary-only
node .gitnexus/run.cjs impact SupervisorCardWorkflows --file apps/web/components/workflows/supervisor-card-workflows.tsx --kind Function --repo shopcity_LP --direction upstream --summary-only
node .gitnexus/run.cjs impact SupervisorCardsPage --file 'apps/web/app/(shell)/supervisor/cards/page.tsx' --kind Function --repo shopcity_LP --direction upstream --summary-only
node .gitnexus/run.cjs impact SupervisorCardAssignment --file apps/web/components/workflows/supervisor-card-assignment.tsx --kind Function --repo shopcity_LP --direction upstream --summary-only
node .gitnexus/run.cjs impact SupervisorVirtualCardPreview --file apps/web/components/workflows/supervisor-virtual-card-preview.tsx --kind Function --repo shopcity_LP --direction upstream --summary-only
node .gitnexus/run.cjs impact Popover --file apps/web/components/ui/popover.tsx --kind Function --repo shopcity_LP --direction upstream --summary-only
```

### 2026-10-10 — Include historical cards and filters in Supervisor Cards

`CardsController` (3 impacted symbols), `CardsService` (5), and `SupervisorIssuedCardDirectory` (1; Cards page process) report LOW upstream risk. `SupervisorCustomerStatusBadge` reports HIGH impact (10 symbols and four UI processes); it is deliberately left unchanged. Card-specific status colors use the existing lower-level StatusBadge directly to avoid widening that shared symbol's blast radius.

```text
node .gitnexus/run.cjs impact CardsController --file src/modules/cards/cards.controller.ts --kind Class --repo shopcity_LP --direction upstream
node .gitnexus/run.cjs impact CardsService --file src/modules/cards/cards.service.ts --kind Class --repo shopcity_LP --direction upstream
node .gitnexus/run.cjs impact SupervisorIssuedCardDirectory --file apps/web/components/workflows/supervisor-issued-card-directory.tsx --kind Function --repo shopcity_LP --direction upstream
node .gitnexus/run.cjs impact SupervisorCustomerStatusBadge --file apps/web/components/workflows/supervisor-customer-status-badge.tsx --kind Function --repo shopcity_LP --direction upstream
```

No HIGH/CRITICAL-risk symbol is modified; no schema, tenant boundary, or lifecycle write behavior changes.

### 2026-10-10 — Simplify the verified-customer card management popup

Upstream impact for the popup workflow is LOW. `SupervisorCardManagement` reports 0 indexed dependants. An exact kind-filtered `CustomerDetailsDialog` function query affects one direct dependant, two indexed symbols total, and the `SupervisorCustomerProfilePage` process; its broader earlier tracker entry likewise reported LOW.

```text
node .gitnexus/run.cjs impact SupervisorCardManagement --file apps/web/components/workflows/supervisor-card-management.tsx --repo shopcity_LP --direction upstream
node .gitnexus/run.cjs impact CustomerDetailsDialog --file apps/web/components/workflows/customer-details-dialog.tsx --kind Function --repo shopcity_LP --direction upstream
```

No HIGH/CRITICAL symbol-level upstream risk was reported. The popup is scoped by verified profile customer ID, performs same-customer card lookups before exposing status-appropriate buttons, and retains existing operation confirmations and write contracts.

### 2026-10-10 — Add Supervisor issued-card directory and Virtual Card profile link

Upstream impact was checked for the changed route and card service. The new method `listIssuedManagementCards` is not yet indexed as a standalone symbol; the containing service class was used as the nearest available indexed target.

```text
node .gitnexus/run.cjs impact CardsService --file src/modules/cards/cards.service.ts --repo shopcity_LP --direction upstream
node .gitnexus/run.cjs impact SupervisorCardWorkflows --file apps/web/components/workflows/supervisor-card-workflows.tsx --repo shopcity_LP --direction upstream
node .gitnexus/run.cjs impact SupervisorCustomerProfile --file apps/web/components/workflows/supervisor-customer-workflows.tsx --repo shopcity_LP --direction upstream
```

| Symbol                      | Risk       | Impacted symbols | Direct dependants | Affected processes / modules |
| --------------------------- | ---------- | ---------------: | ----------------: | ---------------------------- |
| `CardsService`              | LOW, exact |                5 |                 3 | No process reported          |
| `SupervisorCardWorkflows`   | LOW, exact |                0 |                 0 | No process reported          |
| `SupervisorCustomerProfile` | LOW, exact |                0 |                 0 | No process reported          |

No HIGH/CRITICAL symbol-level upstream impact was reported. Post-implementation `detect-changes --scope all` reports CRITICAL at the worktree level (27 files, 74 symbols, 16 flows), including pre-existing dirty files and the expected Supervisor Cards and customer-profile flows; this is not scoped solely to this feature. No commit was made.

### 2026-10-10 — Apply supplied branding to the Virtual Card preview

`SupervisorVirtualCardPreview` is a new untracked symbol and was not present in the current GitNexus index. Upstream impact was checked on its existing caller, `CustomerDetailsDialog`:

```text
node scripts/gitnexus.cjs impact CustomerDetailsDialog --direction upstream --file apps/web/components/workflows/customer-details-dialog.tsx --repo shopcity_LP --include-tests
```

| Symbol                  | Risk       | Impacted symbols | Direct dependants | Affected processes / modules                 |
| ----------------------- | ---------- | ---------------: | ----------------: | -------------------------------------------- |
| `CustomerDetailsDialog` | LOW, exact |                4 |                 1 | 1 `SupervisorCustomerProfilePage`; Workflows |

No HIGH/CRITICAL risk was reported. The change is limited to the card preview's logo image and its focused verification; no card data, API, or lifecycle behavior changes.

### 2026-10-10 — Move verified card preview to profile Virtual Card tab

Upstream impact was checked before relocating the graphic preview; the move preserves Manage cards' search, same-record verification, customer/card details, and lifecycle actions.

```text
npm run proposal:impact -- --file apps/web/components/workflows/supervisor-card-management.tsx SupervisorCardManagement
npm run proposal:impact -- --file apps/web/components/workflows/customer-details-dialog.tsx CustomerDetailsDialog
npm run proposal:impact -- --file apps/web/components/workflows/supervisor-customer-workflows.tsx SupervisorCustomerProfile
```

| Symbol                      | Risk       | Impacted symbols | Direct dependants | Affected processes / modules                      |
| --------------------------- | ---------- | ---------------: | ----------------: | ------------------------------------------------- |
| `SupervisorCardManagement`  | LOW, exact |                4 |                 2 | 1 `SupervisorCardsPage` flow; Workflows           |
| `CustomerDetailsDialog`     | LOW, exact |                5 |                 1 | 1 `SupervisorCustomerProfilePage` flow; Workflows |
| `SupervisorCustomerProfile` | LOW, exact |                3 |                 3 | 1 `SupervisorCustomerProfilePage` flow; Workflows |

No HIGH/CRITICAL risk was reported. The preview will render only from the profile's verified card projection; Manage cards continues to display the freshly verified serial/status/customer and its existing protected operations without the graphic.

### 2026-10-10 — Profile Wallet Ledger table and API mapping

Upstream impact was checked before updating the profile Wallet Ledger UI and its read-only API payload. Existing working-tree changes remain preserved.

```text
npm run proposal:impact -- --file apps/web/components/workflows/customer-details-dialog.tsx CustomerDetailsDialog
npm run proposal:impact -- --file src/modules/loyalty/loyalty.service.ts listCustomerLedger
npm run proposal:impact -- --file src/modules/loyalty/loyalty.controller.ts getCustomerLedger
```

| Symbol                  | Risk       | Impacted symbols | Direct dependants | Affected processes / modules                      |
| ----------------------- | ---------- | ---------------: | ----------------: | ------------------------------------------------- |
| `CustomerDetailsDialog` | LOW, exact |                5 |                 1 | 1 `SupervisorCustomerProfilePage` flow; Workflows |
| `listCustomerLedger`    | LOW, exact |                4 |                 4 | No process reported; Pagination                   |
| `getCustomerLedger`     | LOW, exact |                0 |                 0 | No process or module reported                     |

The local GitNexus index did not resolve the helper `ProfileRows` or `getCustomerProfileProjection` by exact name; no edits to the latter method are planned. No HIGH/CRITICAL risk was reported. The Wallet Ledger uses one authenticated, tenant/customer-scoped cursor API per page, not per-cell requests. The read response adds only receipt-number and creator-username metadata. No schema changes or ledger writes were made. Historical Balance After is not available as an authoritative snapshot and displays **Not provided** rather than using the live available balance.

### 2026-10-09 — Customer profile typography and Annual Purchases summary

Upstream impact for the profile summary/card typography and shared shell text sizing:

```text
npm run proposal:impact -- --file apps/web/components/workflows/customer-details-dialog.tsx CustomerDetailsDialog
npm run proposal:impact -- --file apps/web/components/app-topbar.tsx AppTopbar
npm run proposal:impact -- --file apps/web/components/app-sidebar.tsx AppSidebar
```

| Symbol                  | Risk       | Impacted symbols | Direct dependants | Affected processes                   |
| ----------------------- | ---------- | ---------------: | ----------------: | ------------------------------------ |
| `CustomerDetailsDialog` | LOW, exact |                5 |                 1 | 1 (`SupervisorCustomerProfilePage`)  |
| `AppTopbar`             | LOW, exact |                4 |                 2 | 2 (`ShellLayout`, `AppShellContent`) |
| `AppSidebar`            | LOW, exact |                4 |                 1 | 2 (`ShellLayout`, `AppShellContent`) |

### 2026-10-13 — Supervisor branch-scoped operational report refresh

| Symbol                              | Risk | Impacted | Direct | Processes | Notes                                                                                                                                         |
| ----------------------------------- | ---: | -------: | -----: | --------: | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `OperationalReportsDashboard`       |  LOW |        4 |      2 |         2 | Shared by Supervisor and Admin reports pages; retain existing Admin button behavior and enable enqueue/poll only for the Supervisor audience. |
| `ReportsController`                 |  LOW |        5 |      3 |         0 | Add a separate Supervisor-only dashboard refresh route; leave the Admin refresh route role unchanged.                                         |
| `ReportExportService`               |  LOW |        7 |      4 |         0 | Add scoped, audited, idempotent outbox enqueue; derive branch from session and verify it belongs to tenant.                                   |
| `ReportExportService.refreshReport` |  LOW |        1 |      1 |         0 | Existing Admin refresh remains unchanged.                                                                                                     |
| `ReportsController.refreshReport`   |  LOW |        0 |      0 |         0 | Existing Admin refresh remains unchanged.                                                                                                     |

```text
npm run proposal:impact -- --file apps/web/components/workflows/supervisor-operational-reports.tsx OperationalReportsDashboard
npm run proposal:impact -- --file src/modules/reports/reports.controller.ts ReportsController
npm run proposal:impact -- --file src/modules/reports/report-export.service.ts ReportExportService
node scripts/gitnexus.cjs impact -r shopcity_LP --file src/modules/reports/report-export.service.ts --include-tests refreshReport --summary-only
node scripts/gitnexus.cjs impact -r shopcity_LP --file src/modules/reports/reports.controller.ts --include-tests refreshReport --summary-only
```

All exact results are LOW; no HIGH/CRITICAL risk was reported. Supervisor refresh remains server-derived and branch-only; do not widen the existing Admin endpoint.

No HIGH/CRITICAL risk was reported. Scope is CSS/type hierarchy plus the Annual Purchases label; no API, schema, authorization, or workflow behavior changes are planned. The current API has no annual-purchases total, so the card remains **Not provided** rather than deriving a value from partial activity.

### 2026-10-09 — Read-only customer details with profile edit dialog

Upstream impact for separating the customer-details presentation from its existing editor and keeping verified profile saves on the profile route:

```text
node .gitnexus/run.cjs impact CustomerDetailsDialog --file apps/web/components/workflows/customer-details-dialog.tsx --repo shopcity_LP --direction upstream
node .gitnexus/run.cjs impact ManageCustomers --file apps/web/components/workflows/supervisor-customer-workflows.tsx --repo shopcity_LP --direction upstream
node .gitnexus/run.cjs impact saveProfile --file apps/web/components/workflows/supervisor-customer-workflows.tsx --repo shopcity_LP --direction upstream
```

| Symbol                  | Risk       | Impacted symbols | Direct dependants | Affected processes                  |
| ----------------------- | ---------- | ---------------: | ----------------: | ----------------------------------- |
| `CustomerDetailsDialog` | LOW, exact |                2 |                 1 | 1 (`SupervisorCustomerProfilePage`) |
| `ManageCustomers`       | LOW, exact |                1 |                 1 | 1 (`SupervisorCustomerProfilePage`) |
| `saveProfile`           | LOW, exact |                2 |                 1 | 1 (`SupervisorCustomerProfilePage`) |

The direct dependant for `CustomerDetailsDialog` is `ManageCustomers`; `SupervisorCustomerProfile` is indirect. `ManageCustomers` and `saveProfile` each affect the profile route process. No HIGH/CRITICAL risk was reported. The implementation is limited to the existing customer profile UI and its save/dirty-state flow; no schema or authorization changes are planned.

### 2026-10-08 — Supervisor sign-in stale cashier pairing message

Upstream impact was checked before changing the shared login form:

```text
node .gitnexus/run.cjs impact LoginForm -r shopcity_LP -f apps/web/components/auth/login-form.tsx --include-tests
```

| Symbol      | Risk       | Impacted symbols | Direct dependants | Affected processes |
| ----------- | ---------- | ---------------: | ----------------: | -----------------: |
| `LoginForm` | LOW, exact |                1 |                 1 |                  0 |

The only direct dependant is `apps/web/tests/login-form.spec.tsx`; no processes or modules are affected. The guard is cashier-only; changing to Supervisor/Admin now clears stale cashier pairing guidance, while the backend remains authoritative for role and session permissions.

### 2026-10-08 — Loopback bind for local cashier test session

Upstream impact for the API entrypoint bind selection:

```text
node .gitnexus/run.cjs impact bootstrap --file src/main.ts --repo shopcity_LP --direction upstream
```

| Symbol      | Risk       | Impacted symbols | Direct dependants | Affected processes |
| ----------- | ---------- | ---------------: | ----------------: | -----------------: |
| `bootstrap` | LOW, exact |                1 |                 1 |                  0 |

The indexed blast radius is the `main.ts` entrypoint only, with no execution flows or modules affected. When the explicit local cashier test-session flag is requested, the API listener will be constrained to loopback; the normal listener binding remains unchanged when the flag is off. The feature still requires the existing local database/SMS/environment gate.

A separate local frontend build directory was also checked before launching alongside the existing dev server:

```text
node .gitnexus/run.cjs impact nextConfig --file apps/web/next.config.mjs --repo shopcity_LP --direction upstream
```

| Symbol       | Risk       | Impacted symbols | Direct dependants | Affected processes |
| ------------ | ---------- | ---------------: | ----------------: | -----------------: |
| `nextConfig` | LOW, exact |                0 |                 0 |                  0 |

The environment-controlled build directory will be used only for this isolated local runtime; the default `.next` directory remains unchanged.

### 2026-10-08 — Exact Tailscale origin for local cashier test sessions

GitNexus was refreshed after its local FTS index reported corruption (repair succeeded and a full re-index completed). The following upstream impacts were then run before changing the cashier test-session origin check and HTTPS cookie behavior:

```text
node .gitnexus/run.cjs impact createLocalCashierTestSession --file src/modules/auth/auth.service.ts --repo shopcity_LP --direction upstream
node .gitnexus/run.cjs impact isLocalCashierTestSessionEnabledFromConfig --file src/config/local-cashier-test-session.ts --repo shopcity_LP --direction upstream
node .gitnexus/run.cjs impact localCashierTestSession --file src/modules/auth/auth.controller.ts --repo shopcity_LP --direction upstream
node .gitnexus/run.cjs impact setSessionCookies --file src/modules/auth/auth.controller.ts --repo shopcity_LP --direction upstream
node .gitnexus/run.cjs impact envValidationSchema --file src/config/env.validation.ts --repo shopcity_LP --direction upstream
```

| Symbol                                       | Risk       | Impacted symbols | Direct dependants | Affected processes                                 |
| -------------------------------------------- | ---------- | ---------------: | ----------------: | -------------------------------------------------- |
| `AuthService.createLocalCashierTestSession`  | LOW, exact |                1 |                 1 | 1 local cashier test-session flow                  |
| `isLocalCashierTestSessionEnabledFromConfig` | LOW, exact |                9 |                 3 | local-session/refresh paths                        |
| `AuthController.localCashierTestSession`     | LOW, exact |                0 |                 0 | 0                                                  |
| `AuthController.setSessionCookies`           | LOW, exact |                4 |                 4 | login, WebAuthn completion, smoke session, refresh |
| `envValidationSchema`                        | LOW, exact |                0 |                 0 | 0                                                  |

The shared local-session config helper will retain its existing behavior; the exact Tailscale origin check is added only to the local cashier-session creation path. Existing cookie call sites keep their defaults; only the HTTPS Tailscale local-test response opts into Secure cookies.

### 2026-10-08 — Supervisor overview reference presentation proposal

Proposal-time upstream impact for the Supervisor overview route:

```text
node .gitnexus/run.cjs impact SupervisorPage -r shopcity_LP -f 'apps/web/app/(shell)/supervisor/page.tsx' --include-tests
```

| Symbol           | Risk       | Impacted symbols | Direct dependants | Affected processes |
| ---------------- | ---------- | ---------------: | ----------------: | -----------------: |
| `SupervisorPage` | LOW, exact |                0 |                 0 |                  0 |

GitNexus found no upstream dependants or affected processes. Scope is the page presentation and its focused frontend tests; shared shell navigation, scanner lookup context, and dedicated Supervisor routes remain unchanged. The initial implementation incorrectly embedded the supplied SVGs; this follow-up corrects the spec to require semantic HTML/CSS modeled on the SVGs, with their sample metrics/rows clearly illustrative and never presented as live operational data.

### 2026-10-08 — Supervisor overview live reporting

Proposal-time upstream impact was run for the overview route and each existing approval-list method that may gain an additive count/projection:

```text
npm run proposal:impact -- --file 'apps/web/app/(shell)/supervisor/page.tsx' SupervisorPage
npm run proposal:impact -- --file src/modules/approvals/approvals.controller.ts listApprovals
npm run proposal:impact -- --file src/modules/approvals/approvals.service.ts listApprovals
npm run proposal:impact -- --uid 'Method:src/modules/loyalty/loyalty.service.ts:LoyaltyService.listApprovals#4'
```

| Symbol                              | Risk       | Impacted symbols | Direct dependants | Affected processes / modules   |
| ----------------------------------- | ---------- | ---------------: | ----------------: | ------------------------------ |
| `SupervisorPage`                    | LOW, exact |                0 |                 0 | 0                              |
| `ApprovalsController.listApprovals` | LOW, exact |                1 |                 1 | 0                              |
| `ApprovalsService.listApprovals`    | LOW, exact |                4 |                 3 | 0 processes; Pagination module |
| `LoyaltyService.listApprovals`      | LOW, exact |                6 |                 2 | 0 processes; Pagination module |

No HIGH/CRITICAL result. Existing reporting and approvals endpoints enforce caller scope. Planned changes are limited to using the branch-scoped executive snapshot, optionally counting filtered approvals for the overview, and adding scoped customer/requester display fields. No execution flows are indexed.

### 2026-10-08 — Supervisor overview approvals pagination

Proposal-time upstream impact for the Supervisor overview route:

```text
npm run proposal:impact -- --file 'apps/web/app/(shell)/supervisor/page.tsx' SupervisorPage
```

| Symbol           | Risk       | Impacted symbols | Direct dependants | Affected processes |
| ---------------- | ---------- | ---------------: | ----------------: | -----------------: |
| `SupervisorPage` | LOW, exact |                0 |                 0 |                  0 |

Pagination is limited to the existing cursor-based, branch-authorized approvals API. No upstream dependants or execution flows are indexed; no API authorization or reporting logic is in scope.

### 2026-10-08 — Supervisor overview full-queue approvals search

Proposal-time upstream impact for server-side search across the pending approval queue:

```text
npm run proposal:impact -- --file 'apps/web/app/(shell)/supervisor/page.tsx' SupervisorPage
npm run proposal:impact -- --file src/modules/approvals/approvals.controller.ts listApprovals
npm run proposal:impact -- --file src/modules/approvals/approvals.service.ts listApprovals
npm run proposal:impact -- --uid 'Method:src/modules/loyalty/loyalty.service.ts:LoyaltyService.listApprovals#4'
```

| Symbol                              | Risk       | Impacted symbols | Direct dependants | Affected processes / modules   |
| ----------------------------------- | ---------- | ---------------: | ----------------: | ------------------------------ |
| `SupervisorPage`                    | LOW, exact |                0 |                 0 | 0                              |
| `ApprovalsController.listApprovals` | LOW, exact |                1 |                 1 | 0                              |
| `ApprovalsService.listApprovals`    | LOW, exact |                4 |                 3 | 0 processes; Pagination module |
| `LoyaltyService.listApprovals`      | LOW, exact |                6 |                 2 | 0 processes; Pagination module |

No HIGH/CRITICAL risk or execution flows are indexed. The planned API filter must be applied within the existing caller-authorized tenant/branch scope before cursor pagination, without changing decision behavior.

### 2026-10-08 — Supervisor overview pagination alignment

Proposal-time upstream impact for the Supervisor overview presentation adjustment:

```text
npm run proposal:impact -- --file 'apps/web/app/(shell)/supervisor/page.tsx' SupervisorPage
```

| Symbol           | Risk       | Impacted symbols | Direct dependants | Affected processes |
| ---------------- | ---------- | ---------------: | ----------------: | -----------------: |
| `SupervisorPage` | LOW, exact |                0 |                 0 |                  0 |

The pagination CSS is style-only and has no indexed symbol impact. The change is limited to right-aligning the navigation group and using accessible icon-only Previous/Next controls.

### 2026-10-08 — Supervisor transaction table and dialog reference alignment

Upstream impact for matching the supplied transaction table and transaction-dialog references:

```text
npm run proposal:impact -- --file apps/web/components/workflows/supervisor-transactions-dashboard.tsx SupervisorTransactionsDashboard
npm run proposal:impact -- --file apps/web/components/workflows/supervisor-transactions-dashboard.tsx statusTone
```

| Symbol                            | Risk       | Impacted symbols | Direct dependants |               Affected processes |
| --------------------------------- | ---------- | ---------------: | ----------------: | -------------------------------: |
| `SupervisorTransactionsDashboard` | LOW, exact |                2 |                 2 | 1 (`SupervisorTransactionsPage`) |
| `statusTone`                      | LOW, exact |                3 |                 1 | 1 (`SupervisorTransactionsPage`) |

Scope is limited to the Supervisor transaction route's table and selected-transaction presentation. Existing branch authorization, authoritative detail verification, and reversal behavior remain unchanged; only fields returned by the current API will be displayed.

### 2026-10-08 — Supervisor transaction filters and table columns

Upstream impact before extending the receipt-search contract with status, staff, and minimum-receipt-amount filters and reference-aligned data columns:

```text
npm run proposal:impact -- --file src/modules/loyalty/loyalty.service.ts searchTransactionsByReceipt
npm run proposal:impact -- --file src/modules/loyalty/loyalty.controller.ts searchTransactionsByReceipt
npm run proposal:impact -- --file apps/web/components/workflows/supervisor-transactions-dashboard.tsx SupervisorTransactionsDashboard
npm run proposal:impact -- --file src/modules/loyalty/loyalty.service.ts SupervisorTransactionSearchItem
```

| Symbol                                          | Risk          | Impacted symbols | Direct dependants | Affected processes               |
| ----------------------------------------------- | ------------- | ---------------: | ----------------: | -------------------------------- |
| `LoyaltyService.searchTransactionsByReceipt`    | LOW, exact    |                1 |                 1 | 0                                |
| `LoyaltyController.searchTransactionsByReceipt` | LOW, exact    |                0 |                 0 | 0                                |
| `SupervisorTransactionsDashboard`               | LOW, exact    |                2 |                 2 | 1 (`SupervisorTransactionsPage`) |
| `SupervisorTransactionSearchItem`               | MEDIUM, exact |               23 |                13 | 0                                |

No HIGH/CRITICAL risk or execution flows were reported. The MEDIUM contract blast radius is the service module's broader import graph; the focused endpoint is Supervisor-only and will continue to enforce session tenant/branch scope before applying filters and cursor pagination. The table will expose only the branch-authorized customer name (no customer contact details); unsupported eligibility was initially marked unavailable rather than inferred.

### 2026-10-09 — Omit unsupported transaction eligibility column

Upstream impact for removing the always-unavailable Eligible column from the Supervisor transaction table:

```text
npm run proposal:impact -- --file apps/web/components/workflows/supervisor-transactions-dashboard.tsx SupervisorTransactionsDashboard
```

| Symbol                            | Risk       | Impacted symbols |                                Direct dependants | Affected processes |
| --------------------------------- | ---------- | ---------------: | -----------------------------------------------: | ------------------ |
| `SupervisorTransactionsDashboard` | LOW, exact |                1 | 1 (`supervisor-transactions-dashboard.spec.tsx`) | 0                  |

No API, database, or execution-flow impact. The table will omit the column until the product defines an authoritative eligibility amount; it will not infer one from purchase amount or balance.

### 2026-10-09 — Optimize login background delivery

Upstream impact before adding a page-scoped preload for the optimized decorative login background:

```text
node scripts/gitnexus.cjs impact LoginPage -r shopcity_LP --file 'apps/web/app/(auth)/login/page.tsx' --include-tests
```

| Symbol      | Risk       | Impacted symbols | Direct dependants | Affected processes |
| ----------- | ---------- | ---------------: | ----------------: | ------------------ |
| `LoginPage` | LOW, exact |                0 |                 0 | 0                  |

The change is limited to the public login route and its decorative asset; authentication, role routing, and session behavior are unchanged.

### 2026-10-09 — Transaction status column and badge colors

Upstream impact for renaming the result heading and assigning distinct confirmed/reversed badge tones:

```text
node scripts/gitnexus.cjs impact SupervisorTransactionsDashboard -r shopcity_LP --file apps/web/components/workflows/supervisor-transactions-dashboard.tsx --include-tests
node scripts/gitnexus.cjs impact statusTone -r shopcity_LP --file apps/web/components/workflows/supervisor-transactions-dashboard.tsx --include-tests
```

| Symbol                            | Risk       | Impacted symbols | Direct dependants | Affected processes               |
| --------------------------------- | ---------- | ---------------: | ----------------: | -------------------------------- |
| `SupervisorTransactionsDashboard` | LOW, exact |                1 |                 1 | 0                                |
| `statusTone`                      | LOW, exact |                2 |                 1 | 1 (`SupervisorTransactionsPage`) |

The change is presentation-only. It does not change supported outcomes, API status values, transaction data, or reversal policy.

### 2026-10-09 — Transaction pagination and refresh

Upstream impact before aligning the Supervisor transaction cursor pager and adding current-page refresh:

```text
node scripts/gitnexus.cjs impact SupervisorTransactionsDashboard -r shopcity_LP --file apps/web/components/workflows/supervisor-transactions-dashboard.tsx --include-tests
```

| Symbol                            | Risk       | Impacted symbols | Direct dependants | Affected processes |
| --------------------------------- | ---------- | ---------------: | ----------------: | ------------------ |
| `SupervisorTransactionsDashboard` | LOW, exact |                1 |                 1 | 0                  |

Refresh reuses the existing authenticated, branch-scoped query with applied filters and the current cursor; no API, database, or reversal behavior changes. The customer workspace in this checkout has no pager, so the visual treatment follows the existing compact Supervisor overview pager without claiming a total page count.

### 2026-10-09 — Right-align transaction refresh and pager

Upstream impact before adjusting the Supervisor transaction header and pagination alignment:

```text
node scripts/gitnexus.cjs impact SupervisorTransactionsDashboard -r shopcity_LP --file apps/web/components/workflows/supervisor-transactions-dashboard.tsx --include-tests
```

| Symbol                            | Risk       | Impacted symbols | Direct dependants | Affected processes |
| --------------------------------- | ---------- | ---------------: | ----------------: | ------------------ |
| `SupervisorTransactionsDashboard` | LOW, exact |                1 |                 1 | 0                  |

This is a route-scoped visual adjustment; query, cursor, and authorization behavior remain unchanged.

### 2026-10-09 — Remove transaction hint and darken pagination

Upstream impact before removing the initial status sentence and changing pagination text/icon contrast:

```text
node scripts/gitnexus.cjs impact SupervisorTransactionsDashboard -r shopcity_LP --file apps/web/components/workflows/supervisor-transactions-dashboard.tsx --include-tests
```

| Symbol                            | Risk       | Impacted symbols | Direct dependants | Affected processes |
| --------------------------------- | ---------- | ---------------: | ----------------: | ------------------ |
| `SupervisorTransactionsDashboard` | LOW, exact |                1 |                 1 | 0                  |

Only the Supervisor transactions presentation and its component test are affected; search and cursor behavior remain unchanged.

### 2026-10-09 — Specify default transaction date ordering

Upstream impacts before documenting and testing the existing newest-first receipt-search order:

```text
node scripts/gitnexus.cjs impact searchTransactionsByReceipt -r shopcity_LP --file src/modules/loyalty/loyalty.service.ts --include-tests
node scripts/gitnexus.cjs impact SupervisorTransactionsDashboard -r shopcity_LP --file apps/web/components/workflows/supervisor-transactions-dashboard.tsx --include-tests
```

| Symbol                                       | Risk       | Impacted symbols |                                   Direct dependants | Affected processes |
| -------------------------------------------- | ---------- | ---------------: | --------------------------------------------------: | ------------------ |
| `LoyaltyService.searchTransactionsByReceipt` | LOW, exact |                1 | 1 (`LoyaltyController.searchTransactionsByReceipt`) | 0                  |
| `SupervisorTransactionsDashboard`            | LOW, exact |                1 |    1 (`supervisor-transactions-dashboard.spec.tsx`) | 0                  |

The service already orders by `effectiveAt DESC, id DESC`, and the cursor predicate follows the same order. The UI preserves response order; this follow-up codifies those guarantees without changing production query behavior.

### 2026-10-09 — Load all branch transactions by default

Upstream impacts before making receipt-number filtering optional and adding an initial branch-scoped list request:

```text
node scripts/gitnexus.cjs impact SupervisorTransactionsDashboard -r shopcity_LP --file apps/web/components/workflows/supervisor-transactions-dashboard.tsx --include-tests
node scripts/gitnexus.cjs impact searchTransactionsByReceipt -r shopcity_LP --file src/modules/loyalty/loyalty.service.ts --include-tests
node scripts/gitnexus.cjs impact searchTransactionsByReceipt -r shopcity_LP --file src/modules/loyalty/loyalty.controller.ts --include-tests
```

| Symbol                                          | Risk       | Impacted symbols |                                   Direct dependants | Affected processes |
| ----------------------------------------------- | ---------- | ---------------: | --------------------------------------------------: | ------------------ |
| `SupervisorTransactionsDashboard`               | LOW, exact |                1 |    1 (`supervisor-transactions-dashboard.spec.tsx`) | 0                  |
| `LoyaltyService.searchTransactionsByReceipt`    | LOW, exact |                1 | 1 (`LoyaltyController.searchTransactionsByReceipt`) | 0                  |
| `LoyaltyController.searchTransactionsByReceipt` | LOW, exact |                0 |                                                   0 | 0                  |

The change remains within the Supervisor list API and route, preserving session-derived tenant/branch scope, bounded cursor pagination, and the existing reversal flow.

### 2026-10-09 — Remove scope hint and brand shared-shell footers

Upstream impacts before removing the duplicate transaction scope sentence and replacing the desktop/mobile shell branch-timezone footer:

```text
node scripts/gitnexus.cjs impact SupervisorTransactionsDashboard -r shopcity_LP --file apps/web/components/workflows/supervisor-transactions-dashboard.tsx --include-tests
node scripts/gitnexus.cjs impact AppSidebar -r shopcity_LP --file apps/web/components/app-sidebar.tsx --include-tests
node scripts/gitnexus.cjs impact AppShellContent -r shopcity_LP --file apps/web/components/app-shell.tsx --include-tests
```

| Symbol                            | Risk       | Impacted symbols |                                Direct dependants | Affected processes                   |
| --------------------------------- | ---------- | ---------------: | -----------------------------------------------: | ------------------------------------ |
| `SupervisorTransactionsDashboard` | LOW, exact |                1 | 1 (`supervisor-transactions-dashboard.spec.tsx`) | 0                                    |
| `AppSidebar`                      | LOW, exact |                3 |                            1 (`AppShellContent`) | 2 (`ShellLayout`, `AppShellContent`) |
| `AppShellContent`                 | LOW, exact |                2 |                                   1 (`AppShell`) | 1 (`ShellLayout`)                    |

The shell change is presentation-only; the navigation, session bootstrap, and branch/timezone configuration remain untouched outside the removed footer rendering.

### 2026-10-09 — Align OpenAPI integration assertion with optional receipt filter

Upstream impact before correcting the stale contract assertion in `test/openapi.int-spec.ts`:

```text
node scripts/gitnexus.cjs impact buildOpenApiDocument -r shopcity_LP --file src/bootstrap.ts --include-tests
```

| Symbol                 | Risk       | Impacted symbols |          Direct dependants | Affected processes |
| ---------------------- | ---------- | ---------------: | -------------------------: | -----------------: |
| `buildOpenApiDocument` | LOW, exact |                1 | `test/openapi.int-spec.ts` |                  0 |

The integration assertion now verifies that `receiptNumber` is optional, matching the branch transaction list contract.

### 2026-09-30 — Fraud review results presentation

Proposal-time upstream impact was run for the shared fraud panel and both route components:

```text
npm run proposal:impact -- --file apps/web/components/workflows/fraud-flags-panel.tsx FraudFlagsPanel
node scripts/gitnexus.cjs impact SupervisorFraudPage -r shopcity_LP --file apps/web/app/(shell)/supervisor/fraud/page.tsx --include-tests --summary-only
node scripts/gitnexus.cjs impact AdminFraudPage -r shopcity_LP --file apps/web/app/(shell)/admin/fraud/page.tsx --include-tests --summary-only
```

| Symbol                | Risk       | Impacted symbols | Direct dependants | Affected processes                      |
| --------------------- | ---------- | ---------------: | ----------------: | --------------------------------------- |
| `FraudFlagsPanel`     | LOW, exact |                2 |                 2 | `SupervisorFraudPage`, `AdminFraudPage` |
| `SupervisorFraudPage` | LOW, exact |                0 |                 0 | 0                                       |
| `AdminFraudPage`      | LOW, exact |                0 |                 0 | 0                                       |

No HIGH/CRITICAL result. The shared panel presentation change applies to both role routes; existing fraud list scope, filters, CSRF/idempotency protections, selected-case evidence, and decision endpoint behavior remain preserved. A follow-up refinement adds valid status/severity selects and moves per-case decisions into an accessible dialog; a repeat impact check confirmed the same LOW-risk, two-route blast radius.

### 2026-09-30 — Approval review queue and decision dialog proposal

Proposal-time upstream impacts were run with tests included for the shared approval panel and paginated approval-list path:

```text
node scripts/gitnexus.cjs impact ApprovalsPanel -r shopcity_LP --file apps/web/components/workflows/approvals-panel.tsx --include-tests --summary-only
node scripts/gitnexus.cjs impact listApprovals -r shopcity_LP --file src/modules/approvals/approvals.controller.ts --include-tests --summary-only
node scripts/gitnexus.cjs impact listApprovals -r shopcity_LP --file src/modules/approvals/approvals.service.ts --include-tests --summary-only
node scripts/gitnexus.cjs impact listApprovals -r shopcity_LP --file src/modules/loyalty/loyalty.service.ts --include-tests --summary-only
```

| Symbol                              | Risk       | Impacted symbols | Direct dependants | Affected processes                              |
| ----------------------------------- | ---------- | ---------------: | ----------------: | ----------------------------------------------- |
| `ApprovalsPanel`                    | LOW, exact |                2 |                 2 | `SupervisorApprovalsPage`, `AdminApprovalsPage` |
| `ApprovalsController.listApprovals` | LOW, exact |                0 |                 0 | 0                                               |
| `ApprovalsService.listApprovals`    | LOW, exact |                3 |                 3 | 1 (`ApprovalsController.listApprovals`)         |
| `LoyaltyService.listApprovals`      | LOW, exact |                5 |          2 direct | 1 (`listApprovals`)                             |
| `SupervisorApprovalsPage`           | LOW, exact |                0 |                 0 | 0                                               |
| `AdminApprovalsPage`                | LOW, exact |                0 |                 0 | 0                                               |

No HIGH/CRITICAL result. Because `ApprovalsPanel` is shared, changes affect both Supervisor and Admin approval routes. Existing approval authorization, tenant/branch scope, cursor ordering, decision/idempotency semantics, and backend financial authority must remain intact. The current UI filters only the fetched cursor page and truncates rendered rows, while the API list does not accept status filters; an accurate historical filter must therefore be applied server-side before cursor pagination. No code changes had been made when this impact was recorded.

### 2026-09-29 — Supervisor receipt search and reversal dialog proposal

Proposal-time upstream impacts with tests included were run before drafting the Supervisor receipt-search UI and read-only API:

```text
npm run proposal:impact -- --file apps/web/components/workflows/transaction-workspace.tsx TransactionWorkspace
npm run proposal:impact -- --file apps/web/components/workflows/transaction-dashboard.tsx TransactionDashboard
npm run proposal:impact -- --file apps/web/app/(shell)/supervisor/transactions/page.tsx SupervisorTransactionsPage
npm run proposal:impact -- --file src/modules/loyalty/loyalty.controller.ts LoyaltyController
npm run proposal:impact -- --file src/modules/loyalty/loyalty.service.ts LoyaltyService
```

| Symbol                       | Risk          | Impacted symbols | Direct dependants | Affected processes                                        |
| ---------------------------- | ------------- | ---------------: | ----------------: | --------------------------------------------------------- |
| `TransactionWorkspace`       | LOW, exact    |                3 |                 3 | 2 (`AdminTransactionsPage`, `SupervisorTransactionsPage`) |
| `TransactionDashboard`       | LOW, exact    |                2 |                 2 | 1 (`CashierTransactionsPage`)                             |
| `SupervisorTransactionsPage` | LOW, exact    |                0 |                 0 | 0                                                         |
| `LoyaltyController`          | LOW, exact    |                6 |                 1 | 0                                                         |
| `LoyaltyService`             | MEDIUM, exact |               21 |                12 | 0                                                         |

The cashier list is not a safe Supervisor data source: it is CASHIER-only and limited to the logged-in cashier's current-day receipts; the Supervisor cashier-activity report is aggregate data. Keep both contracts unchanged. Implement only a new bounded receipt-number read query under authenticated Supervisor branch scope, return stable ledger-entry IDs, and retain authoritative detail/reversal checks. Add tests for branch isolation and bounded results; no HIGH/CRITICAL proposal-time impact was found. No code changes had been made when this impact was recorded.

### 2026-09-29 — Supervisor overview greeting and card cleanup proposal

Proposal-time upstream impact with tests included was run before drafting this Supervisor landing-page change:

```text
npm run proposal:impact -- --file apps/web/app/(shell)/supervisor/page.tsx SupervisorPage
```

| Symbol           | Risk       | Impacted symbols | Direct dependants | Affected processes |
| ---------------- | ---------- | ---------------: | ----------------: | -----------------: |
| `SupervisorPage` | LOW, exact |                0 |                 0 |                  0 |

GitNexus indexed no upstream dependants/processes for the route component. Scope is limited to the Supervisor overview composition and tests that currently assume review panels live on `/supervisor`; the dedicated approvals, fraud, reports, customer, card, and transaction routes remain intact. Preserve the overview's scanner lookup context, shared shell navigation, authorization, and operational route behavior. No backend/API or data changes are planned.

### 2026-09-29 — Supervisor card-assignment eligibility dialog proposal

Proposal-time upstream impact was run for the assignment workspace before drafting this focused UI change:

```text
npm run proposal:impact -- --file apps/web/components/workflows/supervisor-card-assignment.tsx SupervisorCardAssignment
```

| Symbol                     | Risk       | Impacted symbols | Direct dependants | Affected process      |
| -------------------------- | ---------- | ---------------: | ----------------: | --------------------- |
| `SupervisorCardAssignment` | LOW, exact |                4 |                 1 | `SupervisorCardsPage` |

The impact is contained in the Supervisor `Workflows` module. The page route is the sole direct process caller; the change is limited to the Assign card tab's layout and selection/eligibility presentation. Existing authoritative detail loading, assignment contract, idempotency, and card serial review remain in scope as invariants; no backend, RBAC, or persistence change is planned.

### 2026-09-29 — Branch-owned card serial inventory and automatic assignment proposal

Proposal-time upstream impacts were run with tests included for the affected issuance and identity surfaces:

```text
npm run proposal:impact -- --file src/modules/customers/customers.service.ts createCustomer
npm run proposal:impact -- --file src/modules/cards/cards.service.ts createCard
npm run proposal:impact -- --file src/modules/cards/cards.service.ts replaceCard
npm run proposal:impact -- --file src/common/card-identity.ts normalizeCardSerial
```

| Symbol                | Risk                | Impacted symbols | Direct dependants | Affected processes  |
| --------------------- | ------------------- | ---------------: | ----------------: | ------------------- |
| `createCustomer`      | LOW, exact          |                4 |                 4 | 0                   |
| `createCard`          | LOW, exact          |                3 |                 3 | 0                   |
| `replaceCard`         | LOW, exact          |                3 |                 3 | 0                   |
| `normalizeCardSerial` | **CRITICAL, exact** |               31 |                 9 | 1 (`processRecord`) |

`normalizeCardSerial` reaches Cards, Loyalty, Offline-sync, Customers, and Redemptions. Any format-policy change requires explicit cross-role/process regression coverage; avoid changing this shared function as part of a branch-only pilot without first warning and scoping the migration. The initial pilot should keep allocation branch-local and serial history immutable. No code changes were made during this impact review.

### 2026-09-29 — Supervisor customer management dialog proposal

Ran proposal-time upstream impact with tests included for the Manage Customers surface:

```text
npm run proposal:impact -- --file apps/web/components/workflows/supervisor-customer-workflows.tsx ManageCustomers
```

| Symbol            | Risk       | Impacted symbols | Direct dependants | Affected process          |
| ----------------- | ---------- | ---------------: | ----------------: | ------------------------- |
| `ManageCustomers` | LOW, exact |                3 |                 1 | `SupervisorCustomersPage` |

The indexed blast radius is limited to the Supervisor customer route and `Workflows` module. The implementation keeps the change in this route-local workspace/dialog and verifies selected-ID detail loading, profile/status refreshes, and responsive behavior with focused Jest and Playwright coverage.

### 2026-09-29 — Customer registration consent capture proposal

Ran proposal-time upstream impact with tests included before drafting the consent contract change:

```text
npm run proposal:impact -- --file src/modules/customers/customers.service.ts createCustomer
npm run proposal:impact -- --file src/modules/customers/customers.controller.ts createCustomer
npm run proposal:impact -- --file src/modules/customers/customers.dto.ts CreateCustomerDto
npm run proposal:impact -- --file apps/web/components/workflows/customer-registration-flow.tsx CustomerRegistrationFlow
```

| Symbol                               | Risk       |      Impacted symbols | Direct dependants | Affected processes |
| ------------------------------------ | ---------- | --------------------: | ----------------: | -----------------: |
| `CustomersService.createCustomer`    | LOW, exact |                     4 |                 4 |                  0 |
| `CustomersController.createCustomer` | LOW, exact | 0 (unresolved target) |                 0 |                  0 |
| `CreateCustomerDto`                  | LOW, exact |                     3 |                 1 |                  0 |
| `CustomerRegistrationFlow`           | LOW, exact |                     3 |                 3 |                  2 |

No HIGH/CRITICAL proposal-time finding for the service/DTO/flow; `CustomerWorkspace` was separately found HIGH at 4 impacted symbols, 4 direct dependants, and 3 processes, and `RegisterCustomer` LOW at 3 impacted symbols, 1 direct dependant, and 1 process. Post-implementation `detect-changes --repo shopcity_LP` reports 26 changed files, 44 symbols, 29 processes, CRITICAL aggregate risk; affected flows include SupervisorCustomersPage, AdminCardsPage, AdminCustomersPage, and CashierCustomersPage via the shared workspace. This broad graph blast radius is expected from consent-enabling all customer-creation call sites but requires role regression checks. The controller symbol is unresolved in the proposal index and must be treated as unknown until direct call-site and route tests are checked. Scope includes tenant-scoped append-only consent written atomically with customer/card creation, required loyalty consent, optional marketing opt-in, versioned copy, generated API contract, and registration UI. Migration remains additive; no historical consent is backfilled or inferred. Preserve unrelated dirty changes.

### 2026-09-28 — Supervisor customer-selection preview modal

The required proposal-time impact commands were run after a successful full GitNexus index rebuild:

```text
npm run proposal:impact -- --file apps/web/components/workflows/supervisor-customer-workflows.tsx ManageCustomers
npm run proposal:impact -- --file apps/web/components/workflows/supervisor-card-assignment.tsx SupervisorCardAssignment
```

| Symbol                     | Risk       | Impacted symbols | Direct dependants | Affected process          |
| -------------------------- | ---------- | ---------------: | ----------------: | ------------------------- |
| `ManageCustomers`          | LOW, exact |                3 |                 1 | `SupervisorCustomersPage` |
| `SupervisorCardAssignment` | LOW, exact |                4 |                 1 | `SupervisorCardsPage`     |

Both targets are contained in the Supervisor `Workflows` module; no HIGH/CRITICAL findings. The incremental index refresh first failed because the local FTS index was inconsistent; the repo-local GitNexus CLI's forced full rebuild succeeded before these impacts were recorded. The proposal remains Supervisor-specific and reuses the existing dialog primitive and authoritative customer detail requests; no shared components, API, role policy, or persistence behavior are in scope.

### 2026-09-27 — Supervisor card artwork identification

Before drafting the focused visual proposal, the required proposal-time impact command was run:

```text
npm run proposal:impact -- --file apps/web/components/workflows/supervisor-card-management.tsx SupervisorCardManagement
```

`SupervisorCardManagement`: **LOW**, exact, 4 impacted symbols, 2 direct dependants, 1 affected process (`SupervisorCardsPage`), and 1 affected module (`Workflows`). A detailed context check localized consumers to the route's management tests and Supervisor card-management flows. No HIGH/CRITICAL result. Scope remains a Supervisor-only visual preview using the already-authorized live card serial, status, and customer name; no API, shared workspace, lifecycle, role, or data changes.

### 2026-09-27 — Review 80 approved Supervisor/Admin card-management lookup

The operator authorized a narrowly bounded tenant-scoped read-only management lookup API. The proposal impact command was invoked:

```text
npm run proposal:impact -- --file src/modules/cards/cards.service.ts CardsService.lookupCard
```

The index FTS refresh was previously broken; exact queries worked. Proposal-time direct `gitnexus impact` evidence:

| Symbol                    | Risk | Impacted symbols |        Direct callers/dependants | Processes | Exact finding                                                                   |
| ------------------------- | ---- | ---------------: | -------------------------------: | --------: | ------------------------------------------------------------------------------- |
| `CardsService.lookupCard` | LOW  |                1 | 1 (`CardsController.lookupCard`) |         — | Direct exact-symbol impact; sole direct caller is `CardsController.lookupCard`. |
| `CardsService`            | LOW  |                5 |                                3 |         0 | Exact class impact; no processes.                                               |
| `CardsController`         | LOW  |                3 |                                1 |         — | Exact controller impact.                                                        |

These are proposal-time bounds, not implementation proof. The implementation must still be reviewed and validated against the approved narrow endpoint contract and its role, tenant, privacy, throttle, and cashier-regression tests.

### 2026-09-26 — Supervisor copy and typography standardization proposal

Proposal-time upstream impact was checked against the refreshed `shopcity_LP` index before drafting the Supervisor change. The repository command was invoked for `SupervisorPage`, and direct exact file-qualified GitNexus impacts were run for the planned route/workspace components.

| Planned symbol                                    | File                                                      |         Risk | Direct dependants | Affected processes | Scope implication                                                                                                                                                                                  |
| ------------------------------------------------- | --------------------------------------------------------- | -----------: | ----------------: | -----------------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SupervisorPage`                                  | `apps/web/app/(shell)/supervisor/page.tsx`                |          LOW |                 0 |                  0 | Dashboard route-local changes.                                                                                                                                                                     |
| `SupervisorApprovalsPage`                         | `apps/web/app/(shell)/supervisor/approvals/page.tsx`      |          LOW |                 0 |                  0 | Route-local page heading/copy.                                                                                                                                                                     |
| `SupervisorFraudPage`                             | `apps/web/app/(shell)/supervisor/fraud/page.tsx`          |          LOW |                 0 |                  0 | Route-local page heading/copy.                                                                                                                                                                     |
| `SupervisorReportsPage`                           | `apps/web/app/(shell)/supervisor/reports/page.tsx`        |          LOW |                 0 |                  0 | Route-local page heading/copy.                                                                                                                                                                     |
| `SupervisorTransactionsPage`                      | `apps/web/app/(shell)/supervisor/transactions/page.tsx`   |          LOW |                 0 |                  0 | Route-local wrapper; `TransactionWorkspace` below is shared.                                                                                                                                       |
| `SupervisorCardsPage` / `SupervisorCustomersPage` | respective supervisor routes                              |          LOW |                 0 |                  0 | Route wrappers; shared workspace below is high-risk.                                                                                                                                               |
| `CustomerWorkspace`                               | `apps/web/components/workflows/customer-workspace.tsx`    | **CRITICAL** |                 5 |                  5 | Direct consumers include Supervisor Cards/Customers, Admin Cards/Customers, and Cashier Customers. Scope any edit to an explicit Supervisor presentation variant and verify other roles unchanged. |
| `ApprovalsPanel`                                  | `apps/web/components/workflows/approvals-panel.tsx`       |     **HIGH** |                 3 |                  3 | Consumers include Supervisor overview/Approvals and Admin Approvals. Prefer route-scoped styles; any shared copy change needs Admin regression coverage.                                           |
| `FraudFlagsPanel`                                 | `apps/web/components/workflows/fraud-flags-panel.tsx`     |     **HIGH** |                 3 |                  3 | Consumers include Supervisor overview/Fraud and Admin Fraud. Prefer route-scoped styles; any shared copy change needs Admin regression coverage.                                                   |
| `ReportsWorkspace`                                | `apps/web/components/workflows/reports-workspace.tsx`     |     **HIGH** |                 4 |                  4 | Consumers include Supervisor overview/Reports and Admin Operations/Reports. Prefer route-scoped styles; any shared copy change needs Admin regression coverage.                                    |
| `TransactionWorkspace`                            | `apps/web/components/workflows/transaction-workspace.tsx` |          LOW |                 2 |                  2 | Consumers are Supervisor Transactions and Admin Transactions; preserve default Admin presentation if a Supervisor-only variant is added.                                                           |

**HIGH/CRITICAL findings were reported to the operator before implementation.** The change must not alter authorization, data scope, reporting meanings, approval/fraud/transaction actions, or other workflow behavior. Styling should be scoped to Supervisor route wrappers; shared components are only in scope for explicitly gated presentation variants with role-regression tests.

### 2026-09-25 — Sync Queue constrained-width header follow-up

Before updating the active Sync Queue OpenSpec and its responsive header, the proposal-time impact command was run:

```text
npm run proposal:impact -- --file apps/web/app/(shell)/cashier/sync/page.tsx CashierSyncPage
```

`CashierSyncPage`: **LOW**, exact, zero upstream dependants and zero affected processes. The initial follow-up stacks `.cashier-sync-header` at constrained widths. The additional phone-width correction is scoped to `.cashier-sync-queue-header` and `.cashier-sync-filters`; shell navigation, sync handlers, state values, and API interactions remain out of scope. Responsive coverage checks 375px full-width filters, 1080px stacked header, and 1440px two-column header.

### 2026-09-23 — Review 78 prototype-first reconstruction proposal impact

Before updating `openspec/changes/repo-review-78-prototype-first-frontend-reconstruction`, the required proposal-time command was run:

```text
npm run proposal:impact -- --file apps/web/components/app-topbar.tsx AppTopbar
```

`AppTopbar`: **LOW**, exact, 4 impacted symbols, 1 direct dependant, 2 affected processes (`ShellLayout`, `AppShellContent`), and 1 affected module (`Components`). This is documentation-only proposal work; no source symbol was edited. The audit separately records `CashierWorkflowRoute` as **HIGH**, so any future route JSX edit must rerun exact upstream impact and obtain review before editing.

### 2026-09-23 — Review 78b Phase 4 implementation impact

Before Phase 4 source edits, exact upstream GitNexus impact was run with tests included:

```text
node scripts/gitnexus.cjs impact -r shopcity_LP --summary-only --include-tests --file apps/web/components/workflows/use-customer-registration-controller.ts useCustomerRegistrationController
```

`useCustomerRegistrationController`: **CRITICAL**, 7 impacted symbols, 1 direct dependant, 5 affected processes, and 1 affected module. Direct/indirect route consumers are `SupervisorCustomersPage`, `AdminCustomersPage`, `CashierCustomersPage`, `SupervisorCardsPage`, and `AdminCardsPage`. The controller edit is limited to preserving one logical registration idempotency key across uncertain retries; customer/card/auth contracts remain unchanged.

The new `CustomerRegistrationFlow` target was not yet indexed (`impactedCount: 0`, risk `UNKNOWN`); local route/type/test coverage is used for this new symbol.

The required pre-edit impact for `CustomerWorkspace` was also run:

```text
node scripts/gitnexus.cjs impact -r shopcity_LP --summary-only --include-tests --file apps/web/components/workflows/customer-workspace.tsx CustomerWorkspace
```

`CustomerWorkspace`: **CRITICAL**, 6 impacted symbols, 6 direct dependants, 5 affected processes, and 1 affected module (`AdminCardsPage`, `CashierCustomersPage`, `SupervisorCardsPage`, `AdminCustomersPage`, `SupervisorCustomersPage`). No `CustomerWorkspace` edit is authorized or made in Phase 4; the focused registration flow composes the existing controller separately.

### 2026-09-19 — Review 73: `unify-cashier-design-system`

Planning baseline: `workflow-states-implementation` at `8d9eb98`, with existing dirty-tree changes preserved. Refreshed the index using `npm run gitnexus:analyze`; GitNexus status reports current HEAD. Ran `npm run proposal:impact -- --file <path> <symbol>` before drafting. Direction is upstream and tests are included by the script.

| Symbol                   | File                                                          | Risk         | Upstream symbols | Direct dependants | Processes |
| ------------------------ | ------------------------------------------------------------- | ------------ | ---------------: | ----------------: | --------: |
| `Button`                 | `apps/web/components/ui/button.tsx`                           | **CRITICAL** |               53 |                24 |        29 |
| `CashierWorkflowRoute`   | `apps/web/components/workflows/cashier-transaction-route.tsx` | **HIGH**     |                4 |                 4 |         3 |
| `VerifiedCardLookupStep` | `apps/web/components/workflows/verified-card-lookup-step.tsx` | **HIGH**     |                5 |                 1 |         3 |
| `TransactionDashboard`   | `apps/web/components/workflows/transaction-dashboard.tsx`     | LOW          |                2 |                 2 |         1 |
| `CashierOverviewLookup`  | `apps/web/components/workflows/cashier-overview-lookup.tsx`   | LOW          |                2 |                 2 |         1 |
| `AppShell`               | `apps/web/components/app-shell.tsx`                           | LOW          |                2 |                 2 |         1 |
| `CashierSyncPage`        | `apps/web/app/(shell)/cashier/sync/page.tsx`                  | LOW          |                0 |                 0 |         0 |

`Button` initially returned ambiguous const/function candidates; the authoritative result above uses `npm run proposal:impact -- --file apps/web/components/ui/button.tsx --kind Function Button`. HIGH/CRITICAL risks were explicitly reported before drafting. Workflow impact includes Cashier lookup, earn and redeem entry processes. Button reaches login, all three roles, customer/card/approval/report and operational consumers. CSS inheritance, variables and imports are not bounded by call-graph counts: LOW/zero upstream results do not make route/global-style changes safe without visual and functional coverage.

Required mitigation: phase the token/cascade/primitive migration; preserve controllers, sessions, financial contracts and queue state; test affected non-Cashier consumers; add real-route computed-style plus screenshot/behavior evidence. Re-run impact before editing every actual symbol, including generator/form/dialog helpers not individually analyzed during proposal creation. See `openspec/changes/unify-cashier-design-system/audit.md` and `execution-plan.md`. This entry records proposal analysis, not implementation verification.

Implementation update: the initial presentation/token/Sync slice was applied and GitNexus was re-analyzed. Final `detect-changes --scope all` passed but reports aggregate CRITICAL risk because the dirty tree also contains pre-existing AGENTS/CLAUDE/Admin/Supervisor/config changes. The aggregate must not be attributed solely to this change. The final candidate still requires computed-style conformance, reference review and remaining OpenSpec tasks before acceptance.

| 2026-09-17 | Final prototype adaptation review | CRITICAL (branch comparison) | 102 files / 259 symbols | 66 processes | `detect-changes --scope compare --base-ref master` includes the branch's accumulated historical work, not only the final page-at-a-time commits. Current working-tree modifications are limited to pre-existing AGENTS/CLAUDE files, generated test/build artifacts, screenshots, and caches; no unrelated source files were edited by this adaptation. Focused CashierWorkflowRoute, browser accessibility, workflow, critical-flow, build, lint, typecheck, and targeted Semgrep gates passed. |

| 2026-09-17 | Repo review 71 prototype-exact cashier adaptation | HIGH | 4 | 4 | `CashierWorkflowRoute` affects `CashierEarnPage`, `CashierLookupPage`, and `CashierRedeemPage` across 3 execution processes. Exact GitNexus impact: 4 direct dependants, 3 processes, 1 module. Proceed only with focused route/workflow regression coverage and preserve the extracted business logic while replacing presentational JSX. |

| 2026-09-17 | Prototype integration baseline surfaces | LOW–MEDIUM | 4–22 per symbol | 2–4 | Pre-implementation impact review covered `ConfigurationService` (LOW, 4), `RedemptionPolicyService` (LOW, 22), `LoyaltyService` (MEDIUM, 17), `FraudRulesService` (LOW, 3), and `RedemptionsService` (LOW, 5). Financial policy consumers require focused regression tests; no HIGH/CRITICAL result was returned for this change surface. |

| Date       | Symbol                                                               |     Risk | Impacted | Direct Dependants | Notes                                                                                                                                                                                                                       |
| ---------- | -------------------------------------------------------------------- | -------: | -------: | ----------------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-08-21 | `AppShell`                                                           |      LOW |        2 |                 2 | Role-aware sidebar/workflow routing proposal touches the top-level shell; `ShellLayout` is the indexed process affected, so keep route/auth tests focused on shell composition and workflow navigation.                     |
| 2026-08-21 | `AppShell` / `ApprovalsPanel`                                        |      LOW |        4 |                 4 | Risk cleanup adds mobile drawer focus/close coverage and removes the approvals-panel hook dependency warning; both symbols had LOW impact with direct shell/workflow dependants only.                                       |
| 2026-08-21 | `CashierCustomersPage` / `CashierSyncPage`                           |      LOW |        0 |                 0 | Removed redundant route-local back links in favor of the role-aware shell sidebar; no indexed upstream callers or processes were affected.                                                                                  |
| 2026-07-20 | `RequestThrottleService`                                             |      LOW |        7 |                 3 | Process-local throttling implementation has limited blast radius, but proposal-time work should still treat it as shared infrastructure.                                                                                    |
| 2026-07-20 | `RequestThrottleGuard`                                               |      LOW |        6 |                 2 | Route-level throttling guard affects login/config/card lookup entry points.                                                                                                                                                 |
| 2026-07-20 | `CardsService.updateStatus`                                          |      LOW |        2 |                 2 | Directly affects `CardsController.updateStatus`; verify card-state changes with integration coverage.                                                                                                                       |
| 2026-07-20 | `ConfigurationService.getPublicConfig`                               |      LOW |        2 |                 2 | Directly affects the configuration module; validate inactive-tenant/branch behavior.                                                                                                                                        |
| 2026-07-20 | `seedFoundation`                                                     |      LOW |        2 |                 2 | Bootstrap path is narrow but operationally important; keep proposal-time credential changes explicit.                                                                                                                       |
| 2026-07-20 | `UsersService.createUser`                                            |      LOW |        1 |                 1 | Branch ownership changes flow through the users controller.                                                                                                                                                                 |
| 2026-07-20 | `CustomersService.createCustomer`                                    |      LOW |        2 |                 1 | Branch ownership changes flow through the customers controller.                                                                                                                                                             |
| 2026-07-20 | `CardsService.createCard`                                            |      LOW |        2 |                 1 | Card creation blast radius is small and localized.                                                                                                                                                                          |
| 2026-07-20 | `AuditService.recordWithClient`                                      | CRITICAL |       35 |                15 | Broadest blast radius in the repo; proposal changes touching audit should be treated as high-risk and require explicit review.                                                                                              |
| 2026-07-25 | `RealSmsProvider`                                                    |      LOW |        9 |                 4 | Repo review 17 SMS provider replacement affects the provider implementation and interface-level worker usage.                                                                                                               |
| 2026-07-25 | `createSmsProvider`                                                  |      LOW |        6 |                 3 | Provider factory changes affect worker bootstrap paths `bootstrap` and `bootstrapWorker`.                                                                                                                                   |
| 2026-07-25 | `LoyaltyService.decideApproval`                                      |     HIGH |        7 |                 3 | Approval expiry persistence fix affects receipt approval/rejection and approvals decision processes.                                                                                                                        |
| 2026-07-25 | `ApprovalsController.decideApproval`                                 |      LOW |        0 |                 0 | OpenAPI response schema update has no indexed upstream callers.                                                                                                                                                             |
| 2026-07-25 | `OutboxWorkerRuntime`                                                |   MEDIUM |        8 |                 6 | Worker recovery edits affect worker bootstrap paths and background job recovery behavior.                                                                                                                                   |
| 2026-07-25 | `LoyaltyService.earn`                                                |      LOW |        4 |                 4 | Sprint 2 financial integrity closure changes earn transaction retry/error mapping and affects earn plus receipt capture flows.                                                                                              |
| 2026-07-25 | `ReceiptsController.captureReceipt`                                  |      LOW |        0 |                 0 | Receipt workflow OpenAPI/deprecation surface has no indexed upstream callers.                                                                                                                                               |
| 2026-07-25 | `apiSuccessEnvelopeResponse`                                         |   MEDIUM |       13 |                12 | API governance work touches shared OpenAPI response decorators used across controllers.                                                                                                                                     |
| 2026-07-25 | `isTransactionConflict` (`src/modules/loyalty/loyalty.service.ts`)   |      LOW |        5 |                 1 | Sprint 2 lifecycle closure narrows earn retry classification; affected processes are `earn` and receipt capture via shared earn flow.                                                                                       |
| 2026-07-25 | `isTransactionConflict` (`src/modules/receipts/receipts.service.ts`) |      LOW |        1 |                 1 | Retry classifier narrowing has localized receipt-service impact.                                                                                                                                                            |
| 2026-07-25 | `apiErrorEnvelopeResponses`                                          |   MEDIUM |       28 |                12 | Earn endpoint error contract work may touch shared error-response decorator; prefer endpoint-specific examples to avoid broad behavioral changes.                                                                           |
| 2026-07-25 | `CreditLot` (`prisma/schema.prisma`)                                 |  UNKNOWN |        0 |                 0 | GitNexus did not index Prisma model symbol; proposal treats database migration as high-integrity surface and requires integration coverage.                                                                                 |
| 2026-07-26 | `ReceiptsService`                                                    |      LOW |        3 |                 1 | Repo review 20 cleanup can remove or adapt obsolete receipt orchestration with narrow indexed blast radius.                                                                                                                 |
| 2026-07-26 | `LoyaltyController.earn` (`earn`)                                    |      LOW |        0 |                 0 | Earn endpoint throttling and OpenAPI example cleanup are route-local at the indexed method level.                                                                                                                           |
| 2026-07-26 | `apiErrorEnvelopeResponses`                                          |   MEDIUM |       28 |                12 | Adding 429 documentation touches shared response decorator used by many controllers; prefer additive response support and focused tests.                                                                                    |
| 2026-07-26 | `CustomersService`                                                   |      LOW |        6 |                 4 | Cashier customer response minimization affects customer controller/service reads; require role-specific DTO coverage.                                                                                                       |
| 2026-07-26 | `toPublicCard`                                                       |     HIGH |       11 |                 4 | Cashier PII minimization affects card create/replace/update/lookup flows; proposal must call out compatibility checks and targeted regression tests.                                                                        |
| 2026-07-26 | `CustomersService`                                                   |      LOW |        6 |                 4 | Repo review 21 read-model hardening affects customer read DTO mapping, active-balance projection, and HTTP JSON serialization coverage.                                                                                     |
| 2026-07-26 | `CardsService`                                                       |   MEDIUM |        7 |                 5 | Card lookup balance correction affects cashier card/customer summaries; verify expiry filtering and PII minimization remain intact.                                                                                         |
| 2026-07-26 | `errorCodeFromStatus`                                                |      LOW |        2 |                 1 | Runtime 429 contract fix affects the global exception filter process and should align HTTP errors with OpenAPI `RATE_LIMITED`.                                                                                              |
| 2026-07-26 | `RequestThrottleGuard`                                               |      LOW |        9 |                 2 | Throttle exhaustion contract test may touch shared guard behavior; keep response envelope compatible across throttled routes.                                                                                               |
| 2026-07-26 | `LoyaltyService`                                                     |   MEDIUM |       12 |                 7 | Centralized active-balance reconstruction should align earn/customer/card reads without changing append-only financial history semantics.                                                                                   |
| 2026-07-26 | `LoyaltyLedgerEntry` (`prisma/schema.prisma`)                        |  UNKNOWN |        0 |                 0 | GitNexus did not index Prisma model symbol; Sprint 3 treats ledger schema expansion as high-integrity surface requiring migration and integration coverage.                                                                 |
| 2026-07-26 | `CreditLot` (`prisma/schema.prisma`)                                 |  UNKNOWN |        0 |                 0 | GitNexus did not index Prisma model symbol; controlled lot-balance mutation replaces temporary immutability and requires database invariant coverage.                                                                       |
| 2026-07-26 | `Approval` (`prisma/schema.prisma`)                                  |  UNKNOWN |        0 |                 0 | GitNexus did not index Prisma model symbol; generic approval targets require additive migration, backfill, and upgrade regression coverage.                                                                                 |
| 2026-07-26 | `ActiveBalanceService`                                               |   MEDIUM |       29 |                 8 | Sprint 3 balance reads and allocation planning depend on positive, unexpired lots; no affected processes were indexed, but customer/card/ledger reads need regression coverage.                                             |
| 2026-07-26 | `LoyaltyService`                                                     |   MEDIUM |       14 |                 8 | Sprint 3 transaction reads and existing earn orchestration remain central; avoid weakening append-only earn behavior while adding debit workflows.                                                                          |
| 2026-07-26 | `ApprovalsService`                                                   |      LOW |        8 |                 4 | Generic approval target read/decision surfaces have limited indexed blast radius but require earn approval upgrade compatibility tests.                                                                                     |
| 2026-07-26 | `publishOutboxEvent`                                                 |      LOW |        1 |                 1 | Sprint 3 should reuse transactional outbox publishing without changing queue semantics.                                                                                                                                     |
| 2026-07-26 | `createOutboxQueue`                                                  |      LOW |        5 |                 1 | Queue creation affects worker bootstrap and runtime startup flows; avoid unrelated worker lifecycle changes.                                                                                                                |
| 2026-07-26 | `createOutboxWorker`                                                 |      LOW |        5 |                 1 | Worker creation affects worker bootstrap and runtime startup flows; Sprint 3 SMS/outbox work should preserve recovery behavior.                                                                                             |
| 2026-07-26 | `SmsProvider`                                                        |   MEDIUM |       17 |                 8 | Interface-level SMS impact is lower-bound and touches worker bootstrap flows; new templates must preserve truthful provider states.                                                                                         |
| 2026-07-26 | `RedemptionsService.redeem`                                          |  UNKNOWN |        0 |                 0 | GitNexus did not find the current stub method in the index; index appears stale for redemptions, so implementation must proceed with extra local search and tests.                                                          |
| 2026-07-26 | `ApprovalsService.listApprovals`                                     |      LOW |        2 |                 2 | Repo review 22 approval receipt mapping changes flow through `ApprovalsController.listApprovals`; preserve existing approval list contract.                                                                                 |
| 2026-07-26 | `LoyaltyService.listApprovals`                                       |      LOW |        3 |                 1 | Redemption approval includes may affect the shared loyalty approval listing path used by the approvals module.                                                                                                              |
| 2026-07-26 | `LoyaltyService.decideApproval`                                      |     HIGH |        7 |                 3 | Repo review 22 approval execution changes affect receipt approval/rejection and approvals decision processes; warn before editing this symbol.                                                                              |
| 2026-07-26 | `OutboxWorkerRuntime.createSmsMessageFromOutboxEvent`                |      LOW |        4 |                 1 | SMS ownership generalization affects worker bootstrap and SMS recovery paths; preserve outbox-event idempotency.                                                                                                            |
| 2026-07-26 | `RedemptionsService.redeem`                                          |      LOW |        1 |                 1 | Refreshed after GitNexus re-index; redemption endpoint implementation affects only `RedemptionsController.redeem` directly.                                                                                                 |
| 2026-07-26 | `ApprovalsService.decideApproval`                                    |      LOW |        2 |                 2 | Approval controller decision endpoint remains narrow, but delegates into HIGH-risk `LoyaltyService.decideApproval`.                                                                                                         |
| 2026-07-30 | `PrismaService`                                                      |     HIGH |       69 |                26 | Repo review 23 database analysis found Prisma model names are not indexed, so `PrismaService` is the actionable blast-radius symbol for schema and migration work.                                                          |
| 2026-08-03 | `AuthService`                                                        |      LOW |        6 |                 4 | Repo review 34 device-session and attestation work affects auth session resolution and refresh paths; proceed with focused auth tests.                                                                                      |
| 2026-08-03 | `LoyaltyService.decideApproval` (`decideApproval`)                   |     HIGH |        9 |                 4 | Approval aggregate safety changes affect receipt approve/reject and approval decision processes; warn before editing and add concurrency coverage.                                                                          |
| 2026-08-03 | `ApprovalsService`                                                   |   MEDIUM |        9 |                 5 | Approval list/decision wrapper impact is moderate and delegates into loyalty approval workflows.                                                                                                                            |
| 2026-08-03 | `OutboxWorkerRuntime`                                                |   MEDIUM |        8 |                 6 | SMS payload terminal classification affects worker bootstrap/runtime flows; preserve outbox recovery behaviour.                                                                                                             |
| 2026-08-03 | `SmsProvider`                                                        |   MEDIUM |       17 |                 8 | Interface impact is a lower-bound across provider implementations and worker bootstrap paths; avoid provider API churn while hardening payloads.                                                                            |
| 2026-08-03 | `apiErrorEnvelopeResponses`                                          |     HIGH |       36 |                17 | OpenAPI error contract changes touch many controllers; prefer endpoint-specific examples and avoid broad shared decorator edits unless required.                                                                            |
| 2026-08-03 | `PrismaService`                                                      | CRITICAL |       77 |                30 | Repo review 34 schema/migration surfaces are high blast-radius; use additive migrations, Prisma model edits, and targeted integration coverage instead of shared service behaviour edits.                                   |
| 2026-08-03 | `LoyaltyService`                                                     |   MEDIUM |       15 |                 9 | Ledger/read-model and Adjustment invariant work touches central loyalty service behaviour; preserve append-only financial history.                                                                                          |
| 2026-08-10 | `OfflineSyncService`                                                 |      LOW |        5 |                 3 | Offline replay-hardening is localized to offline sync, but it directly affects the canonical idempotency record and regression coverage.                                                                                    |
| 2026-08-10 | `FraudService`                                                       |      LOW |        4 |                 2 | Fraud evidence hardening is narrow but will change duplicate-attempt evidence and durable evaluation paths.                                                                                                                 |
| 2026-08-10 | `FraudRulesService`                                                  |      LOW |        6 |                 4 | Fraud rule changes remain localized to rule evaluation, but downstream review and outbox handling will need matching tests.                                                                                                 |
| 2026-08-10 | `ReportMaterializerService`                                          |   MEDIUM |       11 |                 6 | Reporting correctness fixes touch the materializer core and can change report totals, liability eligibility, and duplicate-attempt counts.                                                                                  |
| 2026-08-10 | `ReportExportService`                                                |      LOW |        6 |                 4 | Export/refresh changes are narrow but affect durability and any newly exposed report views.                                                                                                                                 |
| 2026-08-10 | `OutboxWorkerRuntime`                                                |   MEDIUM |        8 |                 6 | Durable fraud dispatch touches the shared worker runtime and the bootstrap/worker recovery flow.                                                                                                                            |
| 2026-08-10 | `ReportsController`                                                  |      LOW |        4 |                 2 | Exposing missing report endpoints is route-local but needs contract and RBAC checks.                                                                                                                                        |
| 2026-08-10 | `FraudController`                                                    |      LOW |        3 |                 1 | Fraud review/exposure changes are route-local, with limited direct blast radius.                                                                                                                                            |
| 2026-08-11 | `ReportMaterializerService`                                          |   MEDIUM |       11 |                 6 | Review 42 reporting closure touches the materializer core and can change report totals, watermark filtering, reversal-aware credit math, and tenant-wide locking.                                                           |
| 2026-08-11 | `FraudService`                                                       |      LOW |        4 |                 2 | Review 42 fraud closure is localized but needs post-commit evidence persistence and duplicate-attempt handling coverage.                                                                                                    |
| 2026-08-11 | `OutboxWorkerRuntime`                                                |   MEDIUM |        8 |                 6 | Review 42 fraud delivery lifecycle changes affect worker bootstrap and recovery flows; preserve SMS/outbox behavior while adding terminal fraud processing.                                                                 |
| 2026-08-11 | `FraudBehaviorRuntime`                                               |     HIGH |       17 |                 5 | Review 42 behavioral fraud normalization affects shared job/runtime evaluation paths; keep day-window dedupe and shared wrapper coverage aligned with the outbox worker changes.                                            |
| 2026-08-11 | `ReportMaterializerService`                                          |   MEDIUM |       11 |                 6 | Final-gate reporting closure expands as-of snapshots, tenant-wide isolation, and durable refresh handling; validate report totals and materialization recovery.                                                             |
| 2026-08-11 | `OutboxWorkerRuntime`                                                |   MEDIUM |        8 |                 6 | Final-gate outbox recovery adds durable report refresh handling; preserve existing SMS and fraud recovery behavior while extending replay eligibility.                                                                      |
| 2026-08-11 | `FraudBehaviorRuntime`                                               |     HIGH |       21 |                 5 | Final-gate branch-day normalization is a HIGH-risk surface because it can regroup findings and alter dedupe counts across worker and test paths.                                                                            |
| 2026-08-11 | `OfflineSyncService`                                                 |      LOW |        5 |                 3 | Final-gate offline acceptance coverage is localized but must preserve server-authoritative rejection and exactly-one-effect duplicate races.                                                                                |
| 2026-08-11 | `branchDayWindow`                                                    |  UNKNOWN |        0 |                 0 | New branch-day helper was not indexed yet when impact was checked; covered by unit tests and wired into fraud day-window evaluation.                                                                                        |
| 2026-08-11 | `ReportMaterializerService`                                          |   MEDIUM |       14 |                 8 | Review 43 reporting closure changes historical redemption/SMS snapshot inputs and daily financial totals; verify consistency across all read models.                                                                        |
| 2026-08-11 | `processRecord` (`OfflineSyncService`)                               |      LOW |        3 |                 1 | Review 43 offline replay ownership fix is localized but must prevent follower requests from writing canonical sync attempts after timeout.                                                                                  |
| 2026-08-11 | `mapSmsDispatchResult`                                               |     HIGH |        4 |                 1 | Review 43 SMS evidence preservation is HIGH-risk because worker delivery-state updates affect retry, terminal message state, and historical reporting reconstruction.                                                       |
| 2026-08-12 | `OutboxWorkerRuntime`                                                |   MEDIUM |        8 |                 6 | Review 44 remaining-gap proposal touches report-refresh recovery evidence and GitHub worker/bootstrap certification paths; add focused recovery tests before certifying Sprint 4.                                           |
| 2026-08-12 | `OfflineSyncService`                                                 |      LOW |        5 |                 3 | Review 44 receipt-race evidence tightening is localized to offline sync replay/duplicate semantics and should keep exactly-one-effect guarantees intact.                                                                    |
| 2026-08-12 | `LoyaltyService`                                                     |   MEDIUM |       20 |                12 | Review 44 concurrent receipt loser-outcome assertions still touch the central earn path; verify duplicate/conflict outcomes without weakening receipt uniqueness or append-only ledger rules.                               |
| 2026-08-13 | `PrismaService` (`prisma/schema.prisma`)                             |  UNKNOWN |        0 |                 0 | Sprint 5 proposal-time analysis could not resolve the Prisma schema surface by symbol name; treat schema, migration, and custom SQL work as a high-integrity surface with mandatory integration coverage.                   |
| 2026-08-13 | `ReportMaterializerService`                                          |   MEDIUM |       14 |                 8 | Sprint 5 expiry and pilot reporting work changes authoritative as-of reconstruction and worker-driven materialization; verify expiry liability math and reconciliation views.                                               |
| 2026-08-13 | `OutboxWorkerRuntime`                                                |   MEDIUM |        8 |                 6 | Sprint 5 reminder, observability, and recovery work extends shared worker delivery/recovery behavior; preserve SMS and report-refresh terminal handling.                                                                    |
| 2026-08-13 | `LoyaltyService`                                                     |   MEDIUM |       20 |                12 | Sprint 5 expiry integration touches the central financial orchestration surface and must preserve append-only history, exact lot math, and duplicate protection.                                                            |
| 2026-08-13 | `bootstrap` (`src/worker.ts`)                                        |      LOW |        2 |                 2 | Sprint 5 worker bootstrap additions are localized but affect runtime startup and shutdown ordering for expiry, reminders, and pilot operations signals.                                                                     |
| 2026-08-13 | `envValidationSchema`                                                |      LOW |        1 |                 1 | Sprint 5 reminder worker config extends shared environment validation; keep additive defaults and preserve existing API/worker boot validation.                                                                             |
| 2026-08-13 | `renderSmsMessage`                                                   |   MEDIUM |        8 |                 4 | Sprint 5 reminder template support changes shared SMS rendering/validation behavior and must remain compatible with existing transactional templates.                                                                       |
| 2026-08-13 | `ReportMaterializerService`                                          |   MEDIUM |       14 |                 8 | Sprint 5 phase 4 reporting updates affect worker bootstrap flows and authoritative as-of liability reconstruction; preserve branch/tenant materialization semantics.                                                        |
| 2026-08-13 | `ReportsService`                                                     |   MEDIUM |        8 |                 6 | Sprint 5 reporting surface updates affect executive summary and export reads; keep scope filtering and date validation unchanged.                                                                                           |
| 2026-08-13 | `LoyaltyService`                                                     |   MEDIUM |       20 |                12 | Sprint 5 transaction read-model updates expose expiry evidence through shared ledger reads; preserve existing earn/redeem/adjustment/reversal behavior.                                                                     |
| 2026-08-13 | `LoyaltyController`                                                  |      LOW |        6 |                 1 | Sprint 5 OpenAPI contract updates are additive and localized to transaction read schemas and summaries.                                                                                                                     |
| 2026-08-13 | `ReportsController`                                                  |      LOW |        4 |                 2 | Sprint 5 report contract verification touches route-local reporting endpoints with limited blast radius.                                                                                                                    |
| 2026-08-13 | `AppModule`                                                          |      LOW |        8 |                 1 | Sprint 5 observability wiring adds release metadata and log redaction to shared HTTP logging; keep bootstrap behavior and non-production pretty logging intact.                                                             |
| 2026-08-13 | `envValidationSchema`                                                |      LOW |        0 |                 0 | Sprint 5 observability env additions are additive and should preserve current startup validation defaults for API and worker processes.                                                                                     |
| 2026-08-13 | `ReportsService`                                                     |   MEDIUM |        8 |                 6 | Sprint 5 pilot operations summary adds source-backed operational aggregates and reconciliation signals; preserve RBAC, scope resolution, and read-only behavior.                                                            |
| 2026-08-13 | `AppModule`                                                          |      LOW |        8 |                 1 | Sprint 5 packaging/security work uses release metadata in runtime packaging and should preserve current API bootstrap behavior.                                                                                             |
| 2026-08-13 | `envValidationSchema`                                                |      LOW |        0 |                 0 | Sprint 5 packaging/security env updates remain additive and should not weaken startup validation defaults.                                                                                                                  |
| 2026-08-13 | `ReportsService`                                                     |   MEDIUM |        8 |                 6 | Sprint 5 packaging/security work keeps the pilot operations summary as a read-only admin surface while release verification expands around it.                                                                              |
| 2026-08-13 | `ReportsController`                                                  |      LOW |        4 |                 2 | Sprint 5 packaging/security work keeps reporting route contracts additive while introducing operational release verification around the deployment artifact.                                                                |
| 2026-08-13 | `ExpiryReminderService`                                              |  UNKNOWN |        0 |                 0 | Proposal-time GitNexus lookup could not resolve the exact reminder symbol; reminder revalidation should be treated as a high-integrity transactional surface with targeted integration coverage.                            |
| 2026-08-13 | `validateReadinessDocument`                                          |  UNKNOWN |        0 |                 0 | Proposal-time GitNexus lookup could not resolve the exact readiness-verifier function; hardening the release gate needs direct unit and evidence-path regression coverage.                                                  |
| 2026-08-13 | `CreditExpiryWorkerRuntime`                                          |  UNKNOWN |        0 |                 0 | Proposal-time GitNexus lookup could not resolve the exact worker runtime symbol; worker sweep sequencing should retain existing startup/shutdown coverage while reminder and expiry fixes land.                             |
| 2026-08-13 | `HealthController`                                                   |      LOW |        5 |                 3 | Repo review 46 certification cleanup keeps the readiness endpoint localized, but evidence gating still needs fail-closed regression coverage.                                                                               |
| 2026-08-13 | `initializeSentryIfConfigured`                                       |  UNKNOWN |        0 |                 0 | Proposal-time impact check returned target-not-found; keep Sentry bootstrap hardening covered by direct tests and note that it is not indexed as a named symbol.                                                            |
| 2026-08-13 | `SystemActorService`                                                 |  UNKNOWN |        0 |                 0 | Review 47 optional P2 SYSTEM actor first-creation race was not resolved by GitNexus; if fixed before freeze, cover with direct race/regression tests.                                                                       |
| 2026-08-14 | `MoneyInput`                                                         |  UNKNOWN |        0 |                 0 | Proposal-time impact lookup returned target-not-found for the frontend money parser surface; treat this as a new-surface/index gap and cover with direct financial input tests.                                             |
| 2026-08-14 | `SessionBootstrap`                                                   |  UNKNOWN |        0 |                 0 | Proposal-time impact lookup returned target-not-found for session-gating shell work; treat the frontend shell as a new-surface/index gap and add protected route tests.                                                     |
| 2026-08-14 | `AppShell`                                                           |      LOW |        2 |                 2 | Proposal-time impact lookup resolved the top-level app shell; role navigation and route protection remain a narrow but cross-cutting frontend surface that should be covered with integration tests.                        |
| 2026-08-13 | `SystemActorService.getOrCreate`                                     |  UNKNOWN |        0 |                 0 | Review 47 optional P2 SYSTEM actor first-creation race target was not resolved by GitNexus; treat as unindexed high-integrity worker support surface.                                                                       |
| 2026-08-13 | `HealthController`                                                   |      LOW |        5 |                 3 | Repo review 49 release-certification cleanup keeps readiness fail-closed, but Vercel `/health/ready` still returns 503 DEPENDENCY_UNAVAILABLE and the candidate/deployment evidence chain must be reconciled.               |
| 2026-08-13 | `bootstrap` (`src/worker.ts`)                                        |      LOW |        2 |                 2 | Repo review 49 release-certification cleanup keeps worker startup localized, but the certified release surface still needs the worker runtime alongside the API artifact.                                                   |
| 2026-08-15 | `ConfigurationController`                                            |      LOW |        3 |                 1 | Repo review 51 workflow completion uses public configuration as shell context; keep the backend contract anchor stable while the frontend starts consuming branch, timezone, and policy data.                               |
| 2026-08-15 | `OfflineSyncController`                                              |      LOW |        3 |                 1 | Repo review 51 workflow completion treats offline batch submission as a real reconciliation surface; keep the controller contract stable while the new sync queue UI lands.                                                 |
| 2026-08-15 | `ConfigurationController` / `OfflineSyncController`                  |      LOW |        6 |                 2 | Repo review 51 workflow completion v2 expands the same public-config and sync-queue frontend anchors into a line-by-line exhaustive workflow plan; backend blast radius remains low.                                        |
| 2026-08-15 | `PilotHealthPanel`                                                   |      LOW |        3 |                 3 | Repo review 52 workflow closure fixes exact pilot-health contract mapping; keep the panel aligned with published backend fields and verify the warning/success state logic.                                                 |
| 2026-08-15 | `ReportsWorkspace`                                                   |      LOW |        2 |                 2 | Repo review 52 workflow closure fixes report contract mapping and export behavior; keep the workspace on exact backend summary fields and file-download behavior.                                                           |
| 2026-08-15 | `EarnTransactionForm`                                                |      LOW |        1 |                 1 | Repo review 52 workflow closure adds offline-capture producer behavior and draft/idempotency persistence to the earn form.                                                                                                  |
| 2026-08-15 | `RedeemTransactionForm`                                              |      LOW |        1 |                 1 | Repo review 52 workflow closure fixes redeem basket prefill and limit enforcement; keep basket amount separate from available balance context.                                                                              |
| 2026-08-15 | `SupervisorPage`                                                     |      LOW |        0 |                 0 | Repo review 52 workflow closure treats the supervisor shell wrapper as a route-level gating surface; page symbol is not a blast-radius hotspot but still needs route tests.                                                 |
| 2026-08-22 | `LoginForm`                                                          |      LOW |        1 |                 1 | Frontend stabilization removes raw device-secret persistence from the login form; the direct caller is the login page and the auth flow remains covered by focused browser tests.                                           |
| 2026-08-24 | `CashierPage`                                                        |      LOW |        0 |                 0 | Repo review 57 cashier launcher proposal adds scanner-first entry; GitNexus found no indexed upstream callers or processes.                                                                                                 |
| 2026-08-24 | `AuthService`                                                        |   MEDIUM |        7 |                 5 | Repo review 57 inactivity enforcement and POS provisioning touch auth session creation/resolution; preserve session refresh and device-attestation coverage.                                                                |
| 2026-08-24 | `CardsService`                                                       |   MEDIUM |        7 |                 5 | Repo review 57 cashier lookup contract changes affect card lookup and related callers; preserve branch scope, masked PII, and balance projection tests.                                                                     |
| 2026-08-24 | `ConfigurationService`                                               |      LOW |        5 |                 3 | Expanded repo review 57 scope includes authenticated branch authority and public-config caching; preserve tenant/branch filtering and configuration contract tests.                                                         |
| 2026-08-24 | `nextConfig`                                                         |  UNKNOWN |        0 |                 0 | GitNexus could not resolve the Next.js config symbol; CSP/header changes require direct configuration inspection and browser/security-header verification.                                                                  |
| 2026-08-25 | `CashierPage`                                                        |      LOW |        0 |                 0 | Repo review 58 proposal extends the cashier overview with an on-dashboard scanner/search field and backend-backed today-transaction summary; no indexed upstream callers or processes were affected.                        |
| 2026-08-25 | `ReportsService`                                                     |   MEDIUM |        8 |                 6 | Repo review 58 adds a cashier-scoped today-transaction read model beside existing report queries; preserve supervisor/admin report behavior and branch isolation.                                                           |
| 2026-08-25 | `ReportsController`                                                  |      LOW |        4 |                 2 | Repo review 58 adds an authenticated cashier today-transaction route; verify role and OpenAPI coverage without weakening report restrictions.                                                                               |
| 2026-08-26 | `ReportsService.listCashierToday`                                    |      LOW |        2 |                 2 | Reindexed after repairing GitNexus native dependencies. Review 60 DTO correction affects the cashier-today controller process and Reports module only; preserve cashier/tenant/branch scope and add contract coverage.      |
| 2026-08-26 | `ReportsController.listCashierToday`                                 |      LOW |        0 |                 0 | The cashier-today route contract has no indexed upstream callers; regenerate OpenAPI/client and retain Cashier-only RBAC coverage.                                                                                          |
| 2026-08-26 | `CashierOverviewLookup`                                              |      LOW |        2 |                 2 | Review 60 generated-client and signed activity rendering affect CashierPage only; include focus, activity, accessibility, and visual regression coverage.                                                                   |
| 2026-09-10 | `ReportMaterializerService`                                          |   MEDIUM |       14 |                 8 | Review 68 proposal: executive stock/flow, cashier, redemption, customer-ranking, and SMS aggregate semantics affect the materializer and report read paths; preserve as-of reconstruction and require integration coverage. |
| 2026-09-10 | `CardsService`                                                       |   MEDIUM |        7 |                 5 | Review 68 proposal: canonical serial identity, replacement notification, block confirmation, and lookup behavior affect card lifecycle callers; require collision migration and concurrency tests.                          |
| 2026-09-10 | `OutboxWorkerRuntime`                                                |   MEDIUM |        8 |                 6 | Review 68 proposal: template-aware SMS recovery, DLR transitions, and operational status counts affect shared worker recovery; preserve monotonic terminal-state behavior.                                                  |
| 2026-09-10 | `ReportsService`                                                     |   MEDIUM |        8 |                 6 | Review 68 proposal: snapshot/series contracts, rankings, SMS inspection, and refresh idempotency affect report reads; preserve RBAC and branch/tenant scope.                                                                |
| 2026-09-10 | `ReportsController`                                                  |      LOW |        4 |                 2 | Review 68 proposal adds transaction SMS inspection and report contract fields; route-level impact requires OpenAPI and RBAC coverage.                                                                                       |
| 2026-09-10 | `normalizeCardSerial`                                                |  UNKNOWN |        0 |                 0 | New shared identity helper was not indexed; treat canonicalization and collision migration as high-integrity and cover every server boundary directly.                                                                      |
| 2026-09-14 | `ReportMaterializerService`                                          |   MEDIUM |       12 |                 6 | Repo review 69 timezone-correct historical cutoffs and SMS ownership changes affect the materializer core; preserve as-of semantics and add boundary/integration coverage.                                                  |
| 2026-09-14 | `filterSmsForScope`                                                  |      LOW |        4 |                 1 | Repo review 69 adds card-linked replacement SMS branch attribution; keep tenant/branch isolation and unresolved-ownership exclusion explicit.                                                                               |
| 2026-09-14 | `ReportsService`                                                     |   MEDIUM |        9 |                 7 | Repo review 69 report read-path changes may expose corrected historical and SMS aggregates; preserve authorization and scope filtering.                                                                                     |

### 2026-09-21 — Review 78: `repo-review-78-prototype-first-frontend-reconstruction`

Planning baseline: `workflow-states-implementation` at `3ca692b`, with existing dirty-tree changes preserved. GitNexus was refreshed before analysis. Direction is upstream and tests are included.

| Symbol      | File                                 | Risk | Upstream symbols | Direct dependants | Processes |
| ----------- | ------------------------------------ | ---- | ---------------: | ----------------: | --------: |
| `AppTopbar` | `apps/web/components/app-topbar.tsx` | LOW  |                3 |                 1 |         2 |

The affected processes are `ShellLayout` and `AppShellContent`; the affected module is `Components`. This is a presentation/shell surface, so CSS cascade, DOM hierarchy, responsive geometry, and browser evidence exceed call-graph counts. Re-run impact for each additional symbol before implementation and preserve the backend, authorization, and financial boundaries recorded in the proposal.

### 2026-09-23 — Review 78b: `review-78b-prototype-parity-closure`

Planning baseline: `workflow-states-implementation` at `0b56977`, with existing dirty-tree changes preserved. GitNexus direction is upstream and tests are included. The index is stale relative to HEAD.

| Symbol                  | File                                                        | Risk     |  Direct dependants | Processes | Finding                                                                                    |
| ----------------------- | ----------------------------------------------------------- | -------- | -----------------: | --------: | ------------------------------------------------------------------------------------------ |
| `LoginForm`             | `apps/web/components/auth/login-form.tsx`                   | LOW      |                  2 |         1 | `LoginPage`                                                                                |
| `CashierOverviewLookup` | `apps/web/components/workflows/cashier-overview-lookup.tsx` | LOW      |                  2 |         1 | `CashierPage`                                                                              |
| `TransactionDashboard`  | `apps/web/components/workflows/transaction-dashboard.tsx`   | LOW      |                  2 |         1 | `CashierTransactionsPage`                                                                  |
| `RedeemTransactionForm` | `apps/web/components/workflows/redeem-transaction-form.tsx` | HIGH     | 3 direct / 7 total |         3 | Lookup, Earn, and Redeem processes                                                         |
| `CustomerWorkspace`     | `apps/web/components/workflows/customer-workspace.tsx`      | CRITICAL |                  6 |         5 | Admin/Supervisor/Cashier customer and card pages                                           |
| `CashierWorkflowRoute`  | `apps/web/components/workflows/cashier-workflow-route.tsx`  | UNKNOWN  |                  0 |         0 | Target not found in stale index; verify with local search and focused tests before editing |

HIGH/CRITICAL findings require focused regression coverage and explicit review before shared workflow or customer workspace edits. No implementation edit was made during proposal drafting.

### 2026-09-23 — Review 78b Phase 2 implementation impact

Exact GitNexus upstream impact was run with `--include-tests` before the Phase 2 source edits. All resolved targets were LOW risk; no HIGH or CRITICAL result was returned.

| Symbol                  | File                                                        | Risk |  Direct dependants | Processes | Finding                                                           |
| ----------------------- | ----------------------------------------------------------- | ---- | -----------------: | --------: | ----------------------------------------------------------------- |
| `CashierOverviewLookup` | `apps/web/components/workflows/cashier-overview-lookup.tsx` | LOW  |                  2 |         1 | `CashierPage`; overview metric and bounded-feed presentation      |
| `AppShell`              | `apps/web/components/app-shell.tsx`                         | LOW  |                  2 |         1 | `ShellLayout`; shared one-sidebar/one-topbar geometry boundary    |
| `GlobalShellSearch`     | `apps/web/components/global-shell-search.tsx`               | LOW  | 2 direct / 4 total |         2 | `ShellLayout` and `AppShellContent`; role-aware search categories |

The exact commands were `npx gitnexus impact <symbol> --direction upstream --repo shopcity_LP --file <file> --include-tests --summary-only`. A second exact LOW-risk `CashierOverviewLookup` impact was run immediately before refining authoritative zero/unavailable credit handling. CSS token/cascade verification remains broader than call-graph counts, so shell geometry is covered by source checks and focused shell/search tests without changing backend, auth, RBAC, or financial code.

### 2026-09-23 — Review 78b Phase 3 workflow impact

Exact GitNexus upstream impact was run with tests included before the Phase 3 workflow edits. The approved bounded scope is presentation/accessibility only; no controller state transitions, API, auth/RBAC, masking/scope, financial, idempotency, or offline semantics are changed.

| Symbol                       | File                                                             | Risk     |  Direct dependants | Processes | Finding                                                                                |
| ---------------------------- | ---------------------------------------------------------------- | -------- | -----------------: | --------: | -------------------------------------------------------------------------------------- |
| `CashierWorkflowRoute`       | `apps/web/components/workflows/cashier-transaction-route.tsx`    | **HIGH** |                  4 |         3 | `CashierEarnPage`, `CashierLookupPage`, and `CashierRedeemPage`; shared workflow route |
| `useCashierLookupController` | `apps/web/components/workflows/use-cashier-lookup-controller.ts` | **HIGH** | 1 direct / 5 total |         3 | Lookup controller used by all three cashier workflow routes                            |
| `EarnTransactionForm`        | `apps/web/components/workflows/earn-transaction-form.tsx`        | LOW      |                  2 |         0 | Direct form consumers only                                                             |
| `RedeemTransactionForm`      | `apps/web/components/workflows/redeem-transaction-form.tsx`      | LOW      |                  2 |         0 | Direct form consumers only                                                             |

Exact commands:

```text
node scripts/gitnexus.cjs impact -r shopcity_LP --summary-only --include-tests --file apps/web/components/workflows/cashier-transaction-route.tsx CashierWorkflowRoute
node scripts/gitnexus.cjs impact -r shopcity_LP --summary-only --include-tests --file apps/web/components/workflows/use-cashier-lookup-controller.ts useCashierLookupController
node scripts/gitnexus.cjs impact -r shopcity_LP --summary-only --include-tests --file apps/web/components/workflows/earn-transaction-form.tsx EarnTransactionForm
node scripts/gitnexus.cjs impact -r shopcity_LP --summary-only --include-tests --file apps/web/components/workflows/redeem-transaction-form.tsx RedeemTransactionForm
```

The HIGH findings were reported and bounded presentation/accessibility edits were subsequently approved. Any edit widening beyond those boundaries must stop for fresh impact review and approval.

### 2026-09-30 — Supervisor Operational Reports dashboard

Proposal-time upstream impact with tests included was run before bringing the dashboard change from PR #47 onto `workflow-states-implementation`:

```text
npm run proposal:impact -- --file apps/web/components/workflows/reports-workspace.tsx ReportsWorkspace
npm run proposal:impact -- --file 'apps/web/app/(shell)/supervisor/reports/page.tsx' SupervisorReportsPage
```

| Symbol                  | Risk            | Impacted symbols | Direct dependants | Affected processes / callers                                                                  |
| ----------------------- | --------------- | ---------------: | ----------------: | --------------------------------------------------------------------------------------------- |
| `ReportsWorkspace`      | **HIGH**, exact |                4 |                 4 | 3 flows: `AdminOperationsPage`, `SupervisorReportsPage`, `AdminReportsPage`, and report tests |
| `SupervisorReportsPage` | LOW, exact      |                0 |                 0 | 0                                                                                             |

The shared report builder reaches Admin and Supervisor workflows, so preserve default Admin behavior and verify period propagation, branch scoping, report generation, and existing export controls. The HIGH result was reported before proceeding; no backend/API or authorization changes are in the ported patch.

### 2026-09-27 — Cashier Sync Queue presentation/copy follow-up

Before drafting `openspec/changes/cashier-sync-queue-presentation-copy`, ran the required proposal-time command:

```text
npm run proposal:impact -- --file openspec/changes/cashier-sync-queue-presentation-copy/proposal.md CashierSyncPage
```

The local CLI reported `Target 'CashierSyncPage' not found` (`UNKNOWN`, 0 impacted) despite the supplied file/symbol. The parent-provided refreshed-index upstream analysis for this exact planned page surface is authoritative: **LOW**, 0 direct callers, 0 affected flows. No app source was edited before this proposal and impact record. Scope remains presentation/copy only.

### 2026-10-02 — Browser-bound POS WebAuthn device attestation proposal

Proposal-time upstream impacts with tests included were run before drafting this change:

```text
npm run proposal:impact -- --file src/modules/auth/auth.service.ts login
npm run proposal:impact -- --file src/modules/auth/auth.controller.ts login
npm run proposal:impact -- --file apps/web/components/auth/login-form.tsx LoginForm
npm run proposal:impact -- --file apps/web/components/auth/login-form.tsx buildDeviceHeaders
npm run proposal:impact -- --file 'apps/web/app/(shell)/admin/devices/page.tsx' AdminDevicesPage
npm run proposal:impact -- --file src/modules/branches/branches.service.ts createDevice
```

| Symbol                         | Risk       | Impacted symbols | Direct dependants | Affected processes / modules                |
| ------------------------------ | ---------- | ---------------: | ----------------: | ------------------------------------------- |
| `AuthService.login`            | LOW, exact |                3 |                 3 | 1 process (`login`); Auth                   |
| `AuthController.login`         | LOW, exact |                0 |                 0 | 0                                           |
| `LoginForm`                    | LOW, exact |                2 |                 2 | 1 process (`LoginPage`); Workflows          |
| `buildDeviceHeaders`           | LOW, exact |                4 |                 1 | 1 process (`LoginPage`); Auth and Workflows |
| `AdminDevicesPage`             | LOW, exact |                0 |                 0 | 0                                           |
| `BranchesService.createDevice` | LOW, exact |                2 |                 2 | Branches; 0 processes                       |

No HIGH/CRITICAL result. The proposal crosses the login/device-enrollment boundary but preserves device records, branch binding, session device identity, and the fail-closed Earn/Redeem checks. Re-run impact if implementation expands into refresh, offline reconciliation, or financial services; those are not proposed to change.

### 2026-10-05 — WebAuthn credential-bound session design refinement

The proposal review added two-phase cashier login and `Session.deviceCredentialId` validation/revocation. Exact upstream impacts with tests included were run before revising the design and TRD:

```text
npm run proposal:impact -- --file src/modules/auth/auth.service.ts login
npm run proposal:impact -- --file src/modules/auth/auth.service.ts refresh
npm run proposal:impact -- --file src/modules/auth/auth.service.ts resolveCurrentSession
npm run proposal:impact -- --file src/modules/auth/auth.service.ts issueSession
npm run proposal:impact -- --file src/common/auth/session.guard.ts isSessionDeviceEligible
```

| Symbol                              | Risk            | Impacted symbols | Direct dependants | Affected processes / modules                           |
| ----------------------------------- | --------------- | ---------------: | ----------------: | ------------------------------------------------------ |
| `AuthService.login`                 | LOW, exact      |                3 |                 3 | 1 process (`login`); Auth                              |
| `AuthService.refresh`               | LOW, exact      |                3 |                 3 | 1 process (`refresh`); Auth                            |
| `AuthService.resolveCurrentSession` | LOW, exact      |                1 |                 1 | 0 processes/modules                                    |
| `AuthService.issueSession`          | **HIGH**, exact |                8 |                 3 | 3 processes (`login`, `refresh`, `smokeSession`); Auth |
| `isSessionDeviceEligible`           | LOW, exact      |               10 |                 4 | 1 process (`refresh`); Auth                            |

The HIGH finding was reported before proceeding. `issueSession` is shared by login, refresh, and smoke-session issuance; implementation must explicitly preserve non-cashier and smoke-session behavior and add focused regression coverage. No application symbols were edited during this proposal/TRD refinement.

### 2026-10-08 — Shared POS credential across eligible cashier users

The existing `browser-pos-webauthn-attestation` proposal was refined to make explicit that WebAuthn credentials identify the paired POS device, while each cashier authenticates with their own account credentials. Proposal-time upstream impacts with tests included:

```text
npm run proposal:impact -- --file src/modules/branches/branches.service.ts completeDeviceEnrollment
npm run proposal:impact -- --file src/modules/auth/auth.service.ts completeCashierLogin
```

| Symbol                                     | Risk       | Impacted symbols | Direct dependants | Affected processes / modules |
| ------------------------------------------ | ---------- | ---------------: | ----------------: | ---------------------------- |
| `BranchesService.completeDeviceEnrollment` | LOW, exact |                1 |                 1 | 0 processes; Branches        |
| `AuthService.completeCashierLogin`         | LOW, exact |                2 |                 1 | 0 processes; Auth            |

No HIGH/CRITICAL result. The proposal preserves Admin tenant-wide device management and Supervisor own-branch scope. The added requirement is that multiple branch-eligible CASHIER accounts may independently use the same device-scoped POS credential, with separate account authorization and sessions bound to that POS/credential; it does not permit syncing a POS credential across physical devices or weaken user/device/branch checks.

### 2026-10-08 — Local-only unpaired cashier workflow session

Proposal-time upstream impacts with tests included were run before adding the local-only development-session requirement:

```text
npm run proposal:impact -- --file src/modules/auth/auth.service.ts bootstrapSmokeSession
npm run proposal:impact -- --file src/modules/auth/auth.service.ts refresh
npm run proposal:impact -- --file src/common/auth/session.guard.ts loadAuthContext
npm run proposal:impact -- --file src/common/auth/session.guard.ts isSessionDeviceEligible
npm run proposal:impact -- --file src/modules/auth/auth.controller.ts AuthController
npm run proposal:impact -- --file apps/web/components/auth/login-form.tsx LoginForm
```

| Symbol                              | Risk       | Impacted symbols | Direct dependants | Affected processes / modules     |
| ----------------------------------- | ---------- | ---------------: | ----------------: | -------------------------------- |
| `AuthService.bootstrapSmokeSession` | LOW, exact |                1 |                 1 | 1 process (`smokeSession`); Auth |
| `AuthService.refresh`               | LOW, exact |                4 |                 4 | 1 process (`refresh`); Auth      |
| `loadAuthContext`                   | LOW, exact |                4 |                 3 | Auth                             |
| `isSessionDeviceEligible`           | LOW, exact |                7 |                 3 | 1 process (`refresh`); Auth      |
| `AuthController`                    | LOW, exact |                4 |                 2 | 0                                |
| `LoginForm`                         | LOW, exact |                1 |                 1 | 0                                |

No HIGH/CRITICAL result. Implementation is limited to a separate local-only smoke-session path and the exact session eligibility exception; the existing Earn/Redeem services, device-proof login, Preview configuration, and production qualification gate remain unchanged.

### 2026-10-09 — Supervisor customer directory table restyle

Follow-up upstream impact lookup for the updated directory toolbar, table, status filter, and pagination scope:

```text
npm run proposal:impact -- --file apps/web/components/workflows/supervisor-customer-workflows.tsx CustomerDirectory
```

| Symbol              | Risk    | Impacted symbols | Direct dependants | Affected processes |
| ------------------- | ------- | ---------------: | ----------------: | -----------------: |
| `CustomerDirectory` | UNKNOWN |                0 |           unknown |            unknown |

GitNexus could not find `CustomerDirectory` in the then-current index, so the zero count was not a safe blast-radius estimate. A later index refresh found the symbol; see the follow-up entry below. Manual review also confirmed the refresh flow rejects smoke-session refresh and must continue to do so.

### 2026-10-09 — Customer directory card, purchase, earned totals, and sorting

The directory now needs authoritative list projections for card serial, latest approved purchase amount, and lifetime earned credits, plus numeric sorting. Upstream impacts were reviewed before implementation:

```text
node .gitnexus/run.cjs impact -r shopcity_LP -f apps/web/components/workflows/supervisor-customer-workflows.tsx CustomerDirectory
node .gitnexus/run.cjs impact -r shopcity_LP -f src/modules/customers/customers.service.ts toPrivilegedCustomerSummary
node .gitnexus/run.cjs impact -r shopcity_LP -u Method:src/modules/customers/customers.service.ts:CustomersService.listCustomers#4
node .gitnexus/run.cjs impact -r shopcity_LP -f src/modules/customers/customers.controller.ts listCustomers
```

| Symbol                              | Risk       | Impacted symbols | Direct dependants | Affected processes / modules         |
| ----------------------------------- | ---------- | ---------------: | ----------------: | ------------------------------------ |
| `CustomerDirectory`                 | LOW, exact |                3 |                 1 | 1 Supervisor page flow; Workflows    |
| `toPrivilegedCustomerSummary`       | LOW, exact |                2 |                 2 | 1 `listCustomers` process; Customers |
| `CustomersService.listCustomers#4`  | LOW, exact |                0 |                 0 | 0                                    |
| `CustomersController.listCustomers` | LOW, exact |                0 |                 0 | 0                                    |

The overloaded service symbol also has one integration-test caller on overload `#2` (LOW). No HIGH/CRITICAL result. The implementation adds tenant-scoped read-only projections to the existing list response; it does not change database schema, ledger writes, or card lifecycle.

### 2026-10-09 — Unify customer card number and last-purchase meaning

Upstream impacts were rerun before normalizing card aliases in the list/profile UI and adding a canonical `cardNumber` response field. The current customer projection reads `Card.barcodeValue`; the card API exposes the same value as `serialNumber`. The customer directory will display the canonical field, while accepting existing top-level and nested aliases for compatibility. Last purchase remains the latest captured-and-approved `Receipt.purchaseAmountKobo`, i.e. the full basket total.

```text
node .gitnexus/run.cjs impact -r shopcity_LP -f apps/web/components/workflows/supervisor-customer-workflows.tsx CustomerDirectory
node .gitnexus/run.cjs impact -r shopcity_LP -f src/modules/customers/customers.service.ts toPrivilegedCustomerSummary
node .gitnexus/run.cjs impact -r shopcity_LP -f apps/web/components/workflows/customer-details-dialog.tsx CustomerDetailsDialog
node .gitnexus/run.cjs impact -r shopcity_LP -f src/modules/customers/customers.controller.ts listCustomers
```

| Symbol                              | Risk       | Impacted symbols | Direct dependants | Affected processes / modules         |
| ----------------------------------- | ---------- | ---------------: | ----------------: | ------------------------------------ |
| `CustomerDirectory`                 | LOW, exact |                1 |                 1 | 1 Supervisor page flow; Workflows    |
| `toPrivilegedCustomerSummary`       | LOW, exact |                2 |                 2 | 1 `listCustomers` process; Customers |
| `CustomerDetailsDialog`             | LOW, exact |                2 |                 1 | 1 Supervisor profile flow; Workflows |
| `CustomersController.listCustomers` | LOW, exact |                0 |                 0 | 0                                    |

No HIGH/CRITICAL result. No database schema, ledger writes, or card-lifecycle changes are in scope.

### 2026-10-09 — Reference-led Supervisor customer profile and activity

Proposal-time upstream impacts were run before extending the customer profile design with API-backed activity, card, and credit-expiry surfaces. The branch was `workflow-states-implementation`; the repository already contained the directory/profile work and unrelated dirty changes, all of which must be preserved.

```text
node .gitnexus/run.cjs impact SupervisorCustomerProfile -r shopcity_LP -f apps/web/components/workflows/supervisor-customer-workflows.tsx --include-tests
node .gitnexus/run.cjs impact CustomerDetailsDialog -r shopcity_LP -f apps/web/components/workflows/customer-details-dialog.tsx --include-tests
node .gitnexus/run.cjs impact CustomersService -r shopcity_LP -f src/modules/customers/customers.service.ts --include-tests
node .gitnexus/run.cjs impact CustomersController -r shopcity_LP -f src/modules/customers/customers.controller.ts --include-tests
node .gitnexus/run.cjs impact listCustomerLedger -r shopcity_LP -f src/modules/loyalty/loyalty.service.ts --include-tests
```

| Symbol                              | Risk          | Impacted symbols | Direct dependants | Affected processes / modules                              |
| ----------------------------------- | ------------- | ---------------: | ----------------: | --------------------------------------------------------- |
| `SupervisorCustomerProfile`         | LOW, exact    |                2 |                 2 | 0 processes; two profile component test files             |
| `CustomerDetailsDialog`             | LOW, exact    |                4 |                 1 | `SupervisorCustomerProfilePage` process; Workflows module |
| `CustomersService`                  | MEDIUM, exact |                7 |                 5 | 0 processes or modules                                    |
| `CustomersController`               | LOW, exact    |                3 |                 1 | 0 processes or modules                                    |
| `LoyaltyService.listCustomerLedger` | LOW, exact    |                4 |                 4 | 0 processes; Pagination module                            |

No HIGH/CRITICAL risk. `CustomersService` is the broadest seam, so any addition remains a tenant/customer-scoped read projection. No schema, ledger, or card-lifecycle writes are authorized; purchase and redemption controls must hand off to existing protected workflows. SVG examples are visual references only.

### 2026-10-09 — Unify typography across Supervisor dashboard pages

Proposal-time upstream impacts were run before the Supervisor-scoped typography extension. The branch is `workflow-states-implementation`, four commits ahead of origin, with pre-existing modified and untracked work that must be preserved.

```text
npm run proposal:impact -- --file apps/web/components/app-shell.tsx AppShellContent
npm run proposal:impact -- --file apps/web/components/ui/button.tsx Button
```

| Symbol            | Risk                                  | Impacted symbols | Direct dependants | Affected processes / modules                                |
| ----------------- | ------------------------------------- | ---------------: | ----------------: | ----------------------------------------------------------- |
| `AppShellContent` | LOW, exact                            |                3 |                 1 | 1 `ShellLayout` process; Components                         |
| `Button`          | AMBIGUOUS; maximum candidate CRITICAL |               80 |                35 | No unique authoritative candidate from the ambiguous lookup |

The UI-only migration is scoped to Supervisor page roots and does not edit `AppShellContent` or `Button`; shared button/sidebar colors and Admin/Cashier defaults are preserved.

### 2026-10-10 — Style the customer-profile Transactions tab

Proposal-time upstream impact was run before updating the Transactions tab presentation. The branch is `workflow-states-implementation`; preserve all pre-existing dirty and untracked work, including the supplied reference SVG.

```text
npm run proposal:impact -- --file apps/web/components/workflows/customer-details-dialog.tsx CustomerDetailsDialog
```

| Symbol                  | Risk       | Impacted symbols | Direct dependants | Affected processes / modules                      |
| ----------------------- | ---------- | ---------------: | ----------------: | ------------------------------------------------- |
| `CustomerDetailsDialog` | LOW, exact |                5 |                 1 | 1 `SupervisorCustomerProfilePage` flow; Workflows |

The planned change is read-only UI rendering and scoped CSS. No API, tenant scope, ledger, receipt, or card-lifecycle writes are in scope. Keep column headings visible in an empty result by rendering the empty message in a full-width table row. The current projection does not provide a receipt number or transaction-level credit amount; the UI must show **Not provided** rather than reveal the internal receipt ID or infer credit.

### 2026-10-11 — Restyle Supervisor approvals queue

Proposal-time upstream impact was run before the Supervisor-only approvals redesign. The shared `ApprovalsPanel` currently has three direct dependants; visual changes will be gated by an explicit variant so Admin remains unchanged.

```text
npm run proposal:impact -- --file apps/web/components/workflows/approvals-panel.tsx ApprovalsPanel
```

| Symbol           | Risk       | Impacted symbols | Direct dependants | Affected processes / modules |
| ---------------- | ---------- | ---------------: | ----------------: | ---------------------------- |
| `ApprovalsPanel` | LOW, exact |                3 |                 3 | 0 processes / modules        |

No API, tenant scope, decision policy, ledger, or schema changes are planned. The API exposes EARN/REDEEM and `reasonCode`, but not the four requested approval categories or per-category counts; category tabs must not invent data and their constraints should be explicit in the UI/spec.

### 2026-10-11 — Update Supervisor approvals selected-item state

Follow-up upstream impact for the updated selected-item interaction and details presentation:

```text
npm run proposal:impact -- --file apps/web/components/workflows/approvals-panel.tsx ApprovalsPanel
```

| Symbol           | Risk       | Impacted symbols | Direct dependants | Affected processes / modules |
| ---------------- | ---------- | ---------------: | ----------------: | ---------------------------- |
| `ApprovalsPanel` | LOW, exact |                2 |                 2 | 0 processes / modules        |

The list response contains UUID, amount, requested/decision timestamps, nullable customer name/ID, nullable requester username/role, and a policy `reasonCode`. It omits wallet balance, lifetime earned, and submitter-entered reason text. Preserve these as “Not provided”; do not treat `reasonCode` as free-text. No backend changes are authorized by this UI update.

### 2026-10-12 — Cashier customer search, recent directory, and profile actions

Proposal-time impact was run before expanding the Cashier Find Customer flow. The branch contains unrelated dirty work that must remain untouched.

```text
npm run proposal:impact -- --file openspec/changes/align-cashier-layouts-to-prototype/proposal.md FindCustomerView
node .gitnexus/run.cjs impact --uid 'Function:src/modules/customers/customers.service.ts:customerSearchWhere' --direction upstream -r shopcity_LP
node .gitnexus/run.cjs impact CashierCustomersPage --direction upstream -r shopcity_LP
npm run proposal:impact -- --file openspec/changes/align-cashier-layouts-to-prototype/proposal.md matchShellRoute
node .gitnexus/run.cjs impact matchShellRoute --direction upstream -r shopcity_LP
```

| Symbol                              | Risk        | Impacted symbols | Direct dependants | Affected processes / modules                      |
| ----------------------------------- | ----------- | ---------------: | ----------------: | ------------------------------------------------- |
| `FindCustomerView`                  | HIGH, exact |                4 |                 1 | 3 Cashier lookup/Earn/Redeem processes; Workflows |
| `customerSearchWhere`               | LOW, exact  |                1 |                 1 | 1 `listCustomers` process; Customers              |
| `CashierCustomersPage`              | LOW, exact  |                0 |                 0 | No upstream processes or modules                  |
| `useCashierLookupController.lookup` | HIGH, exact |                5 |                 1 | Cashier lookup/Earn/Redeem processes; 2 modules   |
| `matchShellRoute`                   | LOW, exact  |                8 |                 4 | 2 shell navigation/access processes; Components   |

Keep all table/search/profile UI changes gated to the Lookup/Cashier route. Do not alter the shared lookup controller or Earn/Redeem behavior. Name/phone directory results use the existing tenant-authorized, cashier-minimized customer projection; local phone input normalization must not reveal unmasked phone numbers. Profile workflow links still require exact card verification before financial actions. The existing `/cashier/customers` profile path was not recognized by the Cashier shell route guard; add it as a route alias of Find Customer without exposing another sidebar item. Regression-test Cashier access plus unchanged Admin/Supervisor route guards.

### 2026-10-13 — Refine Cashier Find Customer presentation

```text
node .gitnexus/run.cjs impact FindCustomerView --direction upstream --repo shopcity_LP
node .gitnexus/run.cjs impact CashierOverviewLookup --direction upstream --repo shopcity_LP
```

| Symbol                  | Risk       | Impacted symbols | Direct dependants | Affected processes / modules |
| ----------------------- | ---------- | ---------------: | ----------------: | ---------------------------- |
| `FindCustomerView`      | LOW, exact |                4 |                 1 | No indexed processes         |
| `CashierOverviewLookup` | LOW, exact |                0 |                 0 | No indexed processes         |

The index was stale at commit `ff5c515`; impact queries remained available, but reanalysis failed because the local `file_fts` index was inconsistent. This is a presentation-only refinement scoped to Find Customer; the overview and cashier verification/financial workflows remain unchanged. The follow-up color-codes active/positive states green, pending amber, inactive/negative red, and zero or unavailable values neutral; no API or business logic changes.

### 2026-10-13 — Cashier profile presentation parity (cashier-safe)

```text
npm run proposal:impact -- --file apps/web/components/workflows/customer-details-dialog.tsx CustomerDetailsDialog
node .gitnexus/run.cjs impact --uid 'Function:apps/web/components/workflows/customer-details-dialog.tsx:CustomerDetailsDialog' --direction upstream --repo shopcity_LP
node .gitnexus/run.cjs impact --uid 'Function:apps/web/components/workflows/supervisor-customer-workflows.tsx:ManageCustomers' --direction upstream --repo shopcity_LP
node .gitnexus/run.cjs impact --uid 'Function:apps/web/components/workflows/customer-details-dialog.tsx:ExpirySchedule' --direction upstream --repo shopcity_LP
node .gitnexus/run.cjs impact --file 'apps/web/app/(shell)/cashier/customers/page.tsx' --kind Function --direction upstream --repo shopcity_LP page
```

| Symbol                  | Risk       | Impacted symbols | Direct dependants | Notes                                                                 |
| ----------------------- | ---------- | ---------------: | ----------------: | --------------------------------------------------------------------- |
| `CustomerDetailsDialog` | LOW, exact |                2 |                 1 | Direct caller `ManageCustomers`; indirect `SupervisorCustomerProfile` |
| `ManageCustomers`       | LOW, exact |                1 |                 1 | Direct caller `SupervisorCustomerProfile`                             |
| `ExpirySchedule`        | LOW, exact |                3 |                 1 | Call chain remains within customer profile                            |
| Cashier `page`          | UNKNOWN    |                0 |                 0 | Target not found in stale index                                       |

The index is stale at `ff5c515` and its reanalysis previously failed because the local FTS index was inconsistent. The Cashier replica will use only cashier-authorized customer summary and ledger APIs; it will not call or broaden access to the Supervisor/Admin profile-projection endpoint. Phone stays masked; profile editing, status changes, and card management remain Supervisor-only. Implementation verification reported LOW risk from `detect_changes` for the combined dirty tree; targeted source lint, typecheck, Jest, Playwright, build, Semgrep, OpenSpec, formatting, and diff checks passed.

### 2026-10-13 — Cashier profile recent transactions

```text
node .gitnexus/run.cjs impact listCashierToday --file src/modules/reports/reports.controller.ts --kind Method --direction upstream --repo shopcity_LP
node .gitnexus/run.cjs impact listCashierToday --file src/modules/reports/reports.service.ts --kind Method --direction upstream --repo shopcity_LP
node .gitnexus/run.cjs impact --uid 'Function:apps/web/components/workflows/customer-details-dialog.tsx:ProfileTransactions' --direction upstream --repo shopcity_LP
```

`listCashierToday` controller and service impact was LOW; the service has one direct controller caller. `ProfileTransactions` impact was LOW with one direct caller inside the shared profile. The existing cashier/tenant/branch/cashier scope remains enforced; the optional stable customer filter only narrows the existing read and caps the profile request at three rows. The generated client was regenerated from the updated OpenAPI contract.

### 2026-10-13 — Cashier profile metric, card, tab, and ledger refinement

`CustomerDetailsDialog` and `ProfileWalletLedger` both reported LOW exact impact within the shared profile chain. The wallet-ledger diagnosis found the frontend request was correct but the controller role guard excluded Cashiers; adding Cashier to the existing branch-scoped ledger read fixes the authorization mismatch without changing ledger writes or query scope. Cashier presentation now uses Last purchase amount, Total monthly Earn (the confirmed EARN/CREDIT ledger sum for the branch-local month), and Last amount redeemed; omits the Cashier Redemptions tab because Wallet Ledger captures both earn and redemption entries; omits Consent, duplicate transaction outcome badges, missing member/status fallback copy, and extra virtual-card explanation; and reuses the Supervisor card image with the verified card number rendered on it and only status shown outside it. The profile typography remains shared, while the virtual-card customer/card-number text is larger. Cashier Overview now maps the authorized activity rows into Recent activity, derives the latest purchase/redeem values from those rows, requests up to ten rows while displaying only three in Transactions, and omits the credit-expiry card. The cashier-safe customer summary now returns a card number, masked email, and explicit birthday-month field; Cashier Customer details omits Registered, Transactions, and Redemptions rows.

### 2026-10-13 — Local cashier test-session one-hour lifetime

Proposal-time impact was run before updating the active POS WebAuthn specification and session implementation:

```text
npm run proposal:impact -- --file src/modules/auth/auth.service.ts createLocalCashierTestSession
npm run proposal:impact -- --file src/modules/auth/auth.service.ts issueSession
npm run proposal:impact -- --file apps/web/components/auth/login-form.tsx LoginForm
node .gitnexus/run.cjs impact --repo shopcity_LP --file src/modules/auth/auth.service.ts --kind Method createLocalCashierTestSession --direction upstream --depth 3 --include-tests
node .gitnexus/run.cjs impact issueSession --repo shopcity_LP --direction upstream --depth 3 --include-tests
```

| Symbol                                                                                                                                                                                                                                                                                                                                                               | Risk          | Impacted symbols | Direct dependants | Affected processes / modules                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ---------------: | ----------------: | ------------------------------------------------ |
| `AuthService.createLocalCashierTestSession`                                                                                                                                                                                                                                                                                                                          | LOW, exact    |                4 |                 2 | Auth; caller, service spec, and controller tests |
| `AuthService.issueSession`                                                                                                                                                                                                                                                                                                                                           | MEDIUM, exact |               15 |                 5 | `smokeSession` and `refresh`; Auth               |
| `LoginForm`                                                                                                                                                                                                                                                                                                                                                          | LOW, exact    |                2 |                 2 | `LoginPage`; Shopcity                            |
| The issueSession blast radius is controlled by keeping its 15-minute default cap for all smoke sessions except the already-gated `auth.local_cashier_test_session` action. The public smoke-bootstrap session remains capped at 15 minutes; ordinary session expiry, refresh behavior, local-only eligibility/origin gates, and non-refreshability remain unchanged. |

### 2026-10-13 — Cashier verified-card lookup and progress presentation

Proposal-time GitNexus impact was run before refining the active Cashier layout specification:

```text
npm run proposal:impact -- --file apps/web/components/workflows/cashier-transaction-route.tsx CashierWorkflowRoute
npm run proposal:impact -- --file apps/web/components/workflows/verified-card-lookup-step.tsx VerifiedCardLookupStep
node .gitnexus/run.cjs impact CashierWorkflowRoute --file apps/web/components/workflows/cashier-transaction-route.tsx --direction upstream --repo shopcity_LP --include-tests
node .gitnexus/run.cjs impact VerifiedCardLookupStep --file apps/web/components/workflows/verified-card-lookup-step.tsx --direction upstream --repo shopcity_LP --include-tests
```

| Symbol                   | Risk        | Impacted symbols | Direct dependants | Affected processes           |
| ------------------------ | ----------- | ---------------: | ----------------: | ---------------------------- |
| `CashierWorkflowRoute`   | HIGH, exact |                4 |                 4 | Cashier Lookup, Earn, Redeem |
| `VerifiedCardLookupStep` | HIGH, exact |                5 |                 1 | Cashier Lookup, Earn, Redeem |

The change is confined to shared lookup messaging/placeholder, the Capture Purchase search icon/gradient, and Cashier stepper CSS; lookup state, protected card verification, financial logic, and API behavior remain unchanged.

### 2026-10-13 — Apply Supervisor Cards styling to Fraud

| Symbol                    | Risk | Impacted | Direct | Processes | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------- | ---: | -------: | -----: | --------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FraudFlagsPanel`         |  LOW |        2 |      2 |         2 | Shared by Admin and Supervisor fraud routes; keep behavior intact, scope visual rules beneath `.supervisor-page`, align action-button dimensions and copy (`Refresh flags`, `Review case`), and scope Cards-style accessible filter popovers to Supervisor while retaining Admin native selects; keep option values in the menus and use filter names on closed triggers; remove the Supervisor branch filter while retaining Admin's branch query, and keep Supervisor filter/refresh controls compact. |
| `SupervisorCardWorkflows` |  LOW |        1 |      1 |         1 | Cards route is the visual reference only; do not change its workflows or styles.                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `SupervisorFraudPage`     |  LOW |        0 |      0 |         0 | Route receives an explicit Supervisor presentation prop; no upstream callers.                                                                                                                                                                                                                                                                                                                                                                                                                            |

```text
npm run proposal:impact -- --file apps/web/components/workflows/fraud-flags-panel.tsx FraudFlagsPanel
gitnexus impact SupervisorCardWorkflows --direction upstream --repo shopcity_LP --file apps/web/components/workflows/supervisor-card-workflows.tsx
gitnexus impact SupervisorFraudPage --direction upstream --repo shopcity_LP --file 'apps/web/app/(shell)/supervisor/fraud/page.tsx'
```

Both component results are LOW. No HIGH/CRITICAL risk was reported. The title-based target for the contract-flow browser test is not indexed (UNKNOWN, impactedCount 0); the test is updated to assert the revised narrow-screen layout and Cards-style menu geometry. Admin fraud presentation, fraud API behavior, and case decisions remain unchanged; refresh and review labels match their visible and accessible names; the filter-menu implementation is Supervisor-only and preserves Admin native selects.

### 2026-10-13 — Separate and pace SMS delivery-report polling

| Symbol                                    | Risk | Impacted | Direct | Processes | Notes                                                                                                                |
| ----------------------------------------- | ---: | -------: | -----: | --------: | -------------------------------------------------------------------------------------------------------------------- |
| `OutboxWorkerRuntime.pollDeliveryReports` |  LOW |        5 |      1 |         1 | Called by the recovery cycle; move DLR polling to a separate paced timer and make persisted due-time selection fair. |
| `OutboxWorkerRuntime.runRecoveryCycle`    |  LOW |        6 |      2 |         1 | Keep outbox recovery independent from slow provider report lookups.                                                  |
| `OutboxWorkerRuntime.start`               |  LOW |        4 |      2 |         1 | Start the DLR schedule without delaying worker readiness.                                                            |
| `OutboxWorkerRuntime.stop`                |  LOW |        6 |      2 |         1 | Clear the DLR timer and await any active DLR batch before shutdown.                                                  |
| `loadWorkerConfig`                        |  LOW |        6 |      3 |         1 | Add validated polling interval and bounded batch configuration.                                                      |
| `envValidationSchema`                     |  LOW |        0 |      0 |         0 | Configuration schema has no indexed upstream dependants.                                                             |

```text
node .gitnexus/run.cjs impact -r shopcity_LP --uid 'Method:src/jobs/outbox-worker.runtime.ts:OutboxWorkerRuntime.pollDeliveryReports#0' --direction upstream --include-tests
node .gitnexus/run.cjs impact -r shopcity_LP --uid 'Method:src/jobs/outbox-worker.runtime.ts:OutboxWorkerRuntime.runRecoveryCycle#0' --direction upstream --include-tests --summary-only
node .gitnexus/run.cjs impact -r shopcity_LP --uid 'Method:src/jobs/outbox-worker.runtime.ts:OutboxWorkerRuntime.start#0' --direction upstream --include-tests --summary-only
node .gitnexus/run.cjs impact -r shopcity_LP --uid 'Method:src/jobs/outbox-worker.runtime.ts:OutboxWorkerRuntime.stop#0' --direction upstream --include-tests --summary-only
node .gitnexus/run.cjs impact -r shopcity_LP --uid 'Function:src/jobs/outbox-worker.runtime.ts:loadWorkerConfig' --direction upstream --include-tests --summary-only
node .gitnexus/run.cjs impact -r shopcity_LP --uid 'Const:src/config/env.validation.ts:envValidationSchema' --direction upstream --include-tests --summary-only
```

All symbol-level results are LOW; no HIGH/CRITICAL risk was reported. `SmsMessage` is a Prisma schema model not indexed as a GitNexus symbol; its schema and query consumers are reviewed directly. No real provider request or shared-database migration is authorized by this code change.

### 2026-10-14 — Add Arkesel V2 sandbox provider

| Symbol                |                Risk | Impacted | Direct | Processes | Notes                                                                                                                                          |
| --------------------- | ------------------: | -------: | -----: | --------: | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `createSmsProvider`   |          LOW, exact |        6 |      3 |         1 | Worker bootstrap selects the provider; preserve the default eBulkSMS path and fake-provider production guard.                                  |
| `envValidationSchema` |          LOW, exact |        0 |      0 |         0 | Schema constant has no indexed upstream dependants; validate its new vendor-specific settings with config tests.                               |
| `SmsProvider`         | MEDIUM, lower-bound |       21 |     10 |         1 | Interface has multiple implementations and dynamic dispatch is not fully traced; leave the interface unchanged and add an implementation only. |

```text
npm run proposal:impact -- --file src/jobs/sms.provider.factory.ts createSmsProvider
npm run proposal:impact -- --file src/config/env.validation.ts envValidationSchema
npm run proposal:impact -- --file src/jobs/sms.provider.ts SmsProvider
```

No HIGH/CRITICAL risk was reported. The interface result is MEDIUM because its consumers and implementations are lower-bound; implementation will not alter its contract. The relevant worker flow is provider bootstrap → outbox send and delivery-report polling.

### 2026-10-14 — Diagnose Arkesel V2 validation response

| Symbol                    |               Risk | Impacted | Direct | Processes | Notes                                                                                                                                                                       |
| ------------------------- | -----------------: | -------: | -----: | --------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ArkeselSmsProvider.send` | UNKNOWN, unindexed |        0 |      0 |         0 | The adapter was added after the indexed commit; preserve the `SmsProvider` contract and limit this correction to the Arkesel recipient request shape plus its focused test. |

```text
npm run proposal:impact -- --file src/jobs/sms.provider.ts ArkeselSmsProvider.send
node .gitnexus/run.cjs impact -r shopcity_LP -f src/jobs/sms.provider.ts --kind Method ArkeselSmsProvider.send --direction upstream --include-tests --summary-only
```

The UNKNOWN result reflects an absent graph symbol, not proof of no runtime usage. Factory selection and worker dispatch were inspected directly; no provider interface, worker, or business-event changes are planned.

### 2026-10-14 — Add Africa's Talking SMS provider

| Symbol                |                Risk | Impacted | Direct | Processes | Notes                                                                                                                                                |
| --------------------- | ------------------: | -------: | -----: | --------: | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createSmsProvider`   |          LOW, exact |        6 |      3 |         1 | Factory selection feeds worker bootstrap; keep eBulkSMS as the default and gate the new provider on explicit vendor selection and valid credentials. |
| `envValidationSchema` |          LOW, exact |        0 |      0 |         0 | Joi schema is not represented as an upstream symbol in the graph; cover vendor-specific settings and sandbox safety with config tests.               |
| `SmsProvider`         | MEDIUM, lower-bound |       21 |     10 |         1 | Existing abstraction has multiple implementations and dynamic dispatch is not fully traced; do not modify the interface.                             |

```text
node .gitnexus/run.cjs impact -r shopcity_LP -f src/jobs/sms.provider.factory.ts --kind Function createSmsProvider --direction upstream --include-tests --summary-only
node .gitnexus/run.cjs impact -r shopcity_LP -f src/config/env.validation.ts envValidationSchema --direction upstream --include-tests --summary-only
node .gitnexus/run.cjs impact -r shopcity_LP -f src/jobs/sms.provider.ts --kind Interface SmsProvider --direction upstream --include-tests --summary-only
```

No HIGH/CRITICAL risk was reported. The new provider class is not indexed yet; implementation will preserve `SmsProvider` and worker contracts. Africa's Talking DLRs arrive by callback, while the current worker only polls; this proposal scopes the adapter to truthful `SENT` acceptance and defers callback ingestion rather than adding an unauthenticated delivery-state mutation path.

### 2026-10-14 — Add Twilio Programmable Messaging provider

| Symbol                |                Risk | Impacted | Direct | Processes | Notes                                                                                                                                       |
| --------------------- | ------------------: | -------: | -----: | --------: | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `createSmsProvider`   |          LOW, exact |        6 |      3 |         1 | Worker bootstrap selects the provider; preserve eBulkSMS as the default and require explicit Twilio selection with complete credentials.    |
| `envValidationSchema` |          LOW, exact |        0 |      0 |         0 | Schema constant has no indexed upstream dependants; cover sender XOR, credential validation, and production behavior with config tests.     |
| `OutboxWorkerRuntime` |       MEDIUM, exact |        8 |      6 |         1 | Provider dispatch participates in worker bootstrap; add a local pre-send reservation for Twilio where provider idempotency is undocumented. |
| `SmsProvider`         | MEDIUM, lower-bound |       21 |     10 |         1 | Add only an optional send-safety capability; preserve the `send` contract and existing provider implementations.                            |

```text
npm run proposal:impact -- --file src/jobs/sms.provider.factory.ts createSmsProvider
npm run proposal:impact -- --file src/config/env.validation.ts envValidationSchema
npm run proposal:impact -- --file src/jobs/outbox-worker.runtime.ts OutboxWorkerRuntime.handleJob
npm run proposal:impact -- --file src/jobs/outbox-worker.runtime.ts OutboxWorkerRuntime
npm run proposal:impact -- --file src/jobs/sms.provider.ts SmsProvider
```

`OutboxWorkerRuntime.handleJob` was not resolved as a standalone target; class impact is MEDIUM/exact. The interface risk is MEDIUM/lower-bound because dynamic dispatch may hide consumers. No HIGH/CRITICAL risk was reported. Twilio does not document idempotency for Messages creation, so the implementation will reserve each local outbox event before submission, stop on stale/ambiguous reservations, retry only explicit HTTP 429 rejections, and require provider-history review before manual replay.

### 2026-10-15 — Simplify pilot POS device authentication

| Symbol                         |       Risk | Impacted | Direct | Processes | Notes                                                                                                                                                        |
| ------------------------------ | ---------: | -------: | -----: | --------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `AuthService.login`            | LOW, exact |        4 |      4 |         0 | Direct callers are the auth controller plus focused/integration tests. Add DEVICE_TOKEN as an exclusive branch; preserve HMAC/WebAuthn fail-closed behavior. |
| `BranchesService.updateDevice` | LOW, exact |        3 |      3 |         0 | Direct callers are controller and device provisioning tests. Pair/reset/deactivation must preserve branch authorization and revoke sessions atomically.      |
| `AuthController.login`         | LOW, exact |        1 |      1 |         0 | Auth service test is direct dependant; cookie transport contract and generated OpenAPI/client require additional endpoint/browser verification.              |

```text
npm run proposal:impact -- --file src/modules/auth/auth.service.ts login
npm run proposal:impact -- --file src/modules/branches/branches.service.ts updateDevice
npm run proposal:impact -- --file src/modules/auth/auth.controller.ts login
```

The equivalent direct GitNexus impacts resolved exactly with the counts above. No HIGH/CRITICAL impact was reported. This is a security-critical authentication and session change despite LOW graph counts; validate exclusive device modes, cookie/CSRF behavior, immediate revocation under concurrent login/refresh, and authoritative session.deviceId attribution. `AuthService.login` has four direct callers; the controller login method is tested directly. Do not downgrade existing HMAC_LEGACY or WEBAUTHN devices.

Supplemental upstream impact analysis before editing additional existing symbols:

| Symbol                                   |       Risk | Impacted | Direct | Processes | Notes                                                                                                                           |
| ---------------------------------------- | ---------: | -------: | -----: | --------: | ------------------------------------------------------------------------------------------------------------------------------- |
| `AuthService.refresh`                    | LOW, exact |        4 |      4 |         1 | Preserve credential cookie independently of ShopCity session rotation; revalidate active DEVICE_TOKEN credential/device/branch. |
| `BranchesService.revokeDeviceCredential` | LOW, exact |        3 |      3 |         0 | Extend device reset/revoke flow with transactionally revoked sessions and non-enumerating scope.                                |
| `DeviceManagement`                       | LOW, exact |        3 |      3 |         2 | Minimal UI changes affect Admin and Supervisor device management routes.                                                        |

```text
node scripts/gitnexus.cjs impact -r shopcity_LP --file src/modules/auth/auth.service.ts refresh --summary-only --include-tests
node scripts/gitnexus.cjs impact -r shopcity_LP --file src/modules/branches/branches.service.ts revokeDeviceCredential --summary-only --include-tests
node scripts/gitnexus.cjs impact -r shopcity_LP --file apps/web/components/devices/device-management.tsx DeviceManagement --summary-only --include-tests
```

All supplemental results are LOW/exact; no HIGH/CRITICAL result was reported. New endpoint/helper symbols are not indexed yet. Existing `loadAuthContext` and `CsrfGuard` scope will be kept unchanged except for adding a public-login Origin gate; endpoint-level and focused tests will cover that change. The working tree was already dirty; generated outputs and all unrelated changes remain preserved.

### 2026-10-16 — Close POS lifecycle, fraud pagination, and SMS tracking findings

| Symbol                              |       Risk | Impacted | Direct | Processes | Notes                                                                                                                                                         |
| ----------------------------------- | ---------: | -------: | -----: | --------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DeviceManagement.createDevice`     | LOW, exact |        3 |      1 |         2 | Same-payload retries reuse the server-supported idempotency key; successful/new payload operations get fresh keys.                                            |
| `DeviceManagement.updateDevice`     | LOW, exact |        3 |      1 |         2 | Same target/payload retry identity is retained across uncertain outcomes; the existing device idempotency service remains unchanged.                          |
| `SupervisorFlaggedActivity.refresh` | LOW, exact |        5 |      2 |         2 | Shared component feeds Admin/Supervisor flows in the graph; implementation stays in the Supervisor presentation and preserves scope-level summaries.          |
| `mapArkeselSmsResponse`             | LOW, exact |        1 |      1 |         0 | Arkesel acceptance without a matching non-empty ID is terminal/uncertain; Africa's Talking `SENT` behavior without an ID and no DLR polling remain unchanged. |

```text
npm run proposal:impact -- --file apps/web/components/devices/device-management.tsx createDevice
npm run proposal:impact -- --file apps/web/components/devices/device-management.tsx updateDevice
npm run proposal:impact -- --file apps/web/components/workflows/supervisor-flagged-activity.tsx refresh
npm run proposal:impact -- --file src/jobs/sms.provider.ts mapArkeselSmsResponse
```

No HIGH/CRITICAL result was reported. The POS cookie/lifecycle changes remain scoped to DEVICE_TOKEN; fraud status/severity/branch filters use the existing scoped API and cursor pagination; Arkesel's uncertain accepted send is not automatically retried. Existing unrelated dirty/untracked checkout content is preserved.

### 2026-10-17 — Login operational copy cleanup

```text
GitNexus impact: LoginForm, direction upstream
```

The index was stale at `ed97bfd` versus HEAD `9ae97bc`; results reflect the existing index and may miss current callers.

| Symbol      | Risk | Impacted | Direct | Processes | Notes                                                                                                                                         |
| ----------- | ---: | -------: | -----: | --------: | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `LoginForm` |  LOW |        1 |      1 |         1 | Exact reported result: one direct caller (`LoginPage`), one affected process, one module. Copy-only change; login/auth behavior is unchanged. |

No HIGH/CRITICAL risk was reported.

### 2026-10-17 — Adjustment retry identity survives reload

GitNexus was stale at `ed97bfd` versus HEAD `9ae97bc` when impact was checked before edits. Exact `AdminAdjustmentsPage` upstream impact was LOW with 0 upstream dependants; exact `getAdjustmentOperationIdentity` was not found and returned UNKNOWN. No HIGH/CRITICAL result was reported. The implementation and tests remain constrained to adjustment browser retry identity; backend service semantics are unchanged.

### 2026-10-17 — Durable adjustment retry record validation

| Symbol                        |    Risk | Impacted | Direct | Processes | Notes                                                                                             |
| ----------------------------- | ------: | -------: | -----: | --------: | ------------------------------------------------------------------------------------------------- |
| `isStoredAdjustmentOperation` | UNKNOWN |        — |      — |         — | Not indexed. Exact GitNexus impact was reported UNKNOWN/not indexed before edits; index is stale. |
| `parseStoredOperations`       | UNKNOWN |        — |      — |         — | Not indexed. Exact GitNexus impact was reported UNKNOWN/not indexed before edits; index is stale. |

The parser now rejects malformed digest/key/timestamp records and duplicate digests or keys before lookup. No other production symbols were modified.

### 2026-10-18 — Apply approved staff-authentication and BFF changes

| Symbol                                |          Risk | Impacted | Direct | Processes | Notes                                                                                                     |
| ------------------------------------- | ------------: | -------: | -----: | --------: | --------------------------------------------------------------------------------------------------------- |
| `AuthService.login`                   |    LOW, exact |        4 |      4 |         0 | Controller and focused/integration callers; role-neutral flow and token-only pilot gate.                  |
| `AuthService.loginWithDeviceToken`    |    LOW, exact |        5 |      1 |         0 | Direct caller `login`; four additional test/integration dependants; derive device from token credential.  |
| `AuthService.assertPublicLoginOrigin` |    LOW, exact |        2 |      2 |         0 | Auth controller and service spec; deployed BFF identity is required, local fallback remains exact-origin. |
| `AuthService.completeCashierLogin`    |    LOW, exact |        3 |      2 |         0 | Controller and WebAuthn provisioning integration caller plus service spec; pilot policy rejects WebAuthn. |
| `AuthController.completeCashierLogin` |    LOW, exact |        1 |      1 |         0 | Direct auth service spec; now validates origin/BFF identity before completion.                            |
| `LoginForm`                           |    LOW, exact |        1 |      1 |         0 | Direct login-form spec; no role or device locator is sent by default.                                     |
| `proxyRequest`                        | MEDIUM, exact |        7 |      7 |         0 | All HTTP-method handlers; auth-only origin gate and server-only BFF identity.                             |
| `envValidationSchema`                 |    LOW, exact |        0 |      0 |         0 | Exact symbol had no indexed upstream callers; module consumers are not represented in the graph.          |

```text
node scripts/gitnexus.cjs impact -r shopcity_LP --file src/modules/auth/auth.service.ts --include-tests login
node scripts/gitnexus.cjs impact -r shopcity_LP --file src/modules/auth/auth.service.ts --include-tests loginWithDeviceToken
node scripts/gitnexus.cjs impact -r shopcity_LP --file src/modules/auth/auth.service.ts --include-tests assertPublicLoginOrigin
node scripts/gitnexus.cjs impact -r shopcity_LP --file src/modules/auth/auth.service.ts --include-tests completeCashierLogin
node scripts/gitnexus.cjs impact -r shopcity_LP --file src/modules/auth/auth.controller.ts --include-tests completeCashierLogin
node scripts/gitnexus.cjs impact -r shopcity_LP --file apps/web/components/auth/login-form.tsx --include-tests LoginForm
node scripts/gitnexus.cjs impact -r shopcity_LP --file 'apps/web/app/api/v1/[...path]/route.ts' --include-tests proxyRequest
node scripts/gitnexus.cjs impact -r shopcity_LP --file src/config/env.validation.ts --include-tests envValidationSchema
```

No HIGH/CRITICAL result was reported. `proxyRequest` remains MEDIUM because the shared handler feeds seven HTTP methods; proxy-level tests cover cookie transport and client-supplied identity replacement. This is an auth/security-sensitive change despite LOW graph counts. The index is based on the recorded HEAD and does not include all dirty worktree changes; no staging or commit occurred.

### 2026-10-20 — Registration conflict field feedback

Before refining `supervisor-customer-registration-review`, `npm run proposal:impact -- --file src/modules/customers/customers.service.ts createCustomer` and direct GitNexus upstream analysis were run. `CustomersService.createCustomer` impact was LOW/exact, 3 direct dependants (the controller and two integration specs), and no indexed process/module. `confirmRegistration` was LOW/exact with no indexed upstream dependants. No HIGH/CRITICAL result was reported. The index may not include the current dirty working-tree changes. The change is limited to typed conflict metadata and the Supervisor registration form; it must not expose existing customer data.

### 2026-10-20 — Cashier primary-action gradient

Exact upstream impact for `Button` (`Function:apps/web/components/ui/button.tsx:Button`) is CRITICAL: 109 impacted symbols, 55 direct, with no indexed processes or modules. The index is stale. The shared React component is not changed; the visual override is scoped under `.shell-root--cashier` and covers primary buttons/links plus existing Cashier-specific primary selectors, leaving Admin/Supervisor styles outside scope.

```text
node scripts/gitnexus.cjs impact -r shopcity_LP --summary-only --include-tests 'Function:apps/web/components/ui/button.tsx:Button'
```

### 2026-10-22 — Supervisor approval customer evidence

Before drafting `approval-decision-customer-context`, `npm run proposal:impact -- --file apps/web/components/workflows/approvals-panel.tsx ApprovalsPanel` reported LOW risk/exact, 3 direct dependants, and 2 affected processes (Supervisor and Admin approval pages) in the Workflows module. Direct upstream impact for `SupervisorApprovalCenter` is LOW/exact with one direct dependant (`ApprovalsPanel`), three depth-2 dependants, and the same two approval-page processes. The implementation will be scoped to the Supervisor detail panel; it reuses role-authorized customer detail/profile-projection reads and leaves Admin presentation and approval/financial behavior unchanged. The GitNexus index was refreshed at HEAD `340c0ab` before analysis.

### 2026-10-22 — Supervisor transaction column divider hover

Before drafting `supervisor-transaction-column-hover-demarcators`, `npm run proposal:impact -- --file apps/web/components/workflows/supervisor-transactions-dashboard.tsx SupervisorTransactionsDashboard` reported LOW risk/exact, 2 direct dependants (the Supervisor transactions route and focused dashboard test), and 1 affected process in the Workflows module. The change is limited to the Supervisor transaction-table divider indicator; existing pointer/keyboard resizing and narrow-screen behavior remain unchanged. The GitNexus index was refreshed at HEAD `340c0ab` before analysis.

### 2026-10-22 — Supervisor issued-card directory page navigation

Before drafting `supervisor-card-directory-page-navigation`, `npm run proposal:impact -- --file apps/web/components/workflows/supervisor-issued-card-directory.tsx SupervisorIssuedCardDirectory` reported LOW risk/exact, 1 direct dependant (`SupervisorCardWorkflows`), 1 affected process (`SupervisorCardsPage`), and the Workflows module. Including tests, GitNexus reported 4 impacted symbols with no HIGH/CRITICAL risk. The new navigation uses existing bounded cursor requests, preserves filters, and does not change API/data/card lifecycle behavior. The index was refreshed at HEAD `83e4229` before analysis.

### 2026-11-12 — Admin staff directory, registration, and profile workflow

Before drafting `admin-staff-directory-profile-workflow`, GitNexus was stale at indexed commit `ee8af12` versus current HEAD `9a3f4ad`; the target user-management source was otherwise unchanged apart from an existing Admin self-link removal. `AdminUsersPage` is LOW/exact with 0 upstream dependants. Its `refresh` function is HIGH/exact with 4 direct dependants across 4 affected flows (initial load plus create, role, and status actions); preserve those refresh behaviors in the new flow. `createUser`, `updateUserRole`, and `updateUserStatus` are each LOW/exact with one direct `AdminUsersPage` process caller. `UsersController` is LOW/exact with 3 impacted symbols (1 direct), and no indexed process/module. `UsersService.listUsers` is LOW/exact with 1 direct dependant in the Users module; `UsersService.createUser` is LOW/exact with 1 direct dependant, no affected process, and the Loyalty module recorded by the stale graph. `CreateUserDto` is LOW/exact with 3 impacted symbols (1 direct). Prisma model `User` is not indexed (UNKNOWN). No other HIGH/CRITICAL result was reported. The planned change keeps Admin-only tenant scope and backend-owned role enforcement, excludes `SYSTEM`, adds nullable profile fields for compatibility, and adds only the requested staff UI/profile flow; no financial or session-authorization behavior changes.

```text
npm run proposal:impact -- --file 'apps/web/app/(shell)/admin/users/page.tsx' AdminUsersPage
npm run proposal:impact -- --file 'apps/web/app/(shell)/admin/users/page.tsx' refresh
npm run proposal:impact -- --file 'apps/web/app/(shell)/admin/users/page.tsx' createUser
npm run proposal:impact -- --file 'apps/web/app/(shell)/admin/users/page.tsx' updateUserRole
npm run proposal:impact -- --file 'apps/web/app/(shell)/admin/users/page.tsx' updateUserStatus
npm run proposal:impact -- --file src/modules/users/users.controller.ts UsersController
npm run proposal:impact -- --file src/modules/users/users.service.ts listUsers
npm run proposal:impact -- --file src/modules/users/users.service.ts createUser
npm run proposal:impact -- --file src/modules/users/users.dto.ts CreateUserDto
npm run proposal:impact -- --file prisma/schema.prisma User
```

### 2026-11-12 — Admin navigation icons, overview live metric, and tenant branch filter

Before drafting the follow-up scope, GitNexus impact was attempted for `getShellNavigationSections`, `ShellNavigationIcon`, `SupervisorTransactionsDashboard`, `ReportsService.getExecutiveSnapshot`, and `AdminTransactionSearchService.searchTransactions`. The navigation query returned **HIGH** with 17 direct dependants and no indexed process groups; the dashboard component returned LOW/0 with a corrupted symbol UID; and both backend method queries were unresolved. The index has a documented history of corruption/inconsistent results, so none of these counts is treated as authoritative. The HIGH result was surfaced before edits. Source review confirms navigation is rendered by both `AppSidebar` and `AppShellContent`; the branch filter can remain isolated to the existing Admin search contract and must not alter the Supervisor endpoint. Overview work is an additive Admin-only count of tenant-owned active cards; report materialization semantics and registration snapshot meaning stay unchanged. The selected transaction filter is a branch within the authenticated Admin's tenant, never a tenant selector.

```text
./node_modules/.bin/gitnexus impact getShellNavigationSections -r shopcity_LP --summary-only --include-tests --file apps/web/components/shell-navigation.ts
./node_modules/.bin/gitnexus impact ShellNavigationIcon -r shopcity_LP --summary-only --include-tests --file apps/web/components/shell-navigation-icon.tsx
./node_modules/.bin/gitnexus impact SupervisorTransactionsDashboard -r shopcity_LP --summary-only --include-tests --file apps/web/components/workflows/supervisor-transactions-dashboard.tsx
./node_modules/.bin/gitnexus impact ReportsService.getExecutiveSnapshot -r shopcity_LP --summary-only --include-tests --file src/modules/reports/reports.service.ts
./node_modules/.bin/gitnexus impact AdminTransactionSearchService.searchTransactions -r shopcity_LP --summary-only --include-tests --file src/modules/loyalty/admin-transaction-search.service.ts
```

### 2026-11-12 — Cashier virtual-card preview text and Operations monitoring clarity

Before updating the Cashier preview/Operations presentation specs, `npm run proposal:impact` returned LOW/exact with 0 impacted symbols/processes for `SupervisorVirtualCardPreview` and `getReleaseMetadata`, but both emitted malformed symbol IDs; treat the zero counts as unreliable. Source review found four preview call sites: Capture Purchase, Redeem Credit, and two customer-profile branches. The change is limited to the preview's `confirmation` variant so profile artwork/typography is unaffected. `getReleaseMetadata` is used only by `PilotHealthPanel`; its wording will describe the existing Sentry DSN configuration flag, not assert live issue ingestion. No HIGH/CRITICAL result was returned, and no financial, authorization, API, or health-metric calculations are in scope.

```text
npm run proposal:impact -- --file apps/web/components/workflows/supervisor-virtual-card-preview.tsx SupervisorVirtualCardPreview
npm run proposal:impact -- --file apps/web/components/workflows/pilot-health-panel.tsx getReleaseMetadata
```

### 2026-11-19 — PostgreSQL outbox processor and consolidated fraud evaluation

Before drafting `simplify-fraud-and-background-processing`, GitNexus impact was run for `FraudService`, `OutboxWorkerRuntime`, `FraudBehaviorRuntime`, and `ReportMaterializationCronController`. The index was stale at `4559f59` versus current `e84f393a`, so initial counts were lower-bound. Initial risks were LOW for `FraudService` (4 impacted, 2 direct, no indexed processes) and the report cron controller (4, 2 direct), and MEDIUM for `OutboxWorkerRuntime` (9, 7 direct; `src/worker.ts` bootstrap, Jobs module) and `FraudBehaviorRuntime` (22, 5 direct; worker bootstrap and outbox `handleJob`, Jobs module). No HIGH/CRITICAL result was reported. A post-change recheck returned `FraudService` LOW/exact (3 impacted, 1 direct, no indexed processes) and `OutboxWorkerRuntime` MEDIUM/exact (6 direct, including worker bootstrap and existing tests). The new `OutboxProcessingService` is absent from the stale index, so its graph impact is UNKNOWN; validate it by source/test review and refresh the index before future changes. Plan and implementation preserve API-side synchronous duplicate/balance/approval behavior and append-only financial/audit history; add only an authenticated, bounded API outbox-processing entry point using PostgreSQL claim/recovery; centralize supported fraud evaluation; retain BullMQ/Redis, worker bootstrap, report cron, and deployment config during this first additive slice. There is no authorization to deploy, alter production schedules, send real SMS, reconcile/modify production records, or retire the legacy worker.

```text
npm run proposal:impact -- --file src/modules/fraud/fraud.service.ts FraudService
npm run proposal:impact -- --file src/jobs/outbox-worker.runtime.ts OutboxWorkerRuntime
npm run proposal:impact -- --file src/jobs/fraud-behavior.runtime.ts FraudBehaviorRuntime
npm run proposal:impact -- --file src/modules/reports/report-materialization-cron.controller.ts ReportMaterializationCronController
```

### 2026-11-15 — Supabase Cron scheduled adapters (post-change review)

The new `ScheduledJobsService` and `ScheduledJobsController` were not present in the indexed graph. Post-change `npm run gitnexus:analyze` failed because the existing `file_fts` index is inconsistent (missing node offset 2159 during delete); no refreshed symbol-level impact or `detect_changes` result is available. Source/test review verified the bounded call chain: `ScheduledJobsController` → `ScheduledJobsService` → existing approval/credit/reminder services, `OutboxProcessingService` → `OutboxWorkerRuntime` safety handlers, report materializer, and pilot snapshot service. The outbox event selector is a closed union and SQL-bound parameter; scheduled SMS and report-refresh batches are capped at one per request, DLR polling at five, fraud at 25, and retention at configured batch size. No schedule configuration was changed. Preview/Production impact remains unverified, and no HIGH/CRITICAL result can be asserted from the corrupted index.

```text
npm run gitnexus:analyze  # failed: inconsistent file_fts index
node .gitnexus/run.cjs detect-changes  # not run; index could not be refreshed
```

### 2026-11-22 — Refreshed workerless-processing review

A refreshed analysis succeeded: 19,359 nodes, 30,977 edges, 585 clusters, and 300 execution flows. Exact upstream impacts were MEDIUM for `FraudService` (28 impacted symbols, 9 direct; worker bootstrap and outbox handler), `FraudRulesService` (22, 7 direct), `OutboxProcessingService` (13, 6 direct), and `ScheduledJobsService` (7, 5 direct). `scheduleDeliveryReportPoll` and `createSmsProvider` were LOW/exact (5/1 direct and 6/3 direct, respectively). The newly introduced `DisabledSmsProvider` was not indexed (UNKNOWN); manual source review and its no-provider-call test cover it. No individual impact query returned HIGH/CRITICAL.

The required final `detect-changes --repo shopcity_LP --scope all` returned **HIGH**: 17 files, 55 symbols, and 11 execution flows. Expected affected paths include fraud findings and purchase/redemption thresholds, outbox deduplication/retries, policy lookup, and delivery-report polling. The aggregate also included generated guidance (`AGENTS.md`, `CLAUDE.md`) and documentation changes. Manual review found and fixed three safety gaps before commit: failed invocation keys now preserve their failure record, F10 validates the SMS cutoff before starting any batch, and failed F7 runs record the tenant ID/safe error class without advancing the cursor or retaining exception text. Their focused and full-suite tests pass. The final staged-scope check returned **CRITICAL** (41 staged files, 227 symbols, 25 flows). It includes the intended ADR/OpenSpec/documentation surface as well as the cross-module source/test changes; generated guidance, `.next-*` artifacts, and test-result artifacts were not staged. The affected processes were manually reviewed as expected for this explicitly broad fraud/outbox/scheduled-processing increment; individual targeted impacts remain MEDIUM/LOW. This is a high-risk local implementation only: no Preview validation or Production release is certified. No remote migration, deployment, schedule, secret, or SMS action was performed.

```text
npm run gitnexus:analyze  # succeeded: refreshed 19,359-node index
npm run proposal:impact -- --file src/modules/fraud/fraud.service.ts FraudService
npm run proposal:impact -- --file src/modules/fraud/fraud-rules.service.ts FraudRulesService
npm run proposal:impact -- --file src/modules/outbox-processing/outbox-processing.service.ts OutboxProcessingService
npm run proposal:impact -- --file src/modules/scheduled-jobs/scheduled-jobs.service.ts ScheduledJobsService
node .gitnexus/run.cjs detect-changes --repo shopcity_LP --scope all  # HIGH, reviewed
```

### 2026-11-27 — P0 Fluid CPU containment and scheduler-efficiency design

Before drafting `p0-fluid-cpu-containment-design`, `npm run proposal:impact` was run against the available GitNexus index for the planned existing-symbol surface. GitNexus status reports the index is stale (indexed 2026-11-24 at `57ee3b9`; current HEAD `8a45364`), so the tool's `epistemic: exact` labels are exact only relative to that stale graph and may omit later changes. Source review remains authoritative. Target results: `ScheduledJobsService` MEDIUM (7 impacted, 5 direct); `OutboxProcessingService` MEDIUM (13 impacted, 6 direct); `runReportMaterializationSweep` LOW (8 impacted, 3 direct, with the `src/worker.ts` bootstrap process and Jobs module); `ReportMaterializationCronController` LOW (6 impacted, 2 direct); `createApp` MEDIUM (8 impacted, 5 direct, Api module). No HIGH/CRITICAL result was returned. The scheduler/outbox paths remain operationally high consequence despite those graph labels; no symbols were edited.

```text
npm run proposal:impact -- --file src/modules/scheduled-jobs/scheduled-jobs.service.ts ScheduledJobsService
npm run proposal:impact -- --file src/modules/outbox-processing/outbox-processing.service.ts OutboxProcessingService
npm run proposal:impact -- --file src/jobs/report-materialization.worker.ts runReportMaterializationSweep
npm run proposal:impact -- --file src/modules/reports/report-materialization-cron.controller.ts ReportMaterializationCronController
npm run proposal:impact -- --file src/bootstrap.ts createApp
```

### 2026-11-28 — Seven-job eligibility proposal (isolated candidate)

The isolated candidate is indexed at its certified base (`a6b1a3ff`, `release/preview-workerless-recertify-2026-11-25`) plus the approved 21-path F0/F10 implementation overlay. The local `npm run proposal:impact` wrapper is unavailable because this baseline has no `.gitnexus/run.cjs`; direct GitNexus CLI was used against the refreshed candidate index. Pre-change upstream impacts: `CreditExpiryService` MEDIUM (19 impacted, 8 direct); `ExpiryReminderService` MEDIUM (17, 6 direct); `ReportMaterializerService` MEDIUM (29, 12 direct); `ScheduledJobsService.captureNextPilotSnapshot` LOW (6, 1 direct, `execute` flow); `ScheduledJobsService.execute` LOW (6, 1 direct). No HIGH/CRITICAL symbol-level result. `ReportMaterializerService` is highest symbol count, but F7 invalidation spans many transactional write paths and has architectural risk not captured in these counts. The refreshed candidate index contained 19,794 nodes / 31,597 edges / 300 flows. After F1 change, exact upstream impact for `CreditExpiryService.lockDueLots` is LOW (10 impacted, 1 direct; scheduled-job `execute` flow), no HIGH/CRITICAL. Candidate-wide `detect-changes --scope all` is HIGH (12 files, 48 symbols, 10 flows), driven by the wider F0/F10 overlay relative to this certified base; affected processes include worker bootstrap/publish recovery, fraud processing, SMS gating/claims, and scheduled F1 execution. This aggregate was disclosed and requires scoped review before additional implementation. Graph results guide review; source and tests remain authoritative. F1 source/test changes are implemented locally; no F2/F7/F8/F9 symbol has been changed.

```text
gitnexus impact CreditExpiryService -r /tmp/shopcity-workerless-seven-job --file src/modules/credit-expiry/credit-expiry.service.ts --direction upstream --include-tests --summary-only
gitnexus impact ExpiryReminderService -r /tmp/shopcity-workerless-seven-job --file src/modules/credit-expiry/expiry-reminder.service.ts --direction upstream --include-tests --summary-only
gitnexus impact ReportMaterializerService -r /tmp/shopcity-workerless-seven-job --file src/modules/reports/report-materializer.service.ts --direction upstream --include-tests --summary-only
gitnexus impact captureNextPilotSnapshot -r /tmp/shopcity-workerless-seven-job --file src/modules/scheduled-jobs/scheduled-jobs.service.ts --direction upstream --include-tests --summary-only
gitnexus impact execute -r /tmp/shopcity-workerless-seven-job --file src/modules/scheduled-jobs/scheduled-jobs.service.ts --direction upstream --include-tests --summary-only
```

### 2026-11-29 — Seven-job candidate post-restoration impact review

The isolated candidate index is up to date at base `a6b1a3ff1ffb5bd1162274e40991a06bf6bba879`. Before correcting the unintended default FraudService construction, candidate-wide `detect_changes(scope: all)` was **CRITICAL** (19 tracked files, 59 symbols, 20 flows). The four fraud flows and their changed runtime behavior were reviewed and mapped in `docs/release-evidence/workerless-seven-job-gitnexus-flow-review-2026-11-29.md`; runtime delegation and fail-closed behavior are now restored, and focused regression tests pass. Fresh post-restoration analysis remains **CRITICAL** (17 tracked files, 59 changed symbols, 17 flows). It removes those four fraud flows from the current affected-flow set and adds `Bootstrap → GetDeliveryReport`; the separate flow review maps all original 20 and the current 17. A final `detect_changes(scope: all)` after F2 regression additions and release-evidence updates retained the same 17-flow set and CRITICAL level. The owner explicitly accepts this documented aggregate residual risk for the scoped Release A local commit; the classification remains recorded and does not authorize deployment.

The F2 target `buildRevalidatedReminderCandidate` has exact **HIGH** upstream impact: 7 impacted symbols (1 direct, 3 depth-2, 3 depth-3); its direct caller is `ExpiryReminderService.enqueueDueReminders`; the affected `ScheduledJobsService.execute` flow has 11 linked process paths / 15 total hits / earliest affected step 1; and the affected modules are Credit-expiry, Scheduled-jobs, and Jobs. The caller-level impact is LOW (10 symbols, 3 direct callers, 2 process groups). Source review and targeted PostgreSQL tests found no new business-logic defect; regression evidence now covers a changed balance between candidate query and transactional revalidation and tenant-separated reminder/outbox/SMS records. The GitNexus HIGH label is retained as blast-radius information, not dismissed. The owner explicitly accepts both this F2 impact and the CRITICAL aggregate for the scoped local commit; deployment gates remain separate.

GitNexus `detect_changes` only counts tracked source changes; 31 untracked content paths plus the `node_modules` symlink are excluded. The evidence doc lists them, records intended/existing behavior, unintended fraud behavior and correction, tests for each flow, and the SQL/benchmark evidence limits. No commit, remote mutation, deployment, schedule change, or SMS action occurred.

```text
node .gitnexus/run.cjs status  # current/indexed commit a6b1a3f; up to date
LocalBackend.detect_changes({scope: "all"})  # CRITICAL, 17 files / 59 symbols / 17 flows after F2 coverage update
LocalBackend.impact({target: "buildRevalidatedReminderCandidate", direction: "upstream"})  # HIGH, exact; 7 symbols
LocalBackend.impact({target: "enqueueDueReminders", direction: "upstream"})  # LOW, exact; 10 symbols / 3 direct callers
```

### 2026-11-29 — Release B protected Preview BFF and scheduler compatibility

Before implementation, GitNexus upstream impact for `resolveShopcityBackendBaseUrl` was **CRITICAL/exact** (9 impacted symbols, 2 direct callers, 7 affected HTTP-method processes); `proxyRequest` was **CRITICAL/exact** (7 direct callers, all seven HTTP methods); and `ReportMaterializationCronController` was **LOW/exact** (6 impacted symbols, 2 direct, no execution processes). These per-symbol results came from the available graph before edits; the affected symbols were unchanged between the candidate base and the inspected worktree. A subsequent `npm run gitnexus:analyze` indexed the Release B worktree at parent commit `591ff125`; `detect-changes --scope all` then reported **HIGH** (23 files, 25 symbols, 14 execution processes). The flows are the shared BFF method paths through deployment-environment resolution and trusted-origin parsing; source review and 24 focused frontend tests cover all seven HTTP methods, origin pinning, forged browser-header rejection, pre-network fail-closed behavior, and redirect non-following. The legacy report controller returns 410 with no DB/materializer dependency; the F7 materializer remains in the Supabase scheduler path. GitNexus analysis temporarily regenerated `AGENTS.md`/`CLAUDE.md`; those generated changes were restored and are excluded from the final worktree. The final staged-scope check reports **HIGH** (33 files, 99 symbols, 14 affected execution processes). All 14 are the same seven BFF HTTP methods traversing deployment-environment resolution and trusted-origin parsing; the higher staged symbol count includes newly staged tests and documentation. No financial, auth-session, tenant, POS, or scheduler business-handler symbol was changed. GitNexus analysis temporarily regenerated `AGENTS.md`/`CLAUDE.md`; those generated changes were restored and are excluded from the final staged scope. The owner-reviewed aggregate remains HIGH and is accepted only for this local Release B commit; it is not deployment approval. No remote changes were made.

```text
npm run proposal:impact -- --file apps/web/lib/api-proxy-security.ts resolveShopcityBackendBaseUrl
npm run proposal:impact -- --file 'apps/web/app/api/v1/[...path]/route.ts' proxyRequest
npm run proposal:impact -- --file src/modules/reports/report-materialization-cron.controller.ts ReportMaterializationCronController
```
