"""Pipeline runner: run bookkeeping, retries with backoff, error capture and audit."""

import logging
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import session_factory
from app.core.errors import NotFound
from app.models.ops import Pipeline, PipelineRun

log = logging.getLogger("app.pipelines")


@dataclass
class RunStats:
    processed: int = 0
    inserted: int = 0
    updated: int = 0
    rejected: int = 0
    errors: list[dict] = field(default_factory=list)
    log: list[str] = field(default_factory=list)

    def note(self, msg: str) -> None:
        self.log.append(f"{datetime.now(UTC).strftime('%H:%M:%S')} {msg}")

    def reject(self, ref: str, reason: str) -> None:
        self.rejected += 1
        if len(self.errors) < 200:
            self.errors.append({"record": ref, "reason": reason})


class RetryableError(Exception):
    """Transient failure (network, rate limit): the runner retries these."""


PipelineFn = Callable[[Session, RunStats, dict], None]
REGISTRY: dict[str, tuple[dict, PipelineFn]] = {}


def register(key: str, *, name: str, description: str, data_source: str, schedule: str | None = None):
    def deco(fn: PipelineFn) -> PipelineFn:
        REGISTRY[key] = (
            {"key": key, "name": name, "description": description, "data_source": data_source, "schedule": schedule},
            fn,
        )
        return fn

    return deco


def sync_definitions(db: Session) -> None:
    for key, (meta, _) in REGISTRY.items():
        p = db.scalar(select(Pipeline).where(Pipeline.key == key))
        if not p:
            db.add(Pipeline(**meta))
        else:
            for k, v in meta.items():
                setattr(p, k, v)
    db.flush()


def execute(key: str, *, triggered_by: str, params: dict | None = None, sleep=time.sleep) -> int:
    """Run a pipeline in its own transaction(s). Returns the final PipelineRun id."""
    if key not in REGISTRY:
        raise NotFound(f"Unknown pipeline '{key}'.")
    _, fn = REGISTRY[key]
    params = params or {}
    Session_ = session_factory()
    with Session_() as db:
        sync_definitions(db)
        pipeline = db.scalar(select(Pipeline).where(Pipeline.key == key))
        db.commit()
        max_attempts = pipeline.max_retries + 1
        pipeline_id = pipeline.id
    run_id = None
    for attempt in range(1, max_attempts + 1):
        with Session_() as db:
            run = PipelineRun(
                pipeline_id=pipeline_id, status="running", triggered_by=triggered_by, attempt=attempt, params=params
            )
            db.add(run)
            db.commit()
            run_id = run.id
        stats = RunStats()
        started = time.perf_counter()
        status, message = "succeeded", None
        with Session_() as db:
            try:
                fn(db, stats, params)
                db.commit()
                if stats.rejected and stats.rejected == stats.processed and stats.processed:
                    status = "failed"
                    message = "Every record was rejected."
                elif stats.rejected:
                    status = "partial"
            except RetryableError as exc:
                db.rollback()
                status, message = "failed", f"Transient error: {exc}"
            except Exception as exc:
                db.rollback()
                log.exception("pipeline %s failed", key)
                status, message = "failed", str(exc)[:1000]
                stats.note(f"fatal: {exc}")
                attempt = max_attempts  # non-retryable
        with Session_() as db:
            run = db.get(PipelineRun, run_id)
            run.status, run.error_message = status, message
            run.records_processed, run.records_inserted = stats.processed, stats.inserted
            run.records_updated, run.records_rejected = stats.updated, stats.rejected
            run.errors, run.log = stats.errors, stats.log
            run.finished_at = datetime.now(UTC)
            run.duration_ms = int((time.perf_counter() - started) * 1000)
            db.commit()
        if status != "failed" or attempt >= max_attempts or not (message or "").startswith("Transient"):
            break
        sleep(min(2**attempt, 30))
    return run_id


def latest_runs(db: Session, pipeline_id: int, limit: int = 20) -> list[PipelineRun]:
    return list(
        db.scalars(
            select(PipelineRun)
            .where(PipelineRun.pipeline_id == pipeline_id)
            .order_by(PipelineRun.started_at.desc())
            .limit(limit)
        )
    )
