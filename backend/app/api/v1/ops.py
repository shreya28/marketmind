"""Reports, pipelines, database health and approvals."""

import re
import threading
import uuid
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_db
from app.core.deps import require_admin, require_analyst, require_viewer
from app.core.errors import AppError, NotFound
from app.models.ai import ApprovalRequest
from app.models.ops import REPORT_TYPES, Pipeline, PipelineRun, Report
from app.models.user import User
from app.pipelines import base as pipes
from app.reports import builder, render
from app.schemas.common import ORM
from app.services import audit, dbhealth

router = APIRouter(tags=["reports, pipelines & database"])


# ---------- reports ----------
class ReportIn(BaseModel):
    report_type: str
    title: str | None = Field(default=None, max_length=200)
    params: dict = Field(default_factory=dict)


class ReportOut(ORM):
    id: int
    title: str
    report_type: str
    params: dict
    content: dict
    version: int
    status: str
    created_at: datetime
    updated_at: datetime


class ReportEdit(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=200)
    summary: list[str] | None = Field(default=None, max_length=10)
    sections: list[dict] | None = None


@router.get("/reports/types")
def report_types(_: User = Depends(require_viewer)):
    needs = {
        "market_research": ["project_id"],
        "swot": ["swot_id"],
        "feasibility": ["assessment_id"],
        "financial_projection": ["assessment_id"],
        "pestle": ["factors"],
        "competitor_analysis": ["region_id", "category"],
        "geographic_intelligence": ["region_id"],
        "industry_analysis": ["region_id", "industry"],
        "opportunity_assessment": ["region_id", "category"],
        "executive_management": ["region_id"],
    }
    return [{"key": k, "label": builder.TITLES[k], "params": needs[k]} for k in REPORT_TYPES]


@router.get("/reports", response_model=list[ReportOut])
def list_reports(report_type: str | None = None, _: User = Depends(require_viewer), db: Session = Depends(get_db)):
    stmt = select(Report).order_by(Report.updated_at.desc())
    if report_type:
        stmt = stmt.where(Report.report_type == report_type)
    return db.scalars(stmt.limit(200)).all()


@router.post("/reports", response_model=ReportOut, status_code=201)
def create_report(body: ReportIn, user: User = Depends(require_analyst), db: Session = Depends(get_db)):
    title, content = builder.build(db, body.report_type, body.params)
    r = Report(
        title=body.title or title, report_type=body.report_type, params=body.params, content=content, created_by=user.id
    )
    db.add(r)
    db.flush()
    audit.record(db, user_id=user.id, action="report.create", entity_type="report", entity_id=r.id, summary=r.title)
    return r


@router.get("/reports/{rid}", response_model=ReportOut)
def get_report(rid: int, _: User = Depends(require_viewer), db: Session = Depends(get_db)):
    r = db.get(Report, rid)
    if not r:
        raise NotFound("Report not found.")
    return r


@router.patch("/reports/{rid}", response_model=ReportOut)
def edit_report(rid: int, body: ReportEdit, user: User = Depends(require_analyst), db: Session = Depends(get_db)):
    """Analysts can edit narrative text. Tables and charts stay as calculated, so figures cannot drift."""
    r = db.get(Report, rid)
    if not r:
        raise NotFound("Report not found.")
    content = dict(r.content)
    if body.title:
        r.title = body.title
    if body.summary is not None:
        content["summary"] = [s[:2000] for s in body.summary]
    if body.sections is not None:
        by_key = {s.get("key"): s for s in body.sections}
        new_secs = []
        for sec in content["sections"]:
            edit = by_key.get(sec["key"])
            if edit and isinstance(edit.get("paragraphs"), list):
                sec = sec | {"paragraphs": [str(p)[:4000] for p in edit["paragraphs"]][:20], "edited": True}
            new_secs.append(sec)
        content["sections"] = new_secs
    r.content = content
    r.version += 1
    audit.record(
        db,
        user_id=user.id,
        action="report.edit",
        entity_type="report",
        entity_id=r.id,
        summary=f"Edited {r.title} (v{r.version})",
    )
    db.flush()
    return r


