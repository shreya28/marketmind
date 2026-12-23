from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import require_viewer
from app.core.errors import NotFound
from app.models.geo import Region
from app.models.user import User
from app.services import geo, market

router = APIRouter(prefix="/geo", tags=["geographic intelligence"])


@router.get("/points")
def points(
    region_id: int | None = None,
    industry: str | None = None,
    category: str | None = None,
    include_demo: bool = True,
    _: User = Depends(require_viewer),
    db: Session = Depends(get_db),
):
    pts = geo.map_points(db, region_id=region_id, industry=industry, category=category, include_demo=include_demo)
    # Plain values only: skipping FastAPI's per-value conversion saves seconds on a large district.
    return JSONResponse(
        {
            "count": len(pts),
            "points": pts,
            "attribution": "Business data © OpenStreetMap contributors (ODbL) and analyst entries",
        }
    )


@router.get("/points/compact")
def points_compact(
    region_id: int | None = None,
    industry: str | None = None,
    _: User = Depends(require_viewer),
    db: Session = Depends(get_db),
):
    out = geo.map_points_compact(db, region_id=region_id, industry=industry or None)
    return JSONResponse(out | {"count": len(out["rows"])})


@router.get("/density")
def density(
    region_id: int | None = None,
    cell_m: int = Query(500, ge=100, le=5000),
    category: str | None = None,
    industry: str | None = None,
    _: User = Depends(require_viewer),
    db: Session = Depends(get_db),
):
    return {
        "cell_m": cell_m,
        "cells": geo.grid_density(db, region_id=region_id, cell_m=cell_m, category=category, industry=industry),
    }


@router.get("/clusters")
def clusters(
    region_id: int | None = None,
    eps_m: float = Query(300, ge=50, le=3000),
    min_points: int = Query(5, ge=2, le=100),
    category: str | None = None,
    _: User = Depends(require_viewer),
    db: Session = Depends(get_db),
):
    return {"clusters": geo.clusters(db, region_id=region_id, eps_m=eps_m, min_points=min_points, category=category)}


@router.get("/gaps")
def gaps(
    region_id: int,
    category: str,
    cell_m: int = Query(1000, ge=250, le=5000),
    _: User = Depends(require_viewer),
    db: Session = Depends(get_db),
):
    return {
        "cells": geo.coverage_gaps(db, region_id=region_id, category=category, cell_m=cell_m, limit=2000),
        "note": "Cells with commercial activity but no similar outlet. Leads to investigate, not proof of demand.",
    }


@router.get("/nearby")
def nearby(
    lat: float = Query(ge=-90, le=90),
    lon: float = Query(ge=-180, le=180),
    radius_m: float = Query(1000, ge=50, le=20000),
    category: str | None = None,
    _: User = Depends(require_viewer),
    db: Session = Depends(get_db),
):
    return {
        "results": geo.nearby(
            db,
            lat=lat,
            lon=lon,
            radius_m=radius_m,
            categories=geo.competitor_categories(category) if category else None,
        )
    }


class LocationIn(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    category: str = Field(min_length=2, max_length=40)
    radii_m: list[int] = Field(default=[500, 1000, 2000], min_length=1, max_length=5)


@router.post("/location-analysis")
def location_analysis(body: LocationIn, _: User = Depends(require_viewer), db: Session = Depends(get_db)):
    radii = sorted({min(max(r, 100), 10000) for r in body.radii_m})
    return geo.location_analysis(db, lat=body.lat, lon=body.lon, category=body.category, radii_m=radii)


class CompareIn(BaseModel):
    category: str
    locations: list[dict] = Field(min_length=2, max_length=4)
    radius_m: int = Field(default=1500, ge=200, le=10000)


@router.post("/compare")
def compare_locations(body: CompareIn, _: User = Depends(require_viewer), db: Session = Depends(get_db)):
    out = []
    for loc in body.locations:
        a = geo.location_analysis(
            db, lat=float(loc["lat"]), lon=float(loc["lon"]), category=body.category, radii_m=[body.radius_m]
        )
        out.append(
            {
                "label": loc.get("label") or f"{loc['lat']:.4f}, {loc['lon']:.4f}",
                "lat": loc["lat"],
                "lon": loc["lon"],
                "indicators": a["indicators"],
                "industry_mix": a["industry_mix"],
            }
        )
    return {"radius_m": body.radius_m, "locations": out}


@router.get("/places/search")
def search_places(
    q: str = Query(min_length=2, max_length=80), _: User = Depends(require_viewer), db: Session = Depends(get_db)
):
    return {"results": market.search_places(db, q)}


@router.get("/regions/{region_id}/buildings-hint")
def buildings_hint(region_id: int, _: User = Depends(require_viewer), db: Session = Depends(get_db)):
    if not db.get(Region, region_id):
        raise NotFound("Region not found.")
    return {
        "source": "OpenFreeMap vector tiles (OpenStreetMap buildings)",
        "note": "3D buildings appear only where OpenStreetMap has building footprints; heights default to the "
        "tile's estimate when no height tag exists. Coverage in this region is partial.",
    }
