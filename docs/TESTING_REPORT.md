# Testing report

Every result below comes from a command actually run on 2026-12-22 on the development machine (Windows 11, Python
3.11.9 in `backend/.venv`, Node.js 24.18.0, Docker 29.9.2, PostgreSQL in the `marketmind-db-1` container). Nothing is
marked PASS unless the command ran and exited 0. Failures seen along the way are listed with their fixes.

## Summary

| Area | Command | Result | Status |
| --- | --- | --- | --- |
| Backend tests | `pytest -q -p no:cacheprovider -W error::sqlalchemy.exc.SAWarning` | 74 passed, 0 failed, 0 errors; SQLAlchemy warnings set to fail and none raised | PASS |
| Backend lint | `ruff check .` | All checks passed | PASS |
| Backend format | `ruff format --check .` | 71 files already formatted | PASS |
| Migration drift | `alembic check` | No new upgrade operations detected | PASS |
| Frontend types | `npx tsc --noEmit` | exit 0 | PASS |
| Frontend lint | `npm run lint` | exit 0, no errors or warnings | PASS |
| Frontend unit tests | `npx vitest run` | 5 files, 12 tests passed | PASS |
| Production build | `npm run build` | Compiled successfully, all routes generated | PASS |
| End-to-end | `npx playwright test` (desktop 1440×900 and Pixel 7) | 18 passed: 2 sign-in setups + 8 tests × 2 browsers (includes "no page scrolls sideways at 360 px") | PASS |
| Container images | `docker compose --profile app build api web` | Both built (web 317 MB, API 1.09 GB) | PASS |
| Container stack | `docker compose --profile app up -d`, then HTTP checks | API `/api/health` 200 with database true; web `/login` 200; web→API proxy returns 401 when signed out (correct) | PASS |
| CI on GitHub | Actions run 50949655845 on commit b5ce40c | success (backend and frontend jobs) | PASS |
| Visual check, dark mode | Screenshots of 6 pages at 1440×900 | Readable, no page errors | PASS (manual) |
| Visual check, phone | Screenshots of 4 pages at 375×812 | No horizontal page overflow; map controls fixed (see below) | PASS (manual) |
| Live Overpass refresh | `python -m scripts.fetch_osm tenkasi` | Not run today, to avoid load on a shared free service; the snapshot path is covered by tests | NOT TESTED |
| Load and concurrency | none | No load test exists | NOT TESTED |
| Security review | none | No external review or penetration test | NOT TESTED |
| Accessibility audit | none beyond labels used by tests | Keyboard and screen-reader audit not done | NOT TESTED |

## Demo account (2026-12-23, afternoon)

| Area | Command | Result | Status |
| --- | --- | --- | --- |
| Backend tests, two halves on separate databases | `pytest -W error::sqlalchemy.exc.SAWarning` | 49 + 72 = 121 passed | PASS |
| Full end-to-end, desktop and phone | `npx playwright test --workers=1` | 42 passed, 0 failed, one run | PASS |
| Frontend types, lint, unit tests, build | `tsc`, `eslint`, `vitest`, `npm run build` | No errors; 36 unit tests passed | PASS |

This is the first full end-to-end run with no failures since the Tamil Nadu change. `tests/test_demo.py` tries every
route that changes data as a demo visitor and expects each to be refused.

**Found and fixed while testing:** statewide counts made the Overview page 15 px too wide on a 360 px phone. The width
test had missed it because it measured before the figures had loaded; it now waits for them.

## All of Tamil Nadu (2026-12-23)

Run on the same machine with little free memory (about 1 GB of 16) while other projects were running.

