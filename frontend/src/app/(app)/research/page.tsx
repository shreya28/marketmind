"use client";

import { useQuery } from "@tanstack/react-query";
import { BookOpen, Grid2x2, Plus, Telescope } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/misc";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { useCan } from "@/hooks/use-auth";
import { api } from "@/lib/api";
import { num, relative } from "@/lib/format";
import type { EvidenceType, ResearchProject } from "@/lib/types";

import { ProjectDialog } from "./_components/project-dialog";
import { SwotPanel } from "./_components/swot-panel";
import { STATUS_LABEL, STATUS_TONE, type SectionsMeta } from "./_components/types";

export default function ResearchPage() {
  const can = useCan();
  const router = useRouter();
  const [creating, setCreating] = React.useState(false);
  const [statusFilter, setStatusFilter] = React.useState<"" | ResearchProject["status"]>("");

  const projects = useQuery({ queryKey: ["research-projects"], queryFn: () => api.get<ResearchProject[]>("/research/projects") });
  const meta = useQuery({ queryKey: ["research-sections"], queryFn: () => api.get<SectionsMeta>("/research/sections"), staleTime: Infinity });
  const totalSections = meta.data?.sections.length ?? 15;
  const evidenceTypes: EvidenceType[] = meta.data?.evidence_types ?? ["unverified"];

  const rows = (projects.data ?? []).filter((p) => !statusFilter || p.status === statusFilter);

  return (
    <>
      <PageHeader
        title="Market research"
        description="Structured research projects with sourced sections, linked references and SWOT analyses."
        actions={can("analyst") ? <Button onClick={() => setCreating(true)}><Plus />New research project</Button> : undefined}
      />

      <Tabs defaultValue="projects">
        <TabsList className="mb-5">
          <TabsTrigger value="projects"><BookOpen />Research projects</TabsTrigger>
          <TabsTrigger value="swot"><Grid2x2 />SWOT analyses</TabsTrigger>
        </TabsList>

        <TabsContent value="projects" data-scout-panel="research.projects">
          <div className="mb-4 flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by status">
            {([["", "All"], ["draft", "Draft"], ["in_review", "In review"], ["final", "Final"]] as const).map(([v, label]) => (
              <Button key={v} size="sm" variant={statusFilter === v ? "subtle" : "ghost"} aria-pressed={statusFilter === v}
                onClick={() => setStatusFilter(v)}>
                {label}
                {projects.data && (
                  <span className="tabular text-muted">{num(v ? projects.data.filter((p) => p.status === v).length : projects.data.length)}</span>
                )}
              </Button>
            ))}
          </div>

          {projects.isError ? (
            <ErrorState error={projects.error} onRetry={() => projects.refetch()} />
          ) : projects.isPending ? (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-44 rounded-[14px]" />)}
            </div>
          ) : rows.length === 0 ? (
            <Card className="py-12">
              {projects.data.length === 0 ? (
                <EmptyState icon={Telescope} title="No research projects yet"
                  action={can("analyst") ? <Button onClick={() => setCreating(true)}><Plus />New research project</Button> : undefined}>
                  {can("analyst")
                    ? "Start a project with a clear objective, then write each section and link the sources behind it."
                    : "An analyst can start a project. Projects appear here once created."}
                </EmptyState>
              ) : (
                <EmptyState title="No projects with this status">
                  <Button variant="link" onClick={() => setStatusFilter("")}>Show all projects</Button>
                </EmptyState>
              )}
            </Card>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {rows.map((p) => {
                const written = Object.values(p.sections ?? {}).filter((s) => s.content?.trim()).length;
                const progress = Math.round((written / totalSections) * 100);
                return (
                  <Link key={p.id} href={`/research/${p.id}`}
                    className="group flex flex-col rounded-[14px] border border-line bg-surface p-4 shadow-sm transition-colors hover:border-line-strong hover:bg-surface-2">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="line-clamp-2 text-[17px] font-semibold text-ink group-hover:text-primary">{p.title}</h2>
                      <Badge tone={STATUS_TONE[p.status]}>{STATUS_LABEL[p.status]}</Badge>
                    </div>
                    <p className="mt-1.5 line-clamp-3 text-[15px] leading-5 text-muted">{p.objective}</p>
                    {(p.industry || p.dimensions.length > 0) && (
                      <div className="mt-3 flex flex-wrap gap-1">
                        {p.industry && <Badge tone="outline">{p.industry}</Badge>}
                        {p.dimensions.slice(0, 4).map((d) => <Badge key={d}>{d}</Badge>)}
                        {p.dimensions.length > 4 && <Badge>+{p.dimensions.length - 4}</Badge>}
                      </div>
                    )}
                    <div className="mt-auto pt-4">
                      <div className="mb-1.5 flex items-center justify-between text-[14px] text-muted">
                        <span className="tabular">{written} of {totalSections} sections written</span>
                        <span className="tabular">{num(p.source_links.length)} {p.source_links.length === 1 ? "source" : "sources"}</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}
                        aria-label="Sections written">
                        <div className="h-full rounded-full bg-primary" style={{ width: `${progress}%` }} />
                      </div>
                      <p className="mt-2 text-[14px] text-muted">Updated {relative(p.updated_at)}</p>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="swot">
          <SwotPanel evidenceTypes={evidenceTypes} />
        </TabsContent>
      </Tabs>

      {creating && <ProjectDialog onClose={() => setCreating(false)} onSaved={(p) => router.push(`/research/${p.id}`)} />}
    </>
  );
}
