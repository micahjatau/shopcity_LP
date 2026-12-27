# Design: Help Centre

## Architecture

The page lives under `apps/web/app/(shell)/help`, uses the existing shell, and obtains the current session on the server through the existing API proxy. Only authenticated `CASHIER`, `SUPERVISOR`, and `ADMIN` roles render the centre. The server filters articles before rendering; direct requests for an ungranted article return not-found. The browser only searches its already-authorized article set.

## Content and visibility

Each of the 30 articles has a role category, stable slug, title, search keywords, and ordered workflow content. Cashiers see cashier articles; supervisors see cashier and supervisor articles; administrators see all three role categories. Related article links are drawn from the same authorized category. Content must use route labels and behavior present in the current app, and must avoid asserting unavailable actions or business outcomes.

All role guides use the reusable structured schema whose ordered blocks are paragraph, bulleted list, table, or callout; optional preparation and secondary sections remain available. Structure is adapted to each workflow rather than forcing identical step counts, tables, outcomes, or warnings. Simple lookup/access flows stay concise; approval, financial, and irreversible workflows explain prerequisites, consequences, permissions, final states, and safe next steps. Search flattening covers all structured blocks and sections. The legacy ordered-list renderer remains as a compatibility fallback, not as the authoring format for existing guides.

## UI

Use the approved HTML's card, search, role selector, article list, readable step list, and responsive grid as the visual reference. Keep typography, colors, focus indicators, spacing, and shell framing consistent with existing ShopCity design tokens/components where applicable. For structured articles, keep the current restrained palette and layout; make step indicators subtly brand-tinted with dark numbering, give the introduction a slight typographic distinction, and use a subtle brand-colored active table-of-contents indicator. Related links from the same role do not repeat role subtitles. Put warnings immediately before the action they govern and avoid redundant copies. No new service or persistence is needed.

## Security and verification

Do not rely on client-side filtering for authorization. Test unauthorized role/slug combinations through direct navigation as well as absence from search. Verify search by title and keywords. Exercise desktop and narrow mobile widths with synthetic session/data; do not capture real customer information.

## Known content boundary

Article copy is verified against the current frontend workflow and, for consequential outcomes, the relevant backend/domain behavior. If a business rule or result cannot be established from available source evidence, say only what the UI proves and record the coverage gap in the guide audit; do not infer a final state from a button label or optimistic message.