| Area | Command | Result | Status |
| --- | --- | --- | --- |
| Backend tests | `pytest -q -p no:cacheprovider -W error::sqlalchemy.exc.SAWarning` | 113 passed, 0 failed on the final code (one run) | PASS |
| Database upgrade | `alembic upgrade head`, down and up again on the test database, `alembic check` | Applied; no difference between models and database | PASS |
| Data load | `python -m scripts.fetch_osm tamil-nadu --snapshot` | 46,579 processed, 45,733 added, 280 rejected, 58 moved to the right district; no duplicate OSM ids; the 568 earlier records all kept | PASS |
| Frontend types, lint, build | `npx tsc --noEmit`, `npx eslint src e2e`, `npm run build` | No errors | PASS |
| Frontend unit tests | `npx vitest run --pool=threads` | 7 files, 36 tests passed | PASS |
| Full end-to-end, desktop and phone | `npx playwright test` | 34 passed, 6 failed, all six in the first minute while the machine was out of memory (below) | FAIL |
| Rerun of those 6, one at a time | `npx playwright test --workers=1 -g "..."` | 6 of 6 passed | PASS |

**The six failures.** They were three tests on each device: a wrong password, a dropped connection, and Scout answering
a question. Scout's local model needs about 2 GB. With two answers being written at once and too little memory free,
the computer swapped to disk and every request, however small, took up to 55 s. They failed again when rerun two at a
time, and passed one at a time. A later version passed in full, one test at a time (see the section above).

**Found and fixed while testing:** a dropped connection to the API was treated as being signed out; the dashboard took
up to 21 s for the whole state (now about 2 s when the machine is not overloaded); a large district opened on the
state's 8 km contour grid; the Predictive analytics page showed Tenkasi's model for every district.

**Not verified:** a live state-wide refresh from Overpass through the app (tests use a stand-in for the busy server;
the files were fetched by a separate script using the same request); training a model for the whole state; the agents'
answers for each district with the real language model.

## Scout, the in-app guide (2026-12-22, afternoon)

Run after Scout was added, on the same machine, while other projects' containers were using most of its CPU and
memory (about 1 GB of 16 GB free; one Kafka container at 300% CPU). PostgreSQL restarted itself several times during
these runs (a server process exited with code 2 and the database crash-recovered); every result below is from a run
after recovery, and the failures are listed as they happened.

| Area | Command | Result | Status |
| --- | --- | --- | --- |
| Backend tests | `pytest -q -p no:cacheprovider -W error::sqlalchemy.exc.SAWarning` | 103 passed, 0 failed, 0 errors (run after the database was restarted at 14:10 IST); SQLAlchemy warnings set to fail and none raised. An earlier attempt hit a 28-minute limit under load after 28 tests, all passing | PASS |
| Scout backend tests | `pytest tests/test_scout.py` | 28 passed earlier today, and the place-lookup test added later passed on its own (provider order, 429 and timeout fall-through, offline mode, action validation, cloud privacy guard, rate limits, sign-in required, place lookup). A rerun at 14:00 IST errored because the database container had just been shut down (a stop request from outside these tests) | PASS (earlier run) |
| Backend lint and format | `ruff check .`, `ruff format --check .` | All checks passed; 82 files already formatted | PASS |
| Frontend types | `npx tsc --noEmit` | exit 0 | PASS |
| Frontend lint | `npm run lint` | exit 0 | PASS |
| Frontend unit tests | `npx vitest run --pool=threads` | 6 files, 32 tests passed (20 new for Scout: browser action validation, knowledge selection, every panel has its page marker, tour building, placement geometry) | PASS |
| Production build | `npm run build` | Compiled successfully, 17 of 17 pages generated (built at 12:27 IST; no source change since) | PASS |
| Scout end-to-end, phone (Pixel 7) | `npx playwright test e2e/scout.spec.ts --project=mobile` | 9 of 9 passed, plus sign-in | PASS |
| Full end-to-end, first run | `npx playwright test` | 33 passed, 3 failed (load and a database restart; see below) | FAIL |
| Rerun of those 3 | `npx playwright test -g "..."` | "Never covers the map" passed on both browsers; the directory search failed again while the database was recovering | PARTIAL |
| Full end-to-end, after the database restart | `npx playwright test` | 35 passed, 1 failed: a directory record page took 5.4 s to load, over the 5 s default wait | FAIL |
| Full end-to-end, final run | `npx playwright test` | 34 passed, 2 failed: both timed out before any app code ran (one waiting 60 s for the home page to load, one while Playwright was opening the page); this run took 8.6 minutes against 3.2 for the previous one | FAIL |
| Rerun of those 2 | `npx playwright test e2e/scout.spec.ts -g "first visit\|never covers the map"` | 6 passed (2 sign-ins + 2 tests × 2 browsers) | PASS |

