"""Spatial intelligence. All distance/density maths runs in PostGIS on geography (metres)."""

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.services.businesses import point_wkt
from app.services.taxonomy import category_label

COMPETITOR_CATEGORIES = {
    "supermarket": ["supermarket", "convenience_store", "grocery"],
    "convenience_store": ["convenience_store", "supermarket", "grocery"],
    "grocery": ["grocery", "convenience_store", "supermarket"],
    "pharmacy": ["pharmacy"],
    "restaurant": ["restaurant", "fast_food", "cafe"],
    "cafe": ["cafe", "fast_food", "bakery"],
    "clothing": ["clothing"],
    "electronics": ["electronics"],
}
# Categories that indicate people come to an area (footfall generators), used as context signals.
ANCHOR_CATEGORIES = [
    "school",
    "college",
    "hospital",
    "clinic",
    "bank",
    "transport",
    "public_service",
    "place_of_worship",
    "atm",
]


def competitor_categories(category: str) -> list[str]:
    return COMPETITOR_CATEGORIES.get(category, [category])


def map_points(
    db: Session, *, region_id: int | None, industry: str | None, category: str | None, include_demo: bool = True
) -> list[dict]:
    rows = db.execute(
        text("""
        SELECT id, name, industry, category, latitude, longitude, verification_status, is_demo, locality
        FROM businesses
        WHERE status = 'active'
          AND (CAST(:region AS int) IS NULL OR region_id = ANY(ARRAY(SELECT unnest(region_scope(:region)))))
          AND (CAST(:industry AS text) IS NULL OR industry = :industry)
          AND (CAST(:category AS text) IS NULL OR category = :category)
          AND (:demo OR NOT is_demo)
    """),
        {"region": region_id, "industry": industry, "category": category, "demo": include_demo},
    ).mappings()
    return [dict(r) | {"category_label": category_label(r["category"])} for r in rows]


def map_points_compact(db: Session, *, region_id: int | None, industry: str | None) -> dict:
    """Positions only, for drawing a whole state: [id, lat, lon, index into industries]. Names load on demand."""
    rows = db.execute(
        text("""
        SELECT id, round(latitude::numeric, 5)::float8 AS lat, round(longitude::numeric, 5)::float8 AS lon, industry
        FROM businesses
        WHERE status = 'active'
          AND (CAST(:region AS int) IS NULL OR region_id = ANY(ARRAY(SELECT unnest(region_scope(:region)))))
          AND (CAST(:industry AS text) IS NULL OR industry = :industry)
    """),
        {"region": region_id, "industry": industry},
    ).all()
    industries = sorted({r.industry for r in rows})
    ix = {name: i for i, name in enumerate(industries)}
    return {"industries": industries, "rows": [[r.id, r.lat, r.lon, ix[r.industry]] for r in rows]}


def nearby(
    db: Session, *, lat: float, lon: float, radius_m: float, categories: list[str] | None = None, limit: int = 200
) -> list[dict]:
    rows = db.execute(
        text("""
        SELECT id, name, industry, category, latitude, longitude, verification_status, is_demo,
               ST_Distance(geog, ST_GeogFromText(:pt)) AS distance_m
        FROM businesses
        WHERE status = 'active' AND ST_DWithin(geog, ST_GeogFromText(:pt), :r)
          AND (CAST(:cats AS text[]) IS NULL OR category = ANY(CAST(:cats AS text[])))
        ORDER BY distance_m
        LIMIT :limit
    """),
        {"pt": point_wkt(lat, lon), "r": radius_m, "cats": categories, "limit": limit},
    ).mappings()
    return [
        dict(r) | {"distance_m": round(r["distance_m"], 1), "category_label": category_label(r["category"])}
        for r in rows
    ]