@router.post("/reports/{rid}/regenerate", response_model=ReportOut)
def regenerate(rid: int, user: User = Depends(require_analyst), db: Session = Depends(get_db)):
    r = db.get(Report, rid)
    if not r:
        raise NotFound("Report not found.")
    _, content = builder.build(db, r.report_type, r.params)
    r.content, r.version = content, r.version + 1
    audit.record(
        db,
        user_id=user.id,
        action="report.regenerate",
        entity_type="report",
        entity_id=r.id,
        summary=f"Regenerated {r.title} (v{r.version})",
    )
    db.flush()
    return r


@router.delete("/reports/{rid}", status_code=204)
def delete_report(rid: int, user: User = Depends(require_analyst), db: Session = Depends(get_db)):
    r = db.get(Report, rid)
    if not r:
        raise NotFound("Report not found.")
    audit.record(
        db, user_id=user.id, action="report.delete", entity_type="report", entity_id=r.id, summary=f"Deleted {r.title}"
    )
    db.delete(r)


def _filename(title: str, ext: str) -> str:
    return re.sub(r"[^A-Za-z0-9]+", "-", title).strip("-")[:80] + f".{ext}"


@router.get("/reports/{rid}/export/{fmt}")
def export_report(rid: int, fmt: str, user: User = Depends(require_viewer), db: Session = Depends(get_db)):
    r = db.get(Report, rid)
    if not r:
        raise NotFound("Report not found.")
    if fmt == "pdf":
        data, mime = render.to_pdf(r.title, r.content, version=r.version), "application/pdf"
    elif fmt == "xlsx":
        data = render.to_xlsx(r.title, r.content)
        mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    elif fmt == "csv":
        data, mime = render.to_csv(r.content), "text/csv; charset=utf-8"
    else:
        raise AppError("Format must be pdf, xlsx or csv.")
    audit.record(
        db,
        user_id=user.id,
        action="report.export",
        entity_type="report",
        entity_id=r.id,
        summary=f"Exported {r.title} as {fmt.upper()}",
    )
    return Response(
        data, media_type=mime, headers={"Content-Disposition": f'attachment; filename="{_filename(r.title, fmt)}"'}
    )


# ---------- pipelines ----------
@router.get("/pipelines")
def list_pipelines(_: User = Depends(require_viewer), db: Session = Depends(get_db)):
    pipes.sync_definitions(db)
    out = []
    for p in db.scalars(select(Pipeline).order_by(Pipeline.name)):
        last = db.scalar(
            select(PipelineRun).where(PipelineRun.pipeline_id == p.id).order_by(PipelineRun.started_at.desc()).limit(1)
        )
        stats = (
            db.execute(
                text("""SELECT count(*) AS runs, count(*) FILTER (WHERE status='failed') AS failed
                                   FROM pipeline_runs WHERE pipeline_id=:p"""),
                {"p": p.id},
            )
            .mappings()
            .one()
        )
        out.append(
            {
                "id": p.id,
                "key": p.key,
                "name": p.name,
                "description": p.description,
                "data_source": p.data_source,
                "schedule": p.schedule,
                "max_retries": p.max_retries,
                "total_runs": stats["runs"],
                "failed_runs": stats["failed"],
                "last_run": _run_out(last),
            }
        )
    return out


def _run_out(r: PipelineRun | None) -> dict | None:
    if r is None:
        return None
    return {
        "id": r.id,
        "status": r.status,
        "triggered_by": r.triggered_by,
        "attempt": r.attempt,
        "records_processed": r.records_processed,
        "records_inserted": r.records_inserted,
        "records_updated": r.records_updated,
        "records_rejected": r.records_rejected,
        "errors": r.errors,
        "log": r.log,
        "error_message": r.error_message,
        "started_at": r.started_at,
        "finished_at": r.finished_at,
        "duration_ms": r.duration_ms,
        "params": r.params,
    }


@router.get("/pipelines/{key}/runs")
def pipeline_runs(
    key: str, limit: int = Query(25, ge=1, le=100), _: User = Depends(require_viewer), db: Session = Depends(get_db)
):
    p = db.scalar(select(Pipeline).where(Pipeline.key == key))
    if not p:
        raise NotFound("Pipeline not found.")
    return [_run_out(r) for r in pipes.latest_runs(db, p.id, limit)]


