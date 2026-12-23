# MarketMind Intelligence

Location-aware market research, competitor intelligence and feasibility analysis, built entirely on free and
open-source software and open data. It covers **all 38 districts of Tamil Nadu**; choose one district or the whole state.

MarketMind maps the businesses in an area, shows where they cluster and where a category is missing, sizes up a
proposed site, tests whether the numbers work under three scenarios, and writes it up as a sourced report. Every
figure carries a label saying where it came from: open data, a calculation, an assumption you entered, or text
written by a language model.

> **Status:** working local build, not deployed and not externally security-reviewed. On 2026-12-22: backend 74/74
> tests, frontend 12/12 unit tests, Playwright 18/18 end-to-end checks on desktop and phone, Docker stack healthy, CI
> green. Details and what is not tested: [docs/TESTING_REPORT.md](docs/TESTING_REPORT.md).

## What it does

| Module | What you can do |
| --- | --- |
| Overview | Live counts from the database, business mix, clusters by town, pipeline health, agent activity, recent changes, with filters |
| Business directory | Search, filter, sort and page 46,290 OpenStreetMap businesses across Tamil Nadu; add, edit, verify, archive and (admins) delete; duplicate warnings |
| Geographic intelligence | 2D/3D map (MapLibre + deck.gl) with density contours, heat, 3D hexagons, coverage gaps and DBSCAN clusters; click-to-analyse a site; compare up to four sites |
| Market research | Projects with 15 structured sections, evidence labels, linked sources with full metadata, market structure, SWOT |
| Competitor intelligence | Competitors by category and distance, analyst profiles where unknowns stay "Not available", side-by-side comparison, positioning chart |
| Feasibility analysis | Deterministic server-side model: three scenarios, cash flow, break-even, payback, ROI, sensitivity (tornado); never computed by an LLM |
| Predictive analytics | Commercial-activity model (scikit-learn, held-out test set vs baseline, cross-validation, permutation importance, versioned registry) and Holt-Winters forecasting from your CSV |
| AI research assistant | Upload PDF/DOCX/TXT/CSV/XLSX; hybrid vector + keyword retrieval; answers cite passages and say when the documents don't cover the question |
| Agent workspace | 12 LangGraph agents under a supervisor; every tool call validated and logged; the database agent can only request changes, never make them |
| Data pipelines | OSM import (snapshot or live Overpass), daily data-quality scan, CSV import; run history with logs and rejected records; database health and approval queue |
| Report studio | 10 report types; preview, edit narrative, regenerate (versioned), export PDF/Excel/CSV |
| Administration | Users and roles (admin, analyst, viewer), audit log |
| Scout, the guide | An animated guide on every page: a tour that explains every page and panel, "what am I looking at?", tips, and a chat that answers from the docs and live read-only data with sources. Moves the view for you (open a page, point at a panel, filter, fly the map), never changes data |

## Scout, the guide

Scout is a small animated compass kitty who lives in a corner of every page. Press **Take a tour** in the header and he
walks you through every page your role can open, spotlighting each panel and explaining it; **Explain more** asks
his AI for detail. In the chat he answers questions about the platform, citing the docs and any live figures he
used, and can move the view for you. He never creates, edits, deletes, imports, exports or starts anything.

Answers come from the local Ollama model by default; you can add Groq or Gemini as cloud providers in `.env`
(`SCOUT_PROVIDER_ORDER`, keys left empty in `.env.example`). With no model reachable he answers offline from the
docs. Uploaded documents, user-entered records and personal data are never sent to a cloud provider. Quiet mode
and hiding him are one click away. Details, the action list, privacy rules and how to switch him off:
[docs/SCOUT.md](docs/SCOUT.md).

