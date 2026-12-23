# ML pipeline documentation

Two models, both classical and small, chosen because the data is small. Code: `backend/app/ml/`.

## 1. Commercial activity model (`activity.py`)

**Question it answers:** given what else is in a ~500 m area (schools, clinics, banks, bus stops and so on), how many
retail and food businesses would we expect there? Cells well below the expectation may be under-served; cells well
above it may be crowded.

```mermaid
flowchart LR
  B[(businesses<br/>active, non-demo)] --> G[Snap to 500 m grid<br/>EPSG:3857]
  G --> F[Features per cell:<br/>11 anchor counts +<br/>distance to region centre]
  G --> T[Target: Retail + Food & Hospitality<br/>count, log1p]
  F & T --> S{≥ 40 cells?}
  S -- no --> X[422 insufficient_data]
  S -- yes --> SPLIT[80/20 split, seed fixed]
  SPLIT --> CV[5-fold CV on train only:<br/>linear regression, random forest,<br/>gradient boosting]
  CV --> BEST[Lowest CV RMSE refit on train]
  BEST --> EV[Test MAE, RMSE, R²<br/>vs mean baseline]
  EV --> PI[Permutation importance<br/>on test split]
  PI --> REG[(Registry: joblib artefact,<br/>SHA-256, metrics, limitations,<br/>new version active)]
```

| Item | Value |
| --- | --- |
| Unit | ~500 m grid cell containing at least one mapped business |
| Features | `n_school`, `n_college`, `n_hospital`, `n_clinic`, `n_pharmacy`, `n_bank`, `n_atm`, `n_transport`, `n_public_service`, `n_place_of_worship`, `n_fuel`, `dist_center_km` |
| Target | Count of Retail + Food & Hospitality businesses; fitted on a `log1p` scale through `TransformedTargetRegressor`, so predictions and all metrics are in businesses per cell |
| Candidates | Linear regression (scaled), random forest (300 trees), histogram gradient boosting (depth 4) |
| Selection | Lowest mean 5-fold CV RMSE on the training split; the test split is never seen during selection |
| Baseline | `DummyRegressor(strategy="mean")`; if the model does not beat it on the test split, the first limitation says "do not rely on it" |
| Signal | A cell is `below_expected` / `above_expected` when its residual is more than one test RMSE from zero |
| Minimum data | 40 cells, else `422 insufficient_data` |
| Reproducibility | Fixed seed; tests check that two trainings give the same metrics and a new version number |

**One model per study area.** Each district, and the state as a whole, has its own active model; an area with none
shows no predictions until one is trained for it.

**Current result (Tenkasi, trained 2026-12-21 11:16 IST, on the earlier 568-business extract; not retrained since the
Tamil Nadu import, and no other area has been trained yet):** version 1, gradient boosting, 237 cells (189 train,
48 test).

| Metric (48 held-out cells) | Model | Mean baseline |
| --- | --- | --- |
| Mean absolute error | 0.459 | 0.578 |
| Root mean squared error | 1.064 | 1.045 |
| R² | −0.038 | 0.000 |

The model is closer on typical cells (lower MAE) but worse on the few cells with many shops (higher RMSE, negative
R²). The platform's rule is RMSE against the baseline, so **it counts as not beating the baseline.** The Predictive
analytics page shows "Does not beat the mean baseline… Do not rely on its predictions", and the agents do not use its
estimate. With only OpenStreetMap data, anchor counts explain little of how many shops a cell has; population or
footfall data is the most likely improvement.

Note: training always makes the new version active, even when it fails the baseline. Its limitations say not to rely
on it, and the agents check, but a person reading the predictions table must read that warning.
[CONFIRM: whether failing models should be stored inactive instead]

## 2. Time-series forecast (`forecast.py`)

For a user's own series (monthly sales, footfall counts), uploaded as CSV with a date and a value column.

| Item | Value |
| --- | --- |
| Frequency | Inferred: daily (season 7), weekly (52), monthly (12) or quarterly (4); irregular dates are refused |
| Minimum | 18 observations |
| Hold-out | Last 20% of points (at least 3) |
| Model | Holt-Winters exponential smoothing, additive seasonality if the training part has two full seasons, otherwise damped trend |
| Baseline | Naive last value; the result says whether the model beats it, and adds a low-confidence warning if not |
| Interval | ±1.96 × residual SD × √steps, labelled "approx." because residuals are not checked for normality |
| Gaps | Missing values are interpolated and the count is reported |

## Registry

`ml_models` stores name, version, algorithm, features, dataset name and size, metrics, all candidates' CV scores,
limitations, the artefact path and its SHA-256. Artefacts are written to `STORAGE_DIR/models/` only by the service,
which is why loading them with joblib is acceptable. Never load a model file from elsewhere.

## Tests

`tests/test_ml.py`: refuses too little data, uses a held-out split and beats the baseline on synthetic data with a
real signal, is reproducible and versioned, enforces roles on training, refuses short series, beats naive on a
seasonal series, and the forecast API. `tests/test_agents.py`: the agent ignores a model that fails its baseline.
