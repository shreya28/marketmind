# Database design

PostgreSQL 17 with PostGIS 3.7, pgvector, pg_trgm and pg_stat_statements, in the `marketmind` database
(`marketmind_test` for tests, created by `infra/db/init.sql`). Schema owner: Alembic
(`backend/alembic/versions/0001_initial_schema.py`, `0002_places_gazetteer.py`).

## Entity relationships

```mermaid
erDiagram
  users ||--o{ audit_logs : "acts in"
  regions ||--o{ businesses : contains
  regions ||--o{ places : contains
  data_sources ||--o{ businesses : "is source of"
  businesses ||--o| competitor_profiles : "profiled by"
  research_projects ||--o{ research_source_links : cites
  data_sources ||--o{ research_source_links : "cited by"
  documents ||--o{ document_chunks : "split into"
  agent_runs ||--o{ agent_steps : logs
  pipelines ||--o{ pipeline_runs : runs
  users ||--o{ approval_requests : decides
```

## Tables

| Table | Purpose | Notable columns and indexes |
| --- | --- | --- |
| `users` | Accounts | `email` (unique index), Argon2 `password_hash`, `role` (admin/analyst/viewer), `is_active`, `token_version` |
| `audit_logs` | Who did what | `action`, `entity_type`, `entity_id`, `summary`, `details` JSON, `ip_address`; indexes on action, user, time |
| `regions` | Study areas: a state and its districts | `slug` unique, `kind`, `parent_id`, centre, bounding box, simplified `boundary` (GiST index) |
| `data_sources` | Provenance | organisation, title, URL, `source_type`, licence, publication and access dates, coverage, figures, `verification_status` |
| `businesses` | Directory | `geog geography(Point,4326)` (GiST), trigram index on `name`, `(industry, category)`, `(region_id, status)`, `external_ref` unique (`osm:node/123`), `dedupe_key`, `verification_status`, `status` active/archived, `is_demo`, `raw_tags` JSON |
| `places` | Gazetteer of towns and villages (from OSM) | trigram index on `name`, `place_type` |
| `competitor_profiles` | Analyst knowledge about a business | strengths, weaknesses, products, `price_level` 1–4 + `price_verified`, positioning, online presence |
| `research_projects` | Market research | `sections` JSON (15 sections, each with content and evidence type), status draft/in_review/final |
| `research_source_links` | Project ↔ source | unique (project, source), note |
| `swot_analyses` | SWOT | four JSON lists of `{text, evidence_type, basis}` |
| `feasibility_assessments` | Saved calculations | `inputs` and `results` JSON, optional location |
| `ml_models` | Model registry | `(name, version)` unique, algorithm, features, metrics, candidates, limitations, `artifact_path`, `sha256`, `is_active` |
| `documents` | Uploaded files | `sha256` unique, status processing/ready/failed, page and chunk counts, embedding model |
| `document_chunks` | Retrieval units | `embedding vector(768)` with HNSW cosine index, generated `tsv tsvector` with GIN index, `locator` (page/sheet/row) |
| `agent_runs`, `agent_steps` | Agent audit trail | request, intent, plan, result JSON; per-step agent, tool, input, output, error, duration |
| `approval_requests` | Human sign-off | kind, payload, risk, status pending/approved/rejected/executed/failed, decided_by, outcome |
| `pipelines`, `pipeline_runs` | Data operations | schedule, retries; per run counts processed/inserted/updated/rejected, errors, log, duration |
| `reports` | Generated reports | `report_type`, `params`, `content` JSON, `version` |

Names follow a fixed convention (`ix_`, `uq_`, `fk_`, `ck_`, `pk_`) set on SQLAlchemy's metadata, so migrations are
stable.

## Spatial design

- Points are stored once as `geography`; `latitude`/`longitude` columns are kept for simple reads and exports.
- Distance queries use `ST_DWithin(geog, point, radius)` (uses the GiST index) and `ST_Distance` for ordering.
- Density grids snap to a metric grid in EPSG:3857 (`ST_SnapToGrid(ST_Transform(...), cell)`).
- Clusters use `ST_ClusterDBSCAN(eps, minpoints)` in metres.
- Coverage gaps are grid cells with at least five businesses and none of the target category's competitor set.

## Data integrity rules

- Creating a business near an existing one with a similar name (within 150 m, trigram similarity ≥ 0.45) returns
  `409 possible_duplicate` with the candidates unless the user confirms.
- Editing a verified business moves it back to `needs_review`.
- A business can be deleted only when archived, only by an admin, and the deletion is audited.
- Database maintenance that changes data (archiving duplicates, `VACUUM`) is created as an approval request; it runs
  only after an admin approves, and `VACUUM` runs on its own autocommit connection.

## Migrations

```powershell
cd backend
.venv\Scripts\alembic upgrade head     # apply
.venv\Scripts\alembic check            # fails if models and migrations differ
.venv\Scripts\alembic downgrade -1     # step back (development only; back up first)
```

Verified in development: upgrade from empty, `alembic check` clean, downgrade to base and upgrade again.

## Backups

```powershell
docker exec marketmind-db-1 pg_dump -U marketmind -Fc marketmind > marketmind-YYYYMMDD.dump
# restore into an empty database:
docker exec -i marketmind-db-1 pg_restore -U marketmind -d marketmind --clean --if-exists < marketmind-YYYYMMDD.dump
```

Take a dump before any migration or bulk import in a shared environment.
