/** Response shapes for the ML endpoints that are not in `@/lib/types`. Mirrors backend/app/ml/activity.py. */

export type CellSignal = "below_expected" | "as_expected" | "above_expected";

export interface PredictedCell {
  lat: number;
  lon: number;
  /** Observed retail + food businesses in the cell. */
  target: number;
  /** Model estimate for the cell. */
  expected: number;
  /** Observed minus expected. */
  residual: number;
  signal: CellSignal;
}

export interface ActivityPredictions {
  model: { id: number; version: number; algorithm: string };
  /** Held-out test RMSE of the active model; residuals beyond it are flagged. */
  threshold: number;
  cells: PredictedCell[];
}

export interface ActivityDataset {
  rows: number;
  required: number;
  features: string[];
  target: string;
  cell_m: number;
}

export interface TrainResult {
  model_id: number;
  version: number;
  algorithm: string;
}

const ANCHOR_LABELS: Record<string, string> = {
  n_school: "Schools",
  n_college: "Colleges",
  n_hospital: "Hospitals",
  n_clinic: "Clinics",
  n_pharmacy: "Pharmacies",
  n_bank: "Banks",
  n_atm: "ATMs",
  n_transport: "Transport stops",
  n_public_service: "Public services",
  n_place_of_worship: "Places of worship",
  n_fuel: "Fuel stations",
  dist_center_km: "Distance from region centre (km)",
};

export function featureLabel(key: string): string {
  return ANCHOR_LABELS[key] ?? key.replace(/^n_/, "").replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

const ALGORITHMS: Record<string, string> = {
  linear_regression: "Linear regression",
  random_forest: "Random forest",
  gradient_boosting: "Gradient boosting",
};

export function algorithmLabel(key: string): string {
  return ALGORITHMS[key] ?? key.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}
