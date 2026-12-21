import type { FeasibilityInputs } from "@/lib/types";

/** Form values are kept as strings so a field can be cleared while typing. */
export type FormValues = { [K in keyof FeasibilityInputs]: string };

export type NumericKey = Exclude<keyof FeasibilityInputs, "business_type" | "location_label">;

export interface FieldDef {
  key: NumericKey;
  label: string;
  kind: "inr" | "pct" | "count";
  hint?: string;
  min?: number;
  max?: number;
  step?: number;
}

export interface Group { title: string; description: string; fields: FieldDef[] }

/**
 * Illustrative defaults for a small neighbourhood supermarket. They exist only so the form runs on first visit;
 * they are not market data and every one is labelled in the UI.
 */
export const DEFAULTS: FormValues = {
  business_type: "Supermarket",
  location_label: "",
  initial_investment: "1500000",
  initial_inventory: "600000",
  monthly_rent: "35000",
  monthly_salaries: "90000",
  monthly_utilities: "15000",
  monthly_marketing: "10000",
  other_monthly_expenses: "8000",
  cogs_pct: "78",
  expected_daily_customers: "150",
  average_transaction_value: "450",
  operating_days_per_month: "30",
  ramp_up_months: "6",
  optimistic_customers_pct: "20",
  optimistic_atv_pct: "10",
  pessimistic_customers_pct: "25",
  pessimistic_atv_pct: "10",
  pessimistic_cost_pct: "10",
};

export const GROUPS: Group[] = [
  {
    title: "One-time costs",
    description: "Money spent before the first sale.",
    fields: [
      { key: "initial_investment", label: "Initial investment", kind: "inr", hint: "Fit-out, equipment and deposits." },
      { key: "initial_inventory", label: "Opening inventory", kind: "inr", hint: "Stock bought before opening." },
    ],
  },
  {
    title: "Monthly costs",
    description: "Fixed costs that do not change with sales.",
    fields: [
      { key: "monthly_rent", label: "Rent", kind: "inr" },
      { key: "monthly_salaries", label: "Salaries", kind: "inr" },
      { key: "monthly_utilities", label: "Utilities", kind: "inr", hint: "Electricity, water, internet." },
      { key: "monthly_marketing", label: "Marketing", kind: "inr" },
      { key: "other_monthly_expenses", label: "Other expenses", kind: "inr" },
      { key: "cogs_pct", label: "Cost of goods", kind: "pct", min: 0.1, max: 99.9, step: 0.5, hint: "Share of each sale spent on the goods sold." },
    ],
  },
  {
    title: "Revenue drivers",
    description: "What a normal month looks like once footfall settles.",
    fields: [
      { key: "expected_daily_customers", label: "Daily customers", kind: "count", min: 1 },
      { key: "average_transaction_value", label: "Average bill value", kind: "inr", min: 1 },
      { key: "operating_days_per_month", label: "Operating days per month", kind: "count", min: 1, max: 31 },
      { key: "ramp_up_months", label: "Ramp-up months", kind: "count", min: 0, max: 24, hint: "Footfall starts at 50% and rises evenly to full over this many months." },
    ],
  },
  {
    title: "Scenario adjustments",
    description: "How far the optimistic and pessimistic cases move from your base figures.",
    fields: [
      { key: "optimistic_customers_pct", label: "Optimistic: more customers", kind: "pct", min: 0, max: 200 },
      { key: "optimistic_atv_pct", label: "Optimistic: higher bill value", kind: "pct", min: 0, max: 200 },
      { key: "pessimistic_customers_pct", label: "Pessimistic: fewer customers", kind: "pct", min: 0, max: 95 },
      { key: "pessimistic_atv_pct", label: "Pessimistic: lower bill value", kind: "pct", min: 0, max: 95 },
      { key: "pessimistic_cost_pct", label: "Pessimistic: higher fixed costs", kind: "pct", min: 0, max: 200 },
    ],
  },
];

const INTEGER_KEYS: NumericKey[] = ["operating_days_per_month", "ramp_up_months"];

/** Convert form strings to the API body. Number parsing only; no financial arithmetic. */
export function toInputs(v: FormValues): FeasibilityInputs {
  const out = { business_type: v.business_type.trim(), location_label: v.location_label.trim() } as FeasibilityInputs;
  for (const g of GROUPS) {
    for (const f of g.fields) {
      const n = Number(v[f.key]);
      (out as unknown as Record<string, number>)[f.key] = INTEGER_KEYS.includes(f.key) ? Math.round(n) : n;
    }
  }
  return out;
}

export function fromInputs(i: FeasibilityInputs): FormValues {
  const out = {} as FormValues;
  for (const k of Object.keys(DEFAULTS) as (keyof FeasibilityInputs)[]) out[k] = String(i[k] ?? "");
  return out;
}
