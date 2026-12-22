"use client";

import { useQuery } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import * as React from "react";

import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/misc";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { api } from "@/lib/api";
import { relative } from "@/lib/format";
import type { Report, ReportType } from "@/lib/types";
import { cn } from "@/lib/utils";

export function ReportHistory({ selectedId, onSelect }: { selectedId: number | null; onSelect: (id: number) => void }) {
  const [type, setType] = React.useState("");
  const types = useQuery({ queryKey: ["report-types"], queryFn: () => api.get<ReportType[]>("/reports/types"), staleTime: Infinity });
  const q = useQuery({ queryKey: ["reports", type], queryFn: () => api.get<Report[]>("/reports", { report_type: type }) });
  const label = (k: string) => types.data?.find((t) => t.key === k)?.label ?? k;

  return (
    <Card>
      <CardHeader title="Report history" icon={<FileText />}
        action={
          <NativeSelect aria-label="Filter by report type" value={type} onChange={(e) => setType(e.target.value)} className="h-8 w-40 text-[15px]">
            <option value="">All types</option>
            {types.data?.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </NativeSelect>
        } />
      {q.isError && <div className="px-5 pb-4"><ErrorState error={q.error} onRetry={() => q.refetch()} /></div>}
      {q.isLoading && <div className="space-y-2 px-5 pb-5">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>}
      {q.data && q.data.length === 0 && (
        <div className="px-5 pb-8 pt-2">
          <EmptyState title={type ? "No reports of this type" : "No reports yet"}>
            Choose a report type above and generate one. It will be listed here with its versions.
          </EmptyState>
        </div>
      )}
      {q.data && q.data.length > 0 && (
        <ul className="max-h-[480px] divide-y divide-line overflow-y-auto border-t border-line">
          {q.data.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => onSelect(r.id)} aria-current={r.id === selectedId ? "true" : undefined}
                className={cn("block w-full cursor-pointer px-5 py-2.5 text-left hover:bg-surface-2", r.id === selectedId && "bg-primary-soft/50")}>
                <p className="truncate text-[15.5px] font-medium text-ink">{r.title}</p>
                <p className="mt-0.5 flex items-center gap-2 text-[14px] text-muted">
                  <span className="truncate">{label(r.report_type)}</span>
                  <Badge tone="outline" className="tabular">v{r.version}</Badge>
                  <span className="ml-auto shrink-0">{relative(r.updated_at)}</span>
                </p>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
