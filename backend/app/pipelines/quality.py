"""Data-quality and CSV import pipelines."""

import csv
import io
from datetime import UTC, datetime, timedelta
from pathlib import Path

from pydantic import ValidationError
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.models.geo import Business, DataSource
from app.pipelines.base import RunStats, register
from app.schemas.business import BusinessCreate
from app.services.businesses import find_duplicates, point_wkt
from app.services.regions import district_at
from app.services.taxonomy import dedupe_key, industry_of

STALE_DAYS = 365


def quality_issues(db: Session) -> dict:
    """Computed data-quality picture of the directory (used by the pipeline and the dashboard)."""
    total = db.scalar(text("SELECT count(*) FROM businesses WHERE status='active'")) or 0
    missing = (
        db.execute(
            text("""
        SELECT count(*) FILTER (WHERE phone IS NULL) AS phone,
               count(*) FILTER (WHERE website IS NULL) AS website,
               count(*) FILTER (WHERE address IS NULL) AS address,
               count(*) FILTER (WHERE postal_code IS NULL) AS postal_code,
               count(*) FILTER (WHERE opening_hours IS NULL) AS opening_hours,
               count(*) FILTER (WHERE raw_tags ? '_name_missing') AS name
        FROM businesses WHERE status='active'
    """)
        )
        .mappings()
        .one()
    )
    outside = (
        db.scalar(
            text("""
        SELECT count(*) FROM businesses b JOIN regions r ON r.id = b.region_id
        WHERE b.status='active' AND NOT CASE
          WHEN r.boundary IS NOT NULL THEN ST_DWithin(r.boundary, b.geog::geometry, 0.005)  -- ~500 m margin
          ELSE b.latitude BETWEEN r.bbox_south AND r.bbox_north AND b.longitude BETWEEN r.bbox_west AND r.bbox_east
        END
    """)
        )
        or 0
    )
    dup_pairs = (
        db.execute(
            text("""
        SELECT a.id AS a_id, a.name AS a_name, b.id AS b_id, b.name AS b_name,
               round(ST_Distance(a.geog, b.geog)::numeric, 1)::float8 AS distance_m,
               round(similarity(lower(a.name), lower(b.name))::numeric, 2)::float8 AS similarity
        FROM businesses a JOIN businesses b
          ON a.id < b.id AND a.category = b.category AND ST_DWithin(a.geog, b.geog, 60)
        WHERE a.status='active' AND b.status='active'
          AND NOT (a.raw_tags ? '_name_missing') AND similarity(lower(a.name), lower(b.name)) >= 0.6
        ORDER BY similarity DESC LIMIT 100
    """)
        )
        .mappings()
        .all()
    )
    stale_cut = datetime.now(UTC) - timedelta(days=STALE_DAYS)
    stale = (
        db.scalar(
            select(func.count())
            .select_from(Business)
            .where(
                Business.status == "active",
                Business.verification_status == "verified",
                Business.last_verified_at < stale_cut,
            )
        )
        or 0
    )
    by_status = dict(
        db.execute(text("SELECT verification_status, count(*) FROM businesses WHERE status='active' GROUP BY 1")).all()
    )
    completeness = 0.0
    if total:
        filled = sum(total - missing[k] for k in ("phone", "website", "address", "postal_code", "opening_hours"))
        completeness = round(filled / (total * 5) * 100, 1)
    return {
        "total_active": total,
        "missing": dict(missing),
        "outside_region": outside,
        "possible_duplicates": [dict(d) for d in dup_pairs],
        "stale_verifications": stale,
        "verification": by_status,
        "completeness_pct": completeness,
    }


@register(
    "data_quality_scan",
    name="Data quality scan",
    description="Checks every active business for missing fields, coordinates outside its region, "
    "likely duplicates and stale verifications. Read-only: it reports, it never deletes.",
    data_source="MarketMind database",
    schedule="daily",
)
def quality_pipeline(db: Session, stats: RunStats, params: dict) -> None:
    q = quality_issues(db)
    stats.processed = q["total_active"]
    for d in q["possible_duplicates"]:
        stats.errors.append(
            {
                "record": f"business/{d['b_id']}",
                "reason": f"possible duplicate of business/{d['a_id']} ({d['similarity']} similar, "
                f"{d['distance_m']} m)",
            }
        )
    stats.note(
        f"completeness {q['completeness_pct']}%, {len(q['possible_duplicates'])} duplicate pairs, "
        f"{q['outside_region']} outside region, {q['stale_verifications']} stale verifications"
    )


CSV_FIELDS = [
    "name",
    "category",
    "latitude",
    "longitude",
    "address",
    "locality",
    "city",
    "state",
    "postal_code",
    "phone",
    "website",
    "opening_hours",
    "description",
]


@register(
    "csv_business_import",
    name="CSV business import",
    description="Imports businesses from an uploaded CSV with the same validation and duplicate checks as "
    "the directory form. Each row is attributed to the source you name.",
    data_source="User-uploaded CSV",
)
def csv_pipeline(db: Session, stats: RunStats, params: dict) -> None:
    path = Path(params["path"])
    src = DataSource(
        organisation=params.get("source_organisation") or "User upload",
        title=params.get("source_title") or path.name,
        source_type=params.get("source_type", "user_entered"),
        verification_status="unverified",
        access_date=datetime.now(UTC).date(),
    )
    db.add(src)
    db.flush()
    reader = csv.DictReader(io.StringIO(path.read_text(encoding="utf-8-sig")))
    missing_cols = {"name", "category", "latitude", "longitude"} - set(reader.fieldnames or [])
    if missing_cols:
        raise ValueError(f"CSV is missing required columns: {', '.join(sorted(missing_cols))}")
    for i, row in enumerate(reader, start=2):
        stats.processed += 1
        clean = {k: (row.get(k) or "").strip() or None for k in CSV_FIELDS}
        try:
            data = BusinessCreate(**clean, source_id=src.id)
        except ValidationError as exc:
            stats.reject(f"row {i}", "; ".join(f"{e['loc'][0]}: {e['msg']}" for e in exc.errors()))
            continue
        if find_duplicates(db, name=data.name, category=data.category, lat=data.latitude, lon=data.longitude):
            stats.reject(f"row {i}", "duplicate of an existing business nearby")
            continue
        payload = data.model_dump(exclude={"allow_duplicate"})
        payload["website"] = str(payload["website"]) if payload.get("website") else None
        district = district_at(db, data.latitude, data.longitude)  # None outside Tamil Nadu: kept, but in no area
        payload["region_id"] = district.id if district else None
        db.add(
            Business(
                **payload,
                industry=industry_of(data.category),
                geog=point_wkt(data.latitude, data.longitude),
                dedupe_key=dedupe_key(data.name, data.category),
                is_demo=bool(params.get("is_demo")),
            )
        )
        db.flush()
        stats.inserted += 1
    stats.note(f"Imported {stats.inserted} of {stats.processed} rows")
