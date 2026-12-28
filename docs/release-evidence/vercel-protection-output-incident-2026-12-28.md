# Vercel protection-output handling incident — 2026-12-28

**Status:** owner-side containment/rotation confirmation pending. No commit, push, Preview deployment, Production action, or provider activity occurred as part of this incident.

## Observed event

During read-only protection-status inspection of the `shopcity-lp` and `shopcity-api` Preview projects, the Vercel CLI returned raw deployment-protection bypass values in the tool output. The values are intentionally omitted from this record and must not be copied, searched for, or reproduced. The affected workspace was on `integration/synthetic-preview-p4f-20261228` at base SHA `bd64104bc69b9540bc22764e535d03ca211d2bee`; no candidate commit or CI run existed at that point.

## Containment and remediation

- No emitted value was used to authenticate, call a protected route, or alter a project setting.
- No protection setting, environment value, deployment, or alias was changed.
- Treat every bypass value returned by that query as disclosed. Pause commit/push/deployment until the owner revokes or rotates affected Preview bypass values through Vercel's secure dashboard and updates any dependent Preview-only setting there. Do not provide replacement values in chat or evidence.
- Keep Vercel Authentication enabled. After owner confirmation, verify protection state using an allowlisted, read-only projection that omits the entire bypass-secret collection; do not call the raw protection command into a transcript.

## Prevention

Use the Vercel dashboard for secret lifecycle actions. For read-only programmatic status, filter the response before it reaches any output and omit all bypass/token values and identifiers. Never use a protection bypass value for this integration's browser or deployment checks.
