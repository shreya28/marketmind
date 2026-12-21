"use client";

import { useQuery } from "@tanstack/react-query";
import { Workflow } from "lucide-react";

import { Card, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/misc";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { api } from "@/lib/api";
import { relative } from "@/lib/format";
import type { AgentRun } from "@/lib/types";
import { cn } from "@/lib/utils";

import { intentLabel, isActive, RunStatusBadge, runDuration } from "./shared";

export function useRuns() {
  return useQuery({
    queryKey: ["agent-runs"],
    queryFn: () => api.get<AgentRun[]>("/agents/runs", { limit: 30 }),
    refetchInterval: (q) => (q.state.data?.some((r) => isActive(r.status)) ? 3000 : false),
  });
}

export function RunsList({ selectedId, onSelect }: { selectedId: number | null; onSelect: (id: number) => void }) {
  const q = useRuns();
  return (
    <Card>
      <CardHeader title="Recent runs" description="The 30 most recent analyses, newest first" />
      {q.isError ? (
        <div className="px-5 pb-5"><ErrorState error={q.error} onRetry={() => q.refetch()} /></div>
      ) : q.isLoading ? (
        <div className="space-y-2 px-5 pb-5">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>
      ) : !q.data?.length ? (
        <div className="border-t border-line px-5 py-10">
          <EmptyState icon={Workflow} title="No analyses yet">Start one above. Each run is logged step by step so you can see how the answer was reached.</EmptyState>
        </div>
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {q.data.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => onSelect(r.id)}
                aria-current={r.id === selectedId ? "true" : undefined}
                className={cn(
                  "flex w-full cursor-pointer flex-col gap-1 px-5 py-3 text-left transition-colors hover:bg-surface-2",
                  r.id === selectedId && "bg-primary-soft/50 hover:bg-primary-soft/60",
                )}
              >
                <span className="line-clamp-2 text-[13.5px] leading-5 text-ink">{r.request}</span>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted">
                  <RunStatusBadge status={r.status} />
                  <span>{intentLabel(r.intent)}</span>
                  <span className="tabular ml-auto">{relative(r.started_at)}, {runDuration(r)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