class TriggerIn(BaseModel):
    params: dict = Field(default_factory=dict)


@router.post("/pipelines/{key}/run", status_code=202)
def trigger(key: str, body: TriggerIn, user: User = Depends(require_analyst), db: Session = Depends(get_db)):
    if key not in pipes.REGISTRY:
        raise NotFound("Pipeline not found.")
    if key == "csv_business_import":
        raise AppError("Use the CSV upload form to run this pipeline.")
    running = db.scalar(
        select(func.count())
        .select_from(PipelineRun)
        .join(Pipeline)
        .where(Pipeline.key == key, PipelineRun.status == "running")
    )
    if running:
        raise AppError("This pipeline is already running.", code="busy")
    params = {k: v for k, v in body.params.items() if k in ("region", "live")}
    audit.record(
        db,
        user_id=user.id,
        action="pipeline.run",
        entity_type="pipeline",
        entity_id=key,
        summary=f"Started {key}",
        details=params,
    )
    db.commit()
    threading.Thread(
        target=pipes.execute, args=(key,), kwargs={"triggered_by": user.email, "params": params}, daemon=True
    ).start()
    return {"status": "started"}


@router.post("/pipelines/csv_business_import/upload", status_code=202)
async def csv_import(
    file: UploadFile = File(...),
    source_organisation: str = Form(...),
    source_title: str = Form(...),
    source_type: str = Form("user_entered"),
    is_demo: bool = Form(False),
    user: User = Depends(require_analyst),
    db: Session = Depends(get_db),
):
    if not (file.filename or "").lower().endswith(".csv"):
        raise AppError("Upload a .csv file.", code="unsupported_type")
    if source_type not in ("official", "primary", "secondary", "user_entered", "demo"):
        raise AppError("Choose a valid source type.")
    data = await file.read()
    if len(data) > 5 * 1024 * 1024:
        raise AppError("CSV is larger than 5 MB.", code="too_large", status_code=413)
    folder = Path(get_settings().storage_dir) / "imports"
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{uuid.uuid4().hex}.csv"
    path.write_bytes(data)
    params = {
        "path": str(path),
        "source_organisation": source_organisation[:200],
        "source_title": source_title[:300],
        "source_type": "demo" if is_demo else source_type,
        "is_demo": is_demo,
        "filename": file.filename,
    }
    audit.record(
        db,
        user_id=user.id,
        action="pipeline.run",
        entity_type="pipeline",
        entity_id="csv_business_import",
        summary=f"Imported {file.filename}",
    )
    db.commit()
    run_id = pipes.execute("csv_business_import", triggered_by=user.email, params=params)
    return {"run_id": run_id}


# ---------- database health & approvals ----------
@router.get("/database/health")
def db_health(_: User = Depends(require_analyst), db: Session = Depends(get_db)):
    return dbhealth.health(db)


class ActionIn(BaseModel):
    action: str


@router.post("/database/actions")
def db_action(body: ActionIn, user: User = Depends(require_admin), db: Session = Depends(get_db)):
    if body.action in dbhealth.SAFE_ACTIONS:
        return dbhealth.run_safe(db, body.action, user.id)
    req = dbhealth.request_approval(db, body.action, requested_by=user.email)
    return {"status": "approval_requested", "approval_id": req.id}


class ApprovalOut(ORM):
    id: int
    kind: str
    title: str
    description: str
    payload: dict
    risk: str
    status: str
    requested_by: str
    decided_by: int | None
    decided_at: datetime | None
    outcome: str | None
    created_at: datetime


@router.get("/approvals", response_model=list[ApprovalOut])
def approvals(status: str | None = None, _: User = Depends(require_analyst), db: Session = Depends(get_db)):
    stmt = select(ApprovalRequest).order_by(ApprovalRequest.created_at.desc()).limit(100)
    if status:
        stmt = stmt.where(ApprovalRequest.status == status)
    return db.scalars(stmt).all()


class DecisionIn(BaseModel):
    approve: bool


@router.post("/approvals/{aid}/decision", response_model=ApprovalOut)
def decide(aid: int, body: DecisionIn, user: User = Depends(require_admin), db: Session = Depends(get_db)):
    return dbhealth.decide(db, aid, body.approve, user.id)
