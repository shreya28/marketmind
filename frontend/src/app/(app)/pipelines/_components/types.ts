/** Shapes returned by /database/health (backend/app/services/dbhealth.py). Not in the shared types. */

export type CheckStatus = "ok" | "warning" | "error";

export interface HealthCheck { key: string; label: string; status: CheckStatus; detail: string }

export interface SlowQuery { query: string; calls: number; mean_ms: number; total_ms: number }

export interface Recommendation { action: string; requires_approval: boolean; title: string; why: string }

export interface DuplicatePair { a_id: number; a_name: string; b_id: number; b_name: string; distance_m: number; similarity: number }

export interface DbHealth {
  checked_at: string;
  database_size: string;
  database_bytes: number;
  connections: { total: number; active: number; idle_in_tx: number; max: number };
  migration_revision: string | null;
  tables: { table: string; rows: number; dead_rows: number; seq_scan: number; idx_scan: number | null; size: string }[];
  missing_index_candidates: { table: string; rows: number; seq_scan: number; idx_scan: number | null }[];
  unused_indexes: { table: string; index: string; size: string }[];
  slow_queries: SlowQuery[];
  slow_query_tracking: boolean;
  quality: {
    total_active: number;
    missing: Record<string, number>;
    outside_region: number;
    possible_duplicates: DuplicatePair[];
    stale_verifications: number;
    verification: Record<string, number>;
    completeness_pct: number;
  };
  checks: HealthCheck[];
  recommendations: Recommendation[];
}

/** Actions the backend accepts on POST /database/actions. Anything else (e.g. review_index) is advice only. */
export const SAFE_ACTIONS = new Set(["analyze"]);
export const APPROVAL_ACTIONS = new Set(["archive_duplicates", "vacuum_analyze"]);
