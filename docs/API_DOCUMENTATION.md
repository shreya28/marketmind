# API documentation

The live, always-current reference is the OpenAPI UI at **`/api/docs`** (schema at `/api/openapi.json`) on a running
API. This page lists every endpoint (86, generated from that schema) and the request shapes that matter most. For
conventions (errors, auth, paging, roles) see [API_DESIGN.md](API_DESIGN.md).

Base path: `/api/v1`. Health check: `GET /api/health` (no auth).

## Common examples

Sign in (sets the `mm_session` cookie):

```http
POST /api/v1/auth/login
Content-Type: application/json

{"email": "analyst@example.org", "password": "<at least 12 characters>"}
```

Every later write from the browser also sends `x-mm-csrf: 1`.

Site analysis:

```http
POST /api/v1/geo/location-analysis
{"lat": 8.9594, "lon": 77.3152, "category": "supermarket", "radii_m": [500, 1000, 2000]}
```

returns `indicators` (commercial activity, direct competition, nearest competitor, footfall anchors), `rings_all`,
`rings_competitors`, `competitors`, `anchors`, `industry_mix` and `caveats`.

Feasibility (deterministic):

```http
POST /api/v1/feasibility/calculate
{"business_type": "Supermarket", "location_label": "Near the bus stand", "initial_investment": 1500000,
 "initial_inventory": 600000, "monthly_rent": 40000, "monthly_salaries": 90000, "monthly_utilities": 15000,
 "monthly_marketing": 10000, "other_monthly_expenses": 10000, "cogs_pct": 78, "expected_daily_customers": 180,
 "average_transaction_value": 380, "operating_days_per_month": 30, "ramp_up_months": 6, ...scenario percentages}
```

returns `scenarios.{pessimistic,base,optimistic}`, `sensitivity`, `formulas`, `provenance`, `disclaimer`. All figures
above are illustrative.

Start an agent run (returns immediately; poll `GET /agents/runs/{id}`):

```http
POST /api/v1/agents/runs
{"request": "Is a supermarket viable near Tenkasi bus stand with ₹25 lakh investment?"}
```

Report export: `GET /api/v1/reports/{id}/export/pdf|xlsx|csv`.

## All endpoints

### Ai, ml & rag

| Method | Path | Summary |
| --- | --- | --- |
| DELETE | `/api/v1/documents/{doc_id}` | Delete Document |
| GET | `/api/v1/agents/catalog` | Catalog |
| GET | `/api/v1/agents/runs` | List Runs |
| GET | `/api/v1/agents/runs/{run_id}` | Get Run |
| GET | `/api/v1/ai/status` | Ai Status |
| GET | `/api/v1/documents` | Documents |
| GET | `/api/v1/ml/activity/dataset` | Activity Dataset |
| GET | `/api/v1/ml/activity/predictions` | Activity Predictions |
| GET | `/api/v1/ml/models` | Models |
| POST | `/api/v1/agents/runs` | Start Run |
| POST | `/api/v1/documents` | Upload Document |
| POST | `/api/v1/documents/ask` | Ask |
| POST | `/api/v1/ml/activity/train` | Train Activity |
| POST | `/api/v1/ml/forecast` | Run Forecast |

### Auth & admin

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/api/v1/admin/audit-logs` | Audit Logs |
| GET | `/api/v1/admin/users` | List Users |
| GET | `/api/v1/auth/me` | Me |
| GET | `/api/v1/auth/options` | What the sign-in page offers (public) |
| PATCH | `/api/v1/admin/users/{user_id}` | Update User |
| POST | `/api/v1/admin/users` | Create User |
| POST | `/api/v1/auth/login` | Login |
| POST | `/api/v1/auth/demo` | Open the shared view-only demo; 404 unless `DEMO_LOGIN_ENABLED=true` |
| POST | `/api/v1/auth/logout` | Logout |

### Business directory

| Method | Path | Summary |
| --- | --- | --- |
| DELETE | `/api/v1/businesses/{business_id}` | Delete Business |
| GET | `/api/v1/businesses` | List Businesses |
| GET | `/api/v1/businesses/duplicates/check` | Check Duplicates |
| GET | `/api/v1/businesses/{business_id}` | Get Business |
| GET | `/api/v1/regions` | Study areas with business counts: the state first, then its districts |
| GET | `/api/v1/regions/boundaries` | District outlines as GeoJSON |
| GET | `/api/v1/sources` | Sources |
| GET | `/api/v1/taxonomy` | Taxonomy |
| PATCH | `/api/v1/businesses/{business_id}` | Update Business |
| POST | `/api/v1/businesses` | Create Business |
| POST | `/api/v1/businesses/{business_id}/archive` | Archive Business |
| POST | `/api/v1/businesses/{business_id}/restore` | Restore Business |
| POST | `/api/v1/businesses/{business_id}/verification` | Verify Business |

### Executive dashboard

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/api/v1/dashboard/overview` | Overview |

