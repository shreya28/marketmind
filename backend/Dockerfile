# MarketMind API: FastAPI on Python 3.11, non-root, migrations applied on start.
FROM python:3.11-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends libpq5 curl \
    && rm -rf /var/lib/apt/lists/*

COPY pyproject.toml ./
COPY app ./app
RUN pip install --upgrade pip && pip install .

COPY alembic.ini ./
COPY alembic ./alembic
COPY scripts ./scripts
COPY data ./data

RUN useradd --create-home --uid 10001 marketmind && mkdir -p /app/storage && chown -R marketmind /app/storage
USER marketmind
ENV STORAGE_DIR=/app/storage

EXPOSE 8030
HEALTHCHECK --interval=15s --timeout=3s --retries=5 CMD curl -fs http://127.0.0.1:8030/api/health || exit 1
CMD ["sh", "-c", "alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port 8030 --proxy-headers --timeout-keep-alive 75"]
