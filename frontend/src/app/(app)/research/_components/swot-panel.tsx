"use client";

import { useQuery } from "@tanstack/react-query";
import { Grid2x2, Plus } from "lucide-react";
import * as React from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/misc";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { useCan } from "@/hooks/use-auth";
import { api } from "@/lib/api";
import { relative } from "@/lib/format";
import type { EvidenceType, Swot } from "@/lib/types";

import { QUADRANTS, SwotEditor } from "./swot-editor";

const ORIGIN: Record<string, { label: string; tone: "neutral" | "ochre" | "primary" }> = {
  analyst: { label: "Analyst", tone: "neutral" },
  agent: { label: "Agent draft", tone: "ochre" },
  "agent+analyst": { label: "Agent draft, edited", tone: "primary" },
};

export function SwotPanel({ evidenceTypes }: { evidenceTypes: EvidenceType[] }) {
  const can = useCan();
  const canEdit = can("analyst");
  const q = useQuery({ queryKey: ["swot"], queryFn: () => api.get<Swot[]>("/swot") });
  const [open, setOpen] = React.useState<Swot | "new" | null>(null);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-[13.5px] leading-6 text-muted">
          Strengths, weaknesses, opportunities and threats, each point labelled with the evidence behind it.
        </p>
        {canEdit && <Button onClick={() => setOpen("new")}><Plus />New SWOT analysis</Button>}
      </div>

      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.isPending ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-36 rounded-[14px]" />)}
        </div>
      ) : q.data.length === 0 ? (
        <Card className="py-12">
          <EmptyState icon={Grid2x2} title="No SWOT analyses yet"
            action={canEdit ? <Button onClick={() => setOpen("new")}><Plus />New SWOT analysis</Button> : undefined}>
            {canEdit ? "Start one for a business idea or a location you are assessing." : "An analyst can create one for a business idea or location."}
          </EmptyState>
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {q.data.map((s) => {
            const origin = ORIGIN[s.generated_by] ?? ORIGIN.analyst;
            return (
              <button key={s.id} type="button" onClick={() => setOpen(s)}
                className="cursor-pointer rounded-[14px] border border-line bg-surface p-4 text-left shadow-sm transition-colors hover:border-line-strong hover:bg-surface-2">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="line-clamp-2 text-[14.5px] font-semibold text-ink">{s.title}</h3>
                  <Badge tone={origin.tone}>{origin.label}</Badge>
                </div>
                <p className="mt-1 line-clamp-2 text-[13px] leading-5 text-muted">{s.subject}</p>
                <dl className="mt-3 grid grid-cols-4 gap-2 border-t border-line pt-3">
                  {QUADRANTS.map((qd) => (
                    <div key={qd.key}>
                      <dt className="text-[11.5px] text-muted">{qd.title}</dt>
                      <dd className="tabular text-[15px] font-medium text-ink">{s[qd.key].length}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-2 text-[12px] text-muted">Updated {relative(s.updated_at)}</p>
              </button>
            );
          })}
        </div>
      )}

      {open && (
        <SwotEditor
          key={open === "new" ? "new" : open.id}
          swot={open === "new" ? undefined : open}
          evidenceTypes={evidenceTypes}
          canEdit={canEdit}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