## Architecture at a glance

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js 16 app<br/>React 19, Tailwind 4,<br/>TanStack Query, Recharts,<br/>MapLibre + deck.gl]
  end
  subgraph Server
    WEB[Next.js server<br/>:3030] -->|/api/* proxy| API[FastAPI :8030]
    API --> SVC[Services<br/>geo, feasibility, market,<br/>dbhealth, reports]
    API --> AG[LangGraph agents]
    API --> ML[scikit-learn /<br/>statsmodels]
    API --> RAG[RAG ingest +<br/>hybrid retrieval]
    API --> PL[Pipelines<br/>OSM, quality, CSV]
  end
  DB[(PostgreSQL 17<br/>PostGIS 3.7<br/>pgvector, pg_trgm)]
  OLL[Ollama<br/>local LLM + embeddings]
  OSM[(OpenStreetMap<br/>Overpass API)]
  TILES[(OpenFreeMap<br/>vector tiles)]
  UI --> WEB
  UI -.basemap.-> TILES
  SVC --> DB
  AG --> DB
  ML --> DB
  RAG --> DB
  PL --> DB
  AG --> OLL
  RAG --> OLL
  PL -.optional live fetch.-> OSM
```

More: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Run it locally

Prerequisites: Docker Desktop, Python 3.11, Node.js 22, and optionally [Ollama](https://ollama.com) for the local
language model (`ollama pull granite4.1:3b` and `ollama pull nomic-embed-text`). Without Ollama the app still works:
answers fall back to extractive summaries and embeddings to a deterministic lexical hash.

```powershell
# 1. Configuration: copy the template, then put your own random values in .env (never commit .env)
Copy-Item .env.example .env

# 2. Database (PostGIS + pgvector), bound to 127.0.0.1:5452
docker compose up -d --build db

# 3. API
cd backend
python -m venv .venv
.venv\Scripts\pip install -e ".[dev]"
.venv\Scripts\alembic upgrade head
.venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8030 --timeout-keep-alive 75

# 4. Load the OpenStreetMap snapshots for all of Tamil Nadu (no network needed; uses backend/data/osm/*.json.gz)
#    Sign in as an admin and run "OpenStreetMap business import" from Data pipelines, or:
.venv\Scripts\python -m scripts.fetch_osm tamil-nadu --snapshot

# 5. Web app
cd ..\frontend
npm install
npm run dev        # http://127.0.0.1:3030
```

On first start the API creates one administrator from `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD` in `.env`
(only if there are no users). Sign in with those, then create named accounts under Administration.

To let people look around without an account, set `DEMO_LOGIN_ENABLED=true` in `.env` and restart the API. The sign-in
page then shows **Try the demo**, which opens a shared, view-only account. It is off by default: demo visitors can read
everything saved in the app, so switch it on only where that is acceptable.

Full stack in containers instead: `docker compose --profile app up -d --build`. See
[docs/DEPLOYMENT_GUIDE.md](docs/DEPLOYMENT_GUIDE.md).

## Checks

```powershell
cd backend;  .venv\Scripts\ruff check . ; .venv\Scripts\pytest -q
cd frontend; npm run typecheck; npm run lint; npm test; npm run build
# end-to-end, against a running stack:
$env:E2E_EMAIL="..."; $env:E2E_PASSWORD="..."; npx playwright test
```

## Honest limitations

- **Data coverage.** Business records come from OpenStreetMap, which is community-maintained and incomplete (46,290
  businesses across Tamil Nadu at the last import, most without addresses or phone numbers). Some districts are
  mapped far more thoroughly than others, so a low count may mean less mapping rather than fewer businesses. Counts
  are "businesses recorded here", not a census. Missing towns are shown blank rather than guessed.
- **No population or spending data.** Nothing official has been loaded yet, so the platform does not estimate demand
  per household. Load an official dataset (for example Census of India 2011 tables) through a source record first.
- **Feasibility outputs** are only as good as the inputs. Defaults are illustrative placeholders and labelled as such.
- **District boundaries** come from OpenStreetMap and are simplified. They are good for maps and for deciding which
  district a business is in, but they are not official or legal boundaries.
- **Local LLM quality.** `granite4.1:3b` is small. Agent summaries are labelled AI-generated and every number they
  mention comes from a tool result, but the wording should still be reviewed.
- **Single-process background work.** Agent runs, pipeline runs and training use threads inside the API process. For
  more than a handful of concurrent users, move them to a job queue.
- **Login rate limiting is in memory** (per process). Put it in Redis or the database before running several API
  replicas.

## Documentation

| Document | Contents |
| --- | --- |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | Components, request flow, security model, diagrams |
| [TECHNICAL_DECISIONS.md](docs/TECHNICAL_DECISIONS.md) | Why each technology was chosen, alternatives rejected |
| [DATABASE_DESIGN.md](docs/DATABASE_DESIGN.md) | Schema, indexes, spatial and vector design, migrations |
| [API_DESIGN.md](docs/API_DESIGN.md) | Conventions: errors, auth, pagination, roles |
| [API_DOCUMENTATION.md](docs/API_DOCUMENTATION.md) | All 86 endpoints; live OpenAPI at `/api/docs` |
| [AI_AGENT_ARCHITECTURE.md](docs/AI_AGENT_ARCHITECTURE.md) | Supervisor graph, 12 agents, tools, guardrails |
| [ML_PIPELINE_DOCUMENTATION.md](docs/ML_PIPELINE_DOCUMENTATION.md) | Models, features, validation, registry |
| [DATA_SOURCES.md](docs/DATA_SOURCES.md) | Every dataset and asset, licence and attribution |
| [FREE_TECHNOLOGY_AUDIT.md](docs/FREE_TECHNOLOGY_AUDIT.md) | Every dependency, licence and cost |
| [SCOUT.md](docs/SCOUT.md) | The in-app guide: features, actions, providers and privacy, editing lines, switching off |
| [TESTING_REPORT.md](docs/TESTING_REPORT.md) | Commands run and real results |
| [DEPLOYMENT_GUIDE.md](docs/DEPLOYMENT_GUIDE.md) | Local, Docker and production hardening |
| [DEVELOPMENT_ROADMAP.md](docs/DEVELOPMENT_ROADMAP.md) | Milestones done and next |
| [DEVELOPMENT_LOG.md](docs/DEVELOPMENT_LOG.md) | What was built, problems hit and how they were fixed |

## Licence and attribution

Source code: proprietary unless the owner decides otherwise ([CONFIRM: licence for this repository]).
Map data © OpenStreetMap contributors, available under the Open Database Licence (ODbL). Basemap tiles © OpenFreeMap
and OpenMapTiles. Report fonts: Noto Sans and Noto Serif, SIL Open Font Licence (`backend/app/reports/fonts/OFL.txt`).
