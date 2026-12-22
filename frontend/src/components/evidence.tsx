import { BadgeCheck, Calculator, CircleDashed, FileQuestion, Landmark, Map, Sparkles, Quote, CircleAlert, CircleCheck, CircleSlash } from "lucide-react";

import type { EvidenceType, Verification } from "@/lib/types";

import { Badge } from "./ui/badge";
import { Tooltip } from "./ui/misc";

const EVIDENCE: Record<string, { label: string; tone: "primary" | "sage" | "ochre" | "neutral" | "warning" | "outline" | "success"; icon: typeof Landmark; hint: string }> = {
  official: { label: "Official", tone: "success", icon: Landmark, hint: "From a government or statutory publication, with a citation." },
  verified_primary: { label: "Verified", tone: "success", icon: BadgeCheck, hint: "Checked first-hand by a team member." },
  open_data: { label: "Open data", tone: "primary", icon: Map, hint: "From an open dataset such as OpenStreetMap. Community-maintained; coverage can be incomplete." },
  secondary: { label: "Secondary", tone: "sage", icon: Quote, hint: "From a published secondary source. Check the citation before relying on it." },
  calculated: { label: "Calculated", tone: "primary", icon: Calculator, hint: "Computed deterministically from the inputs and data shown. Not an LLM output." },
  ai_generated: { label: "AI-generated", tone: "ochre", icon: Sparkles, hint: "Written by a language model from the evidence shown. Review before use." },
  assumption: { label: "Assumption", tone: "warning", icon: CircleDashed, hint: "An input you or the system assumed. Replace it with a sourced figure where possible." },
  unverified: { label: "Unverified", tone: "neutral", icon: FileQuestion, hint: "Not yet checked against a reliable source." },
};

export function EvidenceBadge({ type, className }: { type: EvidenceType | string; className?: string }) {
  const e = EVIDENCE[type] ?? EVIDENCE.unverified;
  const Icon = e.icon;
  return (
    <Tooltip content={e.hint}>
      <span className={className} data-scout-react="evidence">
        <Badge tone={e.tone}><Icon />{e.label}</Badge>
      </span>
    </Tooltip>
  );
}

const VERIFY = {
  verified: { label: "Verified", tone: "success" as const, icon: CircleCheck },
  unverified: { label: "Unverified", tone: "neutral" as const, icon: CircleDashed },
  needs_review: { label: "Needs review", tone: "warning" as const, icon: CircleAlert },
  rejected: { label: "Rejected", tone: "danger" as const, icon: CircleSlash },
};

export function VerificationBadge({ status }: { status: Verification }) {
  const v = VERIFY[status] ?? VERIFY.unverified;
  const Icon = v.icon;
  return <Badge tone={v.tone}><Icon />{v.label}</Badge>;
}

export function DemoBadge() {
  return (
    <Tooltip content="Synthetic record for demonstration. Not a real business.">
      <span><Badge tone="ochre">Demo</Badge></span>
    </Tooltip>
  );
}
