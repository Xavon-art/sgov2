# SmartGov Repair & Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish the real RPC-backed USG/LSG dashboard loops — correct executive reporting, budget/event funding, event approval, compliance/alerts/audit, broadcast, and realtime refresh — then remove stale UI.

**Architecture:** Repair in place inside the existing Vite/React/Express/Supabase stack; no new auth model, no new charting library, no font swap. Every change is verified with typecheck/build/navigation/reveal checks plus live Supabase MCP assertions on functions, triggers and signal producers. DB changes are written as re-appliable migrations and applied by the parent, never by parallel workers.

**Tech Stack:** React 19 + TypeScript strict, Express 5, Tailwind 4, Supabase/Postgres via `pg`, Supabase Realtime broadcast signals.

**Spec:** `docs/superpowers/2026-11-30-smartgov-repair-polish-design.md`

## Global Constraints

- Keep existing Fraunces/Inter fonts and navy/brass tokens (`src/styles/globals.css:102-128`); apply `ui-ux-pro-max` accessibility rules: 4.5:1 contrast, 44px targets, visible focus rings, skeleton loading, reduced-motion, `cursor-pointer`, Lucide icons only.
- `/app/admin/*` stays USG-only (`src/portal/AppLayout.tsx:54-56`).
- Realtime remains a **signal channel** carrying only a kind; clients re-fetch through the authenticated API. Keep the 60s `pollTick` fallback (`PortalContext.tsx:142-145`).
- Migrations must be idempotent (`create or replace`, `drop trigger if exists`) and re-appliable; apply with `node scripts/apply-one-migration.mjs <file>` or Supabase MCP `knlasorjxyqvhdecrubm`.
- Period-labelled proposal/event counts become **“All time”**; only budget aggregates remain period-scoped (user decision).
- USG read-only council view disables the LSG-style panel; no `councilId` API parameter (user decision).
- USG approves LSG events; USG-created events stay honored immediately (user decision).
- No liquidation alert (no data source). Budget guard checks filing date only. Notification labels use existing `kind`. `status='honored'` counts as approved; no backfill. Admin signals go to USG-side accounts only.

## Review Focus

1. An expired/closed budget period still accepting filings → Task 1 adds the RPC guard and Task 3 surfaces the API error; test: filing against an ended period returns `period_closed`.
2. An unapproved LSG event appearing on the calendar → Task 4 gates both the page and the RPC; test: `honor_status='pending'` is absent from calendar/upcoming output.
3. An LSG user seeing/using USG-only buttons → Task 5 gates the UI and the RPC stays authoritative; test: `can.broadcastAnnouncement === false` hides controls.
4. A future due date being reported as “approaching” → Task 5 fixes the date math; test: a date 10 days out produces no deadline alert, 2 days out does.
5. A subscribed realtime kind with no producer → Task 6 adds producers; test: every kind in `src/lib/realtime.ts` has a DB or API producer, and every `useRealtimeSignals` consumer subscribes to a produced kind.

---

### Task 1: Database migrations (parent-owned)

**Files:**
- Create: `supabase/migrations/20261130001400_budget_period_guard.sql`
- Create: `supabase/migrations/20261130001500_usg_event_budget.sql`
- Create: `supabase/migrations/20261130001600_signal_producers.sql`
- Test: live Supabase MCP assertions (no local test framework)

**Interfaces:**
- Produces: `smartgov.budget_period_is_open(p_period uuid)`; `smartgov.public_submit_event_budget(p_session_token text, p_event_id uuid, p_amount numeric, p_note text) returns jsonb`; `public.sgov_broadcast_org_signal(p_organization_id uuid, p_kind text)`; triggers for `audit`, `compliance`, `alert_settings`, `invite`, `unit`; a DELETE trigger for task signals.
- Consumes: existing `smartgov.sgov_broadcast_signal(uuid,text)`, `smartgov.budget_is_usg(accounts)`, `smartgov.is_usg(uuid,uuid)`.

