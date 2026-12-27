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

### Requirement: Workflow-adapted structured staff guide content

Each guide SHALL use searchable structured content based on the current application implementation. Ordered steps and optional paragraphs, lists, tables, callouts, and secondary sections SHALL fit each workflow; no guide SHALL be forced to use the same structure as another. Documentation SHALL use actual interface labels and describe only behavior verified in the UI and relevant workflow logic. Instructional screenshots and placeholders SHALL NOT be added.

#### Scenario: Read a simple staff workflow

- **WHEN** an authorized staff member opens a simple lookup or access guide
- **THEN** the guide uses only the preparation, steps, and supporting content needed for that workflow, without an unnecessary table or warning box

#### Scenario: Search structured staff content

- **WHEN** a staff member searches for a term present in a structured paragraph, list, table, or callout
- **THEN** the matching guide remains discoverable through the existing Help Centre search and only guides authorized for the current role appear

### Requirement: Preserve article identity and role access

All 30 existing Cashier, Supervisor, and Administrator article categories, slugs, URLs, and titles SHALL remain unchanged. Direct article access and related-guide navigation SHALL preserve the existing role permissions.

#### Scenario: Open every guide by role

- **WHEN** each staff role opens the direct URL for every article category and slug
- **THEN** every permitted guide renders, every unpermitted guide returns not-found, and article titles, URLs, role visibility, and related navigation remain unchanged

### Requirement: Document consequential workflows accurately

Guides for approval, financial, access-control, or irreversible actions SHALL explain the authorized actor, required evidence or fields, pending and final outcomes, material transaction consequences, and safe follow-up, based on verified source evidence.

#### Scenario: Review a transaction before submission

- **WHEN** a staff member reaches a purchase, redemption, adjustment, or other consequential confirmation step
- **THEN** the guide shows the details to verify as a scannable checklist and explains the pending, completed, rejected, or reversible outcome only as supported by source evidence

### Requirement: Present warnings and review details clearly

A critical warning SHALL appear immediately before its consequential action and SHALL not be repeated elsewhere without a distinct workflow need. Multi-field verification SHALL use a scannable list. Tables SHALL not repeat required-field asterisks when they already state every field is required. Related-guide links SHALL omit a redundant role subtitle when all displayed links share one role.

#### Scenario: Read a consequential action and its related guides

- **WHEN** a staff member reviews a consequential step and the related-guide list
- **THEN** the warning appears immediately before the action, the verification details are scannable, and links from one role do not repeat that role in subtitles
