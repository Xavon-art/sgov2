# Dashboard motion polish — short design

Date: 2026-12-01

## Intent

The dashboard reads as static next to the landing page and the `/create` flow. Those surfaces use ambient shader/floating layers, staggered `Reveal` entrances, hover lifts, and a keyed page fade. The dashboard currently has only a keyed opacity fade (`AppLayout.tsx`: `key={location.pathname}` + `.fade-in`). Add visual life using the existing motion primitives without changing data flows, auth, palettes, tour behavior, or reduced-motion support.

## Goals

- Give the dashboard the same *feel* as landing/registration: quiet ambient motion, staggered content entrance, and responsive hover feedback.
- Reuse existing tokens and primitives: `ShaderField`, `FloatingField`, `Reveal`, `.card-lift`, `--ease-out-soft` (`cubic-bezier(0.22, 1, 0.36, 1)`), 420–500 ms durations.
- Keep every guided-tour anchor intact, especially `data-tour="page-content"` on the keyed wrapper.
- Keep reduced-motion authoritative (global `prefers-reduced-motion` clamp + `Reveal` short-circuit).

## Non-goals / anti-goals

- No new animation library, no WebGL rewrite, no user-facing motion settings.
- No per-row animation for every table; no motion that slows down governance work.
- No change to AI, notifications, budget/event workflows, or palette logic.

## Approaches

- **A — Shell-only ambient + route transition.** Add low-strength `ShaderField`/`FloatingField` to `AppLayout` and keep the existing route fade. Lowest risk, but cards remain static.
- **B — Shell + targeted content reveals (chosen).** A, plus `Reveal` on the heading/stats region of the four main overview pages and `.card-lift` on `SummaryStrip` tiles. Biggest visible gain for moderate effort.
- **C — Full motion system.** B plus micro-animations across all tables/charts. Too much visual noise for a working dashboard.

**Chosen: B.** It matches the user's comparison to landing/registration and reuses what already exists.

## Constraint discovered during design

`BudgetPage`, `EventsPage`, `AdminPages`, `GovernmentStructurePage`, `SurveyWizard`, and others render `fixed inset-0` modals **inside the routed page**. A transformed ancestor of `<Outlet />` would turn those viewport overlays into ancestor-relative boxes and break them. Therefore:

- The `data-tour="page-content"` wrapper stays **transform-free**; route changes remain opacity-only (`.fade-in`).
- No transform/filter/clip-path wrapper may be inserted around `<Outlet />`.
- The "registration-like" smoothness comes from ambient layers, staggered `Reveal` on safe sections, and hover feedback — not from a y-rise on the page wrapper.

## Implementation outline

1. `src/portal/AppLayout.tsx`
   - Add a decorative sibling layer (not a wrapper around `Outlet`) with `ShaderField strength={0.22} scale={1.1} speed={0.012}` and a small `FloatingField` chip set, both `pointer-events-none` and hidden below `lg` where appropriate.
   - Keep `<div key={location.pathname} data-tour="page-content" className="fade-in">` exactly as the route-transition contract.
2. `src/portal/components/ui/SummaryStrip.tsx`
   - Add `.card-lift` to each stat tile so summary numbers respond to hover using the shared 200 ms transition.
3. Four safe first-screen sections (no fixed modals inside):
   - `src/portal/pages/OverviewPage.tsx`
   - `src/portal/pages/UnitaryOverviewPage.tsx`
   - `src/portal/pages/BudgetPage.tsx` (heading/stats area only, not modal-heavy body)
   - `src/portal/pages/EventsPage.tsx` (heading/stats area only, not modal-heavy body)
   - Wrap their page heading + `SummaryStrip` region in `<Reveal>` with small staggered `delay` values (≤ 0.12 s, matching `MAX_DELAY`).
4. No CSS changes unless a token is missing; prefer existing `.reveal`, `.card-lift`, `.fade-in`, `--ease-out-soft`.

## Verification

- `npm test`
- `npm run typecheck`
- `npm run build:vercel`
- `npm run check:reveal`
- `npm run check:navigation`
- `git diff --check`
- Manual: open `/app/overview` as USG, LSG, and central/unitary; confirm ambient layer is subtle, heading/stats stagger in, hover lifts work, tour still highlights real anchors, and a budget/event modal still covers the full viewport.
