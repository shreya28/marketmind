"""Study areas: a state groups its districts, and every business and place belongs to a district."""

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.models.geo import Region


def in_region(column, region_id: int):
    """ORM filter: rows of a district, or of every district when region_id is a state."""
    return column == func.any(func.region_scope(region_id))


def district_at(db: Session, lat: float, lon: float) -> Region | None:
    """The district whose boundary contains the point, or None outside every mapped district."""
    pt = func.ST_SetSRID(func.ST_MakePoint(lon, lat), 4326)
    return db.scalar(
        select(Region).where(Region.kind == "district", func.ST_Covers(Region.boundary, pt)).order_by(Region.id)
    )


def reassign_by_boundary(db: Session) -> int:
    """Put imported records in the district that contains them. Hand-entered records keep their chosen area."""
    moved = 0
    for table, point in (
        ("businesses", "t.geog::geometry"),
        ("places", "ST_SetSRID(ST_MakePoint(t.longitude, t.latitude), 4326)"),
    ):
        moved += db.execute(
            text(f"""
            UPDATE {table} t SET region_id = r.id FROM regions r
            WHERE r.kind = 'district' AND ST_Covers(r.boundary, {point})
              AND t.external_ref LIKE 'osm:%' AND t.region_id IS DISTINCT FROM r.id
        """)  # noqa: S608 - both fragments are constants above
        ).rowcount
    # Imported records outside every district (the first release used a rectangle that reached into Kerala) leave the
    # study areas but are kept. The 500 m margin allows for the simplified outline.
    moved += db.execute(
        text("""
        UPDATE businesses b SET region_id = NULL
        WHERE b.external_ref LIKE 'osm:%' AND b.region_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM regions r WHERE r.kind = 'district' AND ST_DWithin(r.boundary, b.geog::geometry, 0.005))
    """)
    ).rowcount
    return moved


def with_counts(db: Session) -> list[dict]:
    """Every study area with its number of active businesses: states first, then districts by name."""
    rows = db.execute(
        text("""
        WITH n AS (SELECT region_id, count(*) AS n FROM businesses WHERE status = 'active' GROUP BY region_id)
        SELECT r.id, r.slug, r.name, r.district, r.state, r.country, r.kind, r.parent_id,
               r.center_lat, r.center_lon, r.bbox_south, r.bbox_west, r.bbox_north, r.bbox_east,
               coalesce((SELECT sum(n.n) FROM n WHERE n.region_id = ANY(region_scope(r.id))), 0)::int AS businesses
        FROM regions r ORDER BY (r.kind = 'state') DESC, r.name
    """)
    ).mappings()
    return [dict(r) for r in rows]


def boundaries(db: Session) -> dict:
    """District outlines as GeoJSON, light enough to draw the whole state."""
    rows = db.execute(
        text("""
        SELECT id, name, ST_AsGeoJSON(boundary, 4)::json AS geometry
        FROM regions WHERE kind = 'district' AND boundary IS NOT NULL ORDER BY name
    """)
    ).mappings()
    return {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "id": r["id"],
                "properties": {"id": r["id"], "name": r["name"]},
                "geometry": r["geometry"],
            }
            for r in rows
        ],
        "attribution": "District boundaries © OpenStreetMap contributors (ODbL), simplified for display",
    }
