"""Commercial-activity model.

Question: given the civic and service anchors in a ~500 m grid cell (schools, banks, transport, clinics…),
how many retail and food businesses would we expect there? Cells with far fewer than expected can be
candidate gaps; cells with far more are saturated. Trained on real directory data only.
"""

import math

import numpy as np
import pandas as pd
from sklearn.compose import TransformedTargetRegressor
from sklearn.dummy import DummyRegressor
from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import KFold, cross_val_score, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.errors import InsufficientData
from app.ml import registry
from app.models.geo import Region

MODEL_NAME = "commercial_activity"
CELL_M = 500
MIN_CELLS = 40
TARGET_INDUSTRIES = ("Retail", "Food & Hospitality")
ANCHORS = [
    "school",
    "college",
    "hospital",
    "clinic",
    "pharmacy",
    "bank",
    "atm",
    "transport",
    "public_service",
    "place_of_worship",
    "fuel",
]
FEATURES = [f"n_{a}" for a in ANCHORS] + ["dist_center_km"]
SEED = 42


def build_dataset(db: Session, region: Region, *, exclude_demo: bool = True) -> pd.DataFrame:
    rows = (
        db.execute(
            text("""
        SELECT ST_X(ST_SnapToGrid(ST_Transform(geog::geometry, 3857), :cell)) AS gx,
               ST_Y(ST_SnapToGrid(ST_Transform(geog::geometry, 3857), :cell)) AS gy,
               category, industry, region_id
        FROM businesses
        WHERE status='active'
          AND region_id = ANY(ARRAY(SELECT unnest(region_scope(:rid)))) AND (NOT :xdemo OR NOT is_demo)
    """),
            {"cell": CELL_M, "rid": region.id, "xdemo": exclude_demo},
        )
        .mappings()
        .all()
    )
    if not rows:
        return pd.DataFrame(columns=["gx", "gy", *FEATURES, "target"])
    df = pd.DataFrame(rows)
    df["is_target"] = df["industry"].isin(TARGET_INDUSTRIES)
    g = df.groupby(["gx", "gy"])
    out = pd.DataFrame({"target": g["is_target"].sum()})
    for a in ANCHORS:
        out[f"n_{a}"] = (df["category"] == a).groupby([df["gx"], df["gy"]]).sum().astype(int)
    out["region_id"] = g["region_id"].first()
    out = out.reset_index()
    # Distance to the centre of the cell's own district, so the feature means the same thing state-wide.
    centres = {r.id: (r.center_lon, r.center_lat) for r in db.scalars(select(Region))}
    lon = out["region_id"].map(lambda i: centres[i][0]).astype(float)
    lat = out.pop("region_id").map(lambda i: centres[i][1]).astype(float)
    cx = lon * 20037508.34 / 180
    cy = np.log(np.tan((90 + lat) * math.pi / 360)) * 6378137
    out["dist_center_km"] = np.hypot(out["gx"] - cx, out["gy"] - cy) / 1000
    return out


def _candidates():
    return {
        "linear_regression": Pipeline(
            [("impute", SimpleImputer()), ("scale", StandardScaler()), ("model", LinearRegression())]
        ),
        "random_forest": Pipeline(
            [
                ("impute", SimpleImputer()),
                ("model", RandomForestRegressor(n_estimators=300, min_samples_leaf=2, random_state=SEED, n_jobs=-1)),
            ]
        ),
        "gradient_boosting": Pipeline(
            [
                ("impute", SimpleImputer()),
                (
                    "model",
                    HistGradientBoostingRegressor(max_depth=4, learning_rate=0.05, max_iter=300, random_state=SEED),
                ),
            ]
        ),
    }


