from sqlalchemy import func, select

from app.models.geo import Business, Place
from app.models.ops import PipelineRun
from app.pipelines import base, osm
from app.pipelines.base import RetryableError, register

ELEMENTS = [
    {
        "type": "node",
        "id": 1,
        "lat": 8.96,
        "lon": 77.31,
        "tags": {"shop": "supermarket", "name": "Test Mart", "phone": "04633 222 333", "addr:postcode": "627811"},
    },
    {
        "type": "way",
        "id": 2,
        "center": {"lat": 8.97, "lon": 77.32},
        "tags": {"amenity": "pharmacy", "name": "Med Plus", "website": "medplus.example.org"},
    },
    {"type": "node", "id": 3, "lat": 8.961, "lon": 77.311, "tags": {"amenity": "atm"}},  # unnamed -> labelled
    {"type": "node", "id": 4, "lat": 1.0, "lon": 1.0, "tags": {"shop": "bakery", "name": "Far Away"}},  # outside
    {"type": "node", "id": 5, "lat": 8.96001, "lon": 77.31001, "tags": {"shop": "supermarket", "name": "Test Mart"}},
    {"type": "node", "id": 6, "lat": 8.96, "lon": 77.31, "tags": {"highway": "bus_stop", "name": "Ignored"}},
    {"type": "node", "id": 7, "lat": 8.9594, "lon": 77.3152, "tags": {"place": "town", "name": "Tenkasi"}},
]


def test_normalisers():
    assert osm.normalise_phone("04633 222 333") == "+91 4633222333"
    assert osm.normalise_phone("+91-98765-43210; 0462 2") == "+91 98765 43210"
    assert osm.normalise_phone("12") is None
    assert osm.normalise_website("medplus.example.org") == "https://medplus.example.org"
    assert osm.normalise_website("not a site") is None


def test_osm_load_transform_validate_dedupe(db, region):
    stats = base.RunStats()
    osm.load_places(db, stats, region, [e for e in ELEMENTS if e["tags"].get("place")])
    osm.load_records(db, stats, region, [e for e in ELEMENTS if not e["tags"].get("place")])
    db.commit()
    assert stats.processed == 5  # bus stop is not a tracked type
    assert stats.inserted == 3
    reasons = sorted(e["reason"] for e in stats.errors)
    assert reasons == ["duplicate of osm:node/1", "outside region bounds"]
    atm = db.scalar(select(Business).where(Business.external_ref == "osm:node/3"))
    assert atm.name == "Unnamed atm" and atm.raw_tags["_name_missing"] == "yes"
    mart = db.scalar(select(Business).where(Business.external_ref == "osm:node/1"))
    assert mart.postal_code == "627811" and mart.source.license.startswith("Open Database License")
    assert db.scalar(select(func.count()).select_from(Place)) == 1
    # second load is idempotent
    again = base.RunStats()
    osm.load_records(db, again, region, [e for e in ELEMENTS if not e["tags"].get("place")])
    assert again.inserted == 0 and again.updated == 0


def test_runner_retries_transient_failures(db):
    calls = {"n": 0}

    @register("test_flaky", name="Flaky", description="test", data_source="test")
    def flaky(db_, stats, params):
        calls["n"] += 1
        if calls["n"] < 3:
            raise RetryableError("busy")
        stats.processed = stats.inserted = 1

    try:
        sleeps = []
        run_id = base.execute("test_flaky", triggered_by="test", sleep=sleeps.append)
        runs = db.scalars(select(PipelineRun).order_by(PipelineRun.id)).all()
        assert [r.status for r in runs] == ["failed", "failed", "succeeded"]
        assert runs[-1].id == run_id and runs[-1].attempt == 3 and sleeps == [2, 4]
    finally:
        base.REGISTRY.pop("test_flaky")


def test_fatal_errors_are_not_retried(db):
    @register("test_fatal", name="Fatal", description="test", data_source="test")
    def fatal(db_, stats, params):
        raise ValueError("schema mismatch")

    try:
        base.execute("test_fatal", triggered_by="test", sleep=lambda s: None)
        runs = db.scalars(select(PipelineRun)).all()
        assert len(runs) == 1 and runs[0].status == "failed" and "schema mismatch" in runs[0].error_message
    finally:
        base.REGISTRY.pop("test_fatal")


def test_csv_import_pipeline(analyst, db):
    csv = (
        b"name,category,latitude,longitude,phone,postal_code\n"
        b"Good Bakery,bakery,8.95,77.30,,627811\n"
        b"Bad Row,spaceship,8.95,77.30,,\n"
        b"No Coords,bakery,,,,\n"
    )
    r = analyst.post(
        "/api/v1/pipelines/csv_business_import/upload",
        files={"file": ("b.csv", csv, "text/csv")},
        data={"source_organisation": "Field survey", "source_title": "Bakery walk", "is_demo": "true"},
    )
    assert r.status_code == 202
    run = db.get(PipelineRun, r.json()["run_id"])
    assert run.status == "partial" and run.records_inserted == 1 and run.records_rejected == 2
    b = db.scalar(select(Business).where(Business.name == "Good Bakery"))
    assert b.is_demo and b.source.source_type == "demo"


def test_pipelines_api(viewer, analyst):
    pl = {p["key"]: p for p in viewer.get("/api/v1/pipelines").json()}
    assert {"osm_businesses", "data_quality_scan", "csv_business_import"} <= set(pl)
    assert viewer.post("/api/v1/pipelines/data_quality_scan/run", json={}).status_code == 403
