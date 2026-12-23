# Architecture

## Principles

1. **Facts, calculations, assumptions and AI text are never mixed silently.** Every figure shown to a user carries an
   evidence label (`official`, `verified_primary`, `open_data`, `secondary`, `calculated`, `ai_generated`,
   `assumption`, `unverified`).
2. **Deterministic where it matters.** Finance, geography and statistics are computed in Python/SQL. Language models
   only route requests and write summaries of tool outputs.
3. **One owner per concern.** Alembic owns the schema, FastAPI owns business rules, Next.js owns presentation.
4. **Local-first and free.** Everything runs on one laptop with no paid service. External AI providers are optional
   adapters, off by default.
5. **Destructive actions need a human.** Deleting a business needs an admin and an archived record; database
   maintenance that changes data goes through an approval queue.

## Components

```mermaid
flowchart TB
  subgraph Frontend [frontend/ Next.js 16 App Router]
    Shell[Authenticated shell<br/>sidebar, theme, auth guard]
    Pages[13 module pages<br/>src/app/(app)/*]
    Kit[UI kit + charts + map<br/>src/components]
    Client[api.ts fetch wrapper<br/>CSRF header, error shape]
  end
  subgraph Backend [backend/ FastAPI]
    Routers[api/v1 routers<br/>auth, businesses, geo, dashboard,<br/>intelligence, ai, ops]
    Core[core: config, db, security,<br/>deps (RBAC), errors, logging]
    Services[services: businesses, geo, market,<br/>feasibility, dbhealth, audit, bootstrap]
    Agents[agents: intent, tools, graph]
    MLm[ml: activity, forecast, registry]
    Rag[rag: ingest, retrieve, llm]
    Pipes[pipelines: base, osm, quality]
    Reports[reports: builder, render]
  end
  DB[(PostgreSQL 17 + PostGIS + pgvector + pg_trgm)]
  Pages --> Kit --> Client -->|same-origin /api| Routers
  Routers --> Core
  Routers --> Services & Agents & MLm & Rag & Pipes & Reports
  Agents -->|validated tool calls| Services & MLm & Rag & Reports
  Services & MLm & Rag & Pipes & Reports --> DB
```

### Request flow

```mermaid
sequenceDiagram
  participant B as Browser
  participant N as Next.js (:3030)
  participant A as FastAPI (:8030)
  participant P as PostgreSQL
  B->>N: GET /api/v1/businesses?q=… (cookie mm_session)
  N->>A: proxied (rewrite), same cookie
  A->>A: request id, decode JWT, check token_version, role
  A->>P: parameterised SQL / ORM
  P-->>A: rows
  A-->>N: JSON (or {error:{code,message,details,request_id}})
  N-->>B: JSON + security headers
```

The browser only ever talks to the Next.js origin. `/api/*` is rewritten to FastAPI, so the session cookie is
first-party, `httpOnly` and `SameSite=Lax`, and the browser needs no CORS.

## Security model

| Concern | Control |
| --- | --- |
| Passwords | Argon2id; minimum 12 characters; timing-equalised login with a dummy hash for unknown users |
| Sessions | Signed JWT in `mm_session` cookie (`httpOnly`, `SameSite=Lax`, `Secure` when `COOKIE_SECURE=true`); `token_version` lets logout, role change and deactivation revoke every session |
| CSRF | Cookie-authenticated writes must send `x-mm-csrf: 1` (a custom header a cross-site form cannot set) |
| Brute force | Login limited to 10 attempts per 5 minutes per email+IP (in memory) |
| Demo account | Off by default; always a viewer, random password that nobody knows, cannot be given more rights; a test tries every write route |
| Authorisation | Roles `viewer` < `analyst` < `admin`, enforced per route by `require_role`; the UI hides actions too |
| Injection | SQLAlchemy ORM and bound parameters throughout; the one interpolated SQL fragment is a module constant |
| Uploads | Type allow-list, PDF magic-byte check, size limit (`MAX_UPLOAD_MB`), SHA-256 de-duplication, stored outside the web root |
| Secrets | Only in `.env` (git-ignored); `.env.example` has placeholders; the API never returns keys |
| Headers | `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` on both servers |
| Audit | Logins, failed logins, every create/update/delete, verifications, approvals and pipeline runs go to `audit_logs` |
| Agents | Tools are a fixed allow-list with Pydantic-validated arguments; the database agent can only file an approval request |
| Network exposure | Dev servers and Docker ports bind to `127.0.0.1` only |

## Background work

Agent runs, pipeline runs and model training run in threads inside the API process (at most three concurrent agent
runs). Each writes its progress to the database (`agent_steps`, `pipeline_runs`), and the UI polls. An optional
APScheduler (`ENABLE_SCHEDULER=true`) runs the OSM import weekly (Sunday 03:00 IST) and the quality scan daily
(04:00 IST). For multiple API replicas, replace the threads with a queue such as RQ or Celery on Redis.

## Frontend structure

- `src/app/(auth)/login`: sign-in page.
- `src/app/(app)/layout.tsx`: wraps every module page in `AppShell` (auth guard, sidebar, top bar).
- `src/app/(app)/<module>/page.tsx` plus `_components/` for module-private pieces.
- `src/components`: UI kit (button, card, form, dialog, data table, tabs, states), charts (Recharts, theme-aware),
  map (MapLibre hook, location picker), evidence badges, KPI tiles.
- `src/lib`: `api.ts` (typed fetch, CSRF, errors, downloads), `types.ts` (API contract), `format.ts` (₹, lakh, crore,
  dates, distances).
- Design tokens live in `src/app/globals.css` as CSS variables with light and dark values; components use only token
  classes, so dark mode needs no per-component work. See `frontend/CONVENTIONS.md`.

## Design language

Ivory background, white surfaces, navy ink, a deep teal primary with sage, ochre and muted rose for data. Newsreader
(serif) for page titles and key numerals, Instrument Sans for everything else. The one decorative motif is the
contour line, which is also the default map view: business density drawn as contours over the terrain.
