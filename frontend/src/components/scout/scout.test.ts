import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { recordHref, validateAction } from "./actions";
import { canOpen, explainPage, MODULES, moduleByKey, moduleForPath, PANEL_KEYS, panelByKey } from "./knowledge";
import { EVENTS, explainError, GREETINGS, pick, SUGGESTIONS, TOUR_TEXT } from "./lines";
import { buildTour, explainQuestion, nextPageIndex, progress } from "./tour-steps";
import { intersects, placeBubble, placeScout, visiblePart } from "./placement";

const viewer = { role: "viewer" as const, industries: ["Retail", "Health"], categories: ["pharmacy", "supermarket"] };
const admin = { ...viewer, role: "admin" as const };

describe("browser action validation", () => {
  it("accepts every allow-listed action shape", () => {
    const ok = [
      { name: "navigate_to_module", module: "geo" },
      { name: "scroll_to_panel", panel: "directory.table" },
      { name: "highlight_element", panel: "overview.kpis" },
      { name: "open_record", kind: "business", id: 12 },
      { name: "apply_filters", module: "directory", filters: { industry: "Retail", category: "pharmacy", verification: "verified" } },
      { name: "set_map_view", place_id: 3, zoom: 14, view: "3d", layer: "hex" },
      { name: "start_tour" },
      { name: "next_step" },
      { name: "open_help_for_current_page" },
      { name: "toggle_quiet_mode", on: true },
    ];
    for (const a of ok) expect(validateAction(a, viewer), JSON.stringify(a)).toEqual({ ok: true, action: a });
  });

  it("rejects unknown names, unknown keys, wrong types and unknown values", () => {
    const bad = [
      null, "navigate", [], {},
      { name: "delete_business", id: 1 },
      { name: "run_pipeline" },
      { name: "navigate_to_module", module: "billing" },
      { name: "navigate_to_module", module: "geo", url: "https://evil.example" },
      { name: "navigate_to_module" },
      { name: "scroll_to_panel", panel: "geo.secret" },
      { name: "open_record", kind: "user", id: 1 },
      { name: "open_record", kind: "business", id: 0 },
      { name: "open_record", kind: "business", id: 1.5 },
      { name: "open_record", kind: "business", id: "1" },
      { name: "apply_filters", module: "reports", filters: {} },
      { name: "apply_filters", module: "directory", filters: { category: "casino" } },
      { name: "apply_filters", module: "directory", filters: { q: "x" } },
      { name: "set_map_view", zoom: 30 },
      { name: "set_map_view", layer: "satellite" },
      { name: "set_map_view", view: "4d" },
      { name: "toggle_quiet_mode", on: "yes" },
    ];
    for (const a of bad) expect(validateAction(a, viewer).ok, JSON.stringify(a)).toBe(false);
  });

  it("never steers a viewer to admin-only pages", () => {
    expect(validateAction({ name: "navigate_to_module", module: "admin" }, viewer).ok).toBe(false);
    expect(validateAction({ name: "highlight_element", panel: "admin.audit" }, viewer).ok).toBe(false);
    expect(validateAction({ name: "navigate_to_module", module: "admin" }, { role: undefined }).ok).toBe(false);
    expect(validateAction({ name: "navigate_to_module", module: "admin" }, admin).ok).toBe(true);
  });

  it("maps records to their own pages", () => {
    expect(recordHref("business", 5)).toBe("/directory/5");
    expect(recordHref("competitor", 5)).toBe("/directory/5");
    expect(recordHref("project", 2)).toBe("/research/2");
    expect(recordHref("feasibility", 9)).toBe("/feasibility?saved=9");
  });
});

describe("knowledge selection", () => {
  it("finds the module for any path, longest route first", () => {
    expect(moduleForPath("/")?.key).toBe("overview");
    expect(moduleForPath("/directory")?.key).toBe("directory");
    expect(moduleForPath("/directory/42")?.key).toBe("directory");
    expect(moduleForPath("/geo?x=1")?.key).toBe("geo");
    expect(moduleForPath("/research/3/")?.key).toBe("research");
    expect(moduleForPath("/nowhere")).toBeUndefined();
  });

  it("knows every module and panel, with summaries from the docs", () => {
    expect(MODULES.length).toBe(13);
    for (const m of MODULES) {
      expect(m.summary.length, m.key).toBeGreaterThan(20);
      expect(m.panels.length, m.key).toBeGreaterThan(0);
    }
    expect(panelByKey("geo.map")?.module.key).toBe("geo");
    expect(panelByKey("nope")).toBeUndefined();
  });

  it("explains a page with its panels and the four evidence labels", () => {
    const e = explainPage(moduleByKey("feasibility")!);
    expect(e.panels.map((p) => p.key)).toEqual(["feasibility.inputs", "feasibility.results", "feasibility.saved"]);
    expect(e.evidence.map((x) => x.label)).toEqual(["Open data", "Calculated", "Assumption", "AI-generated"]);
  });

  it("respects roles", () => {
    expect(canOpen("viewer", moduleByKey("admin")!)).toBe(false);
    expect(canOpen("analyst", moduleByKey("admin")!)).toBe(false);
    expect(canOpen("admin", moduleByKey("admin")!)).toBe(true);
    expect(canOpen(undefined, moduleByKey("overview")!)).toBe(false);
  });

  it("has a panel marker in the app for every panel key, and lines for every module", () => {
    const root = join(process.cwd(), "src", "app"); // vitest runs from frontend/
    const walk = (d: string): string[] => readdirSync(d).flatMap((f) => {
      const p = join(d, f);
      return statSync(p).isDirectory() ? walk(p) : p.endsWith(".tsx") ? [readFileSync(p, "utf8")] : [];
    });
    const source = walk(root).join("\n");
    for (const key of PANEL_KEYS) expect(source, key).toContain(`data-scout-panel="${key}"`);
    for (const m of MODULES) {
      expect(GREETINGS[m.key]?.length, m.key).toBeGreaterThanOrEqual(3);
      expect(SUGGESTIONS[m.key]?.length, m.key).toBeGreaterThan(0);
    }
    for (const k of Object.keys(TOUR_TEXT)) expect(PANEL_KEYS).toContain(k);
  });
});

