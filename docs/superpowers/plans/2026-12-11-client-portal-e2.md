# Client Portal E2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every client portal page follow the `E2-*.dc.html` designs while keeping today's data and actions.

**Architecture:** Change the existing `dashboard.html`, `css/dashboard.css` and `js/dashboard*.js` in place. Pure data-to-HTML helpers go in a new module so they can be tested with `node:test`. One new table and one route (inside `api/client.js`) store payroll staff changes.

**Tech Stack:** Plain HTML, CSS and ES modules; Vercel functions; Neon. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-11-client-portal-e2-design.md`

## Global Constraints

- The design file named in each task is the source for layout, copy and colours. Colours go through `css/variables.css`.
- Keep: welcome banner (`.hero`), 12-month bookkeeping tracker, latest activity, detailed Profit & Loss.
- Company Secretary stays in the menu, showing "Coming soon".
- No made-up data: `[placeholder]` values in designs become real data or are omitted.
- Do not change admin pages. Admin "view as client" (`?client=`) stays read-only and working.
- No new file under `api/`; add actions to `api/client.js`.
- Do not run SQL against the database or push without the user's go-ahead.
- Page checks: serve the repo locally and use Playwright with `/api/*` and auth mocked from a script in the scratchpad; compare with the design file at 1440px and 390px wide; no console errors.

## Review Focus

1. A brand-new client (no onboarding, events, files or Xero): every page shows its designed empty state, never an endless skeleton.
2. One API call fails: only that section shows an error; the rest of the page renders.
3. Long file names and company names at 390px: text wraps or truncates, no sideways page scroll.
4. Admin viewing a client: no upload, accept, answer or staff-change controls.
5. Unsaved profile input survives switching to another tab and back.

## File Structure

| File | Responsibility |
|---|---|
| `dashboard.html` | Menu and view markup |
| `css/dashboard.css` | All portal styling |
| `js/portal-render.js` (new) | Pure helpers: tables, deadline lists, empty states |
| `js/dashboard*.js` | Loading data and wiring actions |
| `js/profile.js` | Profile form, usable inside the portal and on `profile.html` |
| `lib/staff-changes.js`, `lib/routes/staff-changes.js`, `sql/staff-changes.sql` (new) | Staff change storage |
| `tests/*.test.js` (new) | `node --test` |

Every task ends with: run its checks, then `git add` its files and commit locally.

---

### Task 1: Menu and shared pieces

**Files:** Modify `dashboard.html`, `css/dashboard.css`, `css/variables.css`, `js/dashboard.js`. Create `js/portal-render.js`, `tests/portal-render.test.js`.
**Design:** `E2-Home.dc.html` (sidebar), `E2-Empty.dc.html`.

**Interfaces — Produces:**
- `emptyState({title, text, action?: {label, view}}): string`
- `dataTable(headers: string[], rows: string[][]): string` (cells are ready HTML)
- `deadlineList(items: {date: "YYYY-MM-DD", title: string}[], today: string): string` (open or future items, soonest first, max 4)
- All three escape plain-text arguments.
- `switchView(view)` also sets `location.hash`; `[data-go="<view>"]` anywhere calls it.

- [ ] Test `emptyState escapes its text`: `emptyState({title:"<b>",text:"x"})` contains `&lt;b&gt;` and not `<b>`.
- [ ] Test `deadlineList sorts and caps`: six future items given out of order yield the four earliest, in order.
- [ ] Run `node --test tests/`, expect failure; implement; expect pass.
- [ ] Menu order: Home, For your review, Transactions to explain (indented, no icon), Documents; "Services": Bookkeeping (#17703C), Tax (#2456D6), Payroll (#B45309), ESG (#0E7490), Company Secretary (#5A6475) as coloured squares; "Account": Profile & company. Active item: `#0B1830` background, white text. Badges `#B45309`.
- [ ] Page check: each menu item opens its view; reload keeps the view.

### Task 2: Home, new-client and loading

**Files:** Modify `dashboard.html`, `css/dashboard.css`, `css/skeleton.css`, `js/dashboard.js`.
**Design:** `E2-Home.dc.html`, `E2-Home-New.dc.html`, `E2-Loading.dc.html`.

**Interfaces — Consumes:** `emptyState`.

- [ ] Order: heading ("Welcome back, {first name}", date, Upload documents button), welcome banner, [Calendar | To do] at 1.8:1, From Xero, bookkeeping tracker, latest activity.
- [ ] From Xero card holds cash balance, outstanding invoices and the existing detailed Profit & Loss, with a "Bookkeeping reports" link.
- [ ] Banner no longer repeats the greeting now in the heading: its tag reads "Your account".
- [ ] To do shows count in the title; rows match the design (title, "Service · due date", action button).
- [ ] New client (no events, files or reviews, onboarding incomplete): heading "Welcome to TeraKira, {name}", "Getting started" card, designed empty text in Calendar, To do and Xero. Banner, tracker and activity stay.
- [ ] Replace the dot page loader with skeletons shaped like the loading design.
- [ ] Page check with three mocks: full data, all empty, events request returning 500.

### Task 3: Bookkeeping, Tax, ESG

**Files:** Modify `js/dashboard-work.js`, `dashboard.html`, `css/dashboard.css`, `tests/portal-render.test.js`.
**Design:** `E2-Bookkeeping.dc.html`, `E2-Tax.dc.html`, `E2-ESG.dc.html`.

**Interfaces — Consumes:** `emptyState`, `dataTable`, `deadlineList`; work rows from `/api/client?action=work`. `initWork({userId, onFilings, getDeadlines, organisation})` where `getDeadlines(service)` returns `deadlineList` items.

- [ ] Bookkeeping: subheading "Xero file: {organisation}" when known; "Upload bank statements" button; open-transactions notice with "Answer now"; "Monthly books" table Month | Status | Report; Deadlines.
- [ ] Tax: "Filings & payments" table Item | Period | Due | Status (files as links); "Tax documents" table from files on Filed/Paid rows; Deadlines.
- [ ] ESG: `emptyState({title:"ESG partner not linked", text:"Link your ESG partner account to see your report status and figures here."})`; no link button, since there is nothing to link to.
- [ ] Empty copy comes verbatim from `E2-Empty.dc.html`, minus bracketed placeholders.
- [ ] Page check: with rows, without rows, as admin viewing a client.

### Task 4: Payroll and staff changes

**Files:** Create `sql/staff-changes.sql`, `lib/staff-changes.js`, `lib/routes/staff-changes.js`, `tests/staff-changes.test.js`. Modify `api/client.js`, `js/dashboard-work.js`, `css/dashboard.css`.
**Design:** `E2-Payroll.dc.html`.

**Interfaces — Produces:**
- Table `staff_changes(id uuid pk, user_id uuid fk cascade, change_type text, employee text, effective_on date, details text, file_name text, file_path text, created_at timestamptz)`
- `parseStaffChange(data, userId): {type, employee, effectiveOn, details, fileName, filePath}`, throws `ProfileError(400)`
- `GET /api/client?action=staff-changes` (own rows), `POST` same URL (client only, 403 for admin); POST emails `ADMIN_NOTIFICATION_EMAIL` via `sendMail`.

- [ ] Tests: valid input round-trips; type outside `New employee | Resignation | Salary change | Overtime / allowance | Unpaid leave` throws; empty employee throws; `effectiveOn:"2026-02-30"` throws; file path outside `bank-statements/{userId}/` throws.
- [ ] Run, expect failure; implement; expect pass.
- [ ] Page: payroll table Month | Staff | Net pay | Status; statutory table Month | EPF | SOCSO | EIS | PCB | Paid on; "Report a staff change" form with optional file; Deadlines. A missing table shows an error in the form only.
- [ ] Page check: submit shows confirmation; admin view has no form.

### Task 5: Reviews, Transactions, Documents

**Files:** Modify `js/dashboard-reviews.js`, `js/dashboard-queries.js`, `js/dashboard.js`, `dashboard.html`, `css/dashboard.css`.
**Design:** `E2-Reviews.dc.html`, `E2-Transactions.dc.html`, `E2-Documents.dc.html`, `E2-Empty.dc.html`.

- [ ] Restyle cards, tabs, forms and tables to the designs; keep all element ids the scripts use.
- [ ] Reviews shows the open-transactions notice and the footer note.
- [ ] Transactions shows the batch header and footer help text.
- [ ] Documents: "Uploading for:" label when a request is preset; two distinct empty states ("No files yet", "No files match these filters" with Clear filters).
- [ ] Page check: accept, reject with comment, answer a transaction, upload validation message, upload-again dialog.

### Task 6: Profile & company inside the portal

**Files:** Modify `js/profile.js`, `profile.html`, `dashboard.html`, `js/dashboard.js`, `css/profile.css`.
**Design:** `E2-Profile.dc.html`.

**Interfaces — Produces:** `initProfile({root: HTMLElement, user, userId}): Promise<void>` exported from `js/profile.js`.

- [ ] Move page logic into `initProfile`; `profile.html` calls it (admin use unchanged).
- [ ] Portal "Profile & company" view calls it on first open only.
- [ ] Sections in design order: Company, Tax and statutory numbers, Addresses and contact, Directors and shareholders, Bank accounts, Your login details, Services, Reminders, Xero; then the existing onboarding answers.
- [ ] Portal links to `/profile.html` become `data-go="profile"`.
- [ ] Page check: save a section; type, switch tab, return, text still there; `profile.html?userId=` as admin.

### Task 7: Onboarding

**Files:** Modify `css/onboarding.css`, `js/onboarding.js`, `onboarding.html`.
**Design:** `E2-Onboarding.dc.html`.

- [ ] Match step layout, headings, question pills, checklist rows and bottom bar. `data-act` attributes, saved data shape and `onboarding-model.js` stay unchanged.
- [ ] Remove the "Flow map" tab only if the design has none.
- [ ] Page check: walk all steps, reload, answers restored.

### Task 8: Whole-portal check

- [ ] `node --test tests/` passes.
- [ ] Walk each Review Focus item in Playwright and record the result.
- [ ] Screenshot every view at 1440px and 390px for the user.
