# Add the role-aware ShopCity Help Centre

Replace the shell's “Help & Training” entry with a searchable, responsive Help Centre for authenticated Cashier, Supervisor, and Administrator staff. Provide step-based articles for implemented workflows, related articles, and server-enforced role visibility. Reuse the web app's existing layout and visual system; introduce no database, service, chatbot, training academy, or troubleshooting section.

## Why

Staff need a single place to find accurate instructions for workflows already available in the ShopCity application. Search results and direct article URLs must not disclose guides outside the signed-in role's access.

## Scope

- Add `/help` and `/help/:role/:slug` pages inside the authenticated shell.
- Include role-scoped searchable guides and related links, with responsive desktop/mobile presentation.
- Rename shell links and page context to “Help Centre”.
- Verify documented navigation and claims against existing routes, labels, and available workflow behavior.
- Add regression coverage for role filtering, direct URL access, and search.

## Out of scope

Training Academy, troubleshooting section, chatbot, new backend endpoints, persistence, external services, and production deployment.
