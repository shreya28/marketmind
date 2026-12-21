"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronDown, History } from "lucide-react";
import * as React from "react";

import { Skeleton } from "@/components/ui/misc";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { api } from "@/lib/api";
import { dateTime, duration, num, relative } from "@/lib/format";
import type { Pipeline, PipelineRun } from "@/lib/types";
import { cn } from "@/lib/utils";

import { anyRunning, RunStatusBadge } from "./run-status";

export function RunHistory({ pipeline }: { pipeline: Pipeline }) {
  const q = useQuery({
    queryKey: ["pipeline-runs", pipeline.key],
    queryFn: () => api.get<PipelineRun[]>(`/pipelines/${pipeline.key}/runs`, { limit: 25 }),
    refetchInterval: (query) => (anyRunning(query.state.data) ? 2500 : false),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>;
  if (q.data.length === 0) {
    return (
      <EmptyState icon={History} title="No runs yet">
        This pipeline has not run. Runs appear here with their logs and any rejected records.
      </EmptyState>
    );
  }
  return (
    <ul className="divide-y divide-line rounded-[12px] border border-line">
      {q.data.map((r, i) => <RunRow key={r.id} run={r} defaultOpen={i === 0 && r.status !== "succeeded"} />)}
    </ul>
  );
}

function RunRow({ run, defaultOpen }: { run: PipelineRun; defaultOpen: boolean }) {
  const [open, setOpen] = React.useState(defaultOpen);
  const id = `run-${run.id}`;
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full cursor-pointer flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3 text-left text-[13px] hover:bg-surface-2"
      >
        <RunStatusBadge status={run.status} />
        <span className="text-ink">{dateTime(run.started_at)}</span>
        <span className="text-muted">{run.triggered_by}{run.attempt > 1 ? `, attempt ${run.attempt}` : ""}</span>
        <span className="tabular ml-auto text-muted">
          {num(run.records_processed)} processed, {num(run.records_rejected)} rejected, {duration(run.duration_ms)}
        </span>
        <ChevronDown className={cn("size-4 text-muted transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div id={id} className="space-y-4 border-t border-line bg-surface-2 px-4 py-4">
          <dl className="grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-4">
            {[
              ["Processed", run.records_processed],
              ["Inserted", run.records_inserted],
              ["Updated", run.records_updated],
              ["Rejected", run.records_rejected],
            ].map(([k, v]) => (
              <div key={k as string}>
                <dt className="text-[12px] text-muted">{k}</dt>
                <dd className="tabular text-ink">{num(v as number)}</dd>
              </div>
            ))}
          </dl>
          {run.error_message && (
            <p className="rounded-[10px] border border-danger/25 bg-danger-soft px-3 py-2 text-[13px] text-ink-2">
              <span className="font-medium text-danger">Error: </span>{run.error_message}
            </p>
          )}
          {Object.keys(run.params ?? {}).length > 0 && (
            <p className="text-[12.5px] text-muted">
              Parameters: {Object.entries(run.params)
                .filter(([k]) => k !== "path")
                .map(([k, v]) => `${k} = ${String(v)}`)
                .join(", ") || "none"}
            </p>
          )}
          <div>
            <h4 className="mb-1.5 text-[12.5px] font-medium text-ink-2">Log</h4>
            {run.log.length ? (
              <pre className="max-h-64 overflow-auto rounded-[10px] border border-line bg-sunken px-3 py-2 font-mono text-[12px] leading-5 text-ink-2">
                {run.log.join("\n")}
              </pre>
            ) : (
              <p className="text-[12.5px] text-muted">{run.status === "running" ? "The log is written when the run finishes." : "No log lines were recorded."}</p>
            )}
          </div>
          {run.errors.length > 0 && (
            <div>
              <h4 className="mb-1.5 text-[12.5px] font-medium text-ink-2">
                Rejected records{run.records_rejected > run.errors.length ? ` (first ${run.errors.length} of ${num(run.records_rejected)})` : ""}
              </h4>
              <div className="max-h-64 overflow-auto rounded-[10px] border border-line bg-surface">
                <table className="w-full text-left text-[12.5px]">
                  <thead>
                    <tr className="border-b border-line bg-surface-2 text-muted">
                      <th scope="col" className="px-3 py-1.5 font-medium">Record</th>
                      <th scope="col" className="px-3 py-1.5 font-medium">Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {run.errors.map((e, i) => (
                      <tr key={i} className="border-b border-line last:border-0">
                        <td className="px-3 py-1.5 whitespace-nowrap text-ink">{e.record}</td>
                        <td className="px-3 py-1.5 text-ink-2">{e.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          <p className="text-[12px] text-muted">
            {run.finished_at ? `Finished ${relative(run.finished_at)}` : "Still running"}
          </p>
        </div>
      )}
    </li>
  );
}
