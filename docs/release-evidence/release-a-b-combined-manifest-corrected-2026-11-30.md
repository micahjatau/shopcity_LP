# Release A/B combined Preview deployment manifest — corrected Release B

Status: **Preparation only. No deployment, push, remote database access, migration, environment change or schedule operation is authorized or performed.**

## Frozen release lineages

- Release A: `591ff1251ff3960dd60d473698f0eb0a606cc993`
- Release B compatibility parent: `b6b6fc9cad65afcca6335edddddc891c194ef3ce`
- Frozen Release B candidate: `ac466fabdd2b9210c4efe07f575c7de1b4de3975`
- Corrective commit: authorized exact seven-file patch, a direct child of the frozen candidate `ac466fabdd2b9210c4efe07f575c7de1b4de3975`. This manifest is part of that commit; obtain its exact SHA using `git rev-parse HEAD` on `optimization/release-b-vercel-bff-2026-11-29` and include that full SHA in separate Preview authorization. Never amend/rewrite a frozen SHA.
- Production remains isolated and untouched.

## Required target mapping

| Surface             | Vercel team | Project          | Project ID                         | Release target       |
| ------------------- | ----------- | ---------------- | ---------------------------------- | -------------------- |
| Backend API         | `shop-city` | `shopcity-api`   | `prj_6KpfWLnwy1wIBpSbYYbzzGpLZErd` | Preview only         |
| Frontend            | `shop-city` | `shopcity-lp`    | `prj_yixNfXbmAeNNsCOZvuDPggE5esnq` | Preview only         |
| Preview database    | —           | Supabase project | `nmuedccamqacgszvosvm`             | Preview only         |
| Production database | —           | Supabase project | `gojscdzhovwluhfafvwx`             | Do not access/change |

Both Vercel projects are specified to use Node.js `22.x`; required function region is `fra1`. Verify the actual target project settings and database identity read-only after separate authorization and immediately before deployment. Do not infer current deployment mapping or production isolation from this manifest alone.

## Required Preview safety contract

- `SCHEDULED_F7_ELIGIBILITY_ENABLED=false`; F7 eligibility remains disabled.
- F8 remains unconditional.
- SMS remains disabled.
- Do not configure, activate, or claim the state of any Preview schedules until fresh authorized live verification.
- No database migration, Vault/Cron change, schedule activation, SMS dispatch, or financial mutation is part of this preparation.

## Only known outstanding deployment blockers

1. **Hosting eligibility:** verify the `shop-city` team and both Preview projects are eligible for the intended commercial use/runtime; existing historical evidence is not a fresh target verification.
2. **Preview Redis:** provision/verify the Preview-only Redis service, connectivity and credentials without sharing secret values.
3. **Device authentication:** obtain/verify Preview device-authentication/WebAuthn credentials and supported-origin configuration.
4. **Database connectivity:** verify backend Preview connects only to Supabase Preview `nmuedccamqacgszvosvm`, with the intended least-privilege app role and no Production mapping.
5. **Frontend/backend Preview origins:** verify exact Preview origins, API base URL, CORS and CSRF/origin allowlists in both directions.
6. **API deployment-protection bypass:** provision the approved Preview-only bypass credential and prove the guarded API health/smoke path; do not bypass Production protection.
7. **Scheduler authentication:** provision the Preview-only scheduler bearer credential. Keep schedules disabled pending separate approvals.
8. **Representative migration rehearsal:** database-owner-approved backup and isolated restore, sequential migration, security/grant/trigger review, financial reconciliation, and seven-family report parity on a representative restored Preview-like dataset. Local Testcontainers is not a substitute.
9. **Fresh live scheduler-state verification:** only a separately authorized read-only check can establish actual Preview schedule state. No claim is made that schedules are inactive.
10. **Nigeria timezone configuration:** inspect actual Preview tenant/branch reporting configuration read-only. Current code uses persisted `Branch.timezone` for branch reports, which can override the Lagos default. Do not silently update stored settings; document any non-`Africa/Lagos` value and obtain separate owner authorization for correction before Preview certification.
11. **Exact-SHA authorization:** after local commit, release owner must approve Preview deployment naming the full SHA from `git rev-parse HEAD`, both Vercel project IDs, Preview database project ID, and Preview-only scope. No deployment is authorized by this local commit.

No complete environment-variable audit is repeated here. Only the blockers above are in scope.

## Deployment sequence after all gates pass

1. Verify the local corrective commit is a direct child of `ac466fab` and that `git rev-parse HEAD` returns the SHA named in the separate Preview approval. This commit authorizes no push.
2. Obtain separate database-owner approval for a protected backup and isolated restore rehearsal. Complete target-role, writer, trigger-bypass, tenant-isolation, migration and report checks before any shared migration approval.
3. Verify project/team IDs, Preview/Production database isolation, Preview origins, Node 22.x, `fra1`, Redis and required credentials using approved read-only/setup processes.
4. Freshly verify Preview scheduler state with authorization; preserve `SCHEDULED_F7_ELIGIBILITY_ENABLED=false`, F8 unconditional and SMS disabled.
5. Obtain exact-SHA Preview deployment authorization. Deploy only to the two Preview projects. No Production promotion or Production database touch is allowed by this manifest.
6. Run authenticated Preview verification and collect exact-SHA/runtime, database readiness, API/UI, report reconciliation, SMS-disabled and scheduler no-activation evidence. Keep all schedules unactivated absent a distinct owner decision.

## Separate rollout gates

- **Gate A — Corrective local commit:** **GO, owner-authorized subject to the completed exact seven-file pre-commit checks.** This gate authorizes only the local commit and fast-forward-only branch advancement; it does not authorize push or deployment.
- **Gate B — Combined Preview deployment:** **NO-GO.** Blockers 1–11 remain open; Preview eligibility/credentials/isolation/rehearsal/fresh schedule-state evidence are not established.
- **Gate C — F7 eligibility activation:** **NO-GO.** Requires separate certification of external writer coverage, target trigger/grant boundaries, report freshness, representative performance, eligibility parity and recovery behavior, followed by explicit owner approval. This is not a prerequisite for initial Preview deployment if the migration/durable processing is separately proven safe with eligibility off.

This manifest authorizes no remote action. Do not infer or report that Preview schedules are inactive, Preview migration is complete, or any deployment is ready.
