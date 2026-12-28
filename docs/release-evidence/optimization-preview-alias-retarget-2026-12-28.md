# Optimization Preview alias retarget evidence — 2026-12-28

## Scope and outcome

Retargeted only the optimization-branch frontend Preview alias. No deployment was initiated. No environment variable, credential, authentication logic, backend configuration, project setting, or Production setting was changed.

## Deployment and rollback identity

- Branch: `optimization/release-b-vercel-bff-2026-11-29`
- Latest frontend deployment: `dpl_ApJjHwAU8iq6YW7RrzBfGKqGtRF5`, READY, commit `bd64104bc69b9540bc22764e535d03ca211d2bee`
- Immutable frontend URL: `https://shopcity-6nuiwww6m-shop-city.vercel.app`
- Branch Preview alias: `https://shopcity-lp-git-optimization-release-b-vercel-32a7f1-shop-city.vercel.app`
- Previous alias target, recorded before retarget: READY deployment `dpl_8BFn91TBApcmw4UTdyPibZjCcWpY`, immutable URL `https://shopcity-8a8knrkdo-shop-city.vercel.app`, commit `bfcffae6474dc7648573b4b81162fb5c66996046`. This deployment remains available as the rollback target.

## Verification

- Before changing the alias, `vercel inspect` confirmed the target frontend deployment was READY and Git deployment metadata identified the requested branch and commit.
- The branch-scoped Preview environment still resolves `SHOPCITY_BACKEND_URL` to `https://shopcity-24yslci4a-shop-city.vercel.app`; it was left unchanged. That configured API target returned `/health/ready` with HTTP 200 and PostgreSQL/Redis `up`.
- The latest API deployment, `dpl_8shJpMFQ5sxDLYBqY5cpdKPbyhcu` at `https://shopcity-34um76r39-shop-city.vercel.app`, also returned `/health/ready` with HTTP 200 and PostgreSQL/Redis `up`.
- Before retargeting, the latest frontend's `/api/v1/config/public` returned HTTP 200.
- `vercel alias set` assigned the branch alias to the immutable frontend URL above. Read-back via `vercel inspect` resolved the alias to `dpl_ApJjHwAU8iq6YW7RrzBfGKqGtRF5`; `vercel alias list` showed the alias's source as `shopcity-6nuiwww6m-shop-city.vercel.app`.
- After retargeting, `/api/v1/config/public` through the branch alias returned HTTP 200. The configured API target and latest API deployment both passed a fresh `/health/ready` check. No rollback was needed.

Vercel CLI requests were made with authenticated team access. Its `curl` command bypasses Deployment Protection for those requests; this does not authenticate a ShopCity staff user or establish public access.

## Authentication acceptance

Automated authenticated login/session and full remote role-gate/direct-article verification are **deferred to the requester's manual acceptance**, as explicitly authorized on 2026-12-28. This is not recorded as an automated pass and was not a prerequisite for the alias change. The requester will perform authenticated Preview verification manually.

## Change record

Only the Vercel Preview alias pointer was changed. The previous immutable deployment remains intact for rollback. No Production action or environment mutation occurred; no credential values were read, printed, or changed; no redeploy occurred.
