"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Library, Link2, Plus, Search, Unlink } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";

import { VerificationBadge } from "@/components/evidence";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/misc";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { api, errorMessage, fieldErrors } from "@/lib/api";
import { date } from "@/lib/format";
import type { ResearchProject, Source, Verification } from "@/lib/types";
import { cn } from "@/lib/utils";

import { SOURCE_TYPES, sourceTypeLabel, type SourceBody } from "./types";

export function SourcesPanel({ project, canEdit }: { project: ResearchProject; canEdit: boolean }) {
  const qc = useQueryClient();
  const [linking, setLinking] = React.useState(false);
  const [adding, setAdding] = React.useState(false);
  const [unlinking, setUnlinking] = React.useState<Source | null>(null);

  const unlink = useMutation({
    mutationFn: (sourceId: number) => api.del<ResearchProject>(`/research/projects/${project.id}/sources/${sourceId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["research-project", project.id] });
      qc.invalidateQueries({ queryKey: ["research-projects"] });
      toast.success("Source unlinked");
      setUnlinking(null);
    },
    onError: (err) => toast.error(`Couldn't unlink: ${errorMessage(err)}`),
  });

  return (
    <Card>
      <CardHeader
        title="Linked sources"
        description="References this research relies on. Each keeps its own verification status."
        action={canEdit ? (
          <>
            <Button variant="secondary" size="sm" onClick={() => setLinking(true)}><Link2 />Link</Button>
            <Button variant="secondary" size="sm" onClick={() => setAdding(true)}><Plus />Add</Button>
          </>
        ) : undefined}
      />
      <CardBody>
        {project.source_links.length === 0 ? (
          <EmptyState icon={Library} title="No sources linked" className="py-6">
            {canEdit ? "Link a source already in the library, or add a new one with its full citation." : "No references have been linked to this project yet."}
          </EmptyState>
        ) : (
          <ul className="space-y-3">
            {project.source_links.map(({ id, source: s, note }) => (
              <li key={id} className="rounded-[12px] border border-line bg-surface-2 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[14.5px] text-muted">{s.organisation}</p>
                    <p className="text-[15.5px] font-medium leading-5 text-ink">
                      {s.url ? (
                        <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-start gap-1 hover:text-primary hover:underline">
                          {s.title}<ExternalLink className="mt-1 size-3 shrink-0" aria-label="Opens in a new tab" />
                        </a>
                      ) : s.title}
                    </p>
                  </div>
                  {canEdit && (
                    <Button variant="ghost" size="icon-sm" aria-label={`Unlink ${s.title}`} onClick={() => setUnlinking(s)}>
                      <Unlink />
                    </Button>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Badge tone="outline">{sourceTypeLabel(s.source_type)}</Badge>
                  <VerificationBadge status={s.verification_status as Verification} />
                  {s.license && <Badge>{s.license}</Badge>}
                </div>
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[14px]">
                  <dt className="text-muted">Published</dt><dd className="tabular text-ink-2">{date(s.publication_date)}</dd>
                  <dt className="text-muted">Accessed</dt><dd className="tabular text-ink-2">{date(s.access_date)}</dd>
                  {s.geographic_coverage && (<><dt className="text-muted">Coverage</dt><dd className="text-ink-2">{s.geographic_coverage}</dd></>)}
                </dl>
                {s.relevant_figures && <p className="mt-2 text-[14.5px] leading-5 text-ink-2"><span className="text-muted">Figures used: </span>{s.relevant_figures}</p>}
                {note && <p className="mt-1 text-[14.5px] leading-5 text-muted">Note: {note}</p>}
              </li>
            ))}
          </ul>
        )}
      </CardBody>

      {linking && <LinkSourceDialog project={project} onClose={() => setLinking(false)} />}
      {adding && <AddSourceDialog project={project} onClose={() => setAdding(false)} />}
      <ConfirmDialog
        open={!!unlinking}
        onOpenChange={(o) => !o && setUnlinking(null)}
        title="Unlink this source?"
        description={<>“{unlinking?.title}” will no longer be listed as a reference for this project. The source stays in the library.</>}
        confirmLabel="Unlink source"
        loading={unlink.isPending}
        onConfirm={() => unlinking && unlink.mutate(unlinking.id)}
      />
    </Card>
  );
}

function useLinkMutation(project: ResearchProject, onDone: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ sourceId, note }: { sourceId: number; note: string | null }) =>
      api.post<ResearchProject>(`/research/projects/${project.id}/sources`, { source_id: sourceId, note }),
    onSuccess: (p) => {
      qc.setQueryData(["research-project", p.id], p);
      qc.invalidateQueries({ queryKey: ["research-projects"] });
      toast.success("Source linked");
      onDone();
    },
    onError: (err) => toast.error(`Couldn't link: ${errorMessage(err)}`),
  });
}

