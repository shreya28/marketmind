"use client";

/**
 * Runs Scout's actions in the browser. Order for every action: validate here → confirm with the server
 * (validated again and audit-logged) → run. Nothing here creates, edits, deletes, imports, exports or starts
 * anything: actions only move the view (navigate, scroll, highlight, filter, pan the map) or change Scout itself.
 */
import { useRouter } from "next/navigation";
import * as React from "react";

import { useMe } from "@/hooks/use-auth";
import { useTaxonomy } from "@/hooks/use-region";

import { recordHref, type ScoutAction, validateAction } from "./actions";
import { sendCommand } from "./bus";
import { confirmAction } from "./client";
import { moduleByKey, panelByKey } from "./knowledge";

export function panelElement(key: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-scout-panel="${CSS.escape(key)}"]`);
}

/** Wait for a panel to render (after navigation), up to `ms`. */
export async function waitForPanel(key: string, ms = 6000): Promise<HTMLElement | null> {
  const end = Date.now() + ms;
  for (;;) {
    const el = panelElement(key);
    if (el && el.getBoundingClientRect().height > 0) return el;
    if (Date.now() > end) return null;
    await new Promise((r) => setTimeout(r, 120));
  }
}

async function waitForPath(route: string, ms = 6000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (window.location.pathname === route) return true;
    await new Promise((r) => setTimeout(r, 80));
  }
  return window.location.pathname === route;
}

export function narrate(a: ScoutAction): string {
  switch (a.name) {
    case "navigate_to_module": return `Taking you to ${moduleByKey(a.module)?.title ?? a.module}.`;
    case "scroll_to_panel": return `Scrolling to ${panelByKey(a.panel)?.title ?? "that panel"}.`;
    case "highlight_element": return `Here's ${panelByKey(a.panel)?.title ?? "that panel"}.`;
    case "open_record": return `Opening ${a.kind} ${a.id}.`;
    case "apply_filters": return "Applying those filters. Clear them any time from the filter bar.";
    case "set_map_view": return "Moving the map.";
    case "start_tour": return "Starting the tour.";
    case "next_step": return "Next stop.";
    case "open_help_for_current_page": return "Here's what this page does.";
    case "toggle_quiet_mode": return a.on ? "Quiet mode on. I'll only speak when spoken to." : "Quiet mode off. I'm back.";
  }
}

export interface RunnerHooks {
  /** Scout should glide to (and spotlight) this panel element for a moment. */
  focusPanel: (el: HTMLElement, key: string) => void;
  startTour: () => void;
  nextStep: () => void;
  helpForPage: () => void;
  setQuiet: (on: boolean) => void;
}

export function useActionRunner(hooks: RunnerHooks) {
  const router = useRouter();
  const { data: me } = useMe();
  const { data: tax } = useTaxonomy();
  const ref = React.useRef(hooks);
  React.useEffect(() => { ref.current = hooks; });

  return React.useCallback(
    async (raw: unknown, source: "chat" | "tour" | "ui"): Promise<{ ok: boolean; message: string }> => {
      const checked = validateAction(raw, {
        role: me?.role,
        industries: tax?.industries,
        categories: tax?.categories.map((c) => c.key),
      });
      if (!checked.ok) return { ok: false, message: `I can't do that one: ${checked.reason}` };
      try {
        await confirmAction(checked.action, source);
      } catch {
        return { ok: false, message: "The server didn't allow that action, so I left things as they were." };
      }
      const a = checked.action;
      const h = ref.current;
      const goto = async (route: string) => {
        if (window.location.pathname !== route) {
          router.push(route);
          await waitForPath(route);
        }
      };
      switch (a.name) {
        case "navigate_to_module": {
          const m = moduleByKey(a.module);
          if (m) await goto(m.route);
          break;
        }
        case "scroll_to_panel":
        case "highlight_element": {
          const p = panelByKey(a.panel);
          if (p) await goto(p.module.route);
          const el = await waitForPanel(a.panel);
          if (!el) return { ok: false, message: "That panel isn't showing on this page right now." };
          h.focusPanel(el, a.panel);
          break;
        }
        case "open_record":
          router.push(recordHref(a.kind, a.id));
          break;
        case "apply_filters":
          if (a.module === "directory") {
            const q = new URLSearchParams();
            for (const [k, v] of Object.entries(a.filters)) if (v) q.set(k, v);
            router.push(`/directory?${q.toString()}`);
          } else {
            await goto(moduleByKey(a.module)!.route);
            sendCommand(a.module, a);
          }
          break;
        case "set_map_view":
          await goto("/geo");
          sendCommand("geo", a);
          break;
        case "start_tour": h.startTour(); break;
        case "next_step": h.nextStep(); break;
        case "open_help_for_current_page": h.helpForPage(); break;
        case "toggle_quiet_mode": h.setQuiet(a.on); break;
      }
      return { ok: true, message: narrate(a) };
    },
    [me?.role, tax, router],
  );
}
