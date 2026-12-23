# Deployment guide

MarketMind has only been run on a developer laptop. Nothing has been deployed to a server. This guide covers the
three ways to run it and the hardening needed before anyone outside your machine can reach it.

## Topology

```mermaid
flowchart LR
  U[Browser] -->|HTTPS 443| RP[Reverse proxy<br/>Caddy or nginx<br/>TLS, gzip]
  RP --> WEB[web container<br/>Next.js standalone :3030]
  WEB -->|/api/* rewrite| API[api container<br/>FastAPI :8030]
  API --> DB[(db container<br/>PostgreSQL + PostGIS + pgvector)]
  API -.optional.-> OLL[Ollama on host :11434]
  API --> VOL[(api-storage volume<br/>uploads, models)]
  DB --> DVOL[(db-data volume)]
```

Only the proxy should face the network. Compose binds every port to `127.0.0.1`.

## Option A: local development (what the README describes)

Database in Docker, API in a Python virtual environment, web app with `npm run dev`. Best for changing code.

## Option B: full stack in Docker

```powershell
Copy-Item .env.example .env      # then set POSTGRES_PASSWORD, JWT_SECRET, BOOTSTRAP_ADMIN_PASSWORD to long random values
docker compose --profile app up -d --build
docker compose ps                 # db healthy, api healthy, web up
```

- Web: http://127.0.0.1:3030, API docs: http://127.0.0.1:8030/api/docs.
- The API container runs `alembic upgrade head` before starting, so migrations apply automatically.
- Load the Tamil Nadu data once, from the Data pipelines page (admin) or:
  `docker compose exec api python -m scripts.fetch_osm tamil-nadu --snapshot`
- Ollama on the host is reached at `http://host.docker.internal:11434` (`OLLAMA_BASE_URL_DOCKER` to change it).
- Both images run as non-root users. The web image is the Next.js standalone server (`node server.js`).

## Option C: a single server you control

1. A Linux VM with Docker (2 vCPU and 4 GB RAM is enough for the app without a local LLM; add 4–8 GB for Ollama).
2. Clone the repository, create `.env` from `.env.example` on the server only.
3. Set `COOKIE_SECURE=true` and `CORS_ORIGINS=https://your-domain`.
4. `docker compose --profile app up -d --build`.
5. Put Caddy or nginx in front, forwarding `https://your-domain` to `127.0.0.1:3030`, with automatic TLS.
6. Firewall: allow 22 (SSH, keys only) and 443; nothing else.

Do not do this for real users until the checklist below is complete.

## Production checklist

| Item | Status |
| --- | --- |
| Long random `POSTGRES_PASSWORD`, `JWT_SECRET` (48+ bytes), admin password | Your responsibility on each server |
| `COOKIE_SECURE=true` behind HTTPS | Setting exists; off by default for local HTTP |
| Change the bootstrap admin password after first sign-in, then create named accounts | Manual |
| Nightly `pg_dump`, copied off the server, restore tested | Not set up (commands in DATABASE_DESIGN.md) |
| Login rate limit shared across replicas (Redis or DB) | Not done: in-memory, fine for one API process |
| Background jobs in a queue instead of threads | Not done: needed for many concurrent users |
| Mark agent runs left `running` by a restart as failed | Not done |
| Content-Security-Policy header | Not set yet (other security headers are) |
| External security review / penetration test | Not done |
| Privacy notice and retention policy for uploads (DPDP Act, 2023) | [CONFIRM: owner and wording] |
| Monitoring: health check on `/api/health`, log shipping | Health endpoint exists; nothing collects it yet |

## Updating

```powershell
git pull
docker compose --profile app up -d --build   # migrations run on API start
```

Take a database dump first. To roll back, check out the previous commit, rebuild, and if a migration ran, restore the
dump (downgrades exist but are not tested against real data).

## Environment variables

See `.env.example` for the full list with comments. Required: `POSTGRES_PASSWORD`, `DATABASE_URL`, `JWT_SECRET`,
`BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD`. Everything else has a safe default. Never commit `.env`.

`DEMO_LOGIN_ENABLED` (default `false`) adds a "Try the demo" button to the sign-in page. Records are shared between all
accounts, so a demo visitor can read every saved project, assessment, document, report and agent run. Before turning
it on for a public site, use a database that holds only sample data. Turning it off ends every open demo session. An
administrator can also deactivate the account under Administration.
