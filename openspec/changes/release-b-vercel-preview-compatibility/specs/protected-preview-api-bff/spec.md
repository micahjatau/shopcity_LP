# protected-preview-api-bff Specification

## ADDED Requirements

### Requirement: Protected Preview API calls use a server-only deployment bypass

The frontend BFF MUST attach the Vercel protection bypass header only for a Preview deployment when the API bypass token is configured and the canonical API origin exactly matches the separately configured trusted API origin. Missing or invalid Preview configuration MUST fail closed before an upstream request.

#### Scenario: Valid protected Preview call

- **WHEN** a Vercel Preview BFF request resolves to the exact configured HTTPS API origin and both server-only protection settings are valid
- **THEN** the BFF sends `x-vercel-protection-bypass` to that API origin and continues to apply existing BFF authentication and request checks

#### Scenario: Missing or mismatched Preview protection config

- **WHEN** the Preview token or trusted origin is absent, malformed, or differs from the resolved API origin
- **THEN** the BFF returns a safe configuration error without opening an upstream connection

#### Scenario: Caller attempts to supply the bypass token

- **WHEN** a browser supplies the bypass header, query parameter, cookie, or another request field
- **THEN** the BFF ignores it and never forwards it as the deployment credential

#### Scenario: API redirects to another origin

- **WHEN** the trusted API origin returns a redirect
- **THEN** the BFF relays the redirect response without following it or sending the bypass header to the redirect target

### Requirement: Local BFF operation remains compatible

Local development and tests MUST NOT require a Vercel protection token. Existing session, CSRF, cookie, CORS, tenant, POS-device, and BFF shared-secret behavior MUST remain unchanged.

#### Scenario: Local API request

- **WHEN** a local frontend BFF calls its loopback API without bypass settings
- **THEN** the call proceeds using the existing BFF behavior and no Vercel bypass header

#### Scenario: Existing POS device cookie

- **WHEN** a cashier request contains its valid host-only device cookie
- **THEN** the BFF forwards the cookie and preserves upstream cookie attributes as before
