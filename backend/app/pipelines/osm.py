"""OpenStreetMap ingestion: extract (Overpass API or committed snapshot) -> transform -> validate ->
deduplicate -> load. Data © OpenStreetMap contributors, ODbL 1.0."""

import gzip
import json
import re
import time
from datetime import UTC, date, datetime
from pathlib import Path

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.geo import Business, DataSource, Place, Region
from app.pipelines.base import RetryableError, RunStats, register
from app.services.businesses import point_wkt
from app.services.regions import reassign_by_boundary
from app.services.taxonomy import category_label, classify_osm, dedupe_key, industry_of

DATA_DIR = Path(__file__).resolve().parents[2] / "data" / "osm"
LIVE_PAUSE_S = 5  # between districts in a state-wide refresh: Overpass is a shared, free service
OVERPASS_URL = "https://overpass-api.de/api/interpreter"
USER_AGENT = "MarketMind-Intelligence/0.1 (open-source business research tool)"
OSM_SOURCE = {
    "organisation": "OpenStreetMap contributors",
    "title": "OpenStreetMap points of interest (shops, amenities, offices, tourism)",
    "url": "https://www.openstreetmap.org/copyright",
    "source_type": "open_data",
    "license": "Open Database License (ODbL) 1.0",
    "verification_status": "unverified",
    "notes": "Community-mapped data. Coverage varies by area; absence in OSM does not mean absence on the ground.",
}


def overpass_query(r: Region) -> str:
    """One request for a study area: its real OSM boundary when we know it, otherwise its bounding box."""
    if r.osm_relation_id:
        head, where = f"area({3_600_000_000 + r.osm_relation_id})->.a;\n", "area.a"
    else:
        head, where = "", f"{r.bbox_south},{r.bbox_west},{r.bbox_north},{r.bbox_east}"
    return f"""[out:json][timeout:180];
{head}(
  nwr["shop"]({where});
  nwr["amenity"]({where});
  nwr["office"]({where});
  nwr["healthcare"]({where});
  nwr["tourism"~"hotel|guest_house|motel|hostel"]({where});
  node["place"~"^(city|town|village|suburb|neighbourhood|quarter)$"]({where});
);
out center tags;"""


def fetch_overpass(r: Region) -> dict:
    try:
        resp = httpx.post(
            OVERPASS_URL, data={"data": overpass_query(r)}, timeout=200, headers={"User-Agent": USER_AGENT}
        )
    except httpx.HTTPError as exc:
        raise RetryableError(f"Overpass unreachable: {exc}") from exc
    if resp.status_code in (429, 502, 503, 504):
        raise RetryableError(f"Overpass busy (HTTP {resp.status_code})")
    resp.raise_for_status()
    payload = resp.json()
    # Overpass reports a timeout or memory limit as HTTP 200 with a remark and partial data. Never keep that.
    if "error" in (payload.get("remark") or "").lower():
        raise RetryableError(f"Overpass returned a partial result: {payload['remark'][:200]}")
    if not payload.get("elements"):
        raise RetryableError("Overpass returned no elements")
    return payload


def snapshot_path(region_slug: str) -> Path:
    return DATA_DIR / f"{region_slug}.json.gz"


def save_snapshot(region_slug: str, payload: dict) -> Path:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    p = snapshot_path(region_slug)
    payload = {
        **payload,
        "_marketmind": {
            "fetched_at": datetime.now(UTC).isoformat(),
            "source": OVERPASS_URL,
            "license": OSM_SOURCE["license"],
        },
    }
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    tmp = p.with_suffix(".tmp")
    tmp.write_bytes(gzip.compress(raw, 9, mtime=0))
    tmp.replace(p)  # a crash mid-write never leaves a broken snapshot behind
    return p


def read_snapshot(region_slug: str) -> dict | None:
    p = snapshot_path(region_slug)
    return json.loads(gzip.decompress(p.read_bytes())) if p.exists() else None


_digits = re.compile(r"\D")


def normalise_phone(raw: str | None) -> str | None:
    if not raw:
        return None
    first = re.split(r"[;,/]", raw)[0]
    d = _digits.sub("", first)
    if d.startswith("91") and len(d) == 12:
        d = d[2:]
    if d.startswith("0") and len(d) == 11:
        d = d[1:]
    if len(d) == 10:
        return f"+91 {d[:5]} {d[5:]}" if d[0] in "6789" else f"+91 {d}"
    return None


