# PostgreSQL 17 + pgvector (base image, Debian bookworm) + PostGIS 3 (PGDG apt package).
# Note: postgis/postgis:17-3.5 is built on bullseye, whose PGDG repo is archived, so pgvector
# cannot be apt-installed there. Starting from pgvector and adding PostGIS avoids that.
FROM pgvector/pgvector:pg17
RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql-17-postgis-3 \
 && rm -rf /var/lib/apt/lists/*
COPY init.sql /docker-entrypoint-initdb.d/20-marketmind.sql
