# Dashboard motion polish — implementation plan

Spec: `docs/superpowers/specs/2026-12-01-dashboard-motion-design.md`

## Tasks

- [ ] `src/portal/AppLayout.tsx`
  - Add module-level `AMBIENT_CHIPS` constant.
  - Make `<main>` `relative`; add an `aria-hidden pointer-events-none no-print` ambient layer with `ShaderField strength={0.22} scale={1.15} speed={0.012} interactive={false}` and `FloatingField chips={AMBIENT_CHIPS} range={10} hideBelow="lg" className="opacity-35"`.
  - Keep `<div key={location.pathname} data-tour="page-content" className="fade-in">` unchanged; add `relative z-10` to the content container so it sits above the ambient layer. No transform/filter on any `<Outlet />` ancestor.
- [ ] `src/portal/components/ui/SummaryStrip.tsx`
  - Add `.card-lift` to each stat tile.
- [ ] `src/portal/pages/OverviewPage.tsx`, `UnitaryOverviewPage.tsx`, `BudgetPage.tsx`, `EventsPage.tsx`
  - Import `Reveal` from `../../components/fx/Reveal`.
  - Wrap the page header in `<Reveal>` and the first `SummaryStrip` region in `<Reveal delay={0.08}>`, keeping `data-tour` anchors on their existing elements.
- [ ] Verification
  - `npm test`, `npm run typecheck`, `npm run build:vercel`, `npm run check:reveal`, `npm run check:navigation`, `git diff --check`.

## Constraints

- No transform/filter/clip-path around `<Outlet />`: multiple pages render `fixed inset-0` modals inside routed content.
- Preserve all `data-tour` anchors and reduced-motion behavior.
- Palette variables and print styles stay intact.
