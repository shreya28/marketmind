/** API contract types (mirror backend Pydantic schemas). */

export type Role = "admin" | "analyst" | "viewer";
export type Verification = "verified" | "unverified" | "needs_review" | "rejected";
export type EvidenceType =
  | "official" | "verified_primary" | "secondary" | "calculated" | "ai_generated" | "unverified" | "assumption"
  | "open_data";

export interface Page<T> { items: T[]; total: number; page: number; page_size: number }

export interface User {
  id: number; email: string; full_name: string; role: Role; is_active: boolean; is_demo: boolean;
  last_login_at: string | null; created_at: string;
}

export interface Source {
  id: number; organisation: string; title: string; url: string | null; source_type: string;
  license: string | null; publication_date: string | null; access_date: string | null;
  geographic_coverage: string | null; relevant_figures: string | null; verification_status: Verification;
  notes: string | null; created_at: string;
}

export interface Region {
  id: number; slug: string; name: string; district: string | null; state: string; country: string;
  center_lat: number; center_lon: number; bbox_south: number; bbox_west: number; bbox_north: number; bbox_east: number;
  kind: "state" | "district"; parent_id: number | null; businesses: number;
}

export interface Category { key: string; industry: string; label: string }
export interface Taxonomy { industries: string[]; categories: Category[] }

export interface Business {
  id: number; name: string; industry: string; category: string; category_label: string;
  description: string | null; address: string | null; locality: string | null; city: string | null;
  state: string | null; postal_code: string | null; phone: string | null; website: string | null;
  opening_hours: string | null; latitude: number; longitude: number; region_id: number | null;
  external_ref: string | null; verification_status: Verification; last_verified_at: string | null;
  status: "active" | "archived"; is_demo: boolean; source: Source | null; missing_fields: string[];
  created_at: string; updated_at: string;
}

export interface DuplicateCandidate { id: number; name: string; category: string; distance_m: number; similarity: number }

export interface MapPoint {
  id: number; name: string; industry: string; category: string; category_label: string;
  latitude: number; longitude: number; verification_status: Verification; is_demo: boolean; locality: string | null;
}

export interface Indicator {
  key: string; label: string; value: number | null; unit: string; level: string | null; explanation: string;
}

export interface NearbyBusiness extends MapPoint { distance_m: number }

export interface LocationAnalysis {
  point: { lat: number; lon: number }; category: string; competitor_categories: string[];
  rings_all: Ring[]; rings_competitors: Ring[]; competitors: NearbyBusiness[]; anchors: NearbyBusiness[];
  industry_mix: { industry: string; n: number }[]; indicators: Indicator[]; caveats: string[];
}
export interface Ring { radius_m: number; count: number; area_km2: number; per_km2: number }

export interface FeasibilityInputs {
  business_type: string; location_label: string; initial_investment: number; initial_inventory: number;
  monthly_rent: number; monthly_salaries: number; monthly_utilities: number; monthly_marketing: number;
  other_monthly_expenses: number; cogs_pct: number; expected_daily_customers: number;
  average_transaction_value: number; operating_days_per_month: number; ramp_up_months: number;
  optimistic_customers_pct: number; optimistic_atv_pct: number; pessimistic_customers_pct: number;
  pessimistic_atv_pct: number; pessimistic_cost_pct: number;
}

export interface ScenarioResult {
  monthly_revenue: number; annual_revenue: number; monthly_cogs: number; monthly_gross_profit: number;
  gross_margin_pct: number; monthly_operating_expenses: number; monthly_operating_profit: number;
  annual_operating_profit: number; operating_margin_pct: number; break_even_monthly_revenue: number;
  break_even_daily_customers: number; break_even_headroom_pct: number; total_investment: number;
  payback_months: number | null; year1_net_cash_flow: number; annual_roi_pct: number;
  expense_breakdown: { name: string; monthly: number }[];
  cash_flow: { month: number; revenue: number; costs: number; net: number; cumulative: number }[];
}

export interface FeasibilityResult {
  scenarios: { optimistic: ScenarioResult; base: ScenarioResult; pessimistic: ScenarioResult };
  sensitivity: { driver: string; label: string; step_pct: number; profit_at_minus: number; profit_at_plus: number; swing: number; base_profit: number }[];
  headline: string; provenance: Record<string, string>; formulas: Record<string, string>; disclaimer: string;
}

export interface FeasibilityAssessment {
  id: number; title: string; business_type: string; location_label: string; region_id: number | null;
  latitude: number | null; longitude: number | null; inputs: FeasibilityInputs; results: FeasibilityResult; created_at: string;
}

export interface SwotItem { text: string; evidence_type: EvidenceType; basis?: string | null }
export interface Swot {
  id: number; title: string; subject: string; region_id: number | null; strengths: SwotItem[]; weaknesses: SwotItem[];
  opportunities: SwotItem[]; threats: SwotItem[]; generated_by: string; agent_run_id: number | null;
  created_at: string; updated_at: string;
}

export interface ResearchProject {
  id: number; title: string; objective: string; industry: string | null; region_id: number | null;
  dimensions: string[]; status: "draft" | "in_review" | "final";
  sections: Record<string, { content: string; evidence_type: EvidenceType }>;
  source_links: { id: number; source: Source; note: string | null }[]; created_at: string; updated_at: string;
}