def density_rings(
    db: Session, *, lat: float, lon: float, radii_m: list[int], categories: list[str] | None = None
) -> list[dict]:
    """Business count and density (per km²) within each concentric radius."""
    out = []
    for r in sorted(radii_m):
        n = db.execute(
            text("""
            SELECT count(*) FROM businesses
            WHERE status='active' AND ST_DWithin(geog, ST_GeogFromText(:pt), :r)
              AND (CAST(:cats AS text[]) IS NULL OR category = ANY(CAST(:cats AS text[])))
        """),
            {"pt": point_wkt(lat, lon), "r": r, "cats": categories},
        ).scalar_one()
        area_km2 = 3.141592653589793 * (r / 1000) ** 2
        out.append(
            {
                "radius_m": r,
                "count": n,
                "area_km2": round(area_km2, 3),
                "per_km2": round(n / area_km2, 2) if area_km2 else 0,
            }
        )
    return out


def grid_density(
    db: Session, *, region_id: int | None, cell_m: int = 500, category: str | None = None, industry: str | None = None
) -> list[dict]:
    """Aggregate points into a metric grid (EPSG:3857 snap) and return cell centres with counts."""
    rows = db.execute(
        text("""
        WITH pts AS (
          SELECT ST_SnapToGrid(ST_Transform(geog::geometry, 3857), :cell) AS cell, category
          FROM businesses
          WHERE status='active'
            AND (CAST(:region AS int) IS NULL OR region_id = ANY(ARRAY(SELECT unnest(region_scope(:region)))))
            AND (CAST(:category AS text) IS NULL OR category = :category)
            AND (CAST(:industry AS text) IS NULL OR industry = :industry)
        )
        SELECT ST_Y(ST_Transform(cell, 4326)) AS lat, ST_X(ST_Transform(cell, 4326)) AS lon,
               count(*) AS count, mode() WITHIN GROUP (ORDER BY category) AS top_category
        FROM pts GROUP BY cell ORDER BY count DESC
    """),
        {"cell": cell_m, "region": region_id, "category": category, "industry": industry},
    ).mappings()
    return [dict(r) for r in rows]


def clusters(
    db: Session, *, region_id: int | None, eps_m: float = 250, min_points: int = 5, category: str | None = None
) -> list[dict]:
    """DBSCAN clusters of businesses (ST_ClusterDBSCAN in metres via EPSG:3857 approximation)."""
    rows = db.execute(
        text("""
        WITH c AS (
          SELECT id, category, latitude, longitude,
                 ST_ClusterDBSCAN(ST_Transform(geog::geometry, 3857), eps => :eps, minpoints => :minp)
                   OVER () AS cid
          FROM businesses
          WHERE status='active'
            AND (CAST(:region AS int) IS NULL OR region_id = ANY(ARRAY(SELECT unnest(region_scope(:region)))))
            AND (CAST(:category AS text) IS NULL OR category = :category)
        )
        SELECT cid, count(*) AS size, avg(latitude) AS lat, avg(longitude) AS lon,
               mode() WITHIN GROUP (ORDER BY category) AS dominant_category
        FROM c WHERE cid IS NOT NULL GROUP BY cid ORDER BY size DESC
    """),
        {"eps": eps_m, "minp": min_points, "region": region_id, "category": category},
    ).mappings()
    return [dict(r) | {"dominant_label": category_label(r["dominant_category"])} for r in rows]


def coverage_gaps(
    db: Session, *, region_id: int, category: str, cell_m: int = 1000, min_activity: int = 5, limit: int | None = 25
) -> list[dict]:
    """Grid cells with commercial activity (>= min_activity businesses of any kind) but none of `category`.

    This is a *signal* for analysts, not a recommendation: an empty cell may be empty for good reasons.
    """
    rows = db.execute(
        text("""
        WITH pts AS (
          SELECT ST_SnapToGrid(ST_Transform(geog::geometry, 3857), :cell) AS cell, category
          FROM businesses WHERE status='active' AND region_id = ANY(ARRAY(SELECT unnest(region_scope(:region))))
        )
        SELECT ST_Y(ST_Transform(cell, 4326)) AS lat, ST_X(ST_Transform(cell, 4326)) AS lon,
               count(*) AS activity, count(*) FILTER (WHERE category = ANY(CAST(:cats AS text[]))) AS target
        FROM pts GROUP BY cell
        HAVING count(*) >= :minact AND count(*) FILTER (WHERE category = ANY(CAST(:cats AS text[]))) = 0
        ORDER BY activity DESC LIMIT :limit
    """),
        {
            "cell": cell_m,
            "region": region_id,
            "cats": competitor_categories(category),
            "minact": min_activity,
            "limit": limit,
        },
    ).mappings()
    return [dict(r) for r in rows]


