from tests.conftest import CENTER

NEW = {
    "name": "Sri Lakshmi Stores",
    "category": "grocery",
    "latitude": CENTER[0] + 0.02,
    "longitude": CENTER[1],
    "postal_code": "627811",
    "phone": "+91 98765 43210",
    "website": "https://example.org",
}


def test_create_read_update(analyst, region):
    r = analyst.post("/api/v1/businesses", json=NEW | {"region_id": region.id})
    assert r.status_code == 201, r.text
    b = r.json()
    assert b["industry"] == "Retail" and b["verification_status"] == "unverified"
    assert "opening_hours" in b["missing_fields"]
    r = analyst.patch(f"/api/v1/businesses/{b['id']}", json={"opening_hours": "Mo-Sa 09:00-21:00"})
    assert r.json()["opening_hours"] == "Mo-Sa 09:00-21:00"
    assert "opening_hours" not in r.json()["missing_fields"]


def test_validation_errors_are_field_level(analyst):
    r = analyst.post("/api/v1/businesses", json=NEW | {"postal_code": "12", "latitude": 123, "category": "spaceport"})
    assert r.status_code == 422
    fields = {d["field"] for d in r.json()["error"]["details"]}
    assert {"postal_code", "latitude", "category"} <= fields


def test_duplicate_detection(analyst, town):
    near_dupe = {
        "name": "Alpha Super Market",
        "category": "supermarket",
        "latitude": town["s_100m"].latitude + 0.0002,
        "longitude": town["s_100m"].longitude,
    }
    r = analyst.post("/api/v1/businesses", json=near_dupe)
    assert r.status_code == 409 and r.json()["error"]["code"] == "possible_duplicate"
    assert r.json()["error"]["details"][0]["id"] == town["s_100m"].id
    r = analyst.post("/api/v1/businesses", json=near_dupe | {"allow_duplicate": True})
    assert r.status_code == 201
    # same name far away is not a duplicate
    far = near_dupe | {"latitude": town["s_100m"].latitude + 0.05}
    assert analyst.post("/api/v1/businesses", json=far).status_code == 201


def test_archive_then_delete(analyst, admin, town):
    bid = town["pharmacy"].id
    assert admin.delete(f"/api/v1/businesses/{bid}").status_code == 409  # must archive first
    assert analyst.post(f"/api/v1/businesses/{bid}/archive").json()["status"] == "archived"
    assert analyst.delete(f"/api/v1/businesses/{bid}").status_code == 403  # admin only
    assert admin.delete(f"/api/v1/businesses/{bid}").status_code == 204
    assert admin.get(f"/api/v1/businesses/{bid}").status_code == 404
    log = admin.get("/api/v1/admin/audit-logs?action=business").json()["items"]
    assert {e["action"] for e in log} >= {"business.archive", "business.delete"}


def test_verification_workflow(analyst, town):
    bid = town["school"].id
    r = analyst.post(f"/api/v1/businesses/{bid}/verification", json={"verification_status": "verified"})
    assert r.json()["verification_status"] == "verified" and r.json()["last_verified_at"]
    r = analyst.patch(f"/api/v1/businesses/{bid}", json={"name": "Town Higher Secondary School"})
    assert r.json()["verification_status"] == "needs_review"  # edits invalidate verification


def test_search_filter_sort_paginate(viewer, town):
    r = viewer.get("/api/v1/businesses", params={"category": "supermarket", "sort": "name", "page_size": 2})
    body = r.json()
    assert body["total"] == 3 and len(body["items"]) == 2
    assert [i["name"] for i in body["items"]] == ["Alpha Supermarket", "Beta Supermarket"]
    page2 = viewer.get("/api/v1/businesses", params={"category": "supermarket", "page": 2, "page_size": 2}).json()
    assert [i["name"] for i in page2["items"]] == ["Gamma Mart"]
    assert viewer.get("/api/v1/businesses", params={"q": "pharm"}).json()["total"] == 1
    assert viewer.get("/api/v1/businesses", params={"industry": "Education"}).json()["total"] == 1
    assert viewer.get("/api/v1/businesses", params={"sort": "drop table"}).status_code == 422
