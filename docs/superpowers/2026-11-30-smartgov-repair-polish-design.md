# SmartGov — Repair & Polish (USG/LSG governance portal)

Date: 2026-11-30
Status: draft for approval

## Intent / why

SmartGov is a centralized management system for a **federated student government**: one University Student Government (USG) with many Local Student Governments (LSGs) under it (`README.md:3`). The portal must let USG govern, allocate budget, approve LSG proposals/events, broadcast to everyone, and audit the record; LSGs must submit work, request and spend budget, post events, and see their own performance.

Recent slices already replaced the old snapshot-driven dashboards with real API/RPC-backed ones (`1309cca`, `e1cbbe9`, `34a7694`, `7d548aa`, `f532a5f`, `6eb0ccd`). The system is **mostly real, but unfinished**: several features look complete in the UI while the underlying logic is broken, and the realtime layer is partial. This work finishes those loops and removes the leftover UI from the port, without replacing the data model.

## Goals

1. **Executive report and overview work for both roles.** USG and LSG see correct, role-scoped, period-aware numbers; metrics that claim to be “this period” really are; alerts and budget tiles show real values.
2. **Budget is a full loop.** USG sets a pool with amount and validity window; allocates to units; LSGs and USG can file requests; a request can be **optionally linked to an event** and read back; upcoming events appear in the budget view.
3. **Event governance is coherent.** USG creates events directly; LSGs post event proposals that **USG approves/denies**. Only honored/approved events appear on the calendar and “Upcoming”. Denials carry a reason; cancellations require confirmation.
4. **Compliance, alerts, and audit log are trustworthy.** Alerts are computed from real dates, unread counts are real, LSG users cannot see or use USG-only controls, and audit entries arrive live.
5. **Broadcast is automatic and USG-only.** One USG broadcast creates a notification for every active account in the org and pushes a realtime signal; only USG-side accounts can send.
6. **Realtime is complete with a safe fallback.** Every dashboard surface either subscribes to a real signal or refreshes on the existing 60s `pollTick`; no page subscribes to a signal that has no producer.
7. **Old UIs are removed**, not merely hidden: duplicate tiles, synthesized/adapter-only blocks, dead types, unrouted pages, and shadowed compat routes.

## Non-goals

- No new auth model, no RLS-based browser identity, no change to the session-cookie scheme.
- No new charting library; no new font family.
- No rebuild of surveys, tasks, structure, inbox, or messaging beyond the realtime fixes named below.
- No destructive data migration; no redefinition of the federated org model.

## Anti-goals (what would make this a failure even if it “works”)

- A page that shows a plausible number that is actually hard-coded, zeroed, or all-time when labelled “this period”.
- A button that is visible but rejected by the RPC, or a signal that is subscribed to but never produced.
- An unapproved LSG event appearing on the public calendar.
- A broadcast that only reaches part of the org, or that can be sent by an LSG account.

## Constraints / conventions

- Stack: Vite + React 19 + TypeScript strict, Express 5, Supabase/Postgres via `pg`, Tailwind 4 (`README.md:5-13`, `package.json:19-66`). `AGENTS.md` Next.js block is an auto-managed artifact, not the real stack.
- Portal access control: `/app/admin/*` is USG-only (`src/portal/AppLayout.tsx:54-56`).
- Realtime is a **signal channel**, not a data channel: `realtime.send` on `sgov-signals-<account>` carries only a kind; clients always re-fetch through the authenticated API (`src/lib/realtime.ts:8-24`, `20260101004500_structure_hardening.sql:20-45`). Keep the 60s poll as fallback (`PortalContext.tsx:142-145`).
- Migrations must be idempotent (`create or replace`, `drop trigger if exists`) and applied via `scripts/apply-one-migration.mjs` or Supabase MCP project `knlasorjxyqvhdecrubm` (`README.md:47-57`).
- UI/UX direction from `ui-ux-pro-max`: **Minimal & Direct / Accessible & Ethical**, high-contrast navy, 4.5:1 text, 44px targets, visible focus rings, skeleton loading, reduced-motion support, `cursor-pointer` on interactive elements, Lucide icons only (no emoji). **Keep the existing Fraunces/Inter + navy/brass tokens** (`src/styles/globals.css:102-128`); the recommended EB Garamond/Lato pairing is not worth the churn.

## Approaches considered

| Approach | Tradeoff | Verdict |
|---|---|---|
| **1. Repair + polish** — fix the existing RPC-backed pages and signals in place, then remodel the surfaces | Lowest risk; preserves the data model and recent commits; some legacy adapter outputs remain | **Chosen** |
| 2. Rebuild workflows — new tables/RPCs for approvals, compliance, announcements | Cleaner domain model, but high risk and much larger migration/verification surface | Rejected for now |
| 3. Visual redesign first — remodel UI, defer logic | Looks done while numbers remain wrong; violates the anti-goals | Rejected |

