"""Build data/regions/tamil_nadu.json: the state, its 38 districts, their centres and simplified outlines.

    python -m scripts.build_regions DIR

DIR holds one Overpass reply per district, <relation id>.json, from the query
    [out:json];rel(<relation id>);out geom;node(r);out;
The outlines are assembled by PostGIS inside the project's own database (read-only: temporary table, rolled back).
Data © OpenStreetMap contributors, ODbL 1.0. Outlines are simplified for display, not for legal or survey use.
"""

import json
import re
import sys
from pathlib import Path

from sqlalchemy import text

from app.core.db import session_factory

OUT = Path(__file__).resolve().parents[1] / "data" / "regions" / "tamil_nadu.json"
DISTRICTS = 38
SIMPLIFY_DEG = 0.0015  # about 160 m; shared borders are simplified once, so neighbours never overlap or gap
TENKASI_CENTRE = (8.9594, 77.3152)  # kept from the first release so saved work and tests keep their reference point


def slug_of(name: str) -> str:
    return re.sub(r"[^a-z]+", "-", name.lower()).strip("-")


def read_district(path: Path) -> dict:
    elements = json.loads(path.read_text(encoding="utf-8"))["elements"]
    rel = next(e for e in elements if e["type"] == "relation")
    tags = rel["tags"]
    name = re.sub(r"\s+District$", "", tags.get("name:en") or tags["name"])
    lines = [
        [[p["lon"], p["lat"]] for p in m["geometry"]]
        for m in rel["members"]
        if m["type"] == "way" and m["role"] in ("outer", "inner", "") and m.get("geometry")
    ]
    seat_id = next((m["ref"] for m in rel["members"] if m["type"] == "node" and m["role"] == "admin_centre"), None)
    seat = next((e for e in elements if e["type"] == "node" and e["id"] == seat_id), None)
    return {
        "id": rel["id"],
        "name": name,
        "lines": json.dumps({"type": "MultiLineString", "coordinates": lines}),
        "seat": (seat["lat"], seat["lon"]) if seat else None,
    }


def main() -> None:
    files = sorted(Path(sys.argv[1]).glob("*.json"))
    rows = [read_district(f) for f in files]
    if len(rows) != DISTRICTS:
        raise SystemExit(f"Expected {DISTRICTS} districts, found {len(rows)}")
    with session_factory()() as db:
        db.execute(text("CREATE TEMP TABLE d (id int, g geometry) ON COMMIT DROP"))
        db.execute(
            text("INSERT INTO d VALUES (:id, ST_BuildArea(ST_Node(ST_SetSRID(ST_GeomFromGeoJSON(:g), 4326))))"),
            [{"id": r["id"], "g": r["lines"]} for r in rows],
        )
        broken = db.scalars(text("SELECT id FROM d WHERE g IS NULL OR ST_IsEmpty(g)")).all()
        if broken:
            raise SystemExit(f"These boundaries do not close: {broken}")
        shapes = {
            r.id: r
            for r in db.execute(
                text("""
                WITH s AS (SELECT id, g, ST_CoverageSimplify(g, :tol) OVER () AS simple FROM d)
                SELECT id, ST_AsGeoJSON(ST_Multi(simple), 4) AS boundary, ST_IsValid(simple) AS valid,
                       ST_YMin(g) AS s, ST_XMin(g) AS w, ST_YMax(g) AS n, ST_XMax(g) AS e,
                       ST_Area(g::geography) / 1e6 AS km2, ST_Y(ST_PointOnSurface(g)) AS lat,
                       ST_X(ST_PointOnSurface(g)) AS lon
                FROM s
            """),
                {"tol": SIMPLIFY_DEG},
            )
        }
        db.rollback()
    note = "© OpenStreetMap contributors, ODbL 1.0. Simplified outline; not an official or legal boundary."
    districts = []
    for r in sorted(rows, key=lambda r: r["name"]):
        s = shapes[r["id"]]
        lat, lon = r["seat"] or (s.lat, s.lon)
        if slug_of(r["name"]) == "tenkasi":
            lat, lon = TENKASI_CENTRE
        districts.append(
            {
                "slug": slug_of(r["name"]),
                "name": f"{r['name']} district",
                "district": r["name"],
                "state": "Tamil Nadu",
                "country": "India",
                "kind": "district",
                "osm_relation_id": r["id"],
                "center_lat": round(lat, 5),
                "center_lon": round(lon, 5),
                "bbox_south": round(s.s, 4),
                "bbox_west": round(s.w, 4),
                "bbox_north": round(s.n, 4),
                "bbox_east": round(s.e, 4),
                "notes": note,
                "boundary": json.loads(s.boundary),
            }
        )
        seat = "headquarters" if r["seat"] else "point inside (no headquarters in OpenStreetMap)"
        print(f"{r['name']:<18} {s.km2:>7.0f} km2  valid={s.valid}  centre: {seat}")
    box = {
        "bbox_south": min(d["bbox_south"] for d in districts),
        "bbox_west": min(d["bbox_west"] for d in districts),
        "bbox_north": max(d["bbox_north"] for d in districts),
        "bbox_east": max(d["bbox_east"] for d in districts),
    }
    state = {
        "slug": "tamil-nadu",
        "name": "Tamil Nadu",
        "district": None,
        "state": "Tamil Nadu",
        "country": "India",
        "kind": "state",
        "center_lat": round((box["bbox_south"] + box["bbox_north"]) / 2, 5),
        "center_lon": round((box["bbox_west"] + box["bbox_east"]) / 2, 5),
        **box,
        "notes": f"The {DISTRICTS} districts of Tamil Nadu together. {note}",
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(
        json.dumps({"state": state, "districts": districts}, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    print(f"{sum(shapes[r['id']].km2 for r in rows):.0f} km2 in all; {OUT.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