- [ ] **Step 1: Write migration files** with the exact signatures above. Period guard: reject filing when `current_date` is outside `starts_on`/`ends_on` or status is not `open`. USG budget wrapper: organization-scoped `event_id` request, no unit requirement, USG-only. Signal helper: fan out to active accounts in the org through `sgov_broadcast_signal`. Admin signal triggers insert-free (broadcast only) and target org/USG-side accounts.
- [ ] **Step 2: Apply via `node scripts/apply-one-migration.mjs 20261130001400_... 20261130001500_... 20261130001600_...`**
- [ ] **Step 3: Verify via MCP** — assert each function exists with expected identity arguments; assert triggers are present with `tgenabled='O'`; assert `select public.sgov_broadcast_org_signal(org,'survey')` executes without error inside a rolled-back transaction.
- [ ] **Step 4: Commit migration files only.**

### Task 2: Overview + executive report remodel

**Files:**
- Modify: `src/portal/pages/OverviewPage.tsx`, `src/portal/pages/ReportsPage.tsx`, `src/pages/api/overview/route.ts`, `src/pages/api/reports/executive/route.ts`, `src/styles/globals.css`
- Test: `npm run typecheck && npm run build && npm run check:navigation && npm run check:reveal`

**Interfaces:**
- Consumes: Task 1 period guard (not directly), `/api/portal/session` snapshot, `portal.pollTick`.
- Produces: role-scoped report payloads with honest `All time` captions; no LSG panel for org-scoped read-only view.

- [ ] **Step 1: Fix API data bugs** — `/api/overview` reads `count` not `unreadCount`; replace hard-zeroed LSG budget with `lsg_budget_dashboard`; resolve stale `periodId` via default period; hide LSG panel when payload is organization-scoped and `viewingCouncilId` is set.
- [ ] **Step 2: Relabel all-time metrics** to “All time” in both pages; keep period-scoped budget aggregates labelled with the period.
- [ ] **Step 3: Remove stale blocks** — USG Advisory strip, duplicated “Your council this period” tiles, redundant council table where replaced by a linked scorecard, unused icons/context/dead types. Make list rows link to `/app/events`, `/app/submissions/:id`, and council/budget views.
- [ ] **Step 4: Add print CSS** (`@media print`) and complete CSV exports with period + generated timestamp; export the same sections shown on screen.
- [ ] **Step 5: Make refresh call `triggerRefresh()`** so session-derived data updates.
- [ ] **Step 6: Verify** with the four commands; UI must keep existing color tokens and accessible focus/hover states.
- [ ] **Step 7: Commit.**

### Task 3: Budget pool + optional event budget

**Files:**
- Modify: `src/portal/pages/BudgetPage.tsx`, `src/portal/pages/EventsPage.tsx`, `src/pages/api/events/[id]/budget/route.ts`, `src/pages/api/budget/requests/route.ts`
- Test: `npm run typecheck && npm run build` + MCP check that `public_submit_event_budget` exists

**Interfaces:**
- Consumes: Task 1 `public_submit_event_budget`, `smartgov.budget_period_is_open`; existing `list_budgets`/`budget_detail`.
- Produces: `GET /api/events/:id/budget`; event-linked budget rows with `eventId`; upcoming events with filing state.

- [ ] **Step 1: Add GET handler** to `src/pages/api/events/[id]/budget/route.ts` using `list_budgets`/`budget_detail`; return `{ ok, request | null }`.
- [ ] **Step 2: Route USG event-budget POST** to `public_submit_event_budget`; keep LSG on the existing unit path; hide/disable the button where the RPC still rejects.
- [ ] **Step 3: Add unit picker** for multi-unit LSG officers; allow USG as an allocation target; add bulk-allocation control (API already exists).
- [ ] **Step 4: Surface `eventId`** in budget list shapes and render Upcoming events with filing state (none/pending/approved) in the budget view.
- [ ] **Step 5: Surface period-closed errors** from the RPC in both UI forms.
- [ ] **Step 6: Verify + commit.**

### Task 4: Event approval and calendar gating

**Files:**
- Modify: `src/portal/pages/EventsPage.tsx`, `src/portal/pages/StatusTrackingPage.tsx`, new migration already in Task 1 if needed
- Test: `npm run typecheck && npm run build && npm run check:navigation`

