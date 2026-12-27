## ADDED Requirements

### Requirement: Role-scoped searchable staff guides

The application SHALL provide an authenticated Help Centre at `/help` with searchable, step-by-step guides for implemented staff workflows. Cashiers SHALL only receive cashier guides; supervisors SHALL receive cashier and supervisor guides; administrators SHALL receive cashier, supervisor, and administrator guides. Search results and related-article links SHALL be limited to the same authorized guide set.

#### Scenario: Cashier searches

- **WHEN** a cashier searches for a term matching one or more guides
- **THEN** only matching cashier guides appear

#### Scenario: Supervisor searches

- **WHEN** a supervisor searches for a term matching cashier and supervisor guides
- **THEN** matching cashier and supervisor guides may appear, but administrator guides do not

#### Scenario: Administrator searches

- **WHEN** an administrator searches for a term matching guides in any role category
- **THEN** matching cashier, supervisor, and administrator guides may appear

#### Scenario: Restricted direct article URL

- **WHEN** a cashier or supervisor opens an administrator-only article URL directly
- **THEN** the server returns the application's not-found response and does not render the article

#### Scenario: Unauthenticated visitor

- **WHEN** a visitor without an authenticated staff session opens the Help Centre
- **THEN** the visitor is redirected to login

### Requirement: Responsive ShopCity Help Centre

The Help Centre SHALL use the approved visual direction and existing ShopCity shell/design system, support narrow mobile and desktop layouts, provide ordered workflow steps and related authorized articles, and call itself “Help Centre”. It SHALL NOT add a Training Academy, troubleshooting section, chatbot, database, or external service.

#### Scenario: Read a guide

- **WHEN** an authorized staff member opens an article
- **THEN** the article displays ordered steps and links only to authorized related guides

#### Scenario: Search has no matches

- **WHEN** a staff member enters a query with no authorized matches
- **THEN** an empty-result message is displayed without revealing restricted article titles or counts
