"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as React from "react";

import { api, ApiError } from "@/lib/api";
import type { Role, User } from "@/lib/types";

const RANK: Record<Role, number> = { viewer: 0, analyst: 1, admin: 2 };

/** Only a 401 means "not signed in". A dropped connection or a busy server is retried, never treated as signing out. */
export const isSignedOut = (e: unknown) => e instanceof ApiError && e.status === 401;

export function useMe() {
  return useQuery({
    queryKey: ["me"], queryFn: () => api.get<User>("/auth/me"), staleTime: 5 * 60_000,
    retry: (failures, e) => !isSignedOut(e) && failures < 3,
  });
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
