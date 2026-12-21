# Frontend conventions

Read this before adding a page. The reference implementation is `src/app/(app)/page.tsx` (Overview).

## Structure

- Pages live in `src/app/(app)/<route>/page.tsx` and are client components (`"use client"`). The `(app)` layout wraps
  them in the authenticated shell; never add another shell.
- Page-specific components go in `src/app/(app)/<route>/_components/`. Shared building blocks live in
  `src/components/` and `src/components/ui/`. Do not edit shared files from a page task; if a shared piece is missing,
  build it locally in `_components/`.
- Data fetching: TanStack Query (`useQuery`, `useMutation`) with `api` from `src/lib/api.ts` (paths are relative to
  `/api/v1`, e.g. `api.get("/reports")`). Invalidate the relevant query keys after a mutation. Use `toast` from
  `sonner` for outcomes ("Report created", "Couldn't save: <message>" via `errorMessage(err)`).
- Types: extend `src/lib/types.ts` only through a local `types.ts` in `_components/` if you need more.
- Auth: `useCan()("analyst")` hides write actions for viewers; `useCan()("admin")` for admin actions. The backend
  enforces roles too; the UI must not offer actions the user cannot perform.

## Building blocks

| Need | Use |
| --- | --- |
| Page title | `PageHeader` (`@/components/page-header`) |
| Panels | `Card`, `CardHeader`, `CardBody` |
| Buttons | `Button` (variants: primary, secondary, ghost, subtle, danger, link; sizes sm, md, lg, icon, icon-sm; `loading`) |
| Forms | `Field` + `Input` / `Textarea` / `NativeSelect` (`@/components/ui/form`); `fieldErrors(err)` maps 422 details |
| Dialogs | `Dialog`; `ConfirmDialog` for anything destructive or consequential (name the action on the button) |
| Tables | `DataTable` (`@/components/ui/data-table`) with `Column<T>[]` |
| Tabs, tooltips, switch, collapsible details, spinner, skeleton | `@/components/ui/misc` |
| Empty / error / notice | `EmptyState`, `ErrorState`, `Notice` (`@/components/ui/states`) |
| Evidence labels | `EvidenceBadge`, `VerificationBadge`, `DemoBadge` (`@/components/evidence`) |
| KPI tiles | `Kpi` (`@/components/kpi`) |
| Charts | `RankedBars`, `ColumnChart`, `TrendChart`, `ForecastChart`, `Donut` (`@/components/charts`) |
| Formatting | `inr`, `inrCompact` (₹, lakh, crore), `num`, `pct`, `metres`, `date`, `dateTime`, `relative`, `duration`, `titleCase` (`@/lib/format`) |

## Visual rules

- Colours only through tokens: `bg-bg`, `bg-surface`, `bg-surface-2`, `bg-sunken`, `text-ink`, `text-ink-2`,
  `text-muted`, `border-line`, `border-line-strong`, `bg-primary`, `text-primary`, `bg-primary-soft`, `sage`,
  `ochre`, `danger`, `success`, `warning` (+ `-soft`). No raw hex, no Tailwind palette colours (no `blue-500`).
  This keeps dark mode working.
- Type: UI text is the sans (default). `font-display` (Newsreader serif) only for the page title, dialog titles and
  large KPI numerals. Sentence case everywhere. No all-caps labels, no eyebrow labels above headings, no middle-dot
  separators, no arrows appended to button text, no emoji.
- Numbers: `tabular` class on numeric columns; money always via `inr`/`inrCompact`.
- Every figure that is not a raw database count carries its provenance: an `EvidenceBadge`, a caption or an `InfoTip`
  explaining what it is and where it came from. Assumptions are labelled as assumptions. Never present an estimate as
  a fact; never invent data, sources, addresses or phone numbers in UI copy or placeholders.
- States: every query has loading (skeletons), empty (an `EmptyState` that tells the user what to do next) and error
  (`ErrorState` with retry) handling.
- Copy: plain verbs, active voice, buttons say what happens ("Generate report", "Run pipeline"). Errors say what went
  wrong and how to fix it. Indian English spelling (analyse, organisation, colour).
- Accessibility: labels for every input (use `Field`), `aria-label` on icon-only buttons, keyboard reachable controls.
- Responsive: layouts must work from 375 px wide; use `grid` with `md:`/`xl:` breakpoints.

## Checks

Run `npx tsc --noEmit` and `npx eslint src/app/(app)/<route>` from `frontend/` before finishing.
