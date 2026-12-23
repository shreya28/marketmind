"""FastAPI application factory."""

import logging
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.api.v1 import ai, auth, businesses, dashboard, geo, intelligence, ops, scout
from app.core.config import get_settings
from app.core.db import session_factory
from app.core.errors import install_error_handlers
from app.core.logging import configure_logging, request_id_var
from app.services import bootstrap

log = logging.getLogger("app.http")


def _start_scheduler():
    from apscheduler.schedulers.background import BackgroundScheduler

    from app.pipelines.base import execute

    sched = BackgroundScheduler(timezone="Asia/Kolkata")
    sched.add_job(
        execute,
        "cron",
        day_of_week="sun",
        hour=3,
        args=["osm_businesses"],
        kwargs={"triggered_by": "scheduler", "params": {"region": "tamil-nadu", "live": True}},
        id="osm_weekly",
    )
    sched.add_job(
        execute, "cron", hour=4, args=["data_quality_scan"], kwargs={"triggered_by": "scheduler"}, id="quality_daily"
    )
    sched.start()
    return sched


@asynccontextmanager
async def lifespan(app: FastAPI):
    configure_logging()
    with session_factory()() as db:
        bootstrap.run(db)
    sched = _start_scheduler() if get_settings().enable_scheduler else None
    yield
    if sched:
        sched.shutdown(wait=False)


def create_app() -> FastAPI:
    s = get_settings()
    app = FastAPI(
        title="MarketMind Intelligence API",
        version="0.1.0",
        lifespan=lifespan,
        description="Business, geographic, market and feasibility intelligence with local agentic AI.",
        docs_url="/api/docs",
        openapi_url="/api/openapi.json",
        redoc_url=None,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=s.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["content-type", "x-mm-csrf", "authorization"],
    )

    @app.middleware("http")
    async def request_context(request: Request, call_next):
        rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:12]
        token = request_id_var.set(rid)
        start = time.perf_counter()
        try:
            response = await call_next(request)
        finally:
            request_id_var.reset(token)
        ms = round((time.perf_counter() - start) * 1000, 1)
        response.headers["x-request-id"] = rid
        response.headers["x-content-type-options"] = "nosniff"
        response.headers["referrer-policy"] = "strict-origin-when-cross-origin"
        response.headers["x-frame-options"] = "DENY"
        if request.url.path != "/api/health":
            log.info(
                "request",
                extra={
                    "path": request.url.path,
                    "method": request.method,
                    "status": response.status_code,
                    "duration_ms": ms,
                },
            )
        return response

    install_error_handlers(app)
    v1 = APIRouter(prefix="/api/v1")
    for r in (
        auth.router,
        businesses.router,
        geo.router,
        dashboard.router,
        intelligence.router,
        ai.router,
        ops.router,
        scout.router,
    ):
        v1.include_router(r)
    app.include_router(v1)

    @app.get("/api/health", tags=["system"])
    def health():
        db_ok = True
        try:
            with session_factory()() as db:
                db.execute(text("SELECT 1"))
        except Exception:
            db_ok = False
        return {"status": "ok" if db_ok else "degraded", "database": db_ok, "version": app.version}

    return app


app = create_app()