def normalise_website(raw: str | None) -> str | None:
    if not raw:
        return None
    raw = raw.strip()
    if not raw.startswith(("http://", "https://")):
        raw = "https://" + raw
    return raw[:500] if re.match(r"^https?://[\w.-]+\.[a-z]{2,}", raw, re.I) else None


def transform(el: dict, region: Region) -> dict | None:
    tags = el.get("tags") or {}
    category = classify_osm(tags)
    if not category:
        return None
    # Unnamed POIs (ATMs, shrines, bus stops) still matter for density; they get an explicit label,
    # never an invented name, and are flagged so the UI shows the name as missing.
    name = (tags.get("name:en") or tags.get("name") or "").strip() or f"Unnamed {category_label(category).lower()}"
    tags = {**tags, "_name_missing": "yes"} if not (tags.get("name:en") or tags.get("name")) else tags
    lat = el.get("lat") or (el.get("center") or {}).get("lat")
    lon = el.get("lon") or (el.get("center") or {}).get("lon")
    pc = (tags.get("addr:postcode") or "").replace(" ", "")
    parts = [tags.get(k) for k in ("addr:housenumber", "addr:street")]
    return {
        "external_ref": f"osm:{el['type']}/{el['id']}",
        "name": name,
        "category": category,
        "industry": industry_of(category),
        "latitude": lat,
        "longitude": lon,
        "address": ", ".join(p for p in parts if p) or None,
        "locality": tags.get("addr:suburb") or tags.get("addr:place") or tags.get("addr:neighbourhood"),
        "city": tags.get("addr:city"),  # never substitute the region name for an unknown town
        "state": tags.get("addr:state") or region.state,
        "postal_code": pc if re.fullmatch(r"[1-9][0-9]{5}", pc) else None,
        "phone": normalise_phone(tags.get("phone") or tags.get("contact:phone")),
        "website": normalise_website(tags.get("website") or tags.get("contact:website")),
        "opening_hours": (tags.get("opening_hours") or None) and tags["opening_hours"][:300],
        "description": tags.get("description"),
        "raw_tags": tags,
    }


def validate(rec: dict, region: Region) -> str | None:
    if rec["latitude"] is None or rec["longitude"] is None:
        return "missing coordinates"
    if not (
        region.bbox_south <= rec["latitude"] <= region.bbox_north
        and region.bbox_west <= rec["longitude"] <= region.bbox_east
    ):
        return "outside region bounds"
    return None


def get_or_create_osm_source(db: Session) -> DataSource:
    src = db.scalar(
        select(DataSource).where(
            DataSource.organisation == OSM_SOURCE["organisation"], DataSource.source_type == "open_data"
        )
    )
    if not src:
        src = DataSource(**OSM_SOURCE)
        db.add(src)
    src.access_date = date.today()
    db.flush()
    return src


def load_records(db: Session, stats: RunStats, region: Region, elements: list[dict]) -> None:
    src = get_or_create_osm_source(db)
    refs = [f"osm:{el['type']}/{el['id']}" for el in elements]
    existing: dict[str, Business] = {}
    for i in range(0, len(refs), 5000):  # only this extract's records, not the whole directory
        for b in db.scalars(select(Business).where(Business.external_ref.in_(refs[i : i + 5000]))):
            existing[b.external_ref] = b
    seen_keys: dict[tuple[str, int, int], str] = {}
    for el in elements:
        rec = transform(el, region)
        if rec is None:
            continue  # not a tracked POI type: not counted as processed
        stats.processed += 1
        if reason := validate(rec, region):
            stats.reject(rec["external_ref"], reason)
            continue
        dkey = dedupe_key(rec["name"], rec["category"])
        # Same normalised name+category within ~100 m inside one extract = duplicate mapping.
        spatial = (dkey, round(rec["latitude"] * 1000), round(rec["longitude"] * 1000))
        if (
            not rec["raw_tags"].get("_name_missing")
            and spatial in seen_keys
            and seen_keys[spatial] != rec["external_ref"]
        ):
            stats.reject(rec["external_ref"], f"duplicate of {seen_keys[spatial]}")
            continue
        seen_keys[spatial] = rec["external_ref"]
        fields = {k: v for k, v in rec.items() if k != "external_ref"}
        b = existing.get(rec["external_ref"])
        if b is None:
            db.add(
                Business(
                    **fields,
                    external_ref=rec["external_ref"],
                    region_id=region.id,
                    source_id=src.id,
                    geog=point_wkt(rec["latitude"], rec["longitude"]),
                    dedupe_key=dkey,
                    verification_status="unverified",
                    is_demo=False,
                )
            )
            stats.inserted += 1
        else:
            changed = False
            for k, v in fields.items():
                if getattr(b, k) != v:
                    setattr(b, k, v)
                    changed = True
            if changed:
                b.geog = point_wkt(b.latitude, b.longitude)
                b.dedupe_key = dkey
                if b.verification_status == "verified":
                    b.verification_status = "needs_review"
                stats.updated += 1
    db.flush()


