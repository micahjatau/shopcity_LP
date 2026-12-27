# Add the role-aware ShopCity Help Centre

Replace the shell's “Help & Training” entry with a searchable, responsive Help Centre for authenticated Cashier, Supervisor, and Administrator staff. Provide step-based articles for implemented workflows, related articles, and server-enforced role visibility. Reuse the web app's existing layout and visual system; introduce no database, service, chatbot, training academy, or troubleshooting section.

## Why

Staff need a single place to find accurate instructions for workflows already available in the ShopCity application. Search results and direct article URLs must not disclose guides outside the signed-in role's access.

## Scope

- Add `/help` and `/help/:role/:slug` pages inside the authenticated shell.
- Include role-scoped searchable guides and related links, with responsive desktop/mobile presentation.
- Rename shell links and page context to “Help Centre”.
- Adopt the approved structured article design as the standard for all 30 existing Cashier, Supervisor, and Administrator guides.
- Preserve every guide category, slug, title, URL, permission boundary, and search/navigation behavior.
- Audit each guide against the current UI and relevant workflow/API behavior; explain consequences and restricted actions without inventing features.
- Add regression coverage for every guide/role access combination, search, structured rendering, and responsive layouts.

## Out of scope

Training Academy, troubleshooting section, chatbot, new backend endpoints, persistence, external services, instructional screenshots or placeholders, environment/authentication changes, and production deployment.
