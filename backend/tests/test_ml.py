import io
import math
import random

import pandas as pd
import pytest

from app.core.errors import InsufficientData
from app.ml import activity, forecast, registry
from app.models.geo import Region
from tests.conftest import CENTER, add_business


def _synthetic_grid(db, region, cells=60, seed=7):
    """TEST-ONLY synthetic dataset: retail counts follow a known function of anchors plus noise."""
    rng = random.Random(seed)
    for i in range(cells):
        lat = CENTER[0] + (i // 10) * 0.006
        lon = CENTER[1] + (i % 10) * 0.006
        schools, banks = rng.randint(0, 3), rng.randint(0, 2)
        for s in range(schools):
            add_business(db, region, f"School {i}-{s}", "school", lat + 0.0001 * s, lon)
        for b in range(banks):
            add_business(db, region, f"Bank {i}-{b}", "bank", lat, lon + 0.0001 * b)
        for r in range(2 * schools + 3 * banks + rng.randint(0, 1)):
            add_business(db, region, f"Shop {i}-{r}", "clothing", lat + 0.00005 * r, lon + 0.00005)
    db.commit()


def test_insufficient_data_is_refused(db, region, town):
    with pytest.raises(InsufficientData) as exc:
        activity.train(db, region, None)
    assert "at least" in exc.value.message


def test_training_uses_held_out_split_and_beats_baseline(db, region):
    _synthetic_grid(db, region)
    out = activity.train(db, region, None)
    m = out["metrics"]
    assert m["n_train"] + m["n_test"] == activity.build_dataset(db, region).shape[0]
    assert m["n_test"] == math.ceil(0.2 * (m["n_train"] + m["n_test"]))
    assert m["test_rmse"] < m["baseline_rmse"]  # signal is real in this synthetic data
    assert {c["algorithm"] for c in out["candidates"]} == {"linear_regression", "random_forest", "gradient_boosting"}
    assert m["feature_importance"][0]["feature"] in ("n_school", "n_bank")


def test_training_is_reproducible_and_versioned(db, region):
    _synthetic_grid(db, region)
    a = activity.train(db, region, None)
    b = activity.train(db, region, None)
    assert b["version"] == a["version"] + 1
    assert a["metrics"]["test_rmse"] == pytest.approx(b["metrics"]["test_rmse"])
    preds = activity.predict_cells(db, region)
    assert preds["model"]["version"] == b["version"]
    assert {c["signal"] for c in preds["cells"]} <= {"below_expected", "as_expected", "above_expected"}


def test_api_train_permissions(viewer, analyst, region, db):
    assert viewer.post(f"/api/v1/ml/activity/train?region_id={region.id}").status_code == 403
    r = analyst.post(f"/api/v1/ml/activity/train?region_id={region.id}")
    assert r.status_code == 422 and r.json()["error"]["code"] == "insufficient_data"


def test_models_are_listed_for_the_chosen_area_only(viewer, db, region):
    madurai = db.query(Region).filter_by(slug="madurai").one()
    meta = dict(task="regression", algorithm="linear_regression", dataset_size=1, features=[], metrics={})
    meta |= dict(candidates=[], limitations=[], data_provenance="calculated")
    for r in (region, madurai):
        registry.save(
            db,
            name="t",
            estimator=None,
            meta={**meta, "dataset_name": r.name, "params": {"region_id": r.id}},
            user_id=None,
        )
    db.commit()
    got = viewer.get("/api/v1/ml/models", params={"region_id": madurai.id}).json()
    assert [m["dataset_name"] for m in got] == [madurai.name]
    everything = viewer.get("/api/v1/ml/models").json()
    assert len(everything) == 2 and all(m["is_active"] for m in everything)  # one active model per area


def _csv(values, start="2021-01-01", freq="MS") -> bytes:
    idx = pd.date_range(start, periods=len(values), freq=freq)
    buf = io.StringIO()
    pd.DataFrame({"month": idx.strftime("%Y-%m-%d"), "sales": values}).to_csv(buf, index=False)
    return buf.getvalue().encode()


def test_forecast_requires_enough_history():
    with pytest.raises(InsufficientData):
        forecast.forecast(forecast.parse_series(_csv(list(range(10)))))


def test_forecast_seasonal_series_beats_naive():
    vals = [100 + 2 * t + 15 * math.sin(2 * math.pi * t / 12) for t in range(48)]
    r = forecast.forecast(forecast.parse_series(_csv(vals)), horizon=6)
    assert len(r["forecast"]) == 6
    assert r["metrics"]["beats_naive"]
    assert "seasonality" in r["algorithm"]
    assert all(f["lower"] <= f["value"] <= f["upper"] for f in r["forecast"])
    # chronological hold-out: every hold-out date is after the training period
    assert r["holdout"][0]["date"] > r["history"][len(r["history"]) - len(r["holdout"]) - 1]["date"]


def test_forecast_api(viewer):
    vals = [50 + t for t in range(24)]
    r = viewer.post("/api/v1/ml/forecast", files={"file": ("s.csv", _csv(vals), "text/csv")}, data={"horizon": "3"})
    assert r.status_code == 200, r.text
    assert r.json()["data_provenance"] == "user_upload"
    irregular = b"date,value\n2021-01-01,1\n2021-01-05,2\n2021-03-09,3\n" * 1
    assert viewer.post("/api/v1/ml/forecast", files={"file": ("s.csv", irregular, "text/csv")}).status_code in (
        400,
        422,
    )
