# Development log

What was built, in order, and every problem worth remembering with how it was solved. Dates are when the work was
done (IST).

## 2026-12-21: backend

- **Database image.** `postgis/postgis:17-3.5` is built on Debian bullseye, whose PostgreSQL apt repository is
  archived, so pgvector could not be installed on it. Switched to `pgvector/pgvector:pg17` and installed
  `postgresql-17-postgis-3` on top (TD-02).
- **Schema** in two Alembic migrations; naming convention fixed on the metadata so constraint names are stable.
- **Auth:** Argon2id, JWT in an httpOnly cookie, CSRF header, token versioning for revocation, login rate limit,
  timing-equalised login, audit log.
- **OSM pipeline:** Overpass query for the Tenkasi bounding box, transform, validation, de-duplication, snapshot
  saved for offline runs. 568 businesses and 255 places loaded.
- **Feasibility engine** with hand-calculated tests; **geo services** with PostGIS; **research, competitors, SWOT**.
- **RAG:** PDF/DOCX/TXT/CSV/XLSX ingestion, pgvector HNSW plus full-text search fused with RRF, extractive fallback.
- **Agents:** 12-agent LangGraph workflow with validated tools and a step log.
- **ML:** activity model with candidates, CV, test split, baseline and registry; Holt-Winters forecast.
- **Reports:** 10 types, PDF (Noto fonts for ₹), Excel with charts, CSV, editable narrative, versions.
- **Lint:** Ruff found 289 issues, mostly long lines. Line length set to 120, code formatted, the rest fixed or
  justified inline. One `S608` (SQL built with an f-string) in the dashboard was checked: the interpolated fragment is
  a module constant and all values are bound parameters, so it is ignored for that file only.
- **SQLAlchemy warning** in the feasibility report builder (`db.get` with `None`) fixed.

## 2026-12-21: frontend

- Next.js 16 App Router, Tailwind 4 tokens for light and dark, Newsreader and Instrument Sans, contour motif.
- TanStack Table v9 changed its API (`useTable`, `tableFeatures`, `createColumnHelper<typeof features, T>()`); the
  generic row type had to be constrained to `RowData`.
- `maplibre-gl` 6 has no default export: `import * as maplibregl`.
- **MapLibre worker 404 under Turbopack:** the worker file was served as HTML. Fixed by copying the worker into
  `public/maplibre/` on install and calling `setWorkerUrl` (TD-14).
- **Map only 300 px tall:** MapLibre's CSS sets `position: relative` on the container, overriding absolute
  positioning. Wrapped it in an absolutely positioned div.
- **deck.gl layers never appeared:** the overlay was stored in a ref that was still empty when the layers effect
  ran. Holding the overlay in state fixed it.
- **Contours invisible:** GPU aggregation produced nothing on this machine; `gpuAggregation: false` and stronger
  thresholds fixed it.
- React 19 lint rule `set-state-in-effect` flagged three components; rewritten with lazy state, `useMemo` and
  render-time adjustment.
- Module pages for research, competitors, feasibility, predictive, assistant, agents, pipelines, reports, admin and
  settings were built in parallel by sub-agents against `frontend/CONVENTIONS.md`, then type-checked, linted and
  checked in the browser.

## 2026-12-21: integrity fixes found in review

- **Invented towns.** The OSM loader filled `city` with the region name ("Tenkasi district") when a record had no
  `addr:city`, so 549 records claimed a town they did not have. Loader fixed; existing rows set back to empty.
- **Wrong copy.** The Overview said coverage gaps were "within 1.5 km"; the rule is 1 km grid cells. Corrected.
- **ML used when it should not be.** The activity model trained during an agent run (v1) does slightly worse than the
  mean on held-out data, yet the SWOT agent turned its residual into an opportunity or threat. Agents now use the
  model only when it beats the baseline, and say why otherwise. Regression test added.

## 2026-12-21: delivery

- Dockerfiles (non-root, health check, standalone Next.js), GitHub Actions CI, Vitest and Playwright tests, first
  docs. Private repository `shreya28/marketmind` created and pushed.

## 2026-12-22

- **First CI run failed** on `tsc`: a test file had an `unknown` caught error. The tests had been run but not
  type-checked locally. Fixed; lint also excluded the copied MapLibre worker (1,070 warnings from vendored code);
  actions moved off the deprecated Node 20 runtime.
- **Wrong HTTP statuses.** Login rate limiting returned 400, so the login page's "too many attempts" message (which
  checks for 429) could never show; oversized uploads also returned 400. Now 429 and 413, test updated.
- Writing the remaining documentation surfaced several statements that did not match the code (error codes, intent
  order, OSM tag handling, whether phone numbers are stored). Each was checked against the source and corrected
  before committing.
- **Deep links.** The selected agent run is now in the URL (`/agents?id=`); the feasibility page reads the map's
  `lat`, `lon` and `category`; the sign-in redirect keeps the query string. Each is covered by an end-to-end test.
- **End-to-end suite** now signs in once per browser (it had been tripping the login rate limit) and covers deep
  links. One run under heavy machine load failed two checks on a 5 s wait; raised to 20 s, full rerun 16/16.
- **Phone layout.** At 375 px the map's 2D/3D switch overlapped the search box; the control panel now folds behind
  "Map options" on phones.
- **Containers verified.** Both images build; the stack starts with a healthy API, a working web app and a working
  proxy between them.
- **Narrow-screen overflow.** Viewed in a ~420 px pane, five pages (competitors, feasibility, pipelines, admin,
  assistant) scrolled sideways; phone emulation had hidden this because the browser widened the layout to fit.
  Cards may now shrink in grids, table scroll containers clip their own content, and the assistant's status badges
  wrap. A new end-to-end check fails if any main page scrolls sideways at 360 px. The agent activity chart now shows
  whole-number counts on its axis.
- **Map contours at district zoom.** On the 700 m grid the contours were about 7 px wide when the map opened on the
  whole district, so they read as nothing. Below zoom 11.5 they now use a 2 km grid (levels 2, 5, 15 and 30 per
  cell, chosen from the Tenkasi counts) and switch to 700 m when zoomed in; the legend names the grid in use.
