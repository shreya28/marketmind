from typing import Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import require_admin, require_analyst, require_viewer
from app.models.geo import DataSource
from app.models.user import User
from app.schemas.business import (
    BusinessCreate,
    BusinessOut,
    BusinessUpdate,
    DuplicateCandidate,
    VerificationUpdate,
)
from app.schemas.common import Page, RegionOut, SourceOut
from app.services import businesses as svc
from app.services import regions as region_svc
from app.services.taxonomy import CATEGORIES, INDUSTRIES

router = APIRouter(tags=["business directory"])


@router.get("/taxonomy")
def taxonomy(_: User = Depends(require_viewer)):
    return {
        "industries": INDUSTRIES,
        "categories": [{"key": k, "industry": v[0], "label": v[1]} for k, v in CATEGORIES.items()],
    }


@router.get("/regions", response_model=list[RegionOut])
def regions(_: User = Depends(require_viewer), db: Session = Depends(get_db)):
    return region_svc.with_counts(db)


@router.get("/regions/boundaries")
def region_boundaries(_: User = Depends(require_viewer), db: Session = Depends(get_db)):
    # Outlines change only with a new release, so the browser may keep them for a day.
    return JSONResponse(region_svc.boundaries(db), headers={"Cache-Control": "private, max-age=86400"})


@router.get("/sources", response_model=list[SourceOut])
def sources(_: User = Depends(require_viewer), db: Session = Depends(get_db)):
    return db.scalars(select(DataSource).order_by(DataSource.organisation)).all()


@router.get("/businesses", response_model=Page[BusinessOut])
def list_businesses(
    q: str | None = Query(default=None, max_length=100),
    industry: str | None = None,
    category: str | None = None,
    region_id: int | None = None,
    city: str | None = None,
    verification: Literal["verified", "unverified", "needs_review", "rejected"] | None = None,
    status: Literal["active", "archived"] = "active",
    include_demo: bool = True,
    sort: Literal["name", "updated_at", "created_at", "category", "industry"] = "name",
    order: Literal["asc", "desc"] = "asc",
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    _: User = Depends(require_viewer),
    db: Session = Depends(get_db),
):
    items, total = svc.list_businesses(
        db,
        page=page,
        page_size=page_size,
        sort=sort,
        order=order,
        q=q,
        industry=industry,
        category=category,
        region_id=region_id,
        city=city,
        verification=verification,
        status=status,
        include_demo=include_demo,
    )
    return Page(items=items, total=total, page=page, page_size=page_size)


@router.get("/businesses/duplicates/check", response_model=list[DuplicateCandidate])
def check_duplicates(
    name: str,
    category: str,
    latitude: float,
    longitude: float,
    exclude_id: int | None = None,
    _: User = Depends(require_viewer),
    db: Session = Depends(get_db),
):
    return svc.find_duplicates(db, name=name, category=category, lat=latitude, lon=longitude, exclude_id=exclude_id)


@router.get("/businesses/{business_id}", response_model=BusinessOut)
def get_business(business_id: int, _: User = Depends(require_viewer), db: Session = Depends(get_db)):
    return svc.to_out(svc.get(db, business_id))


@router.post("/businesses", response_model=BusinessOut, status_code=201)
def create_business(body: BusinessCreate, user: User = Depends(require_analyst), db: Session = Depends(get_db)):
    return svc.to_out(svc.create(db, body, user.id))


@router.patch("/businesses/{business_id}", response_model=BusinessOut)
def update_business(
    business_id: int, body: BusinessUpdate, user: User = Depends(require_analyst), db: Session = Depends(get_db)
):
    return svc.to_out(svc.update(db, business_id, body, user.id))


@router.post("/businesses/{business_id}/archive", response_model=BusinessOut)
def archive_business(business_id: int, user: User = Depends(require_analyst), db: Session = Depends(get_db)):
    return svc.to_out(svc.set_status(db, business_id, "archived", user.id))


@router.post("/businesses/{business_id}/restore", response_model=BusinessOut)
def restore_business(business_id: int, user: User = Depends(require_analyst), db: Session = Depends(get_db)):
    return svc.to_out(svc.set_status(db, business_id, "active", user.id))


@router.delete("/businesses/{business_id}", status_code=204)
def delete_business(business_id: int, user: User = Depends(require_admin), db: Session = Depends(get_db)):
    svc.delete(db, business_id, user.id)


@router.post("/businesses/{business_id}/verification", response_model=BusinessOut)
def verify_business(
    business_id: int, body: VerificationUpdate, user: User = Depends(require_analyst), db: Session = Depends(get_db)
):
    return svc.to_out(svc.verify(db, business_id, body.verification_status, body.note, user.id))