function LinkSourceDialog({ project, onClose }: { project: ResearchProject; onClose: () => void }) {
  const sources = useQuery({ queryKey: ["sources"], queryFn: () => api.get<Source[]>("/sources") });
  const [query, setQuery] = React.useState("");
  const [selected, setSelected] = React.useState<number | null>(null);
  const [note, setNote] = React.useState("");
  const link = useLinkMutation(project, onClose);

  const linked = new Set(project.source_links.map((l) => l.source.id));
  const ql = query.trim().toLowerCase();
  const available = (sources.data ?? []).filter(
    (s) => !linked.has(s.id) && (!ql || `${s.organisation} ${s.title}`.toLowerCase().includes(ql)),
  );

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      size="lg"
      title="Link a source"
      description="Choose a reference from the source library."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button disabled={selected === null} loading={link.isPending}
            onClick={() => selected !== null && link.mutate({ sourceId: selected, note: note.trim() || null })}>
            Link source
          </Button>
        </>
      }
    >
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
        <Input aria-label="Search sources" placeholder="Search by organisation or title" className="pl-9" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {sources.isError ? (
        <ErrorState error={sources.error} onRetry={() => sources.refetch()} />
      ) : sources.isPending ? (
        <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>
      ) : available.length === 0 ? (
        <EmptyState title={sources.data.length === 0 ? "The source library is empty" : "No matching sources"} className="py-6">
          {sources.data.length === 0 ? "Close this and use Add to record a new source." : "Try another search, or add the source as new."}
        </EmptyState>
      ) : (
        <ul role="listbox" aria-label="Sources" className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
          {available.map((s) => (
            <li key={s.id} role="option" aria-selected={selected === s.id}>
              <button type="button" onClick={() => setSelected(s.id)}
                className={cn(
                  "w-full cursor-pointer rounded-[10px] border px-3 py-2.5 text-left transition-colors",
                  selected === s.id ? "border-primary/50 bg-primary-soft" : "border-line bg-surface hover:bg-surface-2",
                )}>
                <p className="text-[14px] text-muted">{s.organisation}</p>
                <p className="text-[15.5px] font-medium text-ink">{s.title}</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <Badge tone="outline">{sourceTypeLabel(s.source_type)}</Badge>
                  <VerificationBadge status={s.verification_status as Verification} />
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Field label="Note" htmlFor="link-note" className="mt-4" hint="Optional. What this source supports in the project.">
        <Input value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </Dialog>
  );
}

const EMPTY_SOURCE: SourceBody = {
  organisation: "", title: "", url: "", source_type: "secondary", license: "", publication_date: "", access_date: "",
  geographic_coverage: "", relevant_figures: "", verification_status: "unverified", notes: "",
};

function AddSourceDialog({ project, onClose }: { project: ResearchProject; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = React.useState<SourceBody>(() => ({ ...EMPTY_SOURCE, access_date: new Date().toISOString().slice(0, 10) }));
  const link = useLinkMutation(project, onClose);
  const set = <K extends keyof SourceBody>(k: K, v: SourceBody[K]) => setF((cur) => ({ ...cur, [k]: v }));

  const create = useMutation({
    mutationFn: () => {
      const blankToNull = (v: string | null) => (v && v.trim() ? v.trim() : null);
      const body: SourceBody = {
        organisation: f.organisation.trim(), title: f.title.trim(), url: blankToNull(f.url), source_type: f.source_type,
        license: blankToNull(f.license), publication_date: blankToNull(f.publication_date), access_date: blankToNull(f.access_date),
        geographic_coverage: blankToNull(f.geographic_coverage), relevant_figures: blankToNull(f.relevant_figures),
        verification_status: f.verification_status, notes: blankToNull(f.notes),
      };
      return api.post<Source>("/sources", body);
    },
    onSuccess: (s) => {
      qc.invalidateQueries({ queryKey: ["sources"] });
      link.mutate({ sourceId: s.id, note: null });
    },
    onError: (err) => toast.error(`Couldn't add the source: ${errorMessage(err)}`),
  });
  const errs = fieldErrors(create.error);
  const valid = f.organisation.trim().length >= 2 && f.title.trim().length >= 2;

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      size="lg"
      title="Add a source"
      description="Record the full citation. The source is added to the library and linked to this project."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button disabled={!valid} loading={create.isPending || link.isPending} onClick={() => create.mutate()}>Add and link source</Button>
        </>
      }
    >
      <form className="grid gap-4 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (valid) create.mutate(); }}>
        <Field label="Organisation" htmlFor="src-org" required error={errs.organisation} hint="Publisher or author body.">
          <Input value={f.organisation} maxLength={200} onChange={(e) => set("organisation", e.target.value)} />
        </Field>
        <Field label="Title" htmlFor="src-title" required error={errs.title}>
          <Input value={f.title} maxLength={300} onChange={(e) => set("title", e.target.value)} />
        </Field>
        <Field label="URL" htmlFor="src-url" error={errs.url} className="md:col-span-2" hint="Full address, starting with https://">
          <Input type="url" inputMode="url" value={f.url ?? ""} onChange={(e) => set("url", e.target.value)} />
        </Field>
        <Field label="Source type" htmlFor="src-type" error={errs.source_type}>
          <NativeSelect value={f.source_type} onChange={(e) => set("source_type", e.target.value)}>
            {SOURCE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </NativeSelect>
        </Field>
        <Field label="Licence" htmlFor="src-license" error={errs.license} hint="For example, the dataset’s stated licence.">
          <Input value={f.license ?? ""} maxLength={200} onChange={(e) => set("license", e.target.value)} />
        </Field>
        <Field label="Publication date" htmlFor="src-pub" error={errs.publication_date}>
          <Input type="date" value={f.publication_date ?? ""} onChange={(e) => set("publication_date", e.target.value)} />
        </Field>
        <Field label="Access date" htmlFor="src-access" error={errs.access_date} hint="When you consulted it.">
          <Input type="date" value={f.access_date ?? ""} onChange={(e) => set("access_date", e.target.value)} />
        </Field>
        <Field label="Geographic coverage" htmlFor="src-geo" error={errs.geographic_coverage}>
          <Input value={f.geographic_coverage ?? ""} maxLength={200} onChange={(e) => set("geographic_coverage", e.target.value)} />
        </Field>
        <Field label="Verification status" htmlFor="src-verify" error={errs.verification_status}>
          <NativeSelect value={f.verification_status} onChange={(e) => set("verification_status", e.target.value)}>
            <option value="unverified">Unverified</option>
            <option value="needs_review">Needs review</option>
            <option value="verified">Verified</option>
            <option value="rejected">Rejected</option>
          </NativeSelect>
        </Field>
        <Field label="Relevant figures" htmlFor="src-figures" error={errs.relevant_figures} className="md:col-span-2"
          hint="The specific figures you take from this source, with page or table references.">
          <Textarea rows={3} value={f.relevant_figures ?? ""} maxLength={4000} onChange={(e) => set("relevant_figures", e.target.value)} />
        </Field>
        <Field label="Notes" htmlFor="src-notes" error={errs.notes} className="md:col-span-2">
          <Textarea rows={2} value={f.notes ?? ""} maxLength={4000} onChange={(e) => set("notes", e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}
