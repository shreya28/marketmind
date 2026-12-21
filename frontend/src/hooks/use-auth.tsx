"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as React from "react";

import { api } from "@/lib/api";
import type { Role, User } from "@/lib/types";

const RANK: Record<Role, number> = { viewer: 0, analyst: 1, admin: 2 };

export function useMe() {
  return useQuery({ queryKey: ["me"], queryFn: () => api.get<User>("/auth/me"), staleTime: 5 * 60_000, retry: false });
}

export function useCan() {
  const { data } = useMe();
  return React.useCallback((role: Role) => !!data && RANK[data.role] >= RANK[role], [data]);
}

export function useLogout() {
  const qc = useQueryClient();
  return async () => {
    try {
      await api.post("/auth/logout");
    } finally {
      qc.clear();
      // Full navigation on purpose: nothing from the signed-out session survives in memory.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = "/login";
    }
  };
}
