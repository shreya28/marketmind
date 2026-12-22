"use client";

import { useQuery } from "@tanstack/react-query";
import { Bot, Wrench } from "lucide-react";

import { Card, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/misc";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { api } from "@/lib/api";

import { AGENT_DESCRIPTIONS, type Catalog } from "./shared";

export function AgentCatalog() {
  const q = useQuery({ queryKey: ["agent-catalog"], queryFn: () => api.get<Catalog>("/agents/catalog"), staleTime: Infinity });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[1.4fr_1fr]">
      <Card>
        <CardHeader
          icon={<Bot />}
          title={q.data ? `Agents (${q.data.agents.length})` : "Agents"}
          description="The supervisor picks a subset of these for each request. Specialists only act through the validated tools on the right."
        />
        {q.isLoading ? (
          <div className="grid gap-2 px-5 pb-5 md:grid-cols-2">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
        ) : !q.data?.agents.length ? (
          <div className="px-5 py-10"><EmptyState title="No agents registered">The backend reported no agents. Check the API version.</EmptyState></div>
        ) : (
          <ul className="grid gap-px border-t border-line bg-line md:grid-cols-2">
            {q.data.agents.map((a) => (
              <li key={a.key} className="bg-surface px-5 py-3.5">
                <p className="text-[15.5px] font-medium text-ink">{a.label}</p>
                <p className="mt-1 text-[14.5px] leading-5 text-muted">{AGENT_DESCRIPTIONS[a.key] ?? "No description available."}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader
          icon={<Wrench />}
          title={q.data ? `Tools (${q.data.tools.length})` : "Tools"}
          description="Arguments are checked against each tool's schema before it runs. Invalid calls are rejected and logged."
        />
        {q.isLoading ? (
          <div className="space-y-2 px-5 pb-5">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-10" />)}</div>
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {q.data?.tools.map((t) => (
              <li key={t.name} className="px-5 py-2.5">
                <p className="font-mono text-[14.5px] text-ink">{t.name}</p>
                <p className="mt-0.5 text-[14.5px] leading-5 text-muted">{t.description}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