User decisions: **USG approves LSG events** (USG-created events stay honored immediately); **Approach 1**.

## Design / decided how

### A. Executive report + overview (`ReportsPage.tsx`, `OverviewPage.tsx`, `/api/reports/executive`, `/api/overview`)

- Keep one `/app/reports` route with two server-driven variants; make the USG variant clearly the **University Executive Report** (scorecard + pool + upcoming events), and the LSG variant a **Council Period Report**. No separate route needed.
- Fix `/api/overview` to read `count` from `unread_notification_count`, not `unreadCount` (`api/overview/route.ts:115,132,177,212` vs `...notifications_audit_outbox.sql:205-208`).
- Replace the hard-zeroed LSG budget (`api/overview/route.ts:206-209`) with `lsg_budget_dashboard` data already used by `/api/budget/overview`.
- **User decision — period semantics:** rename the captions to **“All time”** for proposal/event counts and lists. Do not add period parameters to `list_proposals`/`list_events` in this slice; only the budget aggregates stay period-scoped.
- Add a period selector to Overview; resolve a stale `periodId` by falling back to the default period before calling `list_budget_units`.
- **User decision — read-only council view:** disable the LSG-style panel when the payload is organization-scoped (USG viewing a council). Do not add a `councilId` parameter to either API in this slice; never show university totals under “Your council”.
- Make lists clickable: council rows drill into budget/read-only view; upcoming events link to `/app/events`; proposals link to `/app/submissions/:id` or the report detail.
- Add `@media print` styling and include period + generated timestamp in both CSV exports, with the same sections on screen and in export.
- Remove: “USG Advisory” strip (`OverviewPage.tsx:241-254`), duplicate “Your council this period” tiles (`:351-370`), redundant “Council status” table if the report scorecard is linked (`:291-350`), unused icons/context/dead `periods` variable (`:3-13`, `:119-121`, `:162`), and unused type fields in both pages.
- Refactor refresh handlers to call `triggerRefresh()` so session-derived announcements/permissions are not stale.

### B. Budget pool + event budget (`BudgetPage.tsx`, `EventsPage.tsx`, budget/events routes)

- Keep the USG pool UI (`BudgetPage.tsx:527-536,1097-1168`) and RPCs (`20261130000500_budget_pool.sql:16-127`). Enforce the validity window on filing: reject requests outside `starts_on`/`ends_on`, and auto-close/expire an `open` period whose `ends_on` has passed (lazy on read + RPC guard; no scheduler dependency).
- Keep allocations (`20261130000500_budget_pool.sql:129-191`). Add the missing UI affordances: USG as an allocation target (the RPC already permits it), a bulk-allocation control (API already exists), and a unit picker for LSG officers with multiple units (currently `units[0]` at `BudgetPage.tsx:399-408`).
- Add a **GET `/api/events/:id/budget`** backed by the existing `list_budgets`/`budget_detail` read RPCs (`20260101003220_event_budget_link.sql:150-284`). The event detail “Request budget” flow will first fetch and show any linked request, then allow creating one.
- Make the write path work for USG: `submit_event_budget` currently delegates to `submit_unit_budget_request`, which forbids USG and requires `event.unit_id` (`20260101005020_budget_compat.sql:20-37`; `20260101005010_budget_rpcs.sql:714-742`). Add a USG-side wrapper that files an organization-scoped request with `event_id` and no unit requirement, preserving the LSG path. Hide/disable “Request budget” where the RPC would still reject it.
- Expose `eventId` in budget list/overview row shapes so the Budget page can show the link, and render **Upcoming events** with their budget filing state (no request / pending / approved) instead of the current static suggestion (`BudgetPage.tsx:733-756`).

### C. Events: approval, calendar, denial, cancellation (`EventsPage.tsx`, `StatusTrackingPage.tsx`)

- Preserve the chosen model: USG posts are honored on create; LSG posts are claims with `honor_status='pending'` (`20260101004800_status_consumer_repair.sql:403-425`).
- Gate calendar and “Upcoming” on `honor_status='honored'` (plus non-cancelled), both in `EventsPage.tsx:172-187,223-231` and in the unified calendar RPC (`20260101003230_unified_calendar.sql:83-104`). Pending proposals stay in the “Event proposals” tab (`EventsPage.tsx:420-425,577-641`) and the Status Tracking approval card (`StatusTrackingPage.tsx:159-226`).
- Keep the working deny-with-reason (≥3 chars) and cancel-confirmation flows; align the two approval lists to the same scope so USG sees all pending LSG claims and an LSG sees only its own.
- Hide “Cancel”/“Request budget” when `canDecide`/permission indicates the RPC will reject; keep server-side checks authoritative.

