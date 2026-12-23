"use client";

import { useQuery } from "@tanstack/react-query";
import * as React from "react";

import { api } from "@/lib/api";
import type { Region, Taxonomy } from "@/lib/types";

const KEY = "mm-region";
const listeners = new Set<() => void>();
let chosen: string | null | undefined; // undefined until localStorage has been read

function getChosen(): string | null {
  if (chosen === undefined) {
    try {
      chosen = localStorage.getItem(KEY);
    } catch {
      chosen = null; // storage blocked: the choice still works for this visit
    }
  }
  return chosen;
}

/** Choose the study area for every page. Saved in this browser only. */
export function setRegion(slug: string): void {
  chosen = slug;
  try {
    localStorage.setItem(KEY, slug);
  } catch {
    // Storage full or blocked: the choice still holds for this visit.
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useRegions() {
  return useQuery({ queryKey: ["regions"], queryFn: () => api.get<Region[]>("/regions"), staleTime: 5 * 60_000 });
}

/** The saved area if it still exists, otherwise the first one (the whole state). */
export function pickRegion(regions: Region[] | undefined, slug: string | null): Region | undefined {
  return regions?.find((r) => r.slug === slug) ?? regions?.[0];
}

/** The active study area: all of Tamil Nadu, or one district. */
export function useRegion(): Region | undefined {
  const slug = React.useSyncExternalStore(subscribe, getChosen, () => null);
  return pickRegion(useRegions().data, slug);
}

export function useTaxonomy() {
  return useQuery({ queryKey: ["taxonomy"], queryFn: () => api.get<Taxonomy>("/taxonomy"), staleTime: Infinity });
}
