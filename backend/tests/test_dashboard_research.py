def test_dashboard_counts_match_database(viewer, region, town, db):
    from tests.conftest import add_business

    add_business(db, region, "Demo Shop", "clothing", 8.95, 77.30, is_demo=True)
    db.commit()
    d = viewer.get("/api/v1/dashboard/overview", params={"region_id": region.id}).json()
    assert d["kpis"]["businesses"] == 7 and d["kpis"]["demo_records"] == 1
    assert sum(x["value"] for x in d["by_industry"]) == 7
    f = viewer.get("/api/v1/dashboard/overview", params={"region_id": region.id, "industry": "Retail"}).json()
    assert f["kpis"]["businesses"] == 4
    assert len(d["activity_trend"]) == 30 and len(d["agent_activity"]) == 14
    empty = viewer.get("/api/v1/dashboard/overview", params={"category": "jewellery"}).json()
    assert empty["kpis"]["businesses"] == 0 and empty["by_industry"] == []


def test_sources_and_research_traceability(analyst, viewer):
    src = analyst.post(
        "/api/v1/sources",
        json={
            "organisation": "Office of the Registrar General, India",
            "title": "Census of India 2011 — District Census Handbook",
            "source_type": "official",
            "publication_date": "2014-06-16",
            "access_date": "2026-12-21",
        },
    )
    assert src.status_code == 201
    bad = analyst.post(
        "/api/v1/sources",
        json={
            "organisation": "X Org",
            "title": "Bad dates",
            "source_type": "official",
            "publication_date": "2027-01-01",
            "access_date": "2026-01-01",
        },
    )
    assert bad.status_code == 400
    p = analyst.post(
        "/api/v1/research/projects",
        json={
            "title": "Grocery demand",
            "objective": "Understand demand for groceries",
            "sections": {"methodology": {"content": "Desk research", "evidence_type": "nope"}},
        },
    )
    assert p.status_code == 400
    p = analyst.post(
        "/api/v1/research/projects", json={"title": "Grocery demand", "objective": "Understand demand for groceries"}
    ).json()
    linked = analyst.post(f"/api/v1/research/projects/{p['id']}/sources", json={"source_id": src.json()["id"]}).json()
    assert linked["source_links"][0]["source"]["source_type"] == "official"
    assert len(viewer.get("/api/v1/research/sections").json()["sections"]) == 15


def test_competitor_profiles_and_compare(analyst, viewer, town):
    a, b = town["s_100m"].id, town["s_1km"].id
    r = analyst.put(f"/api/v1/competitors/{a}/profile", json={"strengths": ["Long hours", " "], "price_level": 2})
    assert r.json()["strengths"] == ["Long hours"] and r.json()["price_verified"] is False
    cmp = viewer.get("/api/v1/competitors/compare", params=[("ids", a), ("ids", b)]).json()["items"]
    assert [c["business_id"] for c in cmp] == [a, b]
    assert "pricing" in cmp[1]["unavailable"] and cmp[1]["has_profile"] is False
    assert viewer.put(f"/api/v1/competitors/{a}/profile", json={}).status_code == 403


def test_swot_crud(analyst):
    body = {
        "title": "Pharmacy SWOT",
        "subject": "Pharmacy in Tenkasi",
        "strengths": [{"text": "Near hospital", "evidence_type": "calculated"}],
    }
    s = analyst.post("/api/v1/swot", json=body).json()
    assert s["generated_by"] == "analyst"
    bad = analyst.post("/api/v1/swot", json=body | {"threats": [{"text": "x y", "evidence_type": "rumour"}]})
    assert bad.status_code == 400
