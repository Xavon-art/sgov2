# SmartGov Next Wave Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the notification, profile, theme, AI, guided-tour, and separate unitary-dashboard improvements described in the approved spec.

**Architecture:** Each task adds a thin API/RPC wrapper over existing SmartGov primitives, then wires a focused UI surface. Pure helpers (link resolution, palette allowlist, AI prompt, tour steps, unitary detection) get Node tests; UI and DB behavior are verified with typecheck, build, navigation checks, and Supabase MCP inspection.

**Tech Stack:** React 19 + React Router 7, Tailwind 4 CSS-first tokens, TypeScript, Next-style API routes bundled by `scripts/build-vercel-function.mjs`, Supabase Postgres RPCs, Nodemailer SMTP, Google Gemini Flash-Lite via server-side fetch, `motion` for CSS-compatible transitions, Node built-in test runner via `tsx --test`.

**Spec:** `docs/superpowers/specs/2026-11-30-smartgov-next-wave-design.md`

## Global Constraints

- Keep Fraunces/Inter and the existing navy/brass tokens; `ui-ux-pro-max` supplies accessibility rules, not a font/color replacement.
- All interactive controls: 44px minimum target, `cursor-pointer`, visible focus ring, Lucide-only icons.
- Respect `prefers-reduced-motion`; never reintroduce ungated `opacity: 0`; keep the reveal contract.
- Never expose `GEMINI_API_KEY`, SMTP credentials, or service keys to the browser.
- Notification clear-all deletes rows; it is not the same as mark-all-read.
- AI is static app knowledge only: no live account/budget/message data, no actions, no user configuration.
- Unitary is a separate component tree, not a second URL namespace and not a panel inside the federated dashboard.
- Every migration must be re-appliable (`create or replace`, `if not exists`, `drop trigger if exists`).
- Do not run `npm run lint` as a gate; it has a large pre-existing error baseline.

## Review Focus

- Legacy notification links `/usg/*` and `/lsg/*` must still open the right `/app/*` page — Task 1 test pins `resolveNotificationHref`.
- A viewed notification must immediately drop the badge count — Task 1 pins optimistic decrement plus POST method.
- A >25 MB avatar or non-image must be rejected before upload — Task 2 pins client validation and DB constraint.
- Password-change/reset email must contain a working button and must not leak the OTP in logs — Task 2 pins template test and route behavior.
- AI must refuse off-topic questions and never claim live data — Task 4 pins prompt test.
- Tour steps must only target anchors that exist for that role/page — Task 5 pins anchor test and `check:navigation`.
- Central/unitary users must never see LSG council lists or USG approval queues — Task 6 pins role-switch test and manual verification.

---

### Task 1: Notification bell repair and clear-all

**Files:**
- Create: `src/lib/notification-links.ts`, `src/pages/api/notifications/clear/route.ts`, `supabase/migrations/20261130001800_clear_notifications.sql`, `tests/notification-links.test.ts`
- Modify: `src/portal/PortalContext.tsx`, `src/portal/ui/TopBar.tsx`, `src/pages/notifications/NotificationsClient.tsx`, `package.json` (add `test` script)

**Interfaces:**
- Consumes: existing `mark_notification_read(text, uuid)`, `mark_all_notifications_read(text)`, `delete_notification(text, uuid)`, `unread_notification_count(text)`.
- Produces: `resolveNotificationHref(link: string | null | undefined): string`; `DELETE /api/notifications/clear` → `{ ok: true, deleted: number }`; `smartgov.clear_notifications(p_session_token text) returns jsonb` and public forwarder.

- [ ] **Step 1: Add test script and failing link test**

Add to `package.json` scripts: `"test": "tsx --test tests/**/*.test.ts"`.

