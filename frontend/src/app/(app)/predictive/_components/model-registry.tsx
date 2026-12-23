"use client";

import { Boxes } from "lucide-react";
import * as React from "react";

import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { date, num, titleCase } from "@/lib/format";
import type { MLModel } from "@/lib/types";

import { algorithmLabel } from "./types";

export function ModelRegistry({
  models, loading, error, onRetry, selectedId, onSelect, areaName, action,
}: {
  models: MLModel[] | undefined;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  selectedId: number | null;
  onSelect: (id: number) => void;
  areaName?: string;
  action?: React.ReactNode;
}) {
  const columns = React.useMemo<Column<MLModel>[]>(
    () => [
      {
        id: "name",
        header: "Model",
        cell: (m) => (
          <div className="min-w-0">
            <p className="font-medium text-ink">{titleCase(m.name)}</p>
            <p className="truncate text-[14px] text-muted">{m.dataset_name}</p>
          </div>
        ),
      },
      { id: "version", header: "Version", align: "right", cell: (m) => `v${m.version}` },
      { id: "algorithm", header: "Algorithm", cell: (m) => algorithmLabel(m.algorithm) },
      { id: "size", header: "Dataset size", align: "right", cell: (m) => `${num(m.dataset_size)} rows` },
      { id: "created", header: "Trained", cell: (m) => <span className="whitespace-nowrap text-ink-2">{date(m.created_at)}</span> },
      {
        id: "active",
        header: "Status",
        cell: (m) => (m.is_active ? <Badge tone="success">Active</Badge> : <Badge>Superseded</Badge>),
      },
    ],
    [],
  );

  return (
    <Card>
      <CardHeader
        title="Model registry"
        description={`Models trained for ${areaName ?? "this study area"}. Every version is kept, and only the active one is used for predictions.`}
        action={action}
      />
      {error ? (
        <div className="px-5 pb-5"><ErrorState error={error} onRetry={onRetry} /></div>
      ) : (
        <div className="border-t border-line">
          <DataTable
            rows={models ?? []}
            columns={columns}
            getRowId={(m) => m.id}
            loading={loading}
            onRowClick={(m) => onSelect(m.id)}
            rowClassName={(m) => (m.id === selectedId ? "bg-primary-soft/40" : undefined)}
            caption="Trained model versions"
            dense
            empty={
              <EmptyState icon={Boxes} title={`No model trained for ${areaName ?? "this study area"} yet`}>
                Train the commercial activity model to estimate how many retail and food businesses each grid cell
                would be expected to have. Analysts can start training from this page.
              </EmptyState>
            }
          />
        </div>
      )}
    </Card>
  );
}
