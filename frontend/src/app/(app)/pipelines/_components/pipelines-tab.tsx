"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Database, Play } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { type Column, DataTable } from "@/components/ui/data-table";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/misc";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { useCan } from "@/hooks/use-auth";
import { useRegion } from "@/hooks/use-region";
import { api, errorMessage } from "@/lib/api";
import { duration, num, relative, titleCase } from "@/lib/format";
import type { Pipeline } from "@/lib/types";
import { cn } from "@/lib/utils";

import { CsvImport } from "./csv-import";
import { RunHistory } from "./run-history";
import { anyRunning, RunStatusBadge } from "./run-status";

const CSV_KEY = "csv_business_import";
const OSM_KEY = "osm_businesses";

export function PipelinesTab() {
  const can = useCan();
  const canRun = can("analyst");
  const region = useRegion();
  const qc = useQueryClient();
  const [selected, setSelected] = React.useState<string | null>(null);
  const [confirmKey, setConfirmKey] = React.useState<string | null>(null);
  const [live, setLive] = React.useState(false);
  // A run starts on a background thread, so the first refetch can miss it. Poll a few times after a trigger.
  const kick = React.useRef(0);

  const q = useQuery({
    queryKey: ["pipelines"],
    queryFn: () => api.get<Pipeline[]>("/pipelines"),
    refetchInterval: (query) => {
      if (anyRunning(query.state.data?.map((p) => p.last_run))) return 2500;
      if (kick.current > 0) { kick.current -= 1; return 1500; }
      return false;
    },
  });

  const run = useMutation({
    mutationFn: ({ key, params }: { key: string; params: Record<string, unknown> }) =>
      api.post<{ status: string }>(`/pipelines/${key}/run`, { params }),
    onSuccess: (_, { key }) => {
      kick.current = 4;
      toast.success("Pipeline started. Progress updates here automatically.");
      setConfirmKey(null);
      setSelected(key);
      qc.invalidateQueries({ queryKey: ["pipelines"] });
      qc.invalidateQueries({ queryKey: ["pipeline-runs", key] });
    },
    onError: (err) => toast.error(`Couldn't start the pipeline: ${errorMessage(err)}`),
  });

  function start(p: Pipeline) {
    if (p.key === OSM_KEY) { setLive(false); setConfirmKey(p.key); return; }
    run.mutate({ key: p.key, params: region ? { region: region.slug } : {} });
  }

  const pipelines = q.data ?? [];
  const active = pipelines.find((p) => p.key === (selected ?? pipelines[0]?.key));

  const columns: Column<Pipeline>[] = [
    {
      id: "name", header: "Pipeline",
      cell: (p) => (
        <div className="min-w-48">
          <p className="font-medium text-ink">{p.name}</p>
          <p className="text-[14px] text-muted">{p.data_source}</p>
        </div>
      ),
    },
    { id: "schedule", header: "Schedule", cell: (p) => <span className="text-ink-2">{p.schedule ? titleCase(p.schedule) : "On demand"}</span> },
    {
      id: "last", header: "Last run",
      cell: (p) => (
        <div className="flex flex-col items-start gap-1">
          <RunStatusBadge status={p.last_run?.status} />
          {p.last_run && (
            <span className="text-[14px] text-muted">
              {relative(p.last_run.finished_at ?? p.last_run.started_at)}{p.last_run.duration_ms !== null ? `, ${duration(p.last_run.duration_ms)}` : ""}
            </span>
          )}
        </div>
      ),
    },
    { id: "processed", header: "Processed", align: "right", cell: (p) => num(p.last_run?.records_processed) },
    { id: "inserted", header: "Inserted", align: "right", cell: (p) => num(p.last_run?.records_inserted) },
    { id: "updated", header: "Updated", align: "right", cell: (p) => num(p.last_run?.records_updated) },
    {
      id: "rejected", header: "Rejected", align: "right",
      cell: (p) => <span className={cn((p.last_run?.records_rejected ?? 0) > 0 && "text-warning")}>{num(p.last_run?.records_rejected)}</span>,
    },
    {
      id: "failures", header: "Failed runs", align: "right",
      cell: (p) => (
        <span className={cn(p.failed_runs > 0 ? "text-danger" : "text-muted")}>
          {num(p.failed_runs)}<span className="text-muted"> of {num(p.total_runs)}</span>
        </span>
      ),
    },
    {
      id: "action", header: <span className="sr-only">Actions</span>, align: "right",
      cell: (p) => {
        if (!canRun) return null;
        if (p.key === CSV_KEY) {
          return (
            <Button variant="ghost" size="sm" onClick={(e) => { e.stopPropagation(); document.getElementById("csv-import")?.scrollIntoView({ behavior: "smooth" }); }}>
              Upload CSV
            </Button>
          );
        }
        const busy = p.last_run?.status === "running";
        return (
          <Button variant="secondary" size="sm" disabled={busy} loading={run.isPending && run.variables?.key === p.key}
            onClick={(e) => { e.stopPropagation(); start(p); }}>
            <Play />{busy ? "Running" : "Run now"}
          </Button>
        );
      },
    },
  ];

  return (
    <div className="space-y-4">
      {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      <Card>
        <CardHeader title="Pipelines" icon={<Database />}
          description="Each run is logged with record counts and the reason for every rejected record. Select a pipeline to see its history." />
        <DataTable
          rows={pipelines}
          columns={columns}
          getRowId={(p) => p.key}
          loading={q.isLoading}
          onRowClick={(p) => setSelected(p.key)}
          rowClassName={(p) => (p.key === active?.key ? "bg-primary-soft/40" : undefined)}
          caption="Data pipelines"
          empty={<EmptyState icon={Database} title="No pipelines registered">The backend registers pipelines on start-up. Check that the API is running.</EmptyState>}
        />
      </Card>

      {active && (
        <Card>
          <CardHeader title={`Run history: ${active.name}`} description={active.description} />
          <CardBody><RunHistory pipeline={active} /></CardBody>
        </Card>
      )}

      <div id="csv-import" className="scroll-mt-6">
        <CsvImport canRun={canRun} />
      </div>

      <ConfirmDialog
        open={confirmKey === OSM_KEY}
        onOpenChange={(o) => !o && setConfirmKey(null)}
        title="Run the OpenStreetMap import?"
        confirmLabel={live ? "Fetch and import" : "Import from snapshot"}
        loading={run.isPending}
        onConfirm={() => run.mutate({ key: OSM_KEY, params: { region: region?.slug ?? "tamil-nadu", live } })}
        description={
          <div className="space-y-3">
            <p>
              This loads shops, amenities, offices and lodging for {region?.name ?? "the study area"}, normalises contact
              details, rejects invalid records and skips duplicates. Existing records from OpenStreetMap are updated.
            </p>
            <label className="flex items-start gap-2.5 rounded-[10px] border border-line bg-surface-2 px-3 py-2.5">
              <Switch checked={live} onCheckedChange={setLive} className="mt-0.5" aria-label="Fetch live data from the Overpass API" />
              <span>
                <span className="font-medium text-ink">Fetch fresh data from the Overpass API</span>
                <span className="block text-[14.5px] leading-5 text-muted">
                  Sends one query for the region&apos;s bounding box to the public Overpass API (overpass-api.de), a shared
                  community service with rate limits. It can take a minute or two. Off: re-import the saved snapshot without
                  any network call.
                </span>
              </span>
            </label>
            <p className="text-[14.5px] text-muted">Data © OpenStreetMap contributors, available under the Open Database License (ODbL).</p>
          </div>
        }
      />
    </div>
  );
}