### Geographic intelligence

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/api/v1/geo/clusters` | Clusters |
| GET | `/api/v1/geo/density` | Density |
| GET | `/api/v1/geo/gaps` | Gaps |
| GET | `/api/v1/geo/nearby` | Nearby |
| GET | `/api/v1/geo/places/search` | Search Places |
| GET | `/api/v1/geo/points` | Points |
| GET | `/api/v1/geo/points/compact` | Positions and industry only, for drawing the whole state |
| GET | `/api/v1/geo/regions/{region_id}/buildings-hint` | Buildings Hint |
| POST | `/api/v1/geo/compare` | Compare Locations |
| POST | `/api/v1/geo/location-analysis` | Location Analysis |

### Market & competitor intelligence

| Method | Path | Summary |
| --- | --- | --- |
| DELETE | `/api/v1/feasibility/{aid}` | Delete Assessment |
| DELETE | `/api/v1/research/projects/{pid}/sources/{source_id}` | Unlink Source |
| GET | `/api/v1/competitors` | Competitors |
| GET | `/api/v1/competitors/compare` | Compare |
| GET | `/api/v1/feasibility` | List Assessments |
| GET | `/api/v1/feasibility/{aid}` | Get Assessment |
| GET | `/api/v1/research/market-structure` | Market Structure |
| GET | `/api/v1/research/projects` | List Projects |
| GET | `/api/v1/research/projects/{pid}` | Get Project |
| GET | `/api/v1/research/sections` | Research Sections |
| GET | `/api/v1/swot` | List Swot |
| GET | `/api/v1/swot/{sid}` | Get Swot |
| PATCH | `/api/v1/sources/{source_id}` | Update Source |
| POST | `/api/v1/feasibility` | Save Assessment |
| POST | `/api/v1/feasibility/calculate` | Calculate |
| POST | `/api/v1/research/projects` | Create Project |
| POST | `/api/v1/research/projects/{pid}/sources` | Link Source |
| POST | `/api/v1/sources` | Create Source |
| POST | `/api/v1/swot` | Create Swot |
| PUT | `/api/v1/competitors/{business_id}/profile` | Upsert Profile |
| PUT | `/api/v1/research/projects/{pid}` | Update Project |
| PUT | `/api/v1/swot/{sid}` | Update Swot |

### Reports, pipelines & database

| Method | Path | Summary |
| --- | --- | --- |
| DELETE | `/api/v1/reports/{rid}` | Delete Report |
| GET | `/api/v1/approvals` | Approvals |
| GET | `/api/v1/database/health` | Db Health |
| GET | `/api/v1/pipelines` | List Pipelines |
| GET | `/api/v1/pipelines/{key}/runs` | Pipeline Runs |
| GET | `/api/v1/reports` | List Reports |
| GET | `/api/v1/reports/types` | Report Types |
| GET | `/api/v1/reports/{rid}` | Get Report |
| GET | `/api/v1/reports/{rid}/export/{fmt}` | Export Report |
| PATCH | `/api/v1/reports/{rid}` | Edit Report |
| POST | `/api/v1/approvals/{aid}/decision` | Decide |
| POST | `/api/v1/database/actions` | Db Action |
| POST | `/api/v1/pipelines/csv_business_import/upload` | Csv Import |
| POST | `/api/v1/pipelines/{key}/run` | Trigger |
| POST | `/api/v1/reports` | Create Report |
| POST | `/api/v1/reports/{rid}/regenerate` | Regenerate |

### Scout, the guide

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/api/v1/scout/status` | Status: on or off, provider label (cloud, local, offline), modules this user may open |
| POST | `/api/v1/scout/chat` | Chat turn, streamed as NDJSON (meta, say, action, suggest, delta, facts, done); 20 per user per 5 min |
| POST | `/api/v1/scout/actions` | Validate and audit one allow-listed UI action before the browser runs it; 120 per user per 5 min |
| GET | `/api/v1/scout/places/{place_id}` | Place: name and centre of a town, for flying the map there |

All four need a signed-in user (any role). Event shapes, the action allow-list and privacy rules: [SCOUT.md](SCOUT.md).

### System

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/api/health` | Health |