export interface CompetitorProfile {
  business_id: number; name: string; category: string; category_label: string; locality: string | null;
  latitude: number; longitude: number; verification_status: Verification; phone: string | null; website: string | null;
  opening_hours: string | null; online_presence: Record<string, unknown>; strengths: string[]; weaknesses: string[];
  products_services: string[]; price_level: number | null; price_verified: boolean;
  positioning_value: number | null; positioning_range: number | null; notes: string | null; has_profile: boolean;
  unavailable: string[];
}

export interface MLModel {
  id: number; name: string; version: number; task: string; algorithm: string; dataset_name: string;
  dataset_size: number; training_period: string | null; features: string[];
  metrics: Record<string, number> & { feature_importance?: { feature: string; importance: number }[] };
  candidates: { algorithm: string; cv_rmse_mean: number; cv_rmse_std: number }[]; limitations: string[];
  data_provenance: string; is_active: boolean; created_at: string;
}

export interface ForecastResult {
  algorithm: string; observations: number; missing_values_interpolated: number; frequency: string;
  training_period: string; metrics: { holdout_points: number; mae: number; rmse: number; naive_mae: number; beats_naive: boolean };
  history: { date: string; value: number }[]; holdout: { date: string; actual: number; predicted: number }[];
  forecast: { date: string; value: number; lower: number; upper: number }[]; limitations: string[];
  data_provenance: string; dataset: string;
}

export interface DocumentItem {
  id: number; title: string; filename: string; content_type: string; size_bytes: number;
  status: "processing" | "ready" | "failed"; page_count: number | null; chunk_count: number;
  embedding_model: string | null; error: string | null; created_at: string;
}

export interface Citation { n: number; document_id: number; document_title: string; locator: string; page: number | null; chunk_id: number; excerpt: string }
export interface AskResult {
  answer: string; citations: Citation[]; grounded: boolean; backend: string;
  passages: { chunk_id: number; document_id: number; document_title: string; locator: string; score: number; vector_sim: number | null; text_rank: number | null; excerpt: string }[];
}

export interface AgentStep {
  seq: number; agent: string; agent_label: string; action: string; status: string; tool: string | null;
  input: Record<string, unknown>; output: Record<string, unknown>; error: string | null; duration_ms: number; created_at: string;
}
export interface AgentResult {
  headline: string; ai_summary: string | null; verified_facts: string[]; estimates: string[]; assumptions: string[];
  recommendations: string[]; warnings: string[]; artifacts: { feasibility_id?: number; swot_id?: number; report_id?: number; approval_id?: number };
  llm_backend: string; citations: Citation[];
}
export interface AgentRun {
  id: number; request: string; intent: string | null; status: "queued" | "running" | "succeeded" | "failed" | "needs_approval";
  plan: string[]; result: AgentResult | Record<string, never>; final_answer: string | null; llm_backend: string | null;
  error: string | null; started_at: string; finished_at: string | null; steps?: AgentStep[];
}

export interface ReportSection {
  key: string; title: string; evidence: string; evidence_label: string; paragraphs: string[];
  tables: { title: string; columns: string[]; rows: (string | number)[][] }[];
  charts: { type: "bar" | "line" | "pie"; title: string; labels: string[]; series: { name: string; values: number[] }[] }[];
  edited?: boolean;
}
export interface ReportContent {
  subtitle?: string; summary: string[]; sections: ReportSection[]; report_type_label: string; generated_at: string;
  references: { organisation: string; title: string; url: string | null; publication_date: string | null; access_date: string | null; source_type: string; verification_status: string; license?: string | null }[];
  limitations: string[];
}
export interface Report {
  id: number; title: string; report_type: string; params: Record<string, unknown>; content: ReportContent;
  version: number; status: string; created_at: string; updated_at: string;
}
export interface ReportType { key: string; label: string; params: string[] }

export interface PipelineRun {
  id: number; status: "running" | "succeeded" | "failed" | "partial"; triggered_by: string; attempt: number;
  records_processed: number; records_inserted: number; records_updated: number; records_rejected: number;
  errors: { record: string; reason: string }[]; log: string[]; error_message: string | null;
  started_at: string; finished_at: string | null; duration_ms: number | null; params: Record<string, unknown>;
}
export interface Pipeline {
  id: number; key: string; name: string; description: string; data_source: string; schedule: string | null;
  max_retries: number; total_runs: number; failed_runs: number; last_run: PipelineRun | null;
}

export interface Approval {
  id: number; kind: string; title: string; description: string; payload: Record<string, unknown>; risk: string;
  status: "pending" | "approved" | "rejected" | "executed" | "failed"; requested_by: string; decided_by: number | null;
  decided_at: string | null; outcome: string | null; created_at: string;
}

export interface AuditEntry {
  id: number; user_id: number | null; user_email: string | null; action: string; entity_type: string;
  entity_id: string | null; summary: string; details: Record<string, unknown>; ip_address: string | null; created_at: string;
}

export interface AIStatus {
  chat_backend: string; embedding_backend: string; ollama_url: string; ollama_models: string[];
  external_provider_configured: boolean; fallback: string;
}
