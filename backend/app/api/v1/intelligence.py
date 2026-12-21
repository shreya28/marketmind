"""Market research, sources, competitors, SWOT and feasibility endpoints."""

from datetime import date, datetime

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field, HttpUrl
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import require_analyst, require_viewer
from app.core.errors import AppError, NotFound
from app.models.geo import Business, CompetitorProfile, DataSource
from app.models.intelligence import (
    EVIDENCE_TYPES,
    RESEARCH_SECTIONS,
    FeasibilityAssessment,
    ResearchProject,
    ResearchSourceLink,
    SwotAnalysis,
)
from app.models.user import User
from app.schemas.common import ORM, SourceOut
from app.services import audit, feasibility, market

router = APIRouter(tags=["market & competitor intelligence"])


# ---------- sources ----------
class SourceIn(BaseModel):
    organisation: str = Field(min_length=2, max_length=200)
    title: str = Field(min_length=2, max_length=300)
    url: HttpUrl | None = None
    source_type: str = Field(
        pattern="^(official|primary|secondary|open_data|user_entered|calculated|ai_generated|demo)$"
    )
    license: str | None = Field(default=None, max_length=200)
    publication_date: date | None = None
    access_date: date | None = None
    geographic_coverage: str | None = Field(default=None, max_length=200)
    relevant_figures: str | None = Field(default=None, max_length=4000)
    verification_status: str = Field(default="unverified", pattern="^(verified|unverified|needs_review|rejected)$")
    notes: str | None = Field(default=None, max_length=4000)


@router.post("/sources", response_model=SourceOut, status_code=201)
def create_source(body: SourceIn, user: User = Depends(require_analyst), db: Session = Depends(get_db)):
    data = body.model_dump()
    data["url"] = str(data["url"]) if data["url"] else None
    if data["publication_date"] and data["access_date"] and data["publication_date"] > data["access_date"]:
        raise AppError("Publication date cannot be after the access date.")
    s = DataSource(**data)
    db.add(s)
    db.flush()
    audit.record(
        db,
        user_id=user.id,
        action="source.create",
        entity_type="source",
        entity_id=s.id,
        summary=f"Added source: {s.title}",
    )
    return s


@router.patch("/sources/{source_id}", response_model=SourceOut)
def update_source(source_id: int, body: SourceIn, user: User = Depends(require_analyst), db: Session = Depends(get_db)):
    s = db.get(DataSource, source_id)
    if not s:
        raise NotFound("Source not found.")
    data = body.model_dump()
    data["url"] = str(data["url"]) if data["url"] else None
    for k, v in data.items():
        setattr(s, k, v)
    audit.record(
        db,
        user_id=user.id,
        action="source.update",
        entity_type="source",
        entity_id=s.id,
        summary=f"Updated source: {s.title}",
    )
    db.flush()
    return s


# ---------- research projects ----------
class SectionIn(BaseModel):
    content: str = Field(default="", max_length=20000)
    evidence_type: str = Field(default="unverified")


