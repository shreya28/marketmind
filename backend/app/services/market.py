"""Market structure from directory data, place resolution and competitor comparison."""

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.core.errors import NotFound
from app.models.geo import Business, CompetitorProfile, Region
from app.services.geo import competitor_categories
from app.services.regions import in_region
from app.services.taxonomy import category_label


def resolve_place(db: Session, query: str, region_id: int | None = None) -> dict | None:
    """Match a place name against the gazetteer (trigram), then regions. Returns None if nothing is close."""
    q = query.strip()
    if not q:
        return None
    row = (
        db.execute(
            text("""
        SELECT id, name, place_type, latitude, longitude, similarity(lower(name), lower(:q)) AS sim
        FROM places WHERE (CAST(:rid AS int) IS NULL OR region_id = ANY(ARRAY(SELECT unnest(region_scope(:rid)))))
          AND (lower(name) = lower(:q) OR similarity(lower(name), lower(:q)) > 0.4)
        ORDER BY (lower(name) = lower(:q)) DESC,
                 CASE place_type WHEN 'city' THEN 0 WHEN 'town' THEN 1 WHEN 'suburb' THEN 2 ELSE 3 END,
                 sim DESC LIMIT 1
    """),
            {"q": q, "rid": region_id},
        )
        .mappings()
        .first()
    )
    if row:
        return {
            "name": row["name"],
            "type": row["place_type"],
            "lat": row["latitude"],
            "lon": row["longitude"],
            "match": "gazetteer",
            "similarity": round(float(row["sim"]), 2),
        }
    region = db.scalar(select(Region).where(func.lower(Region.name).contains(q.lower())))
    if region:
        return {
            "name": region.name,
            "type": "region",
            "lat": region.center_lat,
            "lon": region.center_lon,
            "match": "region",
            "similarity": 1.0,
        }
    return None


def search_places(db: Session, q: str, limit: int = 8) -> list[dict]:
    rows = db.execute(
        text("""
        SELECT p.name, p.place_type, p.latitude, p.longitude, p.region_id, r.name AS region_name
        FROM places p LEFT JOIN regions r ON r.id = p.region_id
        WHERE p.name ILIKE :like OR similarity(lower(p.name), lower(:q)) > 0.3
        ORDER BY (lower(p.name) = lower(:q)) DESC, (p.name ILIKE :prefix) DESC,
                 CASE p.place_type WHEN 'city' THEN 0 WHEN 'town' THEN 1 ELSE 2 END,
                 similarity(lower(p.name), lower(:q)) DESC LIMIT :n
    """),
        {"q": q, "like": f"%{q}%", "prefix": f"{q}%", "n": limit},
    ).mappings()
    return [dict(r) for r in rows]


def market_structure(db: Session, region_id: int | None, industry: str | None = None) -> dict:
    by_industry = (
        db.execute(
            text("""
        SELECT industry, count(*) AS n FROM businesses
        WHERE status='active' AND (CAST(:rid AS int) IS NULL
          OR region_id = ANY(ARRAY(SELECT unnest(region_scope(:rid)))))
        GROUP BY industry ORDER BY n DESC
    """),
            {"rid": region_id},
        )
        .mappings()
        .all()
    )
    by_category = (
        db.execute(
            text("""
        SELECT industry, category, count(*) AS n FROM businesses
        WHERE status='active' AND (CAST(:rid AS int) IS NULL
          OR region_id = ANY(ARRAY(SELECT unnest(region_scope(:rid)))))
          AND (CAST(:ind AS text) IS NULL OR industry = :ind)
        GROUP BY industry, category ORDER BY n DESC
    """),
            {"rid": region_id, "ind": industry},
        )
        .mappings()
        .all()
    )
    by_town = (
        db.execute(
            text("""
        SELECT p.name AS town, count(b.id) AS n
        FROM places p
        JOIN LATERAL (SELECT b.id FROM businesses b WHERE b.status='active'
                      AND ST_DWithin(b.geog, ST_SetSRID(ST_MakePoint(p.longitude, p.latitude), 4326)::geography, 2500)
                      AND (CAST(:ind AS text) IS NULL OR b.industry = :ind)) b ON true
        WHERE p.place_type IN ('town','city') AND (CAST(:rid AS int) IS NULL
          OR p.region_id = ANY(ARRAY(SELECT unnest(region_scope(:rid)))))
        GROUP BY p.id, p.name ORDER BY n DESC LIMIT 50
    """),
            {"rid": region_id, "ind": industry},
        )
        .mappings()
        .all()
    )
    total = sum(r["n"] for r in by_industry)
    return {
        "total": total,
        "by_industry": [dict(r) | {"share_pct": round(r["n"] / total * 100, 1) if total else 0} for r in by_industry],
        "by_category": [dict(r) | {"label": category_label(r["category"])} for r in by_category],
        "by_town": [dict(r) for r in by_town],
        "basis": "Counts of businesses recorded in the directory (OpenStreetMap + analyst entries). "
        "Town counts use a 2.5 km radius around each town's mapped centre.",
    }


def profile_dict(b: Business, p: CompetitorProfile | None) -> dict:
    return {
        "business_id": b.id,
        "name": b.name,
        "category": b.category,
        "category_label": category_label(b.category),
        "locality": b.locality or b.city,
        "latitude": b.latitude,
        "longitude": b.longitude,
        "verification_status": b.verification_status,
        "phone": b.phone,
        "website": b.website,
        "opening_hours": b.opening_hours,
        "online_presence": (p.online_presence if p else {}) | {"website_listed": bool(b.website)},
        "strengths": p.strengths if p else [],
        "weaknesses": p.weaknesses if p else [],
        "products_services": p.products_services if p else [],
        "price_level": p.price_level if p else None,
        "price_verified": p.price_verified if p else False,
        "positioning_value": p.positioning_value if p else None,
        "positioning_range": p.positioning_range if p else None,
        "notes": p.notes if p else None,
        "has_profile": p is not None,
        "unavailable": [
            f
            for f, v in (
                ("pricing", p and p.price_level),
                ("strengths", p and p.strengths),
                ("products", p and p.products_services),
                ("website", b.website),
                ("opening hours", b.opening_hours),
            )
            if not v
        ],
    }


def compare(db: Session, business_ids: list[int]) -> list[dict]:
    rows = db.execute(
        select(Business, CompetitorProfile)
        .outerjoin(CompetitorProfile, CompetitorProfile.business_id == Business.id)
        .where(Business.id.in_(business_ids))
    ).all()
    if not rows:
        raise NotFound("None of those businesses exist.")
    order = {bid: i for i, bid in enumerate(business_ids)}
    return sorted((profile_dict(b, p) for b, p in rows), key=lambda d: order.get(d["business_id"], 0))


def competitors_for(db: Session, category: str, region_id: int | None, limit: int = 50) -> list[dict]:
    cats = competitor_categories(category)
    rows = db.execute(
        select(Business, CompetitorProfile)
        .outerjoin(CompetitorProfile, CompetitorProfile.business_id == Business.id)
        .where(
            Business.status == "active",
            Business.category.in_(cats),
            in_region(Business.region_id, region_id) if region_id else True,
        )
        .order_by(Business.name)
        .limit(limit)
    ).all()
    return [profile_dict(b, p) for b, p in rows]
