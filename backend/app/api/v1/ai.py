"""Machine learning, documents/RAG and agent endpoints."""

import threading
from datetime import datetime

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.agents.graph import AGENTS, run_agents
from app.agents.tools import TOOLS
from app.core.config import get_settings
from app.core.db import get_db
from app.core.deps import require_analyst, require_viewer
from app.core.errors import AppError, NotFound
from app.ml import activity, forecast, registry
from app.models.ai import AgentRun, Document
from app.models.geo import Region
from app.models.intelligence import MLModel
from app.models.user import User
from app.rag import ingest, llm, retrieve
from app.schemas.common import ORM
from app.services import audit

router = APIRouter(tags=["ai, ml & rag"])


# ---------- ML ----------
class ModelOut(ORM):
    id: int
    name: str
    version: int
    task: str
    algorithm: str
    dataset_name: str
    dataset_size: int
    training_period: str | None
    features: list
    metrics: dict
    candidates: list
    limitations: list
    data_provenance: str
    is_active: bool
    created_at: datetime


@router.get("/ml/models", response_model=list[ModelOut])
def models(region_id: int | None = None, _: User = Depends(require_viewer), db: Session = Depends(get_db)):
    return db.scalars(select(MLModel).where(registry.for_region(region_id)).order_by(MLModel.created_at.desc())).all()


@router.post("/ml/activity/train")
def train_activity(region_id: int, user: User = Depends(require_analyst), db: Session = Depends(get_db)):
    region = db.get(Region, region_id)
    if not region:
        raise NotFound("Region not found.")
    out = activity.train(db, region, user.id)
    audit.record(
        db,
        user_id=user.id,
        action="ml.train",
        entity_type="ml_model",
        entity_id=out["model_id"],
        summary=f"Trained {activity.MODEL_NAME} v{out['version']} ({out['algorithm']})",
    )
    return out


@router.get("/ml/activity/predictions")
def activity_predictions(region_id: int, _: User = Depends(require_viewer), db: Session = Depends(get_db)):
    region = db.get(Region, region_id)
    if not region:
        raise NotFound("Region not found.")
    return activity.predict_cells(db, region)


@router.get("/ml/activity/dataset")
def activity_dataset(region_id: int, _: User = Depends(require_viewer), db: Session = Depends(get_db)):
    region = db.get(Region, region_id)
    if not region:
        raise NotFound("Region not found.")
    df = activity.build_dataset(db, region)
    return {
        "rows": len(df),
        "required": activity.MIN_CELLS,
        "features": activity.FEATURES,
        "target": "retail + food businesses per cell",
        "cell_m": activity.CELL_M,
        "summary": df.describe().round(2).to_dict() if len(df) else {},
    }


@router.post("/ml/forecast")
async def run_forecast(
    file: UploadFile = File(...),
    horizon: int = Form(6),
    date_column: str | None = Form(None),
    value_column: str | None = Form(None),
    _: User = Depends(require_viewer),
):
    if not (file.filename or "").lower().endswith(".csv"):
        raise AppError("Upload a CSV file with a date column and a value column.", code="unsupported_type")
    data = await file.read()
    if len(data) > 5 * 1024 * 1024:
        raise AppError("CSV is larger than 5 MB.", code="too_large", status_code=413)
    series = forecast.parse_series(data, date_column, value_column)
    return forecast.forecast(series, horizon=max(1, min(horizon, 24))) | {
        "data_provenance": "user_upload",
        "dataset": file.filename,
    }


# ---------- documents / RAG ----------
class DocumentOut(ORM):
    id: int
    title: str
    filename: str
    content_type: str
    size_bytes: int
    status: str
    page_count: int | None
    chunk_count: int
    embedding_model: str | None
    error: str | None
    created_at: datetime


@router.get("/documents", response_model=list[DocumentOut])
def documents(_: User = Depends(require_viewer), db: Session = Depends(get_db)):
    return db.scalars(select(Document).order_by(Document.created_at.desc())).all()


@router.post("/documents", response_model=DocumentOut, status_code=201)
async def upload_document(
    file: UploadFile = File(...),
    title: str | None = Form(None),
    user: User = Depends(require_analyst),
    db: Session = Depends(get_db),
):
    data = await file.read()
    if len(data) > get_settings().max_upload_mb * 1024 * 1024:
        raise AppError(f"File is larger than {get_settings().max_upload_mb} MB.", code="too_large", status_code=413)
    if not data:
        raise AppError("The file is empty.", code="invalid_file")
    doc = ingest.ingest(db, filename=file.filename or "upload", data=data, title=title, user_id=user.id)
    audit.record(
        db,
        user_id=user.id,
        action="document.upload",
        entity_type="document",
        entity_id=doc.id,
        summary=f"Uploaded {doc.title} ({doc.chunk_count} passages)",
    )
    return doc


