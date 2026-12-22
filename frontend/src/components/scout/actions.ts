/**
 * Scout's action allow-list, checked in the browser before anything happens. Mirrors
 * backend/app/scout/actions.py, which validates (and audits) the same action again.
 * Every argument is an enum or an id; unknown names, unknown keys and wrong types are rejected.
 */
import type { Role } from "@/lib/types";

import { MODULE_KEYS, moduleByKey, PANEL_KEYS, canOpen } from "./knowledge";

export const LAYERS = ["contours", "points", "heat", "hex", "gaps", "clusters"] as const;
export const VERIFICATIONS = ["verified", "unverified", "needs_review"] as const;
export const RECORD_KINDS = ["business", "competitor", "project", "feasibility"] as const;
export const FILTER_MODULES = ["overview", "directory", "geo"] as const;

export type ScoutAction =
  | { name: "navigate_to_module"; module: string }
  | { name: "scroll_to_panel"; panel: string }
  | { name: "highlight_element"; panel: string }
  | { name: "open_record"; kind: (typeof RECORD_KINDS)[number]; id: number }
  | { name: "apply_filters"; module: (typeof FILTER_MODULES)[number]; filters: { industry?: string; category?: string; verification?: (typeof VERIFICATIONS)[number] } }
  | { name: "set_map_view"; place_id?: number; zoom?: number; view?: "2d" | "3d"; layer?: (typeof LAYERS)[number] }
  | { name: "start_tour" }
  | { name: "next_step" }
  | { name: "open_help_for_current_page" }
  | { name: "toggle_quiet_mode"; on: boolean };

export interface ValidationContext {
  role: Role | undefined;
  industries?: string[];
  categories?: string[];
}

export type Checked = { ok: true; action: ScoutAction } | { ok: false; reason: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isId = (v: unknown) => Number.isInteger(v) && (v as number) >= 1;
const oneOf = (v: unknown, xs: readonly string[]) => typeof v === "string" && xs.includes(v);

const KEYS: Record<ScoutAction["name"], string[]> = {
  navigate_to_module: ["module"],
  scroll_to_panel: ["panel"],
  highlight_element: ["panel"],
  open_record: ["kind", "id"],
  apply_filters: ["module", "filters"],
  set_map_view: ["place_id", "zoom", "view", "layer"],
  start_tour: [],
  next_step: [],
  open_help_for_current_page: [],
  toggle_quiet_mode: ["on"],
};
const REQUIRED: Partial<Record<ScoutAction["name"], string[]>> = {
  navigate_to_module: ["module"], scroll_to_panel: ["panel"], highlight_element: ["panel"],
  open_record: ["kind", "id"], apply_filters: ["module", "filters"], toggle_quiet_mode: ["on"],
};

export function validateAction(raw: unknown, ctx: ValidationContext): Checked {
  const no = (reason: string): Checked => ({ ok: false, reason });
  if (!isObj(raw) || typeof raw.name !== "string" || !(raw.name in KEYS)) return no("Unknown action.");
  const name = raw.name as ScoutAction["name"];
  const allowed = KEYS[name];
  for (const k of Object.keys(raw)) if (k !== "name" && !allowed.includes(k)) return no(`Unexpected ${k}.`);
  for (const k of REQUIRED[name] ?? []) if (raw[k] === undefined) return no(`Missing ${k}.`);

  const roleOk = (moduleKey: string) => {
    const m = moduleByKey(moduleKey);
    return !!m && canOpen(ctx.role, m);
  };

  switch (name) {
    case "navigate_to_module":
      if (!oneOf(raw.module, MODULE_KEYS)) return no("Invalid module.");
      if (!roleOk(raw.module as string)) return no("That page needs a role you don't have.");
      break;
    case "scroll_to_panel":
    case "highlight_element":
      if (!oneOf(raw.panel, PANEL_KEYS)) return no("Invalid panel.");
      if (!roleOk((raw.panel as string).split(".")[0])) return no("That page needs a role you don't have.");
      break;
    case "open_record":
      if (!oneOf(raw.kind, RECORD_KINDS)) return no("Invalid kind.");
      if (!isId(raw.id)) return no("Invalid id.");
      break;
    case "apply_filters": {
      if (!oneOf(raw.module, FILTER_MODULES)) return no("Invalid module.");
      if (!isObj(raw.filters)) return no("Invalid filters.");
      const f = raw.filters;
      for (const k of Object.keys(f)) if (!["industry", "category", "verification"].includes(k)) return no(`Unexpected filter ${k}.`);
      if (f.industry !== undefined && !(ctx.industries ? oneOf(f.industry, ctx.industries) : typeof f.industry === "string")) return no("Invalid industry.");
      if (f.category !== undefined && !(ctx.categories ? oneOf(f.category, ctx.categories) : typeof f.category === "string")) return no("Invalid category.");
      if (f.verification !== undefined && !oneOf(f.verification, VERIFICATIONS)) return no("Invalid verification.");
      break;
    }
    case "set_map_view":
      if (raw.place_id !== undefined && !isId(raw.place_id)) return no("Invalid place.");
      if (raw.zoom !== undefined && !(Number.isInteger(raw.zoom) && (raw.zoom as number) >= 9 && (raw.zoom as number) <= 16)) return no("Invalid zoom.");
      if (raw.view !== undefined && !oneOf(raw.view, ["2d", "3d"])) return no("Invalid view.");
      if (raw.layer !== undefined && !oneOf(raw.layer, LAYERS)) return no("Invalid layer.");
      if (!roleOk("geo")) return no("That page needs a role you don't have.");
      break;
    case "toggle_quiet_mode":
      if (typeof raw.on !== "boolean") return no("Invalid on.");
      break;
  }
  return { ok: true, action: raw as unknown as ScoutAction };
}

/** Where open_record goes. A competitor is a business record, so it opens the directory entry. */
export function recordHref(kind: (typeof RECORD_KINDS)[number], id: number): string {
  return { business: `/directory/${id}`, competitor: `/directory/${id}`, project: `/research/${id}`, feasibility: `/feasibility?saved=${id}` }[kind];
}
