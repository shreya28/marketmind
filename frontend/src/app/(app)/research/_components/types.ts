import type { EvidenceType, ResearchProject } from "@/lib/types";

/** GET /research/sections */
export interface SectionsMeta {
  sections: { key: string; title: string }[];
  evidence_types: EvidenceType[];
}

/** GET /research/market-structure */
export interface MarketStructure {
  total: number;
  by_industry: { industry: string; n: number; share_pct: number }[];
  by_category: { industry: string; category: string; n: number; label: string }[];
  by_town: { town: string; n: number }[];
  basis: string;
}

/** Body for POST/PUT /research/projects (ProjectIn). */
export interface ProjectBody {
  title: string;
  objective: string;
  industry: string | null;
  region_id: number | null;
  dimensions: string[];
  status: ResearchProject["status"];
  sections: ResearchProject["sections"];
}

/** Body for POST /sources (SourceIn). */
export interface SourceBody {
  organisation: string;
  title: string;
  url: string | null;
  source_type: string;
  license: string | null;
  publication_date: string | null;
  access_date: string | null;
  geographic_coverage: string | null;
  relevant_figures: string | null;
  verification_status: string;
  notes: string | null;
}

export const STATUS_LABEL: Record<ResearchProject["status"], string> = {
  draft: "Draft",
  in_review: "In review",
  final: "Final",
};

export const STATUS_TONE: Record<ResearchProject["status"], "neutral" | "warning" | "success"> = {
  draft: "neutral",
  in_review: "warning",
  final: "success",
};

export const EVIDENCE_LABEL: Record<string, string> = {
  official: "Official publication",
  verified_primary: "Verified first-hand",
  secondary: "Secondary source",
  calculated: "Calculated",
  ai_generated: "AI-generated",
  unverified: "Unverified",
  assumption: "Assumption",
  open_data: "Open data",
};

export const SOURCE_TYPES: { value: string; label: string }[] = [
  { value: "official", label: "Official publication" },
  { value: "primary", label: "Primary research" },
  { value: "secondary", label: "Secondary source" },
  { value: "open_data", label: "Open data" },
  { value: "user_entered", label: "User entered" },
  { value: "calculated", label: "Calculated" },
  { value: "ai_generated", label: "AI-generated" },
  { value: "demo", label: "Demo" },
];

export const sourceTypeLabel = (v: string) => SOURCE_TYPES.find((s) => s.value === v)?.label ?? v;

export const DIMENSION_SUGGESTIONS = [
  "Demand", "Competition", "Pricing", "Location", "Demographics", "Consumer behaviour", "Supply chain", "Regulation",
];

export function projectBody(p: ResearchProject, patch: Partial<ProjectBody> = {}): ProjectBody {
  return {
    title: p.title,
    objective: p.objective,
    industry: p.industry,
    region_id: p.region_id,
    dimensions: p.dimensions,
    status: p.status,
    sections: p.sections,
    ...patch,
  };
}
