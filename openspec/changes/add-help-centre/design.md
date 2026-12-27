# Design: Help Centre

## Architecture

The page lives under `apps/web/app/(shell)/help`, uses the existing shell, and obtains the current session on the server through the existing API proxy. Only authenticated `CASHIER`, `SUPERVISOR`, and `ADMIN` roles render the centre. The server filters articles before rendering; direct requests for an ungranted article return not-found. The browser only searches its already-authorized article set.

## Content and visibility

Each article has a role category, stable slug, title, search keywords, and ordered steps. Cashiers see cashier articles; supervisors see cashier and supervisor articles; administrators see all three role categories. Related article links are drawn from the same authorized category. Content must use route labels and behavior present in the current app, and must avoid asserting unavailable actions or business outcomes.

## UI

Use the approved HTML's card, search, role selector, article list, readable step list, and responsive grid as the visual reference. Keep typography, colors, focus indicators, spacing, and shell framing consistent with existing ShopCity design tokens/components where applicable. No new service or persistence is needed.

## Security and verification

Do not rely on client-side filtering for authorization. Test unauthorized role/slug combinations through direct navigation as well as absence from search. Verify search by title and keywords. Exercise desktop and narrow mobile widths with synthetic session/data; do not capture real customer information.

## Known content boundary

Initial article copy is curated from current route names and reviewed UI labels. Multi-step backend/business rules not visibly verified in the reviewed workflow code must be described conservatively; the guide catalog is not a substitute for an exhaustive workflow evidence audit. Track any such coverage/evidence gaps in the implementation report.
