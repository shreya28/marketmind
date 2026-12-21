"use client";

import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api";
import type { Region, Taxonomy } from "@/lib/types";

export function useRegions() {
  return useQuery({ queryKey: ["regions"], queryFn: () => api.get<Region[]>("/regions"), staleTime: Infinity });
}

/** The active study area. One region today (Tenkasi district); the first region is the default. */
export function useRegion(): Region | undefined {
  return useRegions().data?.[0];
}

export function useTaxonomy() {
  return useQuery({ queryKey: ["taxonomy"], queryFn: () => api.get<Taxonomy>("/taxonomy"), staleTime: Infinity });
}
