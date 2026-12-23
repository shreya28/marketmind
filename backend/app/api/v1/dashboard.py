from datetime import date

from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import require_viewer
from app.models.user import User
from app.services import geo
from app.services.taxonomy import category_label

router = APIRouter(prefix="/dashboard", tags=["executive dashboard"])

FILTER_SQL = """
    status='active'
    AND (CAST(:region AS int) IS NULL OR region_id = ANY(ARRAY(SELECT unnest(region_scope(:region)))))
    AND (CAST(:industry AS text) IS NULL OR industry = :industry)
    AND (CAST(:category AS text) IS NULL OR category = :category)
    AND (CAST(:verification AS text) IS NULL OR verification_status = :verification)
    AND (CAST(:dfrom AS date) IS NULL OR created_at::date >= :dfrom)
    AND (CAST(:dto AS date) IS NULL OR created_at::date <= :dto)
"""


@router.get("/overview")
def overview(
    region_id: int | None = None,
    industry: str | None = None,
    category: str | None = None,
    verification: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    opportunity_category: str = "supermarket",
    _: User = Depends(require_viewer),
    db: Session = Depends(get_db),
):
    p = {
        "region": region_id,
        "industry": industry,
        "category": category,
        "verification": verification,
        "dfrom": date_from,
        "dto": date_to,
    }
    q = lambda sql, **extra: db.execute(text(sql), p | extra).mappings().all()  # noqa: E731
    total = db.execute(text(f"SELECT count(*) FROM businesses WHERE {FILTER_SQL}"), p).scalar_one()
    by_industry = q(
        f"SELECT industry AS name, count(*) AS value FROM businesses WHERE {FILTER_SQL} GROUP BY 1 ORDER BY 2 DESC"
    )
    by_category = q(
        f"SELECT category, count(*) AS value FROM businesses WHERE {FILTER_SQL} GROUP BY 1 ORDER BY 2 DESC LIMIT 12"
    )
    by_verification = q(
        f"SELECT verification_status AS name, count(*) AS value FROM businesses WHERE {FILTER_SQL} "
        "GROUP BY 1 ORDER BY 2 DESC"
    )
    by_town = q(f"""
        SELECT pl.name, count(b.id) AS value FROM places pl
        JOIN LATERAL (SELECT id FROM businesses WHERE {FILTER_SQL}
             AND ST_DWithin(geog, ST_SetSRID(ST_MakePoint(pl.longitude, pl.latitude),4326)::geography, 2500)) b ON true
        WHERE pl.place_type IN ('town','city')
          AND (CAST(:region AS int) IS NULL OR pl.region_id = ANY(ARRAY(SELECT unnest(region_scope(:region)))))
        GROUP BY pl.id, pl.name ORDER BY value DESC LIMIT 10""")
    comp_cats = geo.competitor_categories(opportunity_category)
    competitor_by_town = q(
        """
        SELECT pl.name, count(b.id) AS value FROM places pl
        JOIN LATERAL (SELECT id FROM businesses WHERE status='active' AND category = ANY(:cats)
             AND (CAST(:region AS int) IS NULL OR region_id = ANY(ARRAY(SELECT unnest(region_scope(:region)))))
             AND ST_DWithin(geog, ST_SetSRID(ST_MakePoint(pl.longitude, pl.latitude),4326)::geography, 2500)) b ON true
        WHERE pl.place_type IN ('town','city')
          AND (CAST(:region AS int) IS NULL OR pl.region_id = ANY(ARRAY(SELECT unnest(region_scope(:region)))))
        GROUP BY pl.id, pl.name ORDER BY value DESC LIMIT 10""",
        cats=comp_cats,
    )
    counts = (
        db.execute(
            text("""
        SELECT (SELECT count(*) FROM reports) AS reports,
               (SELECT count(*) FROM feasibility_assessments) AS feasibility,
               (SELECT count(*) FROM research_projects) AS research,
               (SELECT count(*) FROM swot_analyses) AS swot,
               (SELECT count(*) FROM documents WHERE status='ready') AS documents,
               (SELECT count(*) FROM agent_runs) AS agent_runs,
               (SELECT count(*) FROM agent_runs WHERE started_at > now() - interval '7 days') AS agent_runs_7d,
               (SELECT count(*) FROM approval_requests WHERE status='pending') AS pending_approvals,
               (SELECT count(*) FROM businesses WHERE status='active' AND is_demo) AS demo_records
    """)
        )
        .mappings()
        .one()
    )
    gaps = geo.coverage_gaps(db, region_id=region_id, category=opportunity_category, limit=None) if region_id else []
    recent_added = q(
        f"SELECT id, name, category, locality, city, created_at, is_demo FROM businesses "
        f"WHERE {FILTER_SQL} ORDER BY created_at DESC, id DESC LIMIT 6"
    )
    recent_updated = q(
        f"SELECT id, name, category, verification_status, updated_at FROM businesses "
        f"WHERE {FILTER_SQL} ORDER BY updated_at DESC, id DESC LIMIT 6"
    )
    pipelines = q("""
        SELECT p.key, p.name, r.status, r.finished_at, r.records_processed, r.records_rejected, r.duration_ms
        FROM pipelines p LEFT JOIN LATERAL (SELECT * FROM pipeline_runs WHERE pipeline_id=p.id
             ORDER BY started_at DESC LIMIT 1) r ON true ORDER BY p.name""")
    agent_activity = q("""
        SELECT d::date AS day, count(r.id) AS runs, count(r.id) FILTER (WHERE r.status='succeeded') AS succeeded
        FROM generate_series(current_date - 13, current_date, interval '1 day') d
        LEFT JOIN agent_runs r ON r.started_at::date = d::date GROUP BY 1 ORDER BY 1""")
    activity_trend = q("""
        WITH b AS (SELECT created_at::date AS day, count(*) AS n FROM businesses
                   WHERE created_at >= current_date - 29 GROUP BY 1),
             a AS (SELECT created_at::date AS day, count(*) AS n FROM audit_logs
                   WHERE created_at >= current_date - 29 GROUP BY 1),
             r AS (SELECT created_at::date AS day, count(*) AS n FROM reports
                   WHERE created_at >= current_date - 29 GROUP BY 1)
        SELECT d::date AS day, coalesce(b.n, 0) AS businesses_added, coalesce(a.n, 0) AS changes,
               coalesce(r.n, 0) AS reports
        FROM generate_series(current_date - 29, current_date, interval '1 day') d
        LEFT JOIN b ON b.day = d::date LEFT JOIN a ON a.day = d::date LEFT JOIN r ON r.day = d::date
        ORDER BY 1""")
    timeline = q("""
        SELECT a.id, a.action, a.summary, a.created_at, u.full_name AS actor FROM audit_logs a
        LEFT JOIN users u ON u.id = a.user_id ORDER BY a.created_at DESC LIMIT 12""")
    return {
        "kpis": {
            "businesses": total,
            "industries": len(by_industry),
            **counts,
            "opportunity_areas": len(gaps),
            "opportunity_category": category_label(opportunity_category),
        },
        "by_industry": by_industry,
        "by_category": [dict(r) | {"name": category_label(r["category"])} for r in by_category],
        "by_verification": by_verification,
        "by_town": by_town,
        "competitor_by_town": competitor_by_town,
        "recent_added": recent_added,
        "recent_updated": recent_updated,
        "pipelines": pipelines,
        "agent_activity": agent_activity,
        "activity_trend": activity_trend,
        "timeline": timeline,
        "provenance": "All figures are counts of records in this platform's database. Business records come "
        "mainly from OpenStreetMap (unverified unless marked verified).",
    }
