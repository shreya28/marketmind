# Free technology audit

Every runtime and development dependency, its licence and its cost. Versions are the ones installed on the
development machine on 2026-12-22 (Python packages read from installed metadata, JavaScript packages from
`node_modules/*/package.json`).

**Result:** no paid service, no API key and no account is needed to run, test or build MarketMind. No Anthropic,
AWS or Google Maps service is used. The only optional external AI hook is an OpenAI-compatible endpoint, empty by
default.

## Services the running system talks to

| Service | Needed? | Cost | Notes |
| --- | --- | --- | --- |
| PostgreSQL 17 + PostGIS 3.7 + pgvector + pg_trgm (Docker image built from `pgvector/pgvector:pg17`) | Yes | Free, self-hosted | PostgreSQL licence; PostGIS GPL-2.0 (used as a separate server, not linked into our code) |
| Ollama with `granite4.1:3b` and `nomic-embed-text:v1.5` | No | Free, local | Ollama MIT; Granite Apache-2.0; nomic-embed-text Apache-2.0. Without it: rule-based intent, no AI summary, lexical embeddings |
| OpenFreeMap tiles | For the map | Free, no key | Public service; heavy use should self-host the tiles |
| Overpass API | Only for a live OSM refresh | Free, shared | Snapshot avoids it; rate-limited by courtesy |
| OpenAI-compatible endpoint | No, off by default | Depends on provider | Only used if all three `EXTERNAL_LLM_*` settings are filled; choose a free tier deliberately |
| GitHub Actions | For CI | Free minutes for private repos within plan limits | [CONFIRM: GitHub plan minutes are sufficient] |

## Backend (Python 3.11)

| Package | Version | Licence |
| --- | --- | --- |
| fastapi | 0.168.3 | MIT |
| uvicorn | 0.58.0 | BSD-3-Clause |
| pydantic / pydantic-settings | 2.14.4 / 2.16.4 | MIT |
| sqlalchemy | 2.1.10 | MIT |
| alembic | 1.20.1 | MIT |
| psycopg | 3.3.10 | LGPL-3.0 (used unmodified as a library) |
| geoalchemy2 | 0.21.0 | MIT |
| pgvector | 0.5.1 | MIT |
| argon2-cffi | 25.1.0 | MIT |
| pyjwt | 2.15.1 | MIT |
| httpx | 0.29.0 | BSD-3-Clause |
| python-multipart | 0.0.37 | Apache-2.0 |
| langgraph | 1.3.5 | MIT |
| scikit-learn | 1.9.1 | BSD-3-Clause |
| statsmodels | 0.15.0 | BSD-3-Clause |
| pandas | 3.1.2 | BSD-3-Clause |
| numpy | 2.4.6 | BSD-3-Clause and bundled permissive licences |
| joblib | 1.6.0 | BSD-3-Clause |
| reportlab | 5.1.3 | BSD |
| openpyxl | 3.1.5 | MIT |
| pypdf | 7.4.2 | BSD-3-Clause |
| python-docx | 1.2.0 | MIT |
| apscheduler | 3.11.4 | MIT |
| pytest (dev) | 9.2.0 | MIT |
| ruff (dev) | 0.17.8 | MIT |

## Frontend (Node.js 24 locally, 22 in Docker and CI)

| Package | Version | Licence |
| --- | --- | --- |
| next | 16.5.3 | MIT |
| react / react-dom | 19.3.1 | MIT |
| maplibre-gl | 6.23.0 | BSD-3-Clause |
| @deck.gl/* | 9.4.2 | MIT |
| recharts | 3.11.3 | MIT |
| @tanstack/react-query | 5.108.9 | MIT |
| @tanstack/react-table | 9.3.3 | MIT |
| @radix-ui/* | 1.x–2.x | MIT |
| lucide-react | 1.94.0 | ISC |
| motion | 15.0.3 | MIT |
| tailwindcss | 4.3.3 | MIT |
| sonner | 2.0.8 | MIT |
| next-themes | 0.4.6 | MIT |
| typescript (dev) | 5.9.3 | Apache-2.0 |
| eslint (dev) | 10.17.0 | MIT |
| vitest (dev) | 5.1.2 | MIT |
| jsdom (dev) | 31.3.0 | MIT |
| @playwright/test (dev) | 1.66.1 | Apache-2.0 |

## Licence notes

- No copyleft code is linked into or shipped with our source except psycopg (LGPL-3.0), which is used as an
  unmodified dependency; that is permitted for proprietary applications.
- PostGIS (GPL-2.0) runs as part of the database server; MarketMind talks to it over SQL, which does not create a
  derivative work.
- Fonts are under the SIL Open Font Licence; the licence text ships with the PDF fonts.
- Map data is ODbL: if you publish a database derived from it, that database must be offered under ODbL too. Reports
  and maps made from it only need attribution.

## How to re-run this audit

```powershell
cd backend;  .venv\Scripts\python -c "import importlib.metadata as m; [print(d.metadata['Name'], d.version, d.metadata.get('License-Expression') or d.metadata.get('License','')[:40]) for d in m.distributions()]"
cd frontend; node -e "const p=require('./package.json');for(const n of Object.keys({...p.dependencies,...p.devDependencies})){const m=require('./node_modules/'+n+'/package.json');console.log(n,m.version,m.license)}"
```