`tests/notification-links.test.ts` must assert:
- `/usg/events?event=abc` → `/app/events?event=abc`
- `/lsg/request?tab=tasks&task=x` → `/app/submissions?tab=tasks&task=x`
- `/usg/messages?c=1&m=2` → `/app/inbox?c=1&m=2`
- `null`, `""`, and an unknown path → `/app/overview`

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/notification-links.test.ts`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement `src/lib/notification-links.ts`**

Export `resolveNotificationHref` with a static `Record<string,string>` map for `/usg/*` and `/lsg/*` prefixes. Preserve the query string verbatim. Default to `/app/overview`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- tests/notification-links.test.ts`
Expected: PASS.

- [ ] **Step 5: Add clear-all RPC migration**

Create `20261130001800_clear_notifications.sql`. Define `smartgov.clear_notifications(p_session_token text)` that authenticates, deletes only `smartgov.notifications where account_id = v_account.id`, and returns `{ok:true, deleted:<count>}`. Add `public.clear_notifications(text)` forwarder with `revoke all` then `grant execute to anon, authenticated, service_role`.

- [ ] **Step 6: Add and register the clear API route**

Create `DELETE /api/notifications/clear`, call `clear_notifications`, return `{ok:true, deleted}`. Add its import/registration in `server/routes.generated.ts` following the existing notification routes.

- [ ] **Step 7: Wire portal context**

In `PortalContext.tsx`: change mark-read fetch from `PATCH` to `POST`; optimistically set `readAt` on the target and decrement `unreadCount` only when the item was unread, then `triggerRefresh()`; on failure, reload. Add `clearAllNotifications()` that calls `DELETE /api/notifications/clear`, sets notifications to `[]` and unreadCount to `0`, then refreshes. Expose it through `useAuth()`.

- [ ] **Step 8: Wire TopBar and NotificationsClient**

In both, use `resolveNotificationHref(item.link ?? item.href)` for navigation; show a Clear all button next to Mark all read; disable both while pending; show errors near the dropdown/page. Keep notification body text excluded from realtime signal payloads.

- [ ] **Step 9: Verify and commit**

Run: `npm run typecheck && npm run build && npm run check:navigation`
Apply migration with `node scripts/apply-one-migration.mjs 20261130001800_clear_notifications.sql`; verify via Supabase MCP that the function exists and deletes only the caller’s rows.
Commit: `git commit -m "fix(notifications): repair unread badge, deep links, and add clear all"`

---

### Task 2: Profile, avatar, and email-confirmed credential changes

**Files:**
- Create: `supabase/migrations/20261130001900_profile_avatar.sql`, `src/pages/api/profile/route.ts`, `src/pages/api/profile/avatar/route.ts`, `src/pages/api/profile/password/request/route.ts`, `src/portal/pages/ProfilePage.tsx`, `tests/mail-templates.test.ts`
- Modify: `src/lib/mail/templates.ts`, `src/App.tsx`, `src/portal/ui/TopBar.tsx`, `src/portal/ui/Sidebar.tsx`, `src/lib/documents.ts`

**Interfaces:**
- Consumes: `update_my_profile(text,text)`, `update_officer_profile(text,text,text,text,text)`, `change_my_email(text,text,text)`, `begin_password_reset(text,text,int)`, `complete_password_reset(text,text,text)`, existing chunked upload RPCs.
- Produces: `smartgov.set_my_avatar(p_session_token text, p_storage_path text, p_mime_type text, p_size_bytes bigint)`, `smartgov.clear_my_avatar(p_session_token text)`, `passwordChangeEmail({to, code, minutes, url})`, `GET/PATCH /api/profile`, `POST/DELETE /api/profile/avatar`, `POST /api/profile/password/request`.

- [ ] **Step 1: Write failing template test**

`tests/mail-templates.test.ts` must assert `passwordChangeEmail` returns HTML containing a button whose `href` equals the supplied URL, escaped title text, and a text fallback with the URL. It must assert `esc("<script>")` produces escaped output.

- [ ] **Step 2: Run it and verify it fails**

Run: `npm test -- tests/mail-templates.test.ts`
Expected: FAIL because `passwordChangeEmail` is undefined.

- [ ] **Step 3: Implement the email template**

Add `passwordChangeEmail` to `src/lib/mail/templates.ts` using the existing `shell`, `button`, `fallbackLink`, and `codePanel` helpers. Reuse `passwordResetEmail` copy shape but change eyebrow/heading to “Password change”. Do not change `passwordResetEmail`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- tests/mail-templates.test.ts`
Expected: PASS.

- [ ] **Step 5: Add avatar migration**

Create `20261130001900_profile_avatar.sql`: add `avatar_path text` to `smartgov.accounts`; add `set_my_avatar` and `clear_my_avatar` security-definer RPCs that authenticate and only update the caller row; validate `p_size_bytes <= 26214400`, mime in `image/jpeg|image/png|image/webp|image/gif`, and storage path prefix `avatars/<account_id>/`; add public forwarders and grants.

- [ ] **Step 6: Add profile APIs**

`GET /api/profile` returns display/officer fields, email, role side, and avatar URL/path. `PATCH /api/profile` accepts `{displayName?, fullName?, campusDepartment?, program?, position?, email?, currentPassword?}`; routes each field to the existing RPC, requiring `currentPassword` for email. `POST /api/profile/password/request` authenticates, calls `begin_password_reset` with the caller’s email and a fresh OTP, then sends `passwordChangeEmail` with `${siteUrl()}/login?mode=change-password&email=...&code=...`; never logs the code.

- [ ] **Step 7: Add avatar upload API**

`POST /api/profile/avatar` accepts `{fileName, mimeType, sizeBytes}`, rejects non-images and >25 MB, then reuses the claim/chunk/commit document upload pattern with a path built as `avatars/<accountId>/<uuid>.<ext>`. `DELETE /api/profile/avatar` calls `clear_my_avatar`. Serve the image through a new authenticated `GET /api/profile/avatar` route that reads the stored bytes/path and returns the image with cache headers; never expose a public guessable URL.

- [ ] **Step 8: Build ProfilePage**

Add `/app/profile` route and sidebar/profile-menu links. Both USG and LSG see display name, officer fields, and avatar with local `URL.createObjectURL` preview before upload. USG additionally sees email and “Change password via email”. Show a success notice after submitting; for password change, sign out and redirect to `/login?notice=password-changed`.

- [ ] **Step 9: Update login reset flow**

In `src/pages/login/page.tsx`, read `mode=change-password|reset`, `email`, and `code` from the query string; prefill the code field and show the correct heading. Keep the existing six-digit submit path to `/api/auth/reset-password`. For forgot-password success, show that a button email was sent.

- [ ] **Step 10: Verify and commit**

Run: `npm test && npm run typecheck && npm run build && npm run check:navigation`
Apply migration and verify functions via Supabase MCP.
Commit: `git commit -m "feat(profile): avatar upload, USG credentials, and branded password emails"`

---

### Task 3: Per-account palettes and smooth page transitions

**Files:**
- Create: `supabase/migrations/20261130002000_user_palette.sql`, `src/portal/theme.ts`, `src/pages/api/portal/palette/route.ts`, `tests/palette.test.ts`
- Modify: `index.html`, `src/styles/globals.css`, `src/portal/AppLayout.tsx`, `src/portal/ui/TopBar.tsx`, `src/portal/ui/Sidebar.tsx`, `src/portal/ui/Toast.tsx`, `src/portal/PortalContext.tsx`

**Interfaces:**
- Consumes: session token from `readSessionToken()`, `sgov-theme` bootstrap in `index.html`.
- Produces: `PALETTES` array/allowlist in `src/portal/theme.ts`; `smartgov.get_my_palette(text)` and `smartgov.save_my_palette(text,text)`; `GET/POST /api/portal/palette`.

- [ ] **Step 1: Write failing palette test**

`tests/palette.test.ts` asserts `PALETTES` contains exactly `navy`, `slate`, `forest`, `plum`; `isPalette("navy")` true; `isPalette("<script>")` false; `paletteAttribute("forest")` → `data-palette="forest"`.

- [ ] **Step 2: Run it and verify it fails**

Run: `npm test -- tests/palette.test.ts`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement theme helper and migration**

Create `src/portal/theme.ts` with the exact exports above. Create migration with `smartgov.user_palettes(account_id uuid primary key references accounts on delete cascade, palette text not null default 'navy')`, check constraint against the four names, `get_my_palette`, `save_my_palette` security-definer RPCs, and public forwarders.

- [ ] **Step 4: Run test and verify it passes**

Run: `npm test -- tests/palette.test.ts`
Expected: PASS.

- [ ] **Step 5: Add palette API and bootstrap**

Create `GET/POST /api/portal/palette`; register in `server/routes.generated.ts`. In `PortalContext`, load the palette after session load and expose `palette` + `setPalette`. In `index.html`, read `sgov-palette` alongside `sgov-theme` and set `data-palette` before paint; write both localStorage keys from `PortalContext`.

- [ ] **Step 6: Convert shell colors**

In `globals.css`, add `html[data-palette="slate"|"forest"|"plum"]` overrides for the same token names used in `@theme inline`. Replace literal shell colors in AppLayout, Sidebar, TopBar, Toast, and `.hairline-*` with `var(--color-*)`/`bg-canvas`/`text-ink` equivalents. Keep focus ring contrast.

- [ ] **Step 7: Add page transition**

In `AppLayout.tsx`, wrap `<Outlet>` in `<div key={location.pathname} className="fade-in">`. Do not use `location.key`. Do not add a transform to the wrapper. Keep reduced-motion CSS authoritative.

- [ ] **Step 8: Add palette picker**

In the TopBar profile dropdown, add a four-swatch palette row above Sign out using radio semantics and 44px targets. Save through `/api/portal/palette`; apply immediately.

- [ ] **Step 9: Verify and commit**

Run: `npm test && npm run typecheck && npm run build && npm run check:reveal && npm run check:navigation`
Apply migration and verify functions via Supabase MCP.
Commit: `git commit -m "feat(theme): per-account palettes and smooth portal page transitions"`

---

### Task 4: SmartGov-only Gemini assistant

**Files:**
- Create: `src/lib/ai/knowledge.ts`, `src/lib/ai/gemini.ts`, `src/pages/api/ai/chat/route.ts`, `src/portal/ui/AiAssistant.tsx`, `tests/ai-prompt.test.ts`
- Modify: `src/portal/AppLayout.tsx`, `src/components/landing/Hero.tsx`, `.env.local.example`, `server/routes.generated.ts`

**Interfaces:**
- Consumes: session token; `GEMINI_API_KEY`, `GEMINI_MODEL` (default `gemini-3.5-flash-lite`), `AI_CACHE_TTL_SECONDS` (default 900).
- Produces: `buildSystemPrompt(role: "usg"|"lsg"|"central", page: string): string`; `generateAnswer(input: {system:string; question:string; history:Array<{role:"user"|"assistant";content:string}>}): Promise<string>`; `POST /api/ai/chat`.

- [ ] **Step 1: Write failing prompt test**

`tests/ai-prompt.test.ts` asserts `buildSystemPrompt("lsg","budget")` contains “SmartGov”, “LSG”, “budget”, an explicit instruction to refuse unrelated topics, and an explicit instruction never to claim live account data.

- [ ] **Step 2: Run it and verify it fails**

Run: `npm test -- tests/ai-prompt.test.ts`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement knowledge and prompt**

Create `src/lib/ai/knowledge.ts` with a static markdown knowledge base covering: federated vs unitary models, USG/LSG roles, overview, budget pool/allocations/requests, proposals/submissions, event approval and calendar rules, reports, notifications, profile, tour, and where settings live. Implement `buildSystemPrompt` by injecting role and page label into that base plus the two refusal rules from the test.

- [ ] **Step 4: Run test and verify it passes**

Run: `npm test -- tests/ai-prompt.test.ts`
Expected: PASS.

- [ ] **Step 5: Implement Gemini adapter**

Create `src/lib/ai/gemini.ts` using `fetch` against `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`. Send only system instruction + recent history + current question. Throw a typed `AiUnavailableError` on missing key, 429, or non-2xx. Never log prompts or key.

- [ ] **Step 6: Implement chat API**

Create `POST /api/ai/chat` with zod validation `{question: string min 3 max 1000, page?: string}`. Authenticate; derive role from workspace; apply per-account/IP rate limit; check an in-memory normalized-cache keyed by role+page+question; on cache hit return immediately; otherwise call `generateAnswer`, cache for `AI_CACHE_TTL_SECONDS`, and return `{ok:true, answer}`. On failure return `{ok:false, message:"AI is temporarily unavailable."}` with 503. Register the route.

- [ ] **Step 7: Add UI**

Create `src/portal/ui/AiAssistant.tsx`: collapsed launcher with Sparkles icon, 44px target, aria-label “Ask SmartGov”, opens a 420px panel with suggested app-specific questions, message list, input, send button, loading skeleton, and error state. Add it to `AppLayout` and the landing Hero. It must not cover primary actions on mobile.

- [ ] **Step 8: Verify and commit**

Run: `npm test && npm run typecheck && npm run build:vercel && npm run check:navigation`
Verify with `GEMINI_API_KEY` set that one app question answers and one off-topic question is refused. If the key is absent, verify graceful degradation only and record that limitation.
Commit: `git commit -m "feat(ai): add SmartGov-only Gemini assistant"`

---

### Task 5: Page-aware guided tour

**Files:**
- Create: `src/portal/tour/steps.ts`, `src/portal/ui/TourOverlay.tsx`, `src/pages/api/tour/progress/route.ts`, `tests/tour-steps.test.ts`
- Modify: `src/portal/AppLayout.tsx`, `src/components/landing/Hero.tsx`, `src/portal/ui/TopBar.tsx`, `server/routes.generated.ts`

**Interfaces:**
- Consumes: existing `get_tour_progress` / `save_tour_progress` RPCs; `data-tour` anchors in portal pages.
- Produces: `buildTourSteps(role: "usg"|"lsg"|"central", pathname: string): TourStep[]` where `TourStep = {id:string; anchor:string; title:string; body:string}`; `GET/POST /api/tour/progress`.

- [ ] **Step 1: Write failing tour test**

`tests/tour-steps.test.ts` asserts:
- `buildTourSteps("usg","/app/overview")` includes anchors `overview-budget` and `overview-events`;
- `buildTourSteps("lsg","/app/overview")` uses LSG-specific body copy and no USG-only approval anchor;
- `buildTourSteps("central","/app/overview")` has no `lsg-council` anchor;
- `buildTourSteps("usg","/")` includes a landing anchor `landing-governance`.

- [ ] **Step 2: Run it and verify it fails**

Run: `npm test -- tests/tour-steps.test.ts`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement tour steps**

Create `src/portal/tour/steps.ts` with static step definitions keyed by role and pathname prefix. Every body string must match implemented behavior from the spec and the repair-polish design. Add missing `data-tour` anchors to the referenced elements while editing the owning pages in this task.

- [ ] **Step 4: Run test and verify it passes**

Run: `npm test -- tests/tour-steps.test.ts`
Expected: PASS.

- [ ] **Step 5: Add progress API and overlay**

Create `GET/POST /api/tour/progress` wrapping the existing RPCs; register route. Create `TourOverlay.tsx` with Next, Back, Skip; focus trap; Escape to close; ring highlight on `[data-tour="<anchor>"]` using `outline`/`box-shadow` only (no layout shift); scroll the target into view; persist completed step IDs and dismissed state after each change.

- [ ] **Step 6: Add help buttons**

Add a Help button to TopBar (dashboard) and Hero (landing), 44px, aria-label “Take the SmartGov tour”. Opening loads progress for the current role/path and starts at the first unfinished step.

- [ ] **Step 7: Verify and commit**

Run: `npm test && npm run typecheck && npm run build && npm run check:navigation && npm run check:reveal`
Manually verify on landing and on `/app/overview`, `/app/budget`, `/app/events` for USG and LSG: every highlighted anchor exists and copy matches the visible page.
Commit: `git commit -m "feat(tour): add page-aware guided product tour"`

---

### Task 6: Separate unitary dashboard mode

**Files:**
- Create: `src/portal/pages/UnitaryOverviewPage.tsx`, `src/portal/pages/UnitaryBudgetPage.tsx`, `src/portal/pages/UnitaryEventsPage.tsx`, `src/portal/UnitaryRouteSwitch.tsx`, `tests/unitary-switch.test.ts`
- Modify: `src/App.tsx`, `src/portal/adapter.ts`, `src/portal/types.ts`, `src/pages/api/portal/session/route.ts`, `src/portal/ui/Sidebar.tsx`, `src/portal/tour/steps.ts`

**Interfaces:**
- Consumes: `governance_model` from `account_workspace`; `accountKind === "central"`.
- Produces: `isUnitarySession(session: {accountKind?:string; governanceModel?:string}): boolean`; `UnitaryRouteSwitch` component selecting unitary pages at the same `/app/*` paths.

- [ ] **Step 1: Write failing switch test**

`tests/unitary-switch.test.ts` asserts `isUnitarySession({accountKind:"central", governanceModel:"unitary"})` true; `{accountKind:"usg", governanceModel:"federated"}` false; `{accountKind:"usg", governanceModel:"unitary"}` true; `{}` false.

- [ ] **Step 2: Run it and verify it fails**

Run: `npm test -- tests/unitary-switch.test.ts`
Expected: FAIL because the helper does not exist.

- [ ] **Step 3: Expose governance model in session**

Modify `src/pages/api/portal/session/route.ts`, `src/portal/adapter.ts`, and `src/portal/types.ts` so `PublicUser`/snapshot carries `governanceModel: "federated" | "unitary" | ""` derived from the workspace payload. Do not change RPC signatures.

- [ ] **Step 4: Implement switch helper and unitary pages**

Create `isUnitarySession` in `UnitaryRouteSwitch.tsx`. Build three unitary pages using existing org-scoped RPCs:
- Overview: one council, one shared budget, own submissions/events, no council scorecard table.
- Budget: one shared pool, allocations to council officers only, no LSG council picker.
- Events: central-created events only, no USG→LSG decision queue.
Reuse existing cards/skeletons and the palette tokens.

- [ ] **Step 5: Wire routes and sidebar**

In `App.tsx`, wrap the portal children element with `UnitaryRouteSwitch` so `/app/overview`, `/app/budget`, and `/app/events` render unitary components for unitary sessions while all other `/app/*` pages remain shared. Modify `Sidebar.tsx` to hide “Council management”/LSG council links for unitary sessions and show a single “Student Council” identity block.

- [ ] **Step 6: Extend tour and AI context**

Add `central` variants to `src/portal/tour/steps.ts` for the unitary pages. Ensure `buildSystemPrompt("central", page)` explains the one-tier council model and never mentions LSG approvals.

- [ ] **Step 7: Run test and verify it passes**

Run: `npm test -- tests/unitary-switch.test.ts`
Expected: PASS.

- [ ] **Step 8: Verify and commit**

Run: `npm test && npm run typecheck && npm run build:vercel && npm run check:navigation && npm run check:reveal`
With a unitary session, verify no LSG council list, no USG approval queue, one shared budget, and correct sidebar/tour/AI copy. With a federated session, verify the original USG/LSG dashboard is unchanged.
Commit: `git commit -m "feat(dashboard): add separate unitary dashboard mode"`

---

## Final integration task

- [ ] Apply all new migrations with `node scripts/apply-one-migration.mjs <file> ...`; verify ledger, functions, and grants via Supabase MCP.
- [ ] Run `npm test && npm run typecheck && npm run build:vercel && npm run check:navigation && npm run check:reveal`.
- [ ] Confirm `git status` clean and `git ls-remote origin HEAD` equals local HEAD after `git push origin HEAD`.
- [ ] Trigger/verify Vercel deploy using the pushed commit and report the commit hash, migration names, and verification output to the user.
