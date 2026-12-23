"""Tools the agents may call. Every call's arguments are validated against a Pydantic schema before it
runs, and every call is logged as an agent step. Tools are deterministic services, not model output."""

from collections.abc import Callable
from dataclasses import dataclass

from pydantic import BaseModel, Field
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.ml import activity, registry
from app.models.geo import DataSource, Region
from app.rag import retrieve
from app.services import dbhealth, feasibility, geo, market


@dataclass(frozen=True)
class Tool:
    name: str
    description: str
    schema: type[BaseModel]
    fn: Callable[[Session, BaseModel], dict]


class RegionArgs(BaseModel):
    region_id: int = Field(gt=0)


class SearchArgs(BaseModel):
    query: str = Field(min_length=2, max_length=500)


class CategoryRegionArgs(BaseModel):
    region_id: int = Field(gt=0)
    category: str = Field(min_length=2, max_length=40)


class LocationArgs(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    category: str = Field(min_length=2, max_length=40)
    radii_m: list[int] = Field(default=[500, 1000, 2000], min_length=1, max_length=5)


class PointArgs(BaseModel):
    region_id: int = Field(gt=0)
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


def _search_sources(db: Session, a: SearchArgs) -> dict:
    words = [w for w in a.query.split() if len(w) > 3][:6]
    stmt = select(DataSource)
    if words:
        from sqlalchemy import or_

        stmt = stmt.where(
            or_(
                *[
                    DataSource.title.ilike(f"%{w}%")
                    | DataSource.organisation.ilike(f"%{w}%")
                    | DataSource.relevant_figures.ilike(f"%{w}%")
                    for w in words
                ]
            )
        )
    sources = db.scalars(stmt.limit(10)).all()
    passages = retrieve.search(db, a.query, k=4)
    return {
        "sources": [
            {
                "id": s.id,
                "organisation": s.organisation,
                "title": s.title,
                "type": s.source_type,
                "verification": s.verification_status,
            }
            for s in sources
        ],
        "document_passages": [
            {k: p[k] for k in ("document_title", "locator", "score")} | {"excerpt": p["content"][:300]}
            for p in passages
        ],
    }


def _rag_answer(db: Session, a: SearchArgs) -> dict:
    r = retrieve.answer(db, a.query)
    return {k: r[k] for k in ("answer", "citations", "grounded", "backend")}


def _count_by_category(db: Session, a: CategoryRegionArgs) -> dict:
    cats = geo.competitor_categories(a.category)
    rows = (
        db.execute(
            text("""
        SELECT category, count(*) AS n, count(*) FILTER (WHERE verification_status='verified') AS verified,
               count(*) FILTER (WHERE is_demo) AS demo
        FROM businesses WHERE status='active' AND region_id = ANY(ARRAY(SELECT unnest(region_scope(:r))))
          AND category = ANY(:c) GROUP BY category
    """),
            {"r": a.region_id, "c": cats},
        )
        .mappings()
        .all()
    )
    total = db.scalar(
        text(
            "SELECT count(*) FROM businesses WHERE status='active' "
            "AND region_id = ANY(ARRAY(SELECT unnest(region_scope(:r))))"
        ),
        {"r": a.region_id},
    )
    return {"region_total": total, "categories": [dict(r) for r in rows], "competitor_total": sum(r["n"] for r in rows)}


def _provenance(db: Session, a: RegionArgs) -> dict:
    row = (
        db.execute(
            text("""
        SELECT count(*) AS n,
               count(*) FILTER (WHERE verification_status='verified') AS verified,
               count(*) FILTER (WHERE verification_status IN ('unverified','needs_review')) AS unverified,
               count(*) FILTER (WHERE is_demo) AS demo,
               count(*) FILTER (WHERE source_id IS NULL) AS no_source,
               count(*) FILTER (WHERE phone IS NULL AND website IS NULL) AS no_contact
        FROM businesses WHERE status='active' AND region_id = ANY(ARRAY(SELECT unnest(region_scope(:r))))
    """),
            {"r": a.region_id},
        )
        .mappings()
        .one()
    )
    srcs = (
        db.execute(
            text("""
        SELECT s.organisation, s.source_type, s.license, s.access_date, count(b.id) AS records
        FROM businesses b JOIN data_sources s ON s.id=b.source_id
        WHERE b.status='active'
          AND b.region_id = ANY(ARRAY(SELECT unnest(region_scope(:r)))) GROUP BY 1,2,3,4 ORDER BY records DESC
    """),
            {"r": a.region_id},
        )
        .mappings()
        .all()
    )
    return {**dict(row), "sources": [dict(s) | {"access_date": str(s["access_date"])} for s in srcs]}


def _location(db: Session, a: LocationArgs) -> dict:
    return geo.location_analysis(db, lat=a.lat, lon=a.lon, category=a.category, radii_m=a.radii_m)


def _competitors(db: Session, a: CategoryRegionArgs) -> dict:
    comps = market.competitors_for(db, a.category, a.region_id, limit=200)
    return {"count": len(comps), "profiled": sum(c["has_profile"] for c in comps), "competitors": comps[:40]}


def _market(db: Session, a: RegionArgs) -> dict:
    return market.market_structure(db, a.region_id)


def _feasibility(db: Session, a: feasibility.FeasibilityInputs) -> dict:
    return feasibility.run(a)


def _ml_location(db: Session, a: PointArgs) -> dict:
    region = db.get(Region, a.region_id)
    try:
        pred = activity.predict_cells(db, region)
    except Exception as first:
        try:
            trained = activity.train(db, region, None)
        except Exception as exc:
            return {"available": False, "reason": str(exc)}
        pred = activity.predict_cells(db, region)
        pred["trained_now"] = {"version": trained["version"], "algorithm": trained["algorithm"], "reason": str(first)}
    nearest = min(pred["cells"], key=lambda c: (c["lat"] - a.lat) ** 2 + (c["lon"] - a.lon) ** 2)

    meta = registry.active(db, activity.MODEL_NAME, a.region_id)
    return {
        "available": True,
        "model": pred["model"],
        "cell": nearest,
        "threshold": pred["threshold"],
        "metrics": {k: meta.metrics.get(k) for k in ("test_mae", "test_rmse", "test_r2", "baseline_rmse")},
        # A model that does no better than predicting the average must not drive any conclusion.
        "beats_baseline": bool(meta.metrics.get("test_rmse", 1e9) < meta.metrics.get("baseline_rmse", 0)),
        "limitations": meta.limitations,
        "dataset_size": meta.dataset_size,
        "trained_now": pred.get("trained_now"),
    }


def _db_health(db: Session, _: BaseModel) -> dict:
    h = dbhealth.health(db)
    return {k: h[k] for k in ("database_size", "migration_revision", "checks", "recommendations")} | {
        "duplicate_pairs": len(h["quality"]["possible_duplicates"]),
        "completeness_pct": h["quality"]["completeness_pct"],
    }


class NoArgs(BaseModel):
    pass


TOOLS: dict[str, Tool] = {
    t.name: t
    for t in [
        Tool("search_sources", "Find recorded sources and uploaded-document passages", SearchArgs, _search_sources),
        Tool(
            "answer_from_documents", "Answer a question from uploaded documents with citations", SearchArgs, _rag_answer
        ),
        Tool(
            "count_businesses",
            "Count directory businesses in competing categories",
            CategoryRegionArgs,
            _count_by_category,
        ),
        Tool("check_provenance", "Summarise verification status and sources of regional data", RegionArgs, _provenance),
        Tool(
            "analyse_location", "PostGIS analysis of competitors and activity around a point", LocationArgs, _location
        ),
        Tool("list_competitors", "List competitors with any analyst profiles", CategoryRegionArgs, _competitors),
        Tool("market_structure", "Industry, category and town breakdown of the directory", RegionArgs, _market),
        Tool(
            "run_feasibility",
            "Deterministic financial feasibility with scenarios",
            feasibility.FeasibilityInputs,
            _feasibility,
        ),
        Tool("predict_activity", "ML estimate of expected retail activity at a location", PointArgs, _ml_location),
        Tool("database_health", "Database and data-quality health check", NoArgs, _db_health),
    ]
}


def total_regions(db: Session) -> int:
    return db.scalar(select(func.count()).select_from(Region)) or 0
