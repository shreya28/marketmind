"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderOpen, Scale, Trash2 } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { type Column, DataTable } from "@/components/ui/data-table";
import { ConfirmDialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { api, errorMessage } from "@/lib/api";
import { date, inrCompact, num } from "@/lib/format";
import type { FeasibilityAssessment } from "@/lib/types";
import { cn } from "@/lib/utils";

export function SavedList({
  canEdit, openId, onOpen,
}: { canEdit: boolean; openId: number | null; onOpen: (a: FeasibilityAssessment) => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["feasibility"], queryFn: () => api.get<FeasibilityAssessment[]>("/feasibility") });
  const [deleting, setDeleting] = React.useState<FeasibilityAssessment | null>(null);

  const del = useMutation({
    mutationFn: (id: number) => api.del<void>(`/feasibility/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["feasibility"] });
      toast.success("Assessment deleted");
      setDeleting(null);
    },
    onError: (err) => toast.error(`Couldn't delete: ${errorMessage(err)}`),
  });

  const columns: Column<FeasibilityAssessment>[] = [
    {
      id: "title",
      header: "Assessment",
      cell: (a) => (
        <div className="min-w-0">
          <p className="font-medium text-ink">{a.title}</p>
          <p className="text-[14px] text-muted">{[a.business_type, a.location_label].filter(Boolean).join(", ")}</p>
        </div>
      ),
    },
    {
      id: "profit",
      header: "Base monthly profit",
      align: "right",
      cell: (a) => {
        const v = a.results?.scenarios?.base?.monthly_operating_profit;
        return <span className={cn(v !== undefined && v <= 0 && "text-danger")}>{inrCompact(v)}</span>;
      },
    },
    {
      id: "payback",
      header: "Base payback",
      align: "right",
      cell: (a) => {
        const m = a.results?.scenarios?.base?.payback_months;
        return m === null || m === undefined ? <span className="text-muted">Beyond 5 years</span> : `${num(m, 1)} months`;
      },
    },
    { id: "created", header: "Saved", align: "right", cell: (a) => date(a.created_at) },
    {
      id: "actions",
      header: <span className="sr-only">Actions</span>,
      align: "right",
      cell: (a) => (
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="sm" onClick={(e) => { e.stopPropagation(); onOpen(a); }}><FolderOpen />Open</Button>
          {canEdit && (
            <Button variant="ghost" size="icon-sm" aria-label={`Delete ${a.title}`} onClick={(e) => { e.stopPropagation(); setDeleting(a); }}>
              <Trash2 />
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <Card>
      <CardHeader title="Saved assessments" description="Each keeps the exact inputs and results from when it was saved." />
      <div className="border-t border-line">
        {q.isError ? (
          <div className="p-5"><ErrorState error={q.error} onRetry={() => q.refetch()} /></div>
        ) : (
          <DataTable
            rows={q.data ?? []}
            columns={columns}
            getRowId={(a) => a.id}
            loading={q.isPending}
            onRowClick={onOpen}
            caption="Saved feasibility assessments"
            rowClassName={(a) => (a.id === openId ? "bg-primary-soft/40" : undefined)}
            empty={
              <EmptyState icon={Scale} title="No saved assessments">
                {canEdit ? "Calculate a scenario, then save it to keep the inputs and results together." : "Assessments saved by analysts will appear here."}
              </EmptyState>
            }
          />
        )}
      </div>
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        tone="danger"
        title="Delete this assessment?"
        description={<>“{deleting?.title}” and its saved results will be removed permanently. This cannot be undone.</>}
        confirmLabel="Delete assessment"
        loading={del.isPending}
        onConfirm={() => deleting && del.mutate(deleting.id)}
      />
    </Card>
  );
}
