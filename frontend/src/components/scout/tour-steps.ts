/**
 * Builds the guided tour from the generated knowledge, so it always matches the docs:
 * for each page the user's role can open, an introduction step (the page summary), then one step per panel.
 */
import type { Role } from "@/lib/types";

import { canOpen, MODULES, type ModuleInfo } from "./knowledge";
import { TOUR_TEXT, type TourStep } from "./lines";

/** Page order follows the sidebar. */
const ORDER = ["overview", "directory", "geo", "research", "competitors", "feasibility", "predictive",
  "assistant", "agents", "pipelines", "reports", "admin", "settings"];

export type TourScope = "all" | string; // "all", or one module key for "tour this page"

export function stepsFor(m: ModuleInfo): TourStep[] {
  return [
    { module: m.key, title: m.title, text: m.summary },
    ...m.panels.map((p) => ({ module: m.key, panel: p.key, title: p.title, text: TOUR_TEXT[p.key] ?? p.what })),
  ];
}

export function buildTour(role: Role | undefined, scope: TourScope = "all"): TourStep[] {
  const mods = ORDER.map((k) => MODULES.find((m) => m.key === k)).filter((m): m is ModuleInfo => !!m && canOpen(role, m));
  const chosen = scope === "all" ? mods : mods.filter((m) => m.key === scope);
  return chosen.flatMap(stepsFor);
}

/** Index of the first step of the next page, for "Skip this page". */
export function nextPageIndex(steps: TourStep[], i: number): number {
  const here = steps[i]?.module;
  const j = steps.findIndex((s, k) => k > i && s.module !== here);
  return j === -1 ? steps.length : j;
}

/** "Page 3 of 12" and "2 of 4 on this page", for the tour card. */
export function progress(steps: TourStep[], i: number) {
  const pages = [...new Set(steps.map((s) => s.module))];
  const here = steps[i]?.module;
  const onPage = steps.filter((s) => s.module === here);
  return { page: pages.indexOf(here) + 1, pages: pages.length, step: onPage.indexOf(steps[i]) + 1, steps: onPage.length };
}

export function explainQuestion(step: TourStep, moduleTitle: string): string {
  return step.panel
    ? `Explain the "${step.title}" panel on the ${moduleTitle} page: what it shows and how to use it.`
    : `Explain the ${moduleTitle} page: what it is for and how to use it.`;
}
