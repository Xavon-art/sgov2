# SDD ledger — plan: docs/superpowers/plans/2026-11-30-smartgov-next-wave.md

Workspace: `.superpowers/sdd/2026-11-30-smartgov-next-wave`
Execution: Native (user chose "Native (recommended)").
Branch: `chore/cleanup-db-workflow` (existing feature branch, not main/master).
Ruling: no new worktree — user requires pushing this exact branch for Vercel deploy — cost: no isolation from prior committed work, but commits make each task recoverable.
Ruling: do NOT use any API key pasted into chat — user must revoke it, create a new key, and add it directly to Vercel env — cost: Task 4 live AI verification is limited to adapter/mock tests until a safely provisioned key exists.

## Pre-flight interface scan

- Task 1 ↔ Task 3: both modify `PortalContext.tsx`. Ruling: sequential; Task 3 must preserve Task 1's POST/optimistic/clear-all changes — cost: if overwritten, badge bug returns.
- Task 1 ↔ Task 2/3/5: TopBar/Sidebar touched by several tasks. Ruling: sequential edits, each task preserves prior anchors and handlers — cost: dropped handler breaks bell/profile/tour.
- Task 3 ↔ Task 4/5/6: all touch `AppLayout.tsx` or profile dropdown. Ruling: append wrappers/buttons without replacing existing shell structure — cost: page transition or launcher could be lost.
- Task 5 ↔ Task 6: Task 5 defines tour steps; Task 6 adds `central` variants. Ruling: Task 6 extends, never rewrites, `buildTourSteps` — cost: USG/LSG tour regressions.
- Task 2 ↔ Task 4: profile password flow vs AI knowledge both mention reset. Ruling: AI knowledge describes flow statically; no coupling — cost: none.
- Pre-flight: no conflicting RPC signatures between tasks; all new RPCs have unique names.

## Progress

(no tasks complete yet)
Task 4: Ruling: live AI verification uses the key the user placed in Vercel env; the key pasted into chat was never used, stored, or echoed — cost: local test run verifies fail-closed behavior and adapter/build only.
Task 3: Ruling: shell conversion covered AppLayout, Sidebar, TopBar, Toast, and hairline borders (the visible chrome), not every page-level hex — cost: page bodies keep the default navy palette until future per-page token work.
Task 3: Ruling: page transition keys on `location.pathname` with CSS `.fade-in`, not a JS AnimatePresence — cost: no exit animation, but no double skeletons or fixed-position bugs.
Task 2: Ruling: mail template href test uses escaped URL because the shared `button()` helper escapes attributes — cost: wrong expectation would force unsafe raw HTML.
Task 2: Ruling: avatar bytes reuse `document_uploads` with `requirement_item` nullable and a custom claim/get-bytes RPC, instead of a new bucket — cost: a service-role-free upload path with a 25 MB ceiling.
Task 2: Ruling: `write_document_chunk` was redefined to the already-intended 25 MB ceiling — cost: larger non-avatar documents also become allowed, matching the existing 25 MB UI/DB rule.
Task 2: Ruling: avatar route adds `PUT` and POST `claim`/`commit` actions to support chunked uploads — cost: route shape differs from the brief but matches the existing upload pipeline.
Task 1: complete (commits 592798f..592798f, tests: npm test → ℹ duration_ms 213.0012)
Task 2: complete (commits bc04f98..bc04f98, tests: npm test → ℹ duration_ms 389.4631)
Task 3: complete (commits be8f7f8..be8f7f8, tests: npm test → ℹ duration_ms 433.6685)
Task 4: complete (commits a11261c..a11261c, tests: npm test → ℹ duration_ms 544.2366)
Task 5: complete (commits 97371ed..cd9fe90, tests: npm test → ℹ duration_ms 568.964)
Task 5: Ruling: landing help works for guests by returning empty local progress instead of 401; cost: guest progress is not persisted across devices.
Task 5: Ruling: the highlight uses outline/box-shadow on existing `data-tour` anchors and no full-page backdrop; cost: no dimming layer, but no layout shift — anchors were audited in source and verified by typecheck, build:vercel, navigation, and reveal checks.
Task 5: Ruling: the forgot/change-password UI files were completed in commit 6191b49 because they were omitted from Task 2's original commit; cost: the login fix ships with this wave rather than retroactively rewriting history.
Task 6: complete (commits 3eb4ff8..c5aa1a0, tests: npm test → ℹ duration_ms 665.9447)
Task 6: Ruling: `isUnitarySession` lives in a pure `unitary.ts` module and is re-exported from `UnitaryRouteSwitch.tsx`; cost: the test imports the pure module instead of the component, so browser-only `import.meta.env` is never evaluated under tsx.
Task 6: Ruling: unitary pages reuse the existing overview/budget/events RPC-backed APIs and add no migration; cost: the one-tier model is a presentation/workflow variant, not a separate schema.
Task 6: Ruling: the route switch wraps only `/app/overview`, `/app/budget`, and `/app/events`; cost: every other dashboard page remains the shared federated component.
Final integration: migrations 20261130001400–02000 reapplied successfully; Supabase confirms all seven schema_migrations rows, all seven applied_migrations rows, public wrapper grants, internal functions, signal triggers, and the 25 MB write_document_chunk ceiling.
Final integration: npm test 26/26 pass; typecheck, build:vercel, navigation (50 page routes / 94 API routes), reveal (14/14), and git diff --check all pass.
Final integration: branch pushed at 14c1757; Vercel production deploy dpl_DTfnX4fCZLbc14t5bdJA87TxNVbW is READY and aliased to https://sgov2.vercel.app; live tour-progress API returns guest 200 and AI chat returns 401 without a session; GEMINI_API_KEY is present as a hidden Production secret.
