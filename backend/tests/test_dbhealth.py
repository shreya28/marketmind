from sqlalchemy import select

from app.models.geo import Business
from tests.conftest import add_business


def test_health_report(analyst, town):
    h = analyst.get("/api/v1/database/health").json()
    keys = {c["key"] for c in h["checks"]}
    assert {"connections", "migrations", "duplicates", "indexes"} <= keys
    assert h["migration_revision"] == "0003"
    assert any(t["table"] == "businesses" for t in h["tables"])


def test_duplicate_archive_requires_approval(admin, analyst, db, region, town):
    add_business(
        db, region, "Alpha Supermarket", "supermarket", town["s_100m"].latitude + 0.0001, town["s_100m"].longitude
    )
    db.commit()
    assert analyst.post("/api/v1/database/actions", json={"action": "archive_duplicates"}).status_code == 403
    r = admin.post("/api/v1/database/actions", json={"action": "archive_duplicates"}).json()
    assert r["status"] == "approval_requested"
    db.expire_all()
    assert db.scalar(select(Business).where(Business.status == "archived")) is None
    pending = analyst.get("/api/v1/approvals?status=pending").json()
    assert len(pending) == 1
    done = admin.post(f"/api/v1/approvals/{r['approval_id']}/decision", json={"approve": True}).json()
    assert done["status"] == "executed" and "Archived 1" in done["outcome"]
    again = admin.post(f"/api/v1/approvals/{r['approval_id']}/decision", json={"approve": True})
    assert again.status_code == 409


def test_reject_and_safe_action(admin):
    assert admin.post("/api/v1/database/actions", json={"action": "analyze"}).json()["status"] == "done"
    r = admin.post("/api/v1/database/actions", json={"action": "vacuum_analyze"}).json()
    rej = admin.post(f"/api/v1/approvals/{r['approval_id']}/decision", json={"approve": False}).json()
    assert rej["status"] == "rejected"
    ok = admin.post("/api/v1/database/actions", json={"action": "vacuum_analyze"}).json()
    assert (
        admin.post(f"/api/v1/approvals/{ok['approval_id']}/decision", json={"approve": True}).json()["status"]
        == "executed"
    )
    assert admin.post("/api/v1/database/actions", json={"action": "drop_everything"}).status_code == 400
