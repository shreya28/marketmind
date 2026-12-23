# Development roadmap

## Done

```mermaid
flowchart LR
  M1[M1 Foundation<br/>DB image, schema,<br/>auth, RBAC, audit] --> M2[M2 Directory + geo<br/>OSM pipeline, CRUD,<br/>duplicates, PostGIS]
  M2 --> M3[M3 Intelligence<br/>research, competitors,<br/>feasibility engine]
  M3 --> M4[M4 AI + ML<br/>RAG, agents,<br/>activity model, forecast]
  M4 --> M5[M5 Ops + reports<br/>pipelines, DB health,<br/>approvals, 10 report types]
  M5 --> M6[M6 Frontend<br/>shell + 13 pages,<br/>2D/3D map]
  M6 --> M7[M7 Delivery<br/>tests, Docker, CI, docs]
```

| Milestone | Outcome |
| --- | --- |
| M1 Foundation | PostgreSQL 17 + PostGIS + pgvector image, Alembic schema, Argon2id auth, cookie sessions with CSRF, roles, audit log |
| M2 Directory and geography | OSM pipeline with snapshot and live modes, 568 Tenkasi businesses, CRUD with duplicate detection, verification, archive/delete rules, distance rings, density, clusters, gaps |
| M3 Intelligence | 15-section research projects with sources, competitor profiles and comparison, deterministic feasibility with scenarios and sensitivity, SWOT |
| M4 AI and ML | Document ingestion and hybrid retrieval with citations, 12-agent LangGraph workflow, activity model with baseline and registry, Holt-Winters forecast |
| M5 Operations and reports | Pipeline runner with retries and logs, CSV import, data-quality scan, DB health with approval queue, PDF/Excel/CSV reports with versions |
| M6 Frontend | Authenticated shell, 13 module pages, MapLibre + deck.gl map with contours, heat, 3D hexagons and site analysis, light and dark themes |
| M7 Delivery | 74 backend tests, 12 frontend unit tests, 18 Playwright checks (desktop and phone), Dockerfiles verified by running the stack, GitHub Actions CI, this documentation |

## Next, in priority order

1. **Better data than OSM alone.** Load an official population dataset (Census 2011 village/town tables) through a
   `data_sources` record, so the activity model can use people, not just anchors. This is the most likely way to get
   a model that beats its baseline.
2. **Field verification workflow.** Let analysts verify businesses from a phone on site (mobile layout exists; add
   photo and GPS confirmation).
3. **Robust background work.** Move agent, pipeline and training jobs to a queue (RQ or Celery on Redis); mark
   orphaned runs failed on startup; share the login rate limit.
4. **Store failing models inactive** (or require an admin to activate them). [CONFIRM: preferred behaviour]
5. **Content-Security-Policy** and an external security review before any shared deployment.
6. **Links from reports back to the agent run** that produced them (run deep links `/agents?id=` are done).
7. **More regions.** Done for Tamil Nadu (38 districts and a region picker, 2026-12-23). Other states need a boundary
   file and snapshots built the same way.

Items 1, 2 and 7 change what the product claims, so they need the owner's decision on scope and data licences first.