**Interfaces:**
- Consumes: `list_events` fields `canDecide`, `honorStatus`, `status`, `source`.
- Produces: a single `onCalendar` predicate honoring `status='honored' OR honor_status='honored'`, excluding cancelled/rejected/not_honored.

- [ ] **Step 1: Gate calendar/Upcoming** in `EventsPage.tsx:172-187,223-231` and align the unified calendar RPC predicate (`20260101003230_unified_calendar.sql:83-104`) via a small re-appliable migration if needed.
- [ ] **Step 2: Keep pending claims** only in “Event proposals” and Status Tracking approval card; align their scopes.
- [ ] **Step 3: Gate Cancel/Request-budget buttons** on permission fields so the UI matches RPC authorization; keep deny reason (≥3 chars) and cancel confirmation.
- [ ] **Step 4: Verify + commit.**

### Task 5: Compliance, alerts, audit and broadcast

**Files:**
- Modify: `src/portal/pages/AdminPages.tsx`, `src/pages/api/alerts/route.ts`, `src/pages/api/compliance/route.ts`, `src/pages/api/audit/route.ts`, `src/portal/adapter.ts`
- Test: `npm run typecheck && npm run build`

**Interfaces:**
- Consumes: `can.broadcastAnnouncement`, `can.*` permissions, Task 1 admin signals.
- Produces: correct alert computations; no USG-only controls for LSG; broadcast toast with real `notified` count.

- [ ] **Step 1: Fix alerts** — `daysLeft` from a real future-date difference; only 1–3 days triggers; unread count category; LSG `link` and `settings`; hide threshold form for LSG; drop liquidation alert copy.
- [ ] **Step 2: Gate compliance Remind/Remind All** on `can`; remove the liquidation claim from the caption.
- [ ] **Step 3: Fix audit actor labeling** for null/central actors; keep search/filter.
- [ ] **Step 4: Remove Council Management toast-only “Manage” stub and dead verify route call**, or wire them to real endpoints.
- [ ] **Step 5: Broadcast** — show returned `notified` count; stop unconditional “USG Advisory” labeling (`adapter.ts:306-312`); keep server-side USG-only check and all-active-account insert untouched.
- [ ] **Step 6: Verify + commit.**

### Task 6: Realtime coverage and stale-surface cleanup

**Files:**
- Modify: `src/lib/realtime.ts`, `src/portal/PortalContext.tsx`, `src/portal/pages/GovernmentStructurePage.tsx`, `src/portal/pages/InviteLSGPage.tsx`, `server/routes.compat.ts`
- Delete: `src/portal/pages/PlaceholderPage.tsx`, `src/portal/pages/DocumentsPage.tsx` (unrouted/no API)
- Test: `npm run typecheck && npm run build && npm run check:navigation` + MCP signal-producer check

**Interfaces:**
- Consumes: Task 1 `public.sgov_broadcast_org_signal` and new triggers.
- Produces: every subscribed kind has a producer; all dashboard pages refresh via signal or `pollTick`.

- [ ] **Step 1: Add new kinds** (`audit`, `compliance`, `alert_settings`) to `src/lib/realtime.ts`; keep `message` excluded from the global subscription.
- [ ] **Step 2: Make GovernmentStructurePage reload on its tick/structure signal** and InviteLSGPage depend on `pollTick`.
- [ ] **Step 3: Verify via MCP** that `survey`, `invite`, `unit`, `audit`, `compliance`, `alert_settings` each have a producer and that no client subscribes to an unproduced kind.
- [ ] **Step 4: Remove stale files and dead compat routes**; keep anything still imported by live routes.
- [ ] **Step 5: Verify + commit.**

### Task 7: Final verification and delivery

- [ ] **Step 1: Run** `npm run typecheck`, `npm run build`, `npm run check:navigation`, `npm run check:reveal`.
- [ ] **Step 2: Confirm** all new migrations are recorded in `smartgov.applied_migrations` via MCP and all functions/triggers exist with expected definitions.
- [ ] **Step 3: Commit** any remaining docs/plan files.
- [ ] **Step 4: Push** the branch to origin so Vercel deploys; report the commit SHA and remote status.