describe("lines", () => {
  it("never repeats the same line twice in a row", () => {
    const xs = EVENTS.poke;
    let last = xs[0];
    for (let i = 0; i < 50; i++) { const n = pick(xs, last); expect(n).not.toBe(last); last = n; }
  });

  it("explains common errors in plain words", () => {
    expect(explainError("Too many requests")).toMatch(/rate limit/);
    expect(explainError("Your role can't do this")).toMatch(/role/);
    expect(explainError("anything else")).toMatch(/didn't go through/);
  });
});

describe("placement", () => {
  const v = { w: 1280, h: 800 };

  it("rests in the bottom-right corner when it is free", () => {
    const p = placeScout({ viewport: v, size: 60, blockers: [] });
    expect(p.docked).toBe(false);
    expect(p.rect.x + p.rect.w).toBeLessThanOrEqual(v.w);
    expect(p.rect.y + p.rect.h).toBeLessThanOrEqual(v.h);
    expect(p.rect.x).toBeGreaterThan(v.w / 2);
  });

  it("never overlaps a map or table, and docks when nothing is free", () => {
    const map = { x: 300, y: 500, w: 980, h: 300 };
    const p = placeScout({ viewport: v, size: 60, blockers: [map] });
    expect(intersects(p.rect, map)).toBe(false);
    const full = { x: 0, y: 0, w: v.w - 32, h: v.h };
    const d = placeScout({ viewport: v, size: 60, blockers: [full] });
    expect(d.docked).toBe(true);
    expect(intersects(d.rect, full)).toBe(false);
  });

  it("glides beside the panel being discussed without covering it", () => {
    const panel = { x: 300, y: 200, w: 400, h: 300 };
    const p = placeScout({ viewport: v, size: 60, blockers: [], target: panel });
    expect(intersects(p.rect, panel)).toBe(false);
    expect(Math.abs(p.rect.x - (panel.x + panel.w))).toBeLessThan(40);
  });

  it("keeps the bubble off the panel it talks about, or gives up (tap-me dot)", () => {
    const scout = { x: 1200, y: 720, w: 60, h: 66 };
    const panel = { x: 600, y: 600, w: 400, h: 200 }; // left of Scout: the bubble must go above, not over it
    const b = placeBubble({ scout, bubble: { w: 240, h: 70 }, viewport: v, blockers: [], target: panel });
    expect(b).not.toBeNull();
    expect(intersects(b!.rect, panel)).toBe(false);
    const wall = { x: 0, y: 0, w: 1190, h: 800 };
    expect(placeBubble({ scout, bubble: { w: 240, h: 70 }, viewport: v, blockers: [wall] })).toBeNull();
  });

  it("ignores blockers that are scrolled off screen", () => {
    expect(visiblePart({ x: 0, y: -500, w: 100, h: 200 }, v)).toBeNull();
    expect(visiblePart({ x: -10, y: 700, w: 100, h: 200 }, v)).toEqual({ x: 0, y: 700, w: 90, h: 100 });
  });
});

describe("tour", () => {
  it("explains every page and every panel a role can open, in sidebar order", () => {
    const all = buildTour("admin");
    expect(all.length).toBe(MODULES.length + PANEL_KEYS.length);
    expect(all[0]).toMatchObject({ module: "overview", title: "Overview" });
    expect(all[0].panel).toBeUndefined();
    for (const k of PANEL_KEYS) expect(all.some((s) => s.panel === k), k).toBe(true);
    for (const s of all) expect(s.text.length, s.title).toBeGreaterThan(15);
  });

  it("leaves admin pages out of a viewer's tour", () => {
    const v = buildTour("viewer");
    expect(v.some((s) => s.module === "admin")).toBe(false);
    expect(v.length).toBe(buildTour("admin").length - 1 - moduleByKey("admin")!.panels.length);
    expect(buildTour(undefined)).toEqual([]);
  });

  it("can tour one page, skip to the next page, and report progress", () => {
    const geo = buildTour("viewer", "geo");
    expect(geo.map((s) => s.panel ?? "intro")).toEqual(["intro", "geo.map", "geo.controls", "geo.legend"]);
    const all = buildTour("viewer");
    const j = nextPageIndex(all, 1);
    expect(all[j].module).toBe("directory");
    expect(all[j].panel).toBeUndefined();
    expect(nextPageIndex(all, all.length - 1)).toBe(all.length);
    expect(progress(all, j)).toEqual({ page: 2, pages: 12, step: 1, steps: 3 });
  });

  it("asks the AI about the panel by name, without command words", () => {
    const q = explainQuestion({ module: "geo", panel: "geo.legend", title: "Legend", text: "" }, "Geographic intelligence");
    expect(q).toContain('"Legend"');
    expect(q).not.toMatch(/\b(tour|show me|open|go to)\b/i);
  });
});
