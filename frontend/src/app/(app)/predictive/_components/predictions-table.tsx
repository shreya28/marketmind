"use client";

import { useQuery } from "@tanstack/react-query";
import { Grid3x3 } from "lucide-react";
import * as React from "react";

import { EvidenceBadge } from "@/components/evidence";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { DataTable, type Column } from "@/components/ui/data-table";
import { NativeSelect } from "@/components/ui/form";
import { InfoTip } from "@/components/ui/misc";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { api, ApiError } from "@/lib/api";
import { num } from "@/lib/format";
import { cn } from "@/lib/utils";

import { algorithmLabel, type ActivityPredictions, type CellSignal, type PredictedCell } from "./types";

const PAGE_SIZE = 15;

const SIGNAL: Record<CellSignal, { label: string; tone: "primary" | "neutral" | "sage" }> = {
  below_expected: { label: "Fewer than expected", tone: "primary" },
  as_expected: { label: "Within normal range", tone: "neutral" },
  above_expected: { label: "More than expected", tone: "sage" },
};

export function PredictionsTable({ regionId, hasModels }: { regionId: number | undefined; hasModels: boolean }) {
  const [signal, setSignal] = React.useState<"" | CellSignal>("");
  const [page, setPage] = React.useState(1);

  const q = useQuery({
    queryKey: ["ml-predictions", regionId],
    enabled: !!regionId && hasModels,
    queryFn: () => api.get<ActivityPredictions>("/ml/activity/predictions", { region_id: regionId }),
    retry: (count, err) => !(err instanceof ApiError && (err.status === 404 || err.status === 422)) && count < 2,
  });

  const cells = React.useMemo(
    () => (q.data?.cells ?? []).filter((c) => !signal || c.signal === signal),
    [q.data, signal],
  );
  const pageRows = cells.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const columns = React.useMemo<Column<PredictedCell>[]>(
    () => [
      {
        id: "cell",
        header: "Cell centre",
        cell: (c) => <span className="tabular text-ink-2">{c.lat.toFixed(4)}, {c.lon.toFixed(4)}</span>,
      },
      { id: "observed", header: "Observed", align: "right", cell: (c) => num(c.target) },
      { id: "expected", header: "Predicted (estimate)", align: "right", cell: (c) => num(c.expected, 1) },
      {
        id: "residual",
        header: "Residual",
        align: "right",
        cell: (c) => (
          <span className={cn(c.signal === "below_expected" && "text-primary", c.signal === "above_expected" && "text-ink")}>
            {c.residual > 0 ? "+" : c.residual < 0 ? "−" : ""}{num(Math.abs(c.residual), 1)}
          </span>
        ),
      },
      {
        id: "signal",
        header: "Reading",
        cell: (c) => <Badge tone={SIGNAL[c.signal]?.tone ?? "neutral"}>{SIGNAL[c.signal]?.label ?? c.signal}</Badge>,
      },
    ],
    [],
  );

  const notReady = q.error instanceof ApiError && (q.error.status === 404 || q.error.status === 422);

  return (
    <Card>
      <CardHeader
        title={
          <span className="inline-flex items-center gap-1.5">
            Predictions by grid cell
            <InfoTip>
              Observed is the count of retail and food businesses mapped in the cell. Predicted is what the active model
              expects from the civic and service anchors around it. Residual is observed minus predicted.
            </InfoTip>
          </span>
        }
        description={
          q.data
            ? `Active model: ${algorithmLabel(q.data.model.algorithm)} v${q.data.model.version}. Cells more than ${num(q.data.threshold, 2)} businesses (the held-out RMSE) from the prediction are flagged.`
            : "Expected against observed business counts for each ~500 m cell."
        }
        action={<EvidenceBadge type="calculated" />}
      />
      {hasModels && q.data && (
        <div className="flex flex-wrap items-end gap-3 px-5 pb-3">
          <label className="flex flex-col gap-1 text-[14px] text-muted">
            Reading
            <NativeSelect
              value={signal}
              onChange={(e) => { setSignal(e.target.value as "" | CellSignal); setPage(1); }}
              className="w-52"
            >
              <option value="">All cells</option>
              <option value="below_expected">Fewer than expected</option>
              <option value="as_expected">Within normal range</option>
              <option value="above_expected">More than expected</option>
            </NativeSelect>
          </label>
          <p className="pb-2 text-[14.5px] text-muted">
            Sorted by residual, lowest first. A cell with fewer businesses than expected is a prompt to investigate, not
            evidence of unmet demand.
          </p>
        </div>
      )}
      {!hasModels || notReady ? (
        <div className="border-t border-line px-5 py-10">
          <EmptyState icon={Grid3x3} title="No predictions yet">
            {notReady ? (q.error as ApiError).message : "Train a model first. Predictions use the active model version."}
          </EmptyState>
        </div>
      ) : q.isError ? (
        <div className="px-5 pb-5"><ErrorState error={q.error} onRetry={() => q.refetch()} /></div>
      ) : (
        <div className="border-t border-line">
          <DataTable
            rows={pageRows}
            columns={columns}
            getRowId={(c) => `${c.lat}-${c.lon}`}
            loading={q.isLoading}
            caption="Predicted and observed business counts per grid cell"
            dense
            page={page}
            pageSize={PAGE_SIZE}
            total={cells.length}
            onPage={setPage}
            empty={<EmptyState title="No cells match this reading">Choose another reading to see more cells.</EmptyState>}
          />
        </div>
      )}
    </Card>
  );
}
