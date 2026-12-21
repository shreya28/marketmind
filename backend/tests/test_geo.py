import pytest

from tests.conftest import CENTER


def test_nearby_distances_are_metric(viewer, town):
    r = viewer.get(
        "/api/v1/geo/nearby", params={"lat": CENTER[0], "lon": CENTER[1], "radius_m": 1500, "category": "supermarket"}
    ).json()["results"]
    names = [x["name"] for x in r]
    assert names == ["Alpha Supermarket", "Beta Supermarket"]  # 3 km one excluded
    assert r[0]["distance_m"] == pytest.approx(99.5, abs=2)  # 0.0009 deg latitude
    assert r[1]["distance_m"] == pytest.approx(995, abs=10)


def test_location_analysis_rings_and_indicators(viewer, town):
    r = viewer.post(
        "/api/v1/geo/location-analysis",
        json={"lat": CENTER[0], "lon": CENTER[1], "category": "supermarket", "radii_m": [500, 2000, 5000]},
    )
    a = r.json()
    comp = {x["radius_m"]: x["count"] for x in a["rings_competitors"]}
    assert comp == {500: 1, 2000: 2, 5000: 3}
    ind = {i["key"]: i for i in a["indicators"]}
    assert ind["nearest_competitor"]["value"] == pytest.approx(99.5, abs=2)
    assert ind["anchors"]["value"] == 2  # school + bank
    assert a["caveats"]


def test_points_density_and_compare(viewer, town, region):
    pts = viewer.get("/api/v1/geo/points", params={"region_id": region.id}).json()
    assert pts["count"] == 6 and "OpenStreetMap" in pts["attribution"]
    cells = viewer.get("/api/v1/geo/density", params={"region_id": region.id, "cell_m": 5000}).json()["cells"]
    assert sum(c["count"] for c in cells) == 6
    r = viewer.post(
        "/api/v1/geo/compare",
        json={
            "category": "supermarket",
            "radius_m": 1500,
            "locations": [
                {"label": "Centre", "lat": CENTER[0], "lon": CENTER[1]},
                {"label": "North", "lat": CENTER[0] + 0.027, "lon": CENTER[1]},
            ],
        },
    ).json()
    comp = [next(i["value"] for i in loc["indicators"] if i["key"] == "competition") for loc in r["locations"]]
    assert comp == [2, 1]


def test_coverage_gaps(viewer, db, region, town):
    from tests.conftest import add_business

    for i in range(6):  # an active area with no supermarket, ~5.5 km south
        add_business(db, region, f"Shop {i}", "clothing", CENTER[0] - 0.05 + i * 0.0001, CENTER[1])
    db.commit()
    gaps = viewer.get("/api/v1/geo/gaps", params={"region_id": region.id, "category": "supermarket"}).json()["cells"]
    assert len(gaps) == 1 and gaps[0]["activity"] == 6
