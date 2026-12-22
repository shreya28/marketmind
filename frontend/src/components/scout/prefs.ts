"use client";

/** Scout's saved preferences (localStorage only; nothing is sent to the server). */
import * as React from "react";

const KEY = "mm-scout";

export interface ScoutPrefs {
  hidden: boolean; // Scout is put away; a small "Show Scout" button stays in the user menu corner
  quiet: boolean; // no tips, greetings or reactions; Scout still answers when tapped
  tourStep: number | null; // where the tour stopped, for "resume"; null when never started or finished
  greeted: boolean; // the first-ever hello has been shown
}

const DEFAULTS: ScoutPrefs = { hidden: false, quiet: false, tourStep: null, greeted: false };

function read(): ScoutPrefs {
  if (typeof window === "undefined") return DEFAULTS;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<ScoutPrefs>;
    return {
      hidden: raw.hidden === true,
      quiet: raw.quiet === true,
      tourStep: Number.isInteger(raw.tourStep) && (raw.tourStep as number) >= 0 ? (raw.tourStep as number) : null,
      greeted: raw.greeted === true,
    };
  } catch {
    return DEFAULTS;
  }
}

const listeners = new Set<() => void>();
let cache: ScoutPrefs | null = null;

function get(): ScoutPrefs {
  if (cache === null) cache = read();
  return cache;
}

export function setPrefs(patch: Partial<ScoutPrefs>): void {
  cache = { ...get(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    // Storage full or blocked: the choice still holds for this visit.
  }
  listeners.forEach((l) => l());
}

export function useScoutPrefs(): ScoutPrefs {
  return React.useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    get,
    () => DEFAULTS,
  );
}