def load_places(db: Session, stats: RunStats, region: Region, elements: list[dict]) -> int:
    src = get_or_create_osm_source(db)
    existing = {
        p.external_ref: p
        for p in db.scalars(
            select(Place).where(Place.external_ref.in_([f"osm:{e['type']}/{e['id']}" for e in elements]))
        )
    }
    n = 0
    for el in elements:
        tags = el.get("tags") or {}
        name = tags.get("name:en") or tags.get("name")
        if not name or el.get("lat") is None:
            continue
        ref = f"osm:{el['type']}/{el['id']}"
        vals = {
            "name": name[:160],
            "name_local": (tags.get("name:ta") or None),
            "place_type": tags["place"],
            "latitude": el["lat"],
            "longitude": el["lon"],
            "region_id": region.id,
            "source_id": src.id,
        }
        if ref in existing:
            for k, v in vals.items():
                setattr(existing[ref], k, v)
        else:
            db.add(Place(external_ref=ref, **vals))
        n += 1
    db.flush()
    return n


@register(
    "osm_businesses",
    name="OpenStreetMap business import",
    description="Loads shops, amenities, offices and lodging for a region from OpenStreetMap, "
    "normalises phones/websites/PIN codes, rejects invalid records and removes duplicates.",
    data_source="OpenStreetMap (Overpass API) — ODbL",
    schedule="weekly",
)
def osm_pipeline(db: Session, stats: RunStats, params: dict) -> None:
    slug = params.get("region", "tamil-nadu")
    region = db.scalar(select(Region).where(Region.slug == slug))
    if not region:
        raise ValueError(f"Region '{slug}' does not exist")
    if region.kind == "state":
        districts = db.scalars(select(Region).where(Region.parent_id == region.id).order_by(Region.name)).all()
        stats.note(f"{len(districts)} districts in {region.name}")
        for i, d in enumerate(districts):
            _import_district(db, stats, d, live=bool(params.get("live")), pause=LIVE_PAUSE_S if i else 0, whole=False)
            db.flush()
            db.expunge_all()  # keep memory flat across the state; flushed rows stay in the transaction
    else:
        _import_district(db, stats, region, live=bool(params.get("live")))
    if moved := reassign_by_boundary(db):
        stats.note(f"{moved} records moved to the district whose boundary contains them")
    stats.note(f"inserted={stats.inserted} updated={stats.updated} rejected={stats.rejected}")


def _import_district(
    db: Session, stats: RunStats, region: Region, *, live: bool, pause: float = 0, whole: bool = True
) -> None:
    """Import one district. In a state-wide run (whole=False) a busy Overpass falls back to the saved snapshot."""
    slug, payload = region.slug, None
    if live:
        time.sleep(pause)
        try:
            payload = fetch_overpass(region)
            save_snapshot(slug, payload)
            how = "live from Overpass, snapshot refreshed"
        except RetryableError as exc:
            if whole:
                raise
            stats.note(f"{region.name}: {exc}; using the saved snapshot instead")
    if payload is None:
        payload = read_snapshot(slug)
        if payload is None:
            if whole:
                raise ValueError(f"No snapshot for '{slug}'. Run with live=true to fetch one.")
            stats.note(f"{region.name}: SKIPPED, no snapshot and no live data")
            return
        how = f"snapshot of {payload.get('_marketmind', {}).get('fetched_at', '?')[:10]}"
    elements = payload.get("elements", [])
    before = stats.inserted, stats.updated
    places = [e for e in elements if (e.get("tags") or {}).get("place")]
    load_places(db, stats, region, places)
    load_records(db, stats, region, [e for e in elements if not (e.get("tags") or {}).get("place")])
    stats.note(
        f"{region.name}: {len(elements)} elements ({how}), {stats.inserted - before[0]} added, "
        f"{stats.updated - before[1]} updated"
    )