@router.delete("/documents/{doc_id}", status_code=204)
def delete_document(doc_id: int, user: User = Depends(require_analyst), db: Session = Depends(get_db)):
    d = db.get(Document, doc_id)
    if not d:
        raise NotFound("Document not found.")
    audit.record(
        db,
        user_id=user.id,
        action="document.delete",
        entity_type="document",
        entity_id=d.id,
        summary=f"Deleted {d.title}",
    )
    db.delete(d)


class AskIn(BaseModel):
    question: str = Field(min_length=3, max_length=1000)
    document_ids: list[int] | None = Field(default=None, max_length=20)


@router.post("/documents/ask")
def ask(body: AskIn, _: User = Depends(require_viewer), db: Session = Depends(get_db)):
    r = retrieve.answer(db, body.question, document_ids=body.document_ids)
    r["passages"] = [
        {k: p[k] for k in ("chunk_id", "document_id", "document_title", "locator", "score", "vector_sim", "text_rank")}
        | {"excerpt": p["content"][:500]}
        for p in r["passages"]
    ]
    return r


# ---------- agents ----------
class RunIn(BaseModel):
    request: str = Field(min_length=5, max_length=2000)
    region_id: int | None = Field(default=None, ge=1)


def _run_dict(r: AgentRun, with_steps: bool = True) -> dict:
    d = {
        "id": r.id,
        "request": r.request,
        "intent": r.intent,
        "status": r.status,
        "plan": r.plan,
        "result": r.result,
        "final_answer": r.final_answer,
        "llm_backend": r.llm_backend,
        "error": r.error,
        "started_at": r.started_at,
        "finished_at": r.finished_at,
    }
    if with_steps:
        d["steps"] = [
            {
                "seq": s.seq,
                "agent": s.agent,
                "agent_label": AGENTS.get(s.agent, s.agent),
                "action": s.action,
                "status": s.status,
                "tool": s.tool,
                "input": s.input,
                "output": s.output,
                "error": s.error,
                "duration_ms": s.duration_ms,
                "created_at": s.created_at,
            }
            for s in r.steps
        ]
    return d


@router.post("/agents/runs", status_code=202)
def start_run(body: RunIn, user: User = Depends(require_analyst), db: Session = Depends(get_db)):
    running = db.scalar(select(func.count()).select_from(AgentRun).where(AgentRun.status.in_(["queued", "running"])))
    if (running or 0) >= 3:
        raise AppError("Three analyses are already running. Try again when one finishes.", code="busy")
    if body.region_id and not db.get(Region, body.region_id):
        raise NotFound("Region not found.")
    run = AgentRun(request=body.request.strip(), status="queued", created_by=user.id)
    db.add(run)
    db.commit()
    threading.Thread(target=run_agents, args=(run.id, run.request, user.id, body.region_id), daemon=True).start()
    return {"id": run.id, "status": run.status}


@router.get("/agents/runs")
def list_runs(limit: int = Query(20, ge=1, le=100), _: User = Depends(require_viewer), db: Session = Depends(get_db)):
    return [
        _run_dict(r, with_steps=False)
        for r in db.scalars(select(AgentRun).order_by(AgentRun.started_at.desc()).limit(limit))
    ]


@router.get("/agents/runs/{run_id}")
def get_run(run_id: int, _: User = Depends(require_viewer), db: Session = Depends(get_db)):
    r = db.get(AgentRun, run_id)
    if not r:
        raise NotFound("Agent run not found.")
    return _run_dict(r)


@router.get("/agents/catalog")
def catalog(_: User = Depends(require_viewer)):
    return {
        "agents": [{"key": k, "label": v} for k, v in AGENTS.items()],
        "tools": [
            {"name": t.name, "description": t.description, "schema": t.schema.model_json_schema()}
            for t in TOOLS.values()
        ],
    }


@router.get("/ai/status")
def ai_status(_: User = Depends(require_viewer)):
    s = get_settings()
    return {
        "chat_backend": llm.chat_backend(),
        "embedding_backend": llm.embedding_model_name(),
        "ollama_url": s.ollama_base_url,
        "ollama_models": llm.ollama_models(),
        "external_provider_configured": llm.external_configured(),
        "fallback": "Deterministic templates and extractive answers are used when no model is reachable.",
    }
