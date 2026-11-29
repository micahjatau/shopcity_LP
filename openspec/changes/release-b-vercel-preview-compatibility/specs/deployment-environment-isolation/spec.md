# deployment-environment-isolation Specification

## ADDED Requirements

### Requirement: Standalone projects use isolated Preview and Production configuration

The API and frontend MUST remain two standalone Vercel projects using Node.js 22.x. Preview and Production MUST use distinct data stores and secrets; `master` MUST remain the Production branch unless separately authorized. Deployment Protection MUST remain enabled for protected Preview deployments.

#### Scenario: Preview setup

- **WHEN** an owner configures Preview
- **THEN** the API and frontend point only to the approved Preview API/database, Preview uses its own keys and BFF secret, the Vercel API protection token is server-only and pinned to the exact API origin, SMS is disabled, and development auth bypasses are false or absent

#### Scenario: Production setup

- **WHEN** an owner configures Production
- **THEN** `master` remains the Production branch, Production uses its own isolated values, and no Preview API bypass token or Preview secret is reused

#### Scenario: Exact candidate Preview deployment

- **WHEN** the Release B candidate is authorized for Preview
- **THEN** only the recorded branch and final combined commit SHA are allowed; no other branch or SHA is included in the local owner-run allow rule

#### Scenario: Node runtime acceptance

- **WHEN** the API and frontend project builds run for the candidate
- **THEN** both use Node.js 22.x, consistent with repository CI and Docker configuration