def location_analysis(db: Session, *, lat: float, lon: float, category: str, radii_m: list[int]) -> dict:
    """Everything an analyst needs about a proposed site. Indicators are explained, never a verdict."""
    comp_cats = competitor_categories(category)
    max_r = max(radii_m)
    competitors = nearby(db, lat=lat, lon=lon, radius_m=max_r, categories=comp_cats, limit=100)
    anchors = nearby(db, lat=lat, lon=lon, radius_m=max_r, categories=ANCHOR_CATEGORIES, limit=200)
    all_rings = density_rings(db, lat=lat, lon=lon, radii_m=radii_m)
    comp_rings = density_rings(db, lat=lat, lon=lon, radii_m=radii_m, categories=comp_cats)
    mix = (
        db.execute(
            text("""
        SELECT industry, count(*) AS n FROM businesses
        WHERE status='active' AND ST_DWithin(geog, ST_GeogFromText(:pt), :r)
        GROUP BY industry ORDER BY n DESC
    """),
            {"pt": point_wkt(lat, lon), "r": max_r},
        )
        .mappings()
        .all()
    )
    nearest = competitors[0]["distance_m"] if competitors else None
    total_any = all_rings[-1]["count"]
    indicators = []
    indicators.append(
        {
            "key": "commercial_activity",
            "label": "Commercial activity nearby",
            "value": total_any,
            "unit": f"businesses within {max_r} m",
            "level": "high" if total_any >= 60 else "moderate" if total_any >= 20 else "low",
            "explanation": "Count of mapped businesses of any type. More activity usually means more footfall.",
        }
    )
    comp_n = comp_rings[-1]["count"]
    indicators.append(
        {
            "key": "competition",
            "label": "Direct competition",
            "value": comp_n,
            "unit": f"similar outlets within {max_r} m",
            "level": "high" if comp_n >= 8 else "moderate" if comp_n >= 3 else "low",
            "explanation": f"Outlets in categories {', '.join(category_label(c) for c in comp_cats)}.",
        }
    )
    indicators.append(
        {
            "key": "nearest_competitor",
            "label": "Nearest competitor",
            "value": nearest,
            "unit": "metres",
            "level": None if nearest is None else "close" if nearest < 300 else "moderate" if nearest < 1000 else "far",
            "explanation": "Straight-line distance to the closest similar outlet in the directory.",
        }
    )
    indicators.append(
        {
            "key": "anchors",
            "label": "Footfall anchors",
            "value": len(anchors),
            "unit": "schools, hospitals, banks, transport and similar",
            "level": "high" if len(anchors) >= 25 else "moderate" if len(anchors) >= 8 else "low",
            "explanation": "Places that regularly draw people to an area.",
        }
    )
    return {
        "point": {"lat": lat, "lon": lon},
        "category": category,
        "competitor_categories": comp_cats,
        "rings_all": all_rings,
        "rings_competitors": comp_rings,
        "competitors": competitors[:25],
        "anchors": anchors[:40],
        "industry_mix": [dict(m) for m in mix],
        "indicators": indicators,
        "caveats": [
            "Based only on businesses recorded in this directory; unmapped businesses are not counted.",
            "Distances are straight-line, not travel distance.",
            "Population and spending data are not included unless loaded from an official source.",
        ],
    }
