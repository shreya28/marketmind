"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, FileSearch, PencilLine } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/misc";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { useCan } from "@/hooks/use-auth";
import { api, ApiError, errorMessage } from "@/lib/api";
import { date, relative } from "@/lib/format";
import type { ResearchProject } from "@/lib/types";

import { MarketStructurePanel } from "../_components/market-structure";
import { ProjectDialog } from "../_components/project-dialog";
import { SectionsCard, SectionsSkeleton } from "../_components/sections";
import { SourcesPanel } from "../_components/sources-panel";
import { projectBody, STATUS_LABEL, STATUS_TONE, type SectionsMeta } from "../_components/types";

export default function ResearchProjectPage() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const can = useCan();
  const canEdit = can("analyst");
  const qc = useQueryClient();
  const [editing, setEditing] = React.useState(false);
  const [confirmFinal, setConfirmFinal] = React.useState(false);

  const project = useQuery({
    queryKey: ["research-project", id],
    enabled: Number.isFinite(id),
    queryFn: () => api.get<ResearchProject>(`/research/projects/${id}`),
  });
  const meta = useQuery({ queryKey: ["research-sections"], queryFn: () => api.get<SectionsMeta>("/research/sections"), staleTime: Infinity });

  const setStatus = useMutation({
    mutationFn: (status: ResearchProject["status"]) =>
      api.put<ResearchProject>(`/research/projects/${id}`, projectBody(project.data!, { status })),
    onSuccess: (p) => {
      qc.setQueryData(["research-project", p.id], p);
      qc.invalidateQueries({ queryKey: ["research-projects"] });
      toast.success(`Status set to ${STATUS_LABEL[p.status].toLowerCase()}`);
      setConfirmFinal(false);
    },
    onError: (err) => toast.error(`Couldn't change the status: ${errorMessage(err)}`),
  });

  const back = (
    <Button asChild variant="ghost" size="sm" className="mb-3 -ml-2">
      <Link href="/research"><ChevronLeft />All research</Link>
    </Button>
  );

  if (project.isError) {
    const notFound = project.error instanceof ApiError && project.error.status === 404;
    return (
      <>
        {back}
        {notFound ? (
          <EmptyState icon={FileSearch} title="Research project not found" className="py-16">
            It may have been removed. Go back to the list to open another project.
          </EmptyState>
        ) : <ErrorState error={project.error} onRetry={() => project.refetch()} />}
      </>
    );
  }

  const p = project.data;
  return (
    <>
      {back}
      {p ? (
        <PageHeader
          title={p.title}
          description={p.objective}
          meta={
            <>
              <Badge tone={STATUS_TONE[p.status]}>{STATUS_LABEL[p.status]}</Badge>
              {p.industry && <Badge tone="outline">{p.industry}</Badge>}
              {p.dimensions.map((d) => <Badge key={d}>{d}</Badge>)}
              <span className="text-[12.5px] text-muted">Started {date(p.created_at)}, updated {relative(p.updated_at)}</span>
            </>
          }
          actions={canEdit ? (
            <>
              <label className="flex items-center gap-2 text-[13px] text-muted">
                Status
                <NativeSelect className="w-36" value={p.status} disabled={setStatus.isPending}
                  onChange={(e) => {
                    const v = e.target.value as ResearchProject["status"];
                    if (v === "final") setConfirmFinal(true);
                    else setStatus.mutate(v);
                  }}>
                  <option value="draft">Draft</option>
                  <option value="in_review">In review</option>
                  <option value="final">Final</option>
                </NativeSelect>
              </label>
              <Button variant="secondary" onClick={() => setEditing(true)}><PencilLine />Edit details</Button>
            </>
          ) : undefined}
        />
      ) : (
        <div className="mb-6 space-y-3"><Skeleton className="h-10 w-2/3" /><Skeleton className="h-5 w-1/2" /></div>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-4">
          {meta.isError ? (
            <ErrorState error={meta.error} onRetry={() => meta.refetch()} />
          ) : p && meta.data ? (
            <SectionsCard project={p} meta={meta.data} canEdit={canEdit} />
          ) : <SectionsSkeleton />}
        </div>
        <div className="min-w-0 space-y-4">
          {p ? <SourcesPanel project={p} canEdit={canEdit} /> : <Skeleton className="h-64 rounded-[14px]" />}
        </div>
      </div>

      <div className="mt-4">
        {p ? <MarketStructurePanel key={p.id} defaultIndustry={p.industry} /> : <Skeleton className="h-72 rounded-[14px]" />}
      </div>

      {editing && p && <ProjectDialog project={p} onClose={() => setEditing(false)} />}
      <ConfirmDialog
        open={confirmFinal}
        onOpenChange={setConfirmFinal}
        title="Mark this research as final?"
        description="Final research is treated as reviewed and ready to cite in reports. You can move it back to draft later if something changes."
        confirmLabel="Mark as final"
        loading={setStatus.isPending}
        onConfirm={() => setStatus.mutate("final")}
      />
    </>
  );
}
