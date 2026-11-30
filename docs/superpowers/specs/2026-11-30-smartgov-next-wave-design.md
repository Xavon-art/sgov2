# SmartGov next wave — approved design

Date: 2026-11-30
Status: Approved by user (“sige go”), pending builder check and implementation plan.

## Intent

Finish the remaining user-facing gaps after the repair-polish wave:

- make the notification bell trustworthy on both USG and LSG;
- give USG and LSG a real profile surface with avatar upload/preview and USG-only credential changes;
- let dashboard appearance be changed from the profile icon, with smooth page transitions;
- add a **real**, preconfigured AI assistant that only answers questions about SmartGov;
- add a clickable, page-aware product tour on the landing page and dashboard;
- add a **separate unitary dashboard**, distinct from the federated USG/LSG portal.

## Decisions already made with the user

1. Notification “Clear all” means **delete all notifications**, not merely mark all read.
2. Order of work: notification → profile → theme/transitions → AI → guided tour → unitary dashboard → verification → commit/push → Supabase apply → Vercel deploy check.
3. Unitary is a **separate dashboard mode**, not a side-by-side view inside the federated portal. A unitary organization has one `council` root, no LSG tier, `central` account side, and one shared budget.
4. AI provider: **Google Gemini Flash-Lite**, direct, server-side key. OpenRouter `:free` was compared and rejected as primary because its published free cap is 20 RPM / 50 RPD (1,000 RPD only after $10 credits), while Gemini’s free tokens are free with limits shown per project in AI Studio. The AI will sit behind an adapter so a provider can be swapped later without UI changes.
5. AI must require **zero user configuration**. No key, model picker, or endpoint field in the UI. `GEMINI_API_KEY` is server-side only.
6. Email uses the **existing** SMTP sender (`src/lib/mail/send.ts`) and branded template file (`src/lib/mail/templates.ts`). No new email provider.
7. Visual direction: keep Fraunces/Inter and the existing navy/brass tokens. `ui-ux-pro-max` contributes accessibility rules, not a font/color replacement. Generated design system lives in `design-system/smartgov/MASTER.md` and `design-system/smartgov/pages/dashboard.md`.

## Goals

- Bell badge becomes accurate immediately after viewing or clearing notifications; clicking a notification opens its correct destination.
- Both sides can edit their own profile and upload an image up to 25 MB with local preview before upload.
- USG can change name, email, and password; password changes are initiated by an emailed button/link. Forgot-password uses the same branded email flow.
- Dashboard palette and page transitions work without confusing setup.
- AI assistant answers only SmartGov questions using app-specific context, works on important pages for both USG and LSG, and degrades safely when the API is unavailable.
- Help button opens a live, highlighted, next/next walkthrough whose copy and targets differ by page and by role (`usg`, `lsg`, `central`).
- Unitary organizations get their own dashboard surface with accurate unitary logic.

## Non-goals

- No schema rebuild, no destructuring of the federated model, no data backfill of historical events.
- No user-facing AI configuration.
- No replacement of the existing notification cap (10 newest per account).
- No change to broadcast authorization: USG-only remains server-enforced.
- No new email provider or template language.

## Anti-goals

- A generic chatbot that answers unrelated topics or invents SmartGov behavior.
- A tour that highlights elements that do not exist on the current page or describes LSG behavior to USG users.
- A palette picker that only changes CSS variables while the shell remains hardcoded navy.
- “Unlimited AI” claims; free tiers have real limits. Caching and scope reduction make the allowance last longer, not infinite.

## Constraints and evidence

