"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CircleDashed, PencilLine } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";

import { EvidenceBadge } from "@/components/evidence";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, NativeSelect, Textarea } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/misc";
import { api, errorMessage } from "@/lib/api";
import type { EvidenceType, ResearchProject } from "@/lib/types";
import { cn } from "@/lib/utils";

import { EVIDENCE_LABEL, projectBody, type SectionsMeta } from "./types";

export function SectionsCard({
  project, meta, canEdit,
}: { project: ResearchProject; meta: SectionsMeta; canEdit: boolean }) {
  const [editing, setEditing] = React.useState<string | null>(null);
  const written = meta.sections.filter((s) => project.sections[s.key]?.content?.trim()).length;

  return (
    <Card>
      <CardHeader
        title="Report sections"
        description={`${written} of ${meta.sections.length} written. Label each section with the strongest evidence it rests on.`}
      />
      <ol className="divide-y divide-line border-t border-line">
        {meta.sections.map((s, i) => (
          <SectionRow
            key={s.key}
            index={i + 1}
            sectionKey={s.key}
            title={s.title}
            project={project}
            evidenceTypes={meta.evidence_types}
            canEdit={canEdit}
            editing={editing === s.key}
            onEdit={() => setEditing(s.key)}
            onDone={() => setEditing(null)}
          />
        ))}
      </ol>
    </Card>
  );
}

function SectionRow({
  index, sectionKey, title, project, evidenceTypes, canEdit, editing, onEdit, onDone,
}: {
  index: number; sectionKey: string; title: string; project: ResearchProject; evidenceTypes: EvidenceType[];
  canEdit: boolean; editing: boolean; onEdit: () => void; onDone: () => void;
}) {
  const current = project.sections[sectionKey];
  const hasContent = !!current?.content?.trim();
  return (
    <li className={cn("px-5 py-4", editing && "bg-surface-2")}>
      <div className="flex items-start gap-3">
        <span className="tabular mt-0.5 w-6 shrink-0 text-[12.5px] text-muted">{index}.</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[14px] font-semibold text-ink">{title}</h3>
            {hasContent ? (
              <>
                <CheckCircle2 className="size-3.5 text-success" aria-label="Written" />
                <EvidenceBadge type={current.evidence_type} />
              </>
            ) : (
              <span className="inline-flex items-center gap-1 text-[12px] text-muted"><CircleDashed className="size-3.5" />Not written yet</span>
            )}
            {canEdit && !editing && (
              <Button variant="ghost" size="sm" className="ml-auto" onClick={onEdit} aria-label={`Edit ${title}`}>
                <PencilLine />{hasContent ? "Edit" : "Write"}
              </Button>
            )}
          </div>
          {editing ? (
            <SectionEditor key={sectionKey} sectionKey={sectionKey} title={title} project={project} evidenceTypes={evidenceTypes} onDone={onDone} />
          ) : hasContent ? (
            <p className="mt-1.5 whitespace-pre-line text-[13.5px] leading-6 text-ink-2">{current.content}</p>
          ) : null}
        </div>
      </div>
    </li>
  );
}

function SectionEditor({
  sectionKey, title, project, evidenceTypes, onDone,
}: { sectionKey: string; title: string; project: ResearchProject; evidenceTypes: EvidenceType[]; onDone: () => void }) {
  const qc = useQueryClient();
  const current = project.sections[sectionKey];
  const [content, setContent] = React.useState(current?.content ?? "");
  const [evidence, setEvidence] = React.useState<EvidenceType>(current?.evidence_type ?? "unverified");

  const save = useMutation({
    mutationFn: () =>
      api.put<ResearchProject>(`/research/projects/${project.id}`, projectBody(project, {
        sections: { ...project.sections, [sectionKey]: { content, evidence_type: evidence } },
      })),
    onSuccess: (p) => {
      qc.setQueryData(["research-project", p.id], p);
      qc.invalidateQueries({ queryKey: ["research-projects"] });
      toast.success(`${title} saved`);
      onDone();
    },
    onError: (err) => toast.error(`Couldn't save: ${errorMessage(err)}`),
  });

  const id = `sec-${sectionKey}`;
  return (
    <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Field label="Content" htmlFor={`${id}-content`} hint={`${content.length.toLocaleString("en-IN")} of 20,000 characters`}>
        <Textarea value={content} onChange={(e) => setContent(e.target.value)} rows={8} maxLength={20000} autoFocus />
      </Field>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Evidence type" htmlFor={`${id}-evidence`} className="w-60">
          <NativeSelect value={evidence} onChange={(e) => setEvidence(e.target.value as EvidenceType)}>
            {evidenceTypes.map((t) => <option key={t} value={t}>{EVIDENCE_LABEL[t] ?? t}</option>)}
          </NativeSelect>
        </Field>
        <div className="pb-1.5"><EvidenceBadge type={evidence} /></div>
        <div className="ml-auto flex gap-2">
          <Button type="button" variant="secondary" onClick={onDone}>Cancel</Button>
          <Button type="submit" loading={save.isPending}>Save section</Button>
        </div>
      </div>
    </form>
  );
}

export function SectionsSkeleton() {
  return (
    <Card>
      <CardHeader title="Report sections" />
      <CardBody className="space-y-3">
        {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-10" />)}
      </CardBody>
    </Card>
  );
}