### D. Compliance, alerts, audit, broadcast (`AdminPages.tsx` + routes/RPCs)

- Alerts: fix `daysLeft` math (`api/alerts/route.ts:32-37,125-128`) so only 1–3 days out triggers “approaching”; use `liquidationOverdueDays` for a real liquidation alert; fix `unreadCount` category filter (`:167`); return `settings` and the correct `link` field for LSG (`:65-79`); hide the threshold form for LSG.
- Compliance: gate Remind/Remind All buttons on `can` (`AdminPages.tsx:156-165,214-221`); stop claiming liquidation status in the caption until the data exists; add a dedicated signal on reminder/decision changes.
- Audit: keep read scope, but fix actor-role labeling for null/central actors (`api/audit/route.ts:53`) and add an `audit` signal so new entries push instead of waiting 60s.
- Council Management: remove the toast-only “Manage” stub and the dead `handleVerify` route call, or wire them to real endpoints; do not ship a button that does nothing.
- Broadcast: keep the server-side USG-only check (`20261130001000_broadcast_notification.sql:20-25`) and the all-active-account insert (`:27-36`). Make the UI show the returned `notified` count instead of a generic toast, and stop labelling every notification as “USG Advisory” without an author check (`adapter.ts:306-312`). Keep the notification cap as a deliberate limit and document it.

### E. Realtime coverage + cleanup

- Repair the `survey` producer: both migrations call undefined `public.sgov_broadcast_org_signal` (`20261129001400_survey_realtime.sql:15`, `20261129001800_survey_requests.sql:223`) with swallowed exceptions. Define the function (org-wide signal fan-out) or replace the calls with the existing per-account `sgov_broadcast_signal`.
- Add producers for `invite` and `unit` (currently subscribed globally with no producer, `PortalContext.tsx:156`), and for `audit`, `compliance`, `alert_settings` (new kinds in `src/lib/realtime.ts:14-24`). Keep `message` excluded from the global subscription (`PortalContext.tsx:151-153`).
- Make `GovernmentStructurePage` actually reload on its 30s tick/structure signal (`GovernmentStructurePage.tsx:142-147,190-230,973`) and make `InviteLSGPage` depend on `pollTick`, not the stable `triggerRefresh` (`:104-106`).
- Add a DELETE trigger for task signals (`20261129000000_submission_realtime.sql:76-94`) if task deletion is a user action.
- Remove stale surfaces: `src/portal/pages/PlaceholderPage.tsx`, unrouted `DocumentsPage.tsx` (no route/API), the dead `/api/budget` and `/api/events` blocks in `server/routes.compat.ts:255-365`, and the legacy `realtime_events` publication remnants (`20260101004500_structure_hardening.sql:115-129`). Do not remove adapter outputs still consumed by other pages.

## Resolved during builder check (builder calls, not user decisions)

- **Liquidation alert:** dropped. There is no liquidation table/RPC, and the non-goals rule out a new data source. Keep the setting but stop implying a liquidation signal exists anywhere in the UI.
- **Budget period guard:** check `current_date` (filing date) against `starts_on`/`ends_on`; a closed or expired period rejects new requests. Do not validate the linked event date — the pool window governs filing, not event scheduling.
- **Notification author:** use existing `kind` values for source labelling; do not add an author column. Remove the unconditional “USG Advisory” label instead of building a broad notification-schema migration.
- **Legacy event approval:** the calendar/Upcoming predicate treats `status='honored'` as equivalent to `honor_status='honored'`; no backfill migration. New LSG claims remain `honor_status='pending'` and stay off the calendar.
- **Signal recipients:** `invite`, `unit` and survey signals go to affected accounts via the per-account helper; `audit`, `compliance` and `alert_settings` go to USG-side accounts only, since only they can act on them.

## What is left to the builder

- Exact RPC shape/name for the USG event-budget wrapper and the org-wide survey signal helper.
- Exact component boundaries for the remodeled Overview/Report sections and which duplicated blocks to delete first.
- Migration ordering and whether to fold small fixes into one migration or several; every migration must be re-appliable.
- Verification after each workstream: `npm run typecheck`, `npm run build`, `npm run check:navigation`, `npm run check:reveal`, plus MCP checks on the live Supabase project for functions/triggers/signal producers.
- No further open decisions: all reviewer questions are resolved in the sections above.