class ProjectIn(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    objective: str = Field(min_length=10, max_length=4000)
    industry: str | None = None
    region_id: int | None = None
    dimensions: list[str] = Field(default_factory=list, max_length=12)
    status: str = Field(default="draft", pattern="^(draft|in_review|final)$")
    sections: dict[str, SectionIn] = Field(default_factory=dict)


class LinkOut(ORM):
    id: int
    source: SourceOut
    note: str | None


class ProjectOut(ORM):
    id: int
    title: str
    objective: str
    industry: str | None
    region_id: int | None
    dimensions: list
    status: str
    sections: dict
    source_links: list[LinkOut]
    created_at: datetime
    updated_at: datetime


def _check_sections(sections: dict[str, SectionIn]) -> dict:
    bad = [k for k in sections if k not in RESEARCH_SECTIONS]
    if bad:
        raise AppError(f"Unknown section(s): {', '.join(bad)}")
    for k, v in sections.items():
        if v.evidence_type not in EVIDENCE_TYPES:
            raise AppError(f"Section {k} has an unknown evidence type.")
    return {k: v.model_dump() for k, v in sections.items()}


@router.get("/research/sections")
def research_sections(_: User = Depends(require_viewer)):
    return {
        "sections": [{"key": k, "title": k.replace("_", " ").capitalize()} for k in RESEARCH_SECTIONS],
        "evidence_types": list(EVIDENCE_TYPES),
    }


@router.get("/research/projects", response_model=list[ProjectOut])
def list_projects(_: User = Depends(require_viewer), db: Session = Depends(get_db)):
    return db.scalars(select(ResearchProject).order_by(ResearchProject.updated_at.desc())).unique().all()


@router.get("/research/projects/{pid}", response_model=ProjectOut)
def get_project(pid: int, _: User = Depends(require_viewer), db: Session = Depends(get_db)):
    p = db.get(ResearchProject, pid)
    if not p:
        raise NotFound("Research project not found.")
    return p


@router.post("/research/projects", response_model=ProjectOut, status_code=201)
def create_project(body: ProjectIn, user: User = Depends(require_analyst), db: Session = Depends(get_db)):
    p = ResearchProject(
        **body.model_dump(exclude={"sections"}), sections=_check_sections(body.sections), created_by=user.id
    )
    db.add(p)
    db.flush()
    audit.record(
        db,
        user_id=user.id,
        action="research.create",
        entity_type="research",
        entity_id=p.id,
        summary=f"Started research: {p.title}",
    )
    db.refresh(p)
    return p


@router.put("/research/projects/{pid}", response_model=ProjectOut)
def update_project(pid: int, body: ProjectIn, user: User = Depends(require_analyst), db: Session = Depends(get_db)):
    p = db.get(ResearchProject, pid)
    if not p:
        raise NotFound("Research project not found.")
    for k, v in body.model_dump(exclude={"sections"}).items():
        setattr(p, k, v)
    p.sections = _check_sections(body.sections)
    audit.record(
        db,
        user_id=user.id,
        action="research.update",
        entity_type="research",
        entity_id=p.id,
        summary=f"Edited research: {p.title}",
    )
    db.flush()
    return p


class LinkIn(BaseModel):
    source_id: int
    note: str | None = Field(default=None, max_length=1000)


@router.post("/research/projects/{pid}/sources", response_model=ProjectOut)
def link_source(pid: int, body: LinkIn, user: User = Depends(require_analyst), db: Session = Depends(get_db)):
    p = db.get(ResearchProject, pid)
    if not p or not db.get(DataSource, body.source_id):
        raise NotFound("Project or source not found.")
    if not any(link.source_id == body.source_id for link in p.source_links):
        p.source_links.append(ResearchSourceLink(source_id=body.source_id, note=body.note))
    db.flush()
    db.refresh(p)
    return p


@router.delete("/research/projects/{pid}/sources/{source_id}", response_model=ProjectOut)
def unlink_source(pid: int, source_id: int, _: User = Depends(require_analyst), db: Session = Depends(get_db)):
    p = db.get(ResearchProject, pid)
    if not p:
        raise NotFound("Research project not found.")
    p.source_links = [link for link in p.source_links if link.source_id != source_id]
    db.flush()
    return p


@router.get("/research/market-structure")
def market_structure(
    region_id: int | None = None,
    industry: str | None = None,
    _: User = Depends(require_viewer),
    db: Session = Depends(get_db),
):
    return market.market_structure(db, region_id, industry)


# ---------- competitors ----------
@router.get("/competitors")
def competitors(
    category: str = "supermarket",
    region_id: int | None = None,
    _: User = Depends(require_viewer),
    db: Session = Depends(get_db),
):
    return {"category": category, "competitors": market.competitors_for(db, category, region_id, limit=300)}


@router.get("/competitors/compare")
def compare(
    ids: list[int] = Query(min_length=2, max_length=6), _: User = Depends(require_viewer), db: Session = Depends(get_db)
):
    return {"items": market.compare(db, ids)}


class ProfileIn(BaseModel):
    strengths: list[str] = Field(default_factory=list, max_length=12)
    weaknesses: list[str] = Field(default_factory=list, max_length=12)
    products_services: list[str] = Field(default_factory=list, max_length=20)
    price_level: int | None = Field(default=None, ge=1, le=4)
    price_verified: bool = False
    online_presence: dict = Field(default_factory=dict)
    positioning_value: float | None = Field(default=None, ge=0, le=10)
    positioning_range: float | None = Field(default=None, ge=0, le=10)
    notes: str | None = Field(default=None, max_length=4000)
    source_id: int | None = None


@router.put("/competitors/{business_id}/profile")
def upsert_profile(
    business_id: int, body: ProfileIn, user: User = Depends(require_analyst), db: Session = Depends(get_db)
):
    b = db.get(Business, business_id)
    if not b:
        raise NotFound("Business not found.")
    p = db.scalar(select(CompetitorProfile).where(CompetitorProfile.business_id == business_id))
    if not p:
        p = CompetitorProfile(business_id=business_id)
        db.add(p)
    for k, v in body.model_dump().items():
        setattr(p, k, [s.strip() for s in v if s.strip()] if isinstance(v, list) else v)
    p.updated_by = user.id
    audit.record(
        db,
        user_id=user.id,
        action="competitor.profile",
        entity_type="business",
        entity_id=business_id,
        summary=f"Updated competitor profile for {b.name}",
    )
    db.flush()
    return market.profile_dict(b, p)


# ---------- SWOT ----------
class SwotItem(BaseModel):
    text: str = Field(min_length=2, max_length=400)
    evidence_type: str = "unverified"
    basis: str | None = Field(default=None, max_length=400)


class SwotIn(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    subject: str = Field(min_length=3, max_length=300)
    region_id: int | None = None
    strengths: list[SwotItem] = Field(default_factory=list, max_length=20)
    weaknesses: list[SwotItem] = Field(default_factory=list, max_length=20)
    opportunities: list[SwotItem] = Field(default_factory=list, max_length=20)
    threats: list[SwotItem] = Field(default_factory=list, max_length=20)


class SwotOut(ORM):
    id: int
    title: str
    subject: str
    region_id: int | None
    strengths: list
    weaknesses: list
    opportunities: list
    threats: list
    generated_by: str
    agent_run_id: int | None
    created_at: datetime
    updated_at: datetime


@router.get("/swot", response_model=list[SwotOut])
def list_swot(_: User = Depends(require_viewer), db: Session = Depends(get_db)):
    return db.scalars(select(SwotAnalysis).order_by(SwotAnalysis.updated_at.desc())).all()


@router.get("/swot/{sid}", response_model=SwotOut)
def get_swot(sid: int, _: User = Depends(require_viewer), db: Session = Depends(get_db)):
    s = db.get(SwotAnalysis, sid)
    if not s:
        raise NotFound("SWOT analysis not found.")
    return s


def _swot_data(body: SwotIn) -> dict:
    for quad in ("strengths", "weaknesses", "opportunities", "threats"):
        for item in getattr(body, quad):
            if item.evidence_type not in EVIDENCE_TYPES:
                raise AppError(f"Unknown evidence type in {quad}.")
    return body.model_dump()


@router.post("/swot", response_model=SwotOut, status_code=201)
def create_swot(body: SwotIn, user: User = Depends(require_analyst), db: Session = Depends(get_db)):
    s = SwotAnalysis(**_swot_data(body), generated_by="analyst", created_by=user.id)
    db.add(s)
    db.flush()
    audit.record(db, user_id=user.id, action="swot.create", entity_type="swot", entity_id=s.id, summary=s.title)
    return s


@router.put("/swot/{sid}", response_model=SwotOut)
def update_swot(sid: int, body: SwotIn, user: User = Depends(require_analyst), db: Session = Depends(get_db)):
    s = db.get(SwotAnalysis, sid)
    if not s:
        raise NotFound("SWOT analysis not found.")
    for k, v in _swot_data(body).items():
        setattr(s, k, v)
    if s.generated_by == "agent":
        s.generated_by = "agent+analyst"
    audit.record(db, user_id=user.id, action="swot.update", entity_type="swot", entity_id=s.id, summary=s.title)
    db.flush()
    return s


# ---------- feasibility ----------
class FeasibilitySave(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    inputs: feasibility.FeasibilityInputs
    region_id: int | None = None
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)


class FeasibilityOut(ORM):
    id: int
    title: str
    business_type: str
    location_label: str
    region_id: int | None
    latitude: float | None
    longitude: float | None
    inputs: dict
    results: dict
    created_at: datetime


@router.post("/feasibility/calculate")
def calculate(body: feasibility.FeasibilityInputs, _: User = Depends(require_viewer)):
    return feasibility.run(body)


@router.post("/feasibility", response_model=FeasibilityOut, status_code=201)
def save_assessment(body: FeasibilitySave, user: User = Depends(require_analyst), db: Session = Depends(get_db)):
    a = FeasibilityAssessment(
        title=body.title,
        business_type=body.inputs.business_type,
        location_label=body.inputs.location_label,
        region_id=body.region_id,
        latitude=body.latitude,
        longitude=body.longitude,
        inputs=body.inputs.model_dump(),
        results=feasibility.run(body.inputs),
        created_by=user.id,
    )
    db.add(a)
    db.flush()
    audit.record(
        db, user_id=user.id, action="feasibility.create", entity_type="feasibility", entity_id=a.id, summary=a.title
    )
    return a


@router.get("/feasibility", response_model=list[FeasibilityOut])
def list_assessments(_: User = Depends(require_viewer), db: Session = Depends(get_db)):
    return db.scalars(select(FeasibilityAssessment).order_by(FeasibilityAssessment.created_at.desc())).all()


@router.get("/feasibility/{aid}", response_model=FeasibilityOut)
def get_assessment(aid: int, _: User = Depends(require_viewer), db: Session = Depends(get_db)):
    a = db.get(FeasibilityAssessment, aid)
    if not a:
        raise NotFound("Assessment not found.")
    return a


@router.delete("/feasibility/{aid}", status_code=204)
def delete_assessment(aid: int, user: User = Depends(require_analyst), db: Session = Depends(get_db)):
    a = db.get(FeasibilityAssessment, aid)
    if not a:
        raise NotFound("Assessment not found.")
    audit.record(
        db,
        user_id=user.id,
        action="feasibility.delete",
        entity_type="feasibility",
        entity_id=a.id,
        summary=f"Deleted {a.title}",
    )
    db.delete(a)
