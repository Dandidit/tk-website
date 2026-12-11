# Client portal: follow the E2 Client designs

**Intent:** the client portal should look and work like the `E2-*.dc.html` (client) files in `tk-website-main-improv/`.

**Goals**
- Menu: design's order and style, coloured squares for services.
- Home: calendar beside To do, then Xero figures. New-client and loading versions.
- Bookkeeping, Tax, Payroll: designed tables and deadline lists.
- For your review, Transactions, Documents: restyled, designed empty states.
- Profile & company: inside the portal with the same menu.
- Onboarding: restyled; same questions and saving.
- ESG: designed layout showing "ESG partner not linked".
- Payroll "Report a staff change": saved to one new table.

**Keep (user decision):** welcome banner, 12-month bookkeeping tracker, latest activity, detailed Profit & Loss. Company Secretary stays as "Coming soon" (builder's call).

**Non-goals:** admin pages (E2A), the public site (E1), a real ESG partner link.

**Anti-goals:** made-up data (placeholders such as [Staff 1] become real data or are left out); breaking existing upload, review, answer or save flows; admin "view as client".

**Approaches:** (a) restyle only: layouts differ too much. (b) rewrite as a new app from the .dc files: loses working logic. (c) **chosen:** change the existing HTML/CSS/JS in place to match the designs, keeping the data code.

**Constraints:** plain HTML/CSS/ES modules, Vercel functions, Neon. Applying SQL to the live database needs the user's go-ahead.
