"""Tamil Nadu: one state study area over 38 districts, each record in the district that contains it."""

import pytest
from sqlalchemy import func, select

from app.agents import intent
from app.models.geo import Business, Place, Region
from app.models.ops import PipelineRun
from app.pipelines import base, osm
from app.services import bootstrap, regions
from tests.conftest import CENTER, add_business

MADURAI = (9.9252, 78.1198)
MANUR = (8.85, 77.65)  # inside the rectangle around Tenkasi, but in Tirunelveli district
KERALA = (9.0176, 76.9254)  # Punalur side, west of the Ghats


@pytest.fixture
def state(db) -> Region:
    return db.query(Region).filter_by(slug="tamil-nadu").one()


@pytest.fixture
def madurai(db) -> Region:
    return db.query(Region).filter_by(slug="madurai").one()


def _node(i, lat, lon, **tags):
    return {"type": "node", "id": i, "lat": lat, "lon": lon, "tags": tags}


def test_state_has_38_districts_that_contain_their_centres(db, state):
    ds = db.scalars(select(Region).where(Region.kind == "district")).all()
    assert len(ds) == 38 and {d.parent_id for d in ds} == {state.id}
    for d in ds:
        assert regions.district_at(db, d.center_lat, d.center_lon).slug == d.slug
    # Tamil Nadu is about 1.30 lakh sq km; overlaps or missing districts would move the total.
    km2 = db.scalar(select(func.sum(func.ST_Area(func.geography(Region.boundary))))) / 1e6
    assert 125_000 < km2 < 135_000


def test_ensure_regions_can_run_twice(db):
    before = db.scalar(select(func.count(Region.id)))
    bootstrap.ensure_regions(db)
    db.commit()
    assert db.scalar(select(func.count(Region.id))) == before


def test_district_lookup(db, region, madurai):
    assert regions.district_at(db, *CENTER).id == region.id
    assert regions.district_at(db, *MADURAI).id == madurai.id
    assert regions.district_at(db, *KERALA) is None


def test_state_counts_every_district_and_a_district_only_itself(viewer, db, region, madurai, state):
    add_business(db, region, "Tenkasi Shop", "clothing", *CENTER)
    add_business(db, madurai, "Madurai Shop", "clothing", *MADURAI)
    db.commit()
    rs = viewer.get("/api/v1/regions").json()
    assert rs[0]["slug"] == "tamil-nadu" and len(rs) == 39
    n = {r["slug"]: r["businesses"] for r in rs}
    assert (n["tamil-nadu"], n["tenkasi"], n["madurai"], n["salem"]) == (2, 1, 1, 0)
    for rid, want in ((state.id, 2), (region.id, 1), (madurai.id, 1)):
        q = {"region_id": rid}
        assert viewer.get("/api/v1/businesses", params=q).json()["total"] == want
        assert viewer.get("/api/v1/dashboard/overview", params=q).json()["kpis"]["businesses"] == want
        assert viewer.get("/api/v1/geo/points", params=q).json()["count"] == want
        compact = viewer.get("/api/v1/geo/points/compact", params=q).json()
        assert compact["count"] == want and compact["industries"] == ["Retail"]
        assert sum(c["count"] for c in viewer.get("/api/v1/geo/density", params=q).json()["cells"]) == want


def test_boundaries_need_sign_in_and_cover_every_district(viewer):
    from tests.conftest import make_client

    assert make_client(None).get("/api/v1/regions/boundaries").status_code == 401
    b = viewer.get("/api/v1/regions/boundaries").json()
    assert len(b["features"]) == 38 and "OpenStreetMap" in b["attribution"]


def test_new_business_lands_in_the_district_that_contains_it(analyst, state, madurai):
    r = analyst.post(
        "/api/v1/businesses",
        json={
            "name": "Meenakshi Stores",
            "category": "supermarket",
            "latitude": MADURAI[0],
            "longitude": MADURAI[1],
            "region_id": state.id,
        },
    )
    assert r.status_code == 201 and r.json()["region_id"] == madurai.id


def test_state_import_reads_each_snapshot_and_files_by_boundary(db, region, madurai, monkeypatch):
    shop = {"shop": "supermarket"}
    data = {
        "tenkasi": [_node(1, *CENTER, name="A Mart", **shop), _node(2, *MANUR, name="B Mart", **shop)],
        "madurai": [_node(3, *MADURAI, place="city", name="Madurai")],
    }
    monkeypatch.setattr(osm, "read_snapshot", lambda s: {"elements": data[s]} if s in data else None)
    tirunelveli = regions.district_at(db, *MANUR)
    assert tirunelveli.slug == "tirunelveli"
    old = add_business(db, region, "Old Kerala Shop", "clothing", *KERALA)
    old.external_ref = "osm:node/99"
    mine = add_business(db, region, "Typed In By Hand", "clothing", *KERALA)
    db.commit()
    old_id, mine_id = old.id, mine.id
    for _ in range(2):  # the second run updates, it never duplicates
        run = db.get(PipelineRun, base.execute("osm_businesses", triggered_by="test", params={"region": "tamil-nadu"}))
        assert run.status == "succeeded", run.error_message
        db.expire_all()
    where = dict(db.execute(select(Business.name, Business.region_id)).all())
    assert where == {
        "A Mart": region.id,
        "B Mart": tirunelveli.id,  # listed in the Tenkasi file, filed by its boundary
        "Old Kerala Shop": None,  # kept, but no longer counted in a district it is not in
        "Typed In By Hand": region.id,
    }
    assert db.get(Business, old_id) and db.get(Business, mine_id)
    assert db.scalar(select(Place.region_id).where(Place.name == "Madurai")) == madurai.id
    assert any("SKIPPED" in str(line) for line in run.log)  # districts without data are named, not hidden


def test_busy_overpass_keeps_the_saved_data(db, monkeypatch):
    def busy(_):
        raise base.RetryableError("busy")

    monkeypatch.setattr(osm, "fetch_overpass", busy)
    monkeypatch.setattr(osm, "LIVE_PAUSE_S", 0)
    el = [_node(1, *CENTER, name="A Mart", shop="supermarket")]
    monkeypatch.setattr(osm, "read_snapshot", lambda s: {"elements": el} if s == "tenkasi" else None)
    p = {"region": "tamil-nadu", "live": True}
    run = db.get(PipelineRun, base.execute("osm_businesses", triggered_by="t", params=p, sleep=lambda _: None))
    assert run.status == "succeeded" and run.records_inserted == 1


def test_agents_use_the_district_of_the_place_named(db, region, madurai):
    for i, (name, kind, at, r) in enumerate(
        [
            ("Madurai", "city", MADURAI, madurai),
            ("Market", "village", MADURAI, madurai),  # an ordinary word that is also a village name
        ]
    ):
        db.add(
            Place(
                name=name,
                place_type=kind,
                latitude=at[0],
                longitude=at[1],
                region_id=r.id,
                external_ref=f"osm:node/{i}",
            )
        )
    db.commit()
    locs = intent.detect_locations(db, "Summarise the market for a cafe in Madurai", region)
    assert [(x["name"], x["region_id"]) for x in locs] == [("Madurai", madurai.id)]
    assert (
        intent.detect_locations(db, "Summarise the market structure of Salem district", region)[0]["match"]
        == "district"
    )