def train(db: Session, region: Region, user_id: int | None) -> dict:
    df = build_dataset(db, region)
    if len(df) < MIN_CELLS:
        raise InsufficientData(
            f"Only {len(df)} grid cells with mapped businesses exist for {region.name}; at least {MIN_CELLS} "
            "are needed for a reliable model. Load more business data first.",
            details={"cells": len(df), "required": MIN_CELLS},
        )
    X, y = df[FEATURES].astype(float), df["target"].astype(float)
    # Hold-out split happens FIRST; cross-validation and model selection only ever see the training part.
    X_tr, X_te, y_tr, y_te = train_test_split(X, y, test_size=0.2, random_state=SEED)
    cv = KFold(n_splits=5, shuffle=True, random_state=SEED)
    results = []
    for name, pipe in _candidates().items():
        est = TransformedTargetRegressor(regressor=pipe, func=np.log1p, inverse_func=np.expm1)
        scores = cross_val_score(est, X_tr, y_tr, cv=cv, scoring="neg_root_mean_squared_error")
        results.append(
            {
                "algorithm": name,
                "cv_rmse_mean": float(-scores.mean()),
                "cv_rmse_std": float(scores.std()),
                "estimator": est,
            }
        )
    best = min(results, key=lambda r: r["cv_rmse_mean"])
    model = best["estimator"].fit(X_tr, y_tr)
    pred = np.clip(model.predict(X_te), 0, None)
    baseline = DummyRegressor(strategy="mean").fit(X_tr, y_tr).predict(X_te)
    metrics = {
        "test_mae": float(mean_absolute_error(y_te, pred)),
        "test_rmse": float(math.sqrt(mean_squared_error(y_te, pred))),
        "test_r2": float(r2_score(y_te, pred)),
        "baseline_mae": float(mean_absolute_error(y_te, baseline)),
        "baseline_rmse": float(math.sqrt(mean_squared_error(y_te, baseline))),
        "cv_rmse_mean": best["cv_rmse_mean"],
        "cv_rmse_std": best["cv_rmse_std"],
        "n_train": len(X_tr),
        "n_test": len(X_te),
    }
    importances = _importances(model, X_te, y_te)
    limitations = [
        "Trained on businesses mapped in OpenStreetMap and this directory; unmapped businesses lower the targets.",
        f"Unit of analysis is a ~{CELL_M} m grid cell; results do not describe individual sites.",
        "No population, income or footfall data is used, so it measures association, not demand.",
        f"{'Small dataset' if len(df) < 1000 else 'Dataset'} of {len(df)} cells; treat predictions as indicative.",
    ]
    if metrics["test_rmse"] >= metrics["baseline_rmse"]:
        limitations.insert(0, "The model does not beat a simple average on held-out data; do not rely on it.")
    m = registry.save(
        db,
        name=MODEL_NAME,
        estimator=model,
        user_id=user_id,
        meta={
            "task": "regression",
            "algorithm": best["algorithm"],
            "dataset_name": f"{region.name}: retail & food businesses per {CELL_M} m cell",
            "dataset_size": len(df),
            "training_period": "snapshot (no time dimension)",
            "features": FEATURES,
            "metrics": metrics | {"feature_importance": importances},
            "candidates": [{k: v for k, v in r.items() if k != "estimator"} for r in results],
            "limitations": limitations,
            "data_provenance": "open_data",
            "params": {"region_id": region.id, "cell_m": CELL_M, "seed": SEED, "target_transform": "log1p"},
        },
    )
    return {
        "model_id": m.id,
        "version": m.version,
        "algorithm": m.algorithm,
        "metrics": m.metrics,
        "candidates": m.candidates,
        "limitations": limitations,
    }


def _importances(model, X_te, y_te) -> list[dict]:
    from sklearn.inspection import permutation_importance

    r = permutation_importance(
        model, X_te, y_te, n_repeats=10, random_state=SEED, scoring="neg_root_mean_squared_error"
    )
    pairs = sorted(zip(FEATURES, r.importances_mean, strict=True), key=lambda p: p[1], reverse=True)
    return [{"feature": f, "importance": round(float(v), 4)} for f, v in pairs]


def predict_cells(db: Session, region: Region) -> dict:
    meta, model = registry.load_active(db, MODEL_NAME, region.id)
    df = build_dataset(db, region)
    if df.empty:
        raise InsufficientData("No mapped businesses in this region.")
    df["expected"] = np.clip(model.predict(df[FEATURES].astype(float)), 0, None)
    df["residual"] = df["target"] - df["expected"]
    lon = df["gx"] * 180 / 20037508.34
    lat = np.degrees(2 * np.arctan(np.exp(df["gy"] / 6378137)) - np.pi / 2)
    df["lat"], df["lon"] = lat, lon
    rmse = meta.metrics.get("test_rmse", 1.0)
    df["signal"] = np.where(
        df["residual"] < -rmse, "below_expected", np.where(df["residual"] > rmse, "above_expected", "as_expected")
    )
    cols = ["lat", "lon", "target", "expected", "residual", "signal"]
    return {
        "model": {"id": meta.id, "version": meta.version, "algorithm": meta.algorithm},
        "threshold": rmse,
        "cells": df[cols].round(3).sort_values("residual").to_dict(orient="records"),
    }
