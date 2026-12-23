# Technical decisions

Each entry: the decision, why, and what was rejected.

## TD-01 PostgreSQL with PostGIS, pgvector and pg_trgm in one database
Spatial queries (distance rings, grid density, DBSCAN clusters), vector search and fuzzy name matching all live next
to the business data, so one transaction covers them and there is one thing to back up.
Rejected: a separate vector database (another service to run and secure); SQLite/SpatiaLite (no pgvector, weaker
concurrency).

## TD-02 Image `pgvector/pgvector:pg17` plus the PostGIS apt package
The official `postgis/postgis:17-3.5` image is built on Debian bullseye, whose PostgreSQL apt repository has been
archived, so adding pgvector to it failed. Starting from the maintained pgvector image and installing
`postgresql-17-postgis-3` gives PostGIS 3.7 and pgvector together (`infra/db/Dockerfile`).

## TD-03 `geography(Point, 4326)` with a GiST index
Distances in metres without projection bugs. Grid aggregation snaps in EPSG:3857 for speed; the documentation says
cells are approximately square on the ground at this latitude.

## TD-04 Alembic is the only schema owner
No `create_all()` in application code. `alembic check` in CI fails on drift between models and migrations.

## TD-05 FastAPI + Pydantic v2 + SQLAlchemy 2
Typed request validation with field-level errors, OpenAPI for free, mature ORM. Synchronous endpoints in a thread
pool are fast enough here and keep database code simple.

## TD-06 Cookie sessions behind a same-origin proxy
The browser never holds a token in JavaScript. A custom CSRF header protects writes. Bearer tokens still work for
scripts.

## TD-07 Feasibility is a deterministic engine, not an LLM
The brief forbids LLM arithmetic. `services/feasibility.py` implements explicit formulas, returns them alongside the
results, and is covered by hand-calculated tests.

## TD-08 LangGraph supervisor with a fixed tool allow-list
A supervisor node plans a sequence of specialist agents from the classified intent; each specialist calls validated
tools; a final node composes the answer from tool outputs. The LLM is used for intent fallback and the optional prose
summary only. Rejected: free-form ReAct agents (hard to audit, prone to inventing numbers).

## TD-09 Ollama for local models, optional OpenAI-compatible adapter
Free, private, works offline. `granite4.1:3b` was already installed and is small enough for a laptop. Any
OpenAI-compatible endpoint can be configured in `.env`; it is off by default and never required. If neither is
available the app falls back to deterministic text.

## TD-10 Hybrid retrieval with reciprocal rank fusion
Vector similarity (pgvector HNSW, cosine) finds paraphrases; PostgreSQL full-text search finds exact terms such as
place names; RRF merges them without score calibration. A deterministic `lexical-hash-v1` embedding keeps the system
usable and testable without Ollama.

## TD-11 scikit-learn and statsmodels with honest evaluation
Hold-out split before anything else, cross-validation on the training split only, a dummy baseline the model must
beat, permutation importance on the test split, and a refusal (`422 insufficient_data`) below 40 cells or 18
observations. Rejected: deep learning (no data volume to justify it).

## TD-12 OpenStreetMap as the business source, snapshot committed
Free, licensed (ODbL), and attributable. The compressed snapshots in `backend/data/osm/` (one per district) make the data
reproducible without network access; the live Overpass fetch is optional and retried with backoff.

## TD-13 Next.js App Router, client-rendered module pages
The pages are authenticated dashboards with heavy client interactivity (maps, charts, polling). Client components with
TanStack Query give caching, retries and polling with little code. Server rendering is used for the shell only.

## TD-14 MapLibre GL + deck.gl over OpenFreeMap tiles
No API key, no usage fees, vector tiles with OSM building footprints for 3D. deck.gl adds GPU layers (contours,
hexagons, heatmap). MapLibre 6 loads its worker from a separate file that Turbopack does not emit, so
`scripts/copy-maplibre-worker.mjs` copies it to `public/maplibre/` on install. Rejected: Google Maps and Mapbox
(paid / key required).

## TD-15 TanStack Table v9 as a headless table
Server-side sort and pagination; the table component only renders. v9's `useTable` + `tableFeatures` API is used
with display columns so each page defines cells in plain TypeScript.

## TD-16 ReportLab for PDF, OpenPyXL for Excel
Pure Python, no headless browser. Noto fonts are embedded so the ₹ sign renders. Excel exports include native charts.

## TD-17 Threads for background work (for now)
Simplest thing that works for a single-user or small-team install. Documented as the first thing to change before
scaling out (see ARCHITECTURE.md, Background work).

## TD-18 A state is a region whose districts are its children
`regions` holds one row for Tamil Nadu and one per district (`kind`, `parent_id`). Businesses and places are filed in a
district, chosen by which boundary contains the point, never by which download they came in. The SQL function
`region_scope(id)` returns a district's own id, or a state's id plus its districts', and every query filters through it,
so the same endpoints serve both levels. Rejected: a separate "state" code path (two versions of every query) and
storing a state id on each business (two facts that can disagree).

The whole state is drawn from `/geo/points/compact` (position and industry only); names load when a district or record is
opened. Prediction models are kept per study area, so training one district never replaces another's model.