After the readability change below: **36 of 36 passed in one run** (`npx playwright test`, both browsers, 3.9 min),
plus typecheck, lint and 32 unit tests. An earlier run that day had 15 failures: 14 were pages not loading in time
while Docker Desktop was starting a dozen containers, and one was real (below).

**Readability change (evening).** Small text sizes were raised by about 2 px across the app and secondary text was
darkened. The 360 px check then caught the Data pipelines tab row running 7 px past the screen edge; the tab row
now scrolls sideways on narrow screens instead, and the next full run passed.

**What the Scout end-to-end tests check** (`frontend/e2e/scout.spec.ts`, desktop and phone): opening the chat and
getting an answer with a provider label and no console errors; navigating through an allow-listed action and
saying so; refusing to delete a record itself; the full tour (welcome step, a spotlighted panel, Skip this page,
Back, closing, then Resume tour after a reload); Tour this page with an Explain more answer; the first-visit hello
offering the tour; quiet mode remembered with no bubbles; hiding and restoring from the account menu; Scout never
over the map (checked at the map's centre point), the directory table or an open dialog.

**The directory search test** (an existing smoke test) failed while the database was recovering: the search
took 9 to 37 s (9.1 s timed with `curl`, no browser). After the database was restarted it passed on both browsers.
Its two waits (for the first result, and for the record page) were raised to 20 s, matching the other
load-sensitive checks.

**Not verified:** cloud providers (no Groq or Gemini key is configured, so cloud answers, the cloud label and real
429 responses were tested only with a fake provider in unit tests); streaming through a reverse proxy; the
in-process rate limiter with several workers; a screen-reader pass of the guide.

## Backend tests by file (74)

| File | Tests | What they prove |
| --- | --- | --- |
| `test_auth.py` | 9 | httpOnly cookie, wrong password rejected and audited, 429 rate limit, unauthenticated rejected, CSRF required on writes, roles enforced, logout revokes, admin user management, security headers |
| `test_businesses.py` | 6 | CRUD, field-level validation errors, duplicate detection (409), archive before delete, verification workflow, search/filter/sort/paging |
| `test_geo.py` | 4 | Metric distances, rings and indicators, points/density/compare, coverage gaps |
| `test_feasibility.py` | 12 | Hand-calculated base case, cash-flow sums, ramp-up, loss case has no payback, scenario order, sensitivity equals direct recalculation, invalid input, API |
| `test_dashboard_research.py` | 4 | Dashboard counts equal database counts, source traceability, competitor profiles and compare, SWOT CRUD |
| `test_ml.py` | 7 | Refuses too little data, held-out split beats baseline on a real signal, reproducible and versioned, role check, short series refused, seasonal forecast beats naive, forecast API |
| `test_rag.py` | 5 | Grounded answer with citation, unanswerable question not invented, DOCX/CSV and duplicate upload, bad files rejected, scoped question |
| `test_agents.py` | 7 | Intent rules, full feasibility workflow with all agents and saved artefacts, tool argument validation, database agent only requests approval, document routing, agents API, ML that fails its baseline is ignored |
| `test_pipelines.py` | 6 | Normalisers, OSM transform/validate/dedupe, retries on transient errors, no retry on fatal errors, CSV import, pipelines API |
| `test_dbhealth.py` | 3 | Health report, duplicate archive requires approval, reject and safe action |
| `test_reports.py` | 11 | Indian number format, report figures equal engine output, PDF/XLSX/CSV exports, edit keeps figures and regenerate bumps version, every data report type renders, SWOT and research reports |

The two slowest tests are ML training (65 s and 50 s). scikit-learn emits about 2,700 `UserWarning`s from joblib
during these; they are noise from the library and do not affect results.

## End-to-end tests

`frontend/e2e/smoke.spec.ts` with `auth.setup.ts`, run against the production build on 127.0.0.1:3030 and the API on
8030. Credentials come from `E2E_EMAIL` and `E2E_PASSWORD` environment variables only.

1. Wrong password shows a clear message (signed out).
2. Signed-out visitors are sent to sign in.
3. All 12 module pages load with their heading, no load errors and no uncaught page errors.
4. Directory search filters the list and opens a record with its provenance.
5. Feasibility calculates three scenarios on the server.
6. A deep link survives signing in and seeds the feasibility form from a map point.
7. Agent runs can be linked by `?id=` and the link survives a reload.

## Defects found by testing, and their fixes

| Found by | Defect | Fix |
| --- | --- | --- |
| Code review during docs | Login rate limit returned 400, so the login page's "too many attempts" message (which checks 429) never showed; oversized uploads returned 400 | Now 429 and 413; test updated; the e2e run later showed the message appearing |
| CI run 50742693929 | `tsc` failed on an untyped caught error in a test file (tests had been run, not type-checked) | Typed the error; lint now also excludes the copied MapLibre worker (1,070 vendor warnings) |
| E2E | Redirect to sign-in dropped the query string, so deep links lost their target | `next=` now keeps the query string in both redirect paths |
| E2E | Map's "Test feasibility here" link passed a location the feasibility page ignored | The page now reads `lat`, `lon`, `category` and seeds the form |
| E2E | Agent workspace had no linkable run | Selected run is kept in `?id=` |
| E2E | Suite signed in for every test and hit the 10-per-5-minute login limit | Sign in once per browser and reuse the session |
| E2E, run under load | Two deep-link checks failed when the post-login redirect took over 5 s | Wait raised to 20 s like the other sign-in checks; full rerun passed 16/16 |
| Phone screenshots | At 375 px the 2D/3D switch overlapped the map's search box and the panel covered most of the map | On phones the panel folds behind "Map options" and closes when picking a site |
| Dark-mode screenshots | "Held-out test set , 48 cells" had a stray space | Fixed |
| Dark-mode screenshots | ML documentation said 227 cells; the model was trained on 237 | Corrected with exact registry figures |
| Agent run in the browser | SWOT used an ML model that does not beat its baseline | Agents now ignore such a model; regression test added |
| Scout unit test | The tap-me dot replaced every new speech bubble: the layout check ran before the new bubble was measured | Placement now records which bubble it measured |
| Scout lint (React 19 rules) | Six places set state inside effects or read the clock during render | Rewritten to derive state |
| Scout e2e, phone | Tour checks failed when confirming an action took 4 to 7 s under load | Tour waits raised to 15 s; phone run 9/9 |
| Scout e2e, phone | "Never covers tables" measured the table's full scroll width, which extends past the screen | Measures the table card's visible area |
| Scout e2e, desktop | Signed out mid-test while PostgreSQL was crash-recovering | Passed on rerun after recovery |

## How to reproduce

```powershell
docker compose up -d db
cd backend;  .venv\Scripts\ruff check . ; .venv\Scripts\ruff format --check . ; .venv\Scripts\alembic check ; .venv\Scripts\pytest -q
cd ..\frontend; npx tsc --noEmit; npm run lint; npx vitest run; npm run build
# with the API on :8030 and `npx next start -H 127.0.0.1 -p 3030` running:
$env:E2E_EMAIL="<admin email>"; $env:E2E_PASSWORD="<admin password>"; npx playwright test
```

Delete `frontend/test-results/` after a failed run: Playwright's failure snapshots record what was typed into forms,
including the test password. The folder is git-ignored.
