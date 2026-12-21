"use client";

import { CircleCheck, CircleX, Hourglass, ShieldAlert } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/misc";
import { duration } from "@/lib/format";
import type { AgentResult, AgentRun } from "@/lib/types";

export type RunStatus = AgentRun["status"];


export function isActive(status: string): boolean {
  return status === "queued" || status === "running";
}

export function RunStatusBadge({ status }: { status: string }) {
  switch (status) {
    case "queued":
      return <Badge><Hourglass />Queued</Badge>;
    case "running":
      return <Badge tone="primary"><Spinner className="size-3 border-[1.5px]" />Running</Badge>;
    case "succeeded":
      return <Badge tone="success"><CircleCheck />Completed</Badge>;
    case "needs_approval":
      return <Badge tone="warning"><ShieldAlert />Needs approval</Badge>;
    case "failed":
      return <Badge tone="danger"><CircleX />Failed</Badge>;
    default:
      return <Badge>{status}</Badge>;
  }
}

export function runDuration(run: Pick<AgentRun, "started_at" | "finished_at" | "status">): string {
  if (!run.finished_at) return isActive(run.status) ? "In progress" : "—";
  return duration(new Date(run.finished_at).getTime() - new Date(run.started_at).getTime());
}

const INTENTS: Record<string, string> = {
  feasibility: "Feasibility",
  competitor_analysis: "Competitor analysis",
  swot: "SWOT",
  location_comparison: "Location comparison",
  market_research: "Market research",
  document_question: "Document question",
  database_health: "Database health",
  report: "Report",
};

export function intentLabel(intent: string | null): string {
  if (!intent) return "Not classified yet";
  return INTENTS[intent] ?? intent.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

/** The result is `{}` until the run has been synthesised. */
export function hasResult(result: AgentRun["result"]): result is AgentResult {
  return !!result && typeof (result as AgentResult).headline === "string";
}

/** Descriptions for the agent catalogue. The API returns keys and labels only; these describe what each one does in backend/app/agents/graph.py. */
export const AGENT_DESCRIPTIONS: Record<string, string> = {
  supervisor: "Reads the request, works out what is being asked, chooses which specialists to run and in what order, then combines their findings into one answer.",
  research: "Searches recorded sources and uploaded documents for passages relevant to the request, with citations. Answers document questions directly.",
  data_collection: "Counts directory businesses in the competing categories for the region.",
  data_validation: "Checks how much of the regional data is analyst-verified, where it came from and whether demo records are present, and raises warnings.",
  market_analysis: "Summarises the market structure: the mix of industries, categories and towns in the directory.",
  geographic: "Runs a spatial analysis around each named location: nearby competitors, footfall anchors and density indicators.",
  competitor: "Lists competitors in the category with any analyst profiles. Does not invent market share or revenue.",
  financial: "Runs the deterministic feasibility model with optimistic, base and pessimistic scenarios. Inputs not stated in the request are filled with labelled assumptions.",
  ml: "Asks the commercial activity model how many retail and food businesses an area would be expected to have, if a trained model exists.",
  swot: "Drafts a SWOT from the other agents' findings, with each point labelled by the kind of evidence behind it.",
  report: "Assembles the findings into a report in Report Studio for review and export.",
  database: "Checks database health and data quality. Proposes clean-ups as approval requests; it never changes data on its own.",
};

export interface Catalog {
  agents: { key: string; label: string }[];
  tools: { name: string; description: string; schema: Record<string, unknown> }[];
}
