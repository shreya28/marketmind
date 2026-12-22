/**
 * Scout's knowledge in the browser. knowledge.json is generated from README.md and docs/ by
 * backend/scripts/build_scout_knowledge.py; never edit it by hand.
 */
import type { Role } from "@/lib/types";

import data from "./knowledge.json";

export interface Panel { key: string; title: string; what: string }
export interface ModuleInfo {
  key: string; title: string; route: string; role: Role; summary: string; detail: string;
  detail_sources: string[]; panels: Panel[];
}
export interface EvidenceInfo { label: string; meaning: string }

export const MODULES = data.modules as ModuleInfo[];
export const EVIDENCE = data.evidence as Record<string, EvidenceInfo>;
export const MODULE_KEYS = MODULES.map((m) => m.key);
export const PANEL_KEYS = MODULES.flatMap((m) => m.panels.map((p) => p.key));

const RANK: Record<Role, number> = { viewer: 1, analyst: 2, admin: 3 };
export const canOpen = (role: Role | undefined, m: ModuleInfo) => !!role && RANK[role] >= RANK[m.role];

export function moduleByKey(key: string): ModuleInfo | undefined {
  return MODULES.find((m) => m.key === key);
}

/** Which module a path belongs to: the longest matching route wins ("/" only matches exactly). */
export function moduleForPath(pathname: string): ModuleInfo | undefined {
  const clean = pathname.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  if (clean === "/") return moduleByKey("overview");
  return MODULES.filter((m) => m.route !== "/" && (clean === m.route || clean.startsWith(`${m.route}/`)))
    .sort((a, b) => b.route.length - a.route.length)[0];
}

export function panelByKey(key: string): (Panel & { module: ModuleInfo }) | undefined {
  for (const m of MODULES) {
    const p = m.panels.find((x) => x.key === key);
    if (p) return { ...p, module: m };
  }
  return undefined;
}

/** Plain-language explanation of a page, built only from the generated knowledge (no AI). */
export function explainPage(m: ModuleInfo): { title: string; summary: string; panels: Panel[]; evidence: EvidenceInfo[] } {
  const shown = ["open_data", "calculated", "assumption", "ai_generated"];
  return { title: m.title, summary: m.summary, panels: m.panels, evidence: shown.map((k) => EVIDENCE[k]).filter(Boolean) };
}