- Notification root cause: `PortalContext.markNotificationRead` calls `PATCH /api/notifications/:id/read`, but the route only exports `POST`. Result: `read_at` is never written and the badge persists. There is no clear-all RPC/API/UI. Existing deep links are already side-specific (`/usg/...`, `/lsg/...`).
- Notification RPCs already exist: `list_notifications`, `mark_notification_read`, `mark_all_notifications_read`, `delete_notification`, `unread_notification_count`.
- Profile: `smartgov.accounts` has `display_name`, `email`, `password_hash`, `full_name`, `campus_department`, `program`, `position`, but no avatar column and no avatar storage bucket.
- Existing profile RPCs: `update_my_profile(display_name)`, `update_officer_profile(...)`, `change_my_email(new_email, password)`, `change_my_password(current, new)`. They have no client UI.
- Password reset already uses `begin_password_reset(email, otp_hash, ttl_minutes)` and `complete_password_reset(email, code_hash, new_password)` with a 6-digit, 15-minute OTP. `passwordResetEmail` currently renders a code panel, not a button.
- SMTP is configured through `GMAIL_USER`/`GMAIL_APP_PASSWORD` (with `SMTP_*` fallbacks), `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `MAIL_FROM_NAME`, and `siteUrl()` from `NEXT_PUBLIC_SITE_URL`.
- Uploads: 25 MB rule already exists in UI/chunk route/DB (`20261129001200_upload_25mb.sql`); a conflicting 10 MB direct path also exists. Avatar upload must use the 25 MB chunked path, not the 10 MB direct path.
- Theme: `globals.css` has tokens and a dark override; portal shell has ~2,012 literal hex values. `index.html` reads `sgov-theme` but nothing writes it. Org-level `update_customisation` RPC exists but is unreachable from the browser and is not per-user.
- Per-account preference patterns already exist: `dashboard_layouts` and `tour_progress` with `get_*`/`save_*` security-definer RPCs and public forwarders.
- Routing: portal pages are children of one `<Route element={<PortalProvider><AppLayout /></PortalProvider>}>` using `<Outlet>`. `motion` is installed; `/create` already uses a keyed `motion.div`. CSS `.fade-in`/`.rise-in` and a reduced-motion block exist.
- `governance_model` enum (`federated`, `unitary`) already exists in DB and landing copy. Unitary orgs get one `council` unit and `central` accounts; federated gets USG + LSGs.
- `tour_progress` table/RPCs already exist and are unused; they are the correct persistence surface for tour progress.

## Approaches considered and selected

### Notification
- **Selected: repair + atomic clear-all.** Fix the HTTP method, optimistic count update, add `clear_notifications` RPC and `DELETE /api/notifications/clear`, and add Clear all to both the bell and the notifications page. Reuses existing RPCs and one request clears everything.
- Rejected: client-only sequential deletes (many requests, races with the 10-item cap) and a full state-store rebuild (unnecessary).

### Profile
- **Selected: extend shell + new avatar surface.** Add Profile and Dashboard settings to the profile dropdown. Reuse existing profile/email/reset RPCs. Add an avatar column/path and a chunked upload-backed RPC; preview locally with `URL.createObjectURL` before upload, then display the uploaded image in the bell/profile avatar.
- Password change: a request endpoint sends a branded “Change password” email with a button containing the one-time code and email as query parameters to a reset form. The form prefills the code and calls the existing `complete_password_reset`. Forgot-password uses the same template shape with reset-specific copy. The code remains 6 digits, 15 minutes, attempt-limited, and is never logged.
- Email change keeps the existing current-password requirement.
- Rejected: storing a 25 MB base64 avatar directly in a text column (large payloads, bad deployment behavior) and adding a third-party email provider.

### Theme and transitions
- **Selected: per-account named palettes + CSS shell conversion.** Add 4 named palettes stored per account following the `dashboard_layouts` pattern. Apply `data-palette` to `<html>` early via an inline script to avoid a flash, then sync from the server. Convert the shell chrome (AppLayout, Sidebar, TopBar, Toast, hairline borders) to CSS variables so palettes visibly work.
- Page transition: key a CSS `.fade-in` wrapper by `location.pathname` (not `location.key`) so query changes do not remount pages. Reuse existing house easing and reduced-motion clamp.
- Rejected: `AnimatePresence mode="wait"` (double loading skeleton, transform/fixed-position issues) and org-wide customisation RPC (wrong scope and unreachable).

### AI
- **Selected: server-side Gemini adapter with an app-specific knowledge pack.** `/api/ai/chat` authenticates the session, injects a fixed system prompt plus a curated SmartGov knowledge document (routes, roles, budget/event/proposal rules, RPC vocabulary), includes a short recent-conversation window, and calls Gemini Flash-Lite with `GEMINI_API_KEY`. Answers are cached by normalized question + role + page context; per-account/IP rate limits prevent abuse.
- Placement: a floating “Ask SmartGov” launcher on important portal pages and the landing page; on the dashboard it is docked into the page shell. It is collapsed by default, keyboard accessible, and never covers primary actions.
- Rejected: OpenRouter `:free` as primary (lower published cap), browser-side keys (unsafe), and a general-purpose chatbot with no app context.

### Guided tour
- **Selected: page-aware highlight tour reusing `tour_progress`.** Help buttons on landing and dashboard open a tour overlay. Steps target `data-tour` anchors already used in the codebase plus new anchors on important elements. Copy and targets are filtered by role: `usg`, `lsg`, `central`. Next/back/skip controls exist; focus is trapped in the overlay; Escape closes; highlights use an inset ring that does not shift layout.
- Landing tour explains governance model, product sections, and sign-in/creation. Dashboard tour is generated from the current route and highlights that page’s real controls.
- Rejected: a single fixed script that ignores role/page, and a tour that overlays the whole screen without element highlighting.

### Unitary dashboard
- **Selected: separate mode, shared shell code.** Detect `governance_model='unitary'` / `accountKind='central'` from the session and render a distinct dashboard tree with council-only navigation, one shared budget, no LSG council list, and no USG approval queue. Data reads use existing org-scoped RPCs; no federated tables are rewritten.
- Rejected: showing USG/LSG panels to central accounts or forking the whole portal.

## Builder discretion (parent calls)

- Exact palette names/hex values, as long as contrast stays ≥4.5:1 and current fonts remain.
- Which “important pages” receive the AI launcher, as long as Overview, Budget, Events, Reports, Inbox/Notifications, and the landing page are covered and both USG/LSG get equivalent access.
- Whether avatar bytes live in a new DB table with a served route or in a new object-storage bucket, as long as uploads are chunked, ≤25 MB, authenticated, and the URL cannot be forged for another account.
- Tour copy wording, as long as every statement matches the implemented behavior for that role/page.

## Builder-check resolutions

A fresh reviewer raised six questions. Five are settled here as parent/builder calls; one needs the user.

1. **Notification links (parent call):** legacy `/usg/*` and `/lsg/*` notification links will be translated client-side to the real `/app/*` routes with query parameters preserved. A shared `resolveNotificationHref()` helper will be used by the bell, notifications page, and Sidebar badge. New notification producers will be updated to emit `/app/*` links where practical; historical rows keep working through the map. No new legacy route aliases.
2. **Unitary authority (parent call):** a `central` account is the single-tier owner of its organization. It may invite officers, review submissions, release budget, decide events, broadcast, and use admin/report pages for its own org. No LSG tier exists, so there is no cross-unit approval. Existing org-scoped RPCs are reused; only UI/session payload changes are needed unless verification proves an RPC hard-blocks `central`.
3. **Unitary routing (parent call):** unitary is a distinct component tree selected inside the existing `/app/*` namespace, not a second URL namespace. This keeps notification links, tour targets, and navigation checks working while still showing a genuinely different dashboard. Route guards switch on `governance_model === 'unitary'` / `accountKind === 'central'`.
4. **Password-change sign-out (parent call):** after a verified password change the user is signed out and sent to login with a success notice. `complete_password_reset` already revokes sessions; adding a non-revoking variant would weaken security and is not needed.
5. **AI data scope (parent call):** AI is strictly static, app-specific knowledge: routes, roles, budgets, proposals, events, approvals, reports, and how to use SmartGov. It receives role and current page name for phrasing, but **never** reads live account, budget, or message data and never executes actions. This prevents leakage and keeps the knowledge reviewable.
6. **API key (user input pending):** `GEMINI_API_KEY` must be provisioned in Vercel for live verification. If it is not available, implementation still proceeds with a clearly visible graceful-degradation state, but the “AI answers an app question” check will be limited to mocked/adapter tests until the key exists.

## Verification signals

- `npm run typecheck`, `npm run build`, `npm run build:vercel`, `npm run check:navigation`, `npm run check:reveal`.
- Supabase migration ledger contains every new migration; new functions/triggers exist and are enabled.
- Manual/demo checks: mark one notification read → badge drops; clear all → list and badge empty; click notification → correct USG/LSG destination; avatar >25 MB rejected; preview appears before upload; USG password-change email contains working button; forgot-password email contains working button; palette change recolors shell; page change animates once; AI answers an app question and refuses an off-topic one; tour highlights real anchors on landing and on at least three dashboard pages for each role; unitary account sees no LSG/USG-only controls.
- Final: `git status` clean, remote HEAD equals local HEAD, Vercel build command succeeds.
