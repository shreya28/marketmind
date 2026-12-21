"""Time-series forecasting for user-supplied series (sales, footfall, prices).

Evaluation is chronological: the last 20% of observations are held out, and the model must beat a
naive last-value baseline to be reported as useful.
"""

import io
import math
import warnings

import numpy as np
import pandas as pd
from statsmodels.tsa.holtwinters import ExponentialSmoothing

from app.core.errors import AppError, InsufficientData

MIN_OBS = 18


def parse_series(csv_bytes: bytes, date_col: str | None = None, value_col: str | None = None) -> pd.Series:
    try:
        df = pd.read_csv(io.BytesIO(csv_bytes))
    except Exception as exc:
        raise AppError("Could not read the CSV file.", code="invalid_file") from exc
    if df.shape[1] < 2:
        raise AppError("The CSV needs a date column and a numeric value column.", code="invalid_file")
    date_col = date_col or df.columns[0]
    value_col = value_col or df.columns[1]
    if date_col not in df or value_col not in df:
        raise AppError("Column not found in CSV.", code="invalid_file")
    s = pd.Series(
        pd.to_numeric(df[value_col], errors="coerce").values, index=pd.to_datetime(df[date_col], errors="coerce")
    )
    s = s[s.index.notna()].sort_index()
    s = s[~s.index.duplicated(keep="last")]
    return s


def _freq(s: pd.Series) -> tuple[str, int]:
    f = pd.infer_freq(s.index) if len(s) >= 3 else None
    if f and f.startswith(("M", "ME", "MS")):
        return "MS", 12
    if f and f.startswith("W"):
        return "W", 52
    if f and f.startswith("Q"):
        return "QS", 4
    if f == "D":
        return "D", 7
    raise AppError("Dates must be regular (daily, weekly, monthly or quarterly).", code="irregular_series")


def forecast(s: pd.Series, horizon: int = 6) -> dict:
    missing = int(s.isna().sum())
    s = s.interpolate(limit_direction="both")
    if len(s) < MIN_OBS:
        raise InsufficientData(
            f"{len(s)} observations provided; at least {MIN_OBS} are needed to hold out a "
            "test period and still fit a model.",
            details={"observations": len(s)},
        )
    freq, season = _freq(s)
    s = s.asfreq(freq).interpolate(limit_direction="both")
    n_test = max(3, int(len(s) * 0.2))
    train, test = s.iloc[:-n_test], s.iloc[-n_test:]
    use_season = len(train) >= 2 * season

    def fit(series):
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            return ExponentialSmoothing(
                series,
                trend="add",
                damped_trend=True,
                seasonal="add" if use_season else None,
                seasonal_periods=season if use_season else None,
            ).fit()

    m = fit(train)
    pred = m.forecast(n_test)
    naive = np.repeat(train.iloc[-1], n_test)
    mae = float(np.mean(np.abs(test.values - pred.values)))
    rmse = float(math.sqrt(np.mean((test.values - pred.values) ** 2)))
    naive_mae = float(np.mean(np.abs(test.values - naive)))
    final = fit(s)
    fc = final.forecast(horizon)
    resid_sd = float(np.std(final.resid, ddof=1))
    steps = np.arange(1, horizon + 1)
    band = 1.96 * resid_sd * np.sqrt(steps)
    return {
        "algorithm": "Holt-Winters exponential smoothing"
        + (" (additive seasonality)" if use_season else " (damped trend, no seasonality)"),
        "observations": len(s),
        "missing_values_interpolated": missing,
        "frequency": freq,
        "training_period": f"{s.index[0].date()} to {s.index[-1].date()}",
        "metrics": {
            "holdout_points": n_test,
            "mae": round(mae, 3),
            "rmse": round(rmse, 3),
            "naive_mae": round(naive_mae, 3),
            "beats_naive": mae < naive_mae,
        },
        "history": [{"date": str(d.date()), "value": round(float(v), 3)} for d, v in s.items()],
        "holdout": [
            {"date": str(d.date()), "actual": round(float(a), 3), "predicted": round(float(p), 3)}
            for d, a, p in zip(test.index, test.values, pred.values, strict=True)
        ],
        "forecast": [
            {
                "date": str(d.date()),
                "value": round(float(v), 3),
                "lower": round(float(v - b), 3),
                "upper": round(float(v + b), 3),
            }
            for d, v, b in zip(fc.index, fc.values, band, strict=True)
        ],
        "limitations": [
            "Assumes past patterns continue; it cannot anticipate shocks, policy changes or new competitors.",
            "Intervals are approximate (residual-based, widening with the horizon).",
        ]
        + ([] if mae < naive_mae else ["Did not beat the naive baseline on the hold-out period: low confidence."]),
    }
