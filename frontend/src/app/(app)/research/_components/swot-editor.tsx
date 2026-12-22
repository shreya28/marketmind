"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";

import { EvidenceBadge } from "@/components/evidence";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, NativeSelect } from "@/components/ui/form";
import { Notice } from "@/components/ui/states";
import { useRegion } from "@/hooks/use-region";
import { api, errorMessage, fieldErrors } from "@/lib/api";
import type { EvidenceType, Swot, SwotItem } from "@/lib/types";
import { cn } from "@/lib/utils";

import { EVIDENCE_LABEL } from "./types";

export const QUADRANTS = [
  { key: "strengths", title: "Strengths", hint: "Internal advantages" },
  { key: "weaknesses", title: "Weaknesses", hint: "Internal limitations" },
  { key: "opportunities", title: "Opportunities", hint: "External openings" },
  { key: "threats", title: "Threats", hint: "External risks" },
] as const;
export type QuadrantKey = (typeof QUADRANTS)[number]["key"];

const MAX_ITEMS = 20;
const blank = (): SwotItem => ({ text: "", evidence_type: "unverified", basis: "" });

/** Create or edit a SWOT analysis. Viewers get a read-only view. Mount only while open. */
export function SwotEditor({
  swot, evidenceTypes, canEdit, onClose,
}: { swot?: Swot; evidenceTypes: EvidenceType[]; canEdit: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const region = useRegion();
  const [title, setTitle] = React.useState(swot?.title ?? "");
  const [subject, setSubject] = React.useState(swot?.subject ?? "");
  const [quads, setQuads] = React.useState<Record<QuadrantKey, SwotItem[]>>(() => ({
    strengths: swot?.strengths.map((i) => ({ ...i, basis: i.basis ?? "" })) ?? [blank()],
    weaknesses: swot?.weaknesses.map((i) => ({ ...i, basis: i.basis ?? "" })) ?? [blank()],
    opportunities: swot?.opportunities.map((i) => ({ ...i, basis: i.basis ?? "" })) ?? [blank()],
    threats: swot?.threats.map((i) => ({ ...i, basis: i.basis ?? "" })) ?? [blank()],
  }));

  const save = useMutation({
    mutationFn: () => {
      const clean = (items: SwotItem[]) =>
        items.filter((i) => i.text.trim()).map((i) => ({ text: i.text.trim(), evidence_type: i.evidence_type, basis: i.basis?.trim() || null }));
      const body = {
        title: title.trim(), subject: subject.trim(), region_id: swot ? swot.region_id : region?.id ?? null,
        strengths: clean(quads.strengths), weaknesses: clean(quads.weaknesses),
        opportunities: clean(quads.opportunities), threats: clean(quads.threats),
      };
      return swot ? api.put<Swot>(`/swot/${swot.id}`, body) : api.post<Swot>("/swot", body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["swot"] });
      toast.success(swot ? "SWOT analysis saved" : "SWOT analysis created");
      onClose();
    },
    onError: (err) => toast.error(`Couldn't save: ${errorMessage(err)}`),
  });
  const errs = fieldErrors(save.error);

  function update(q: QuadrantKey, idx: number, patch: Partial<SwotItem>) {
    setQuads((cur) => ({ ...cur, [q]: cur[q].map((it, i) => (i === idx ? { ...it, ...patch } : it)) }));
  }
  function add(q: QuadrantKey) {
    setQuads((cur) => (cur[q].length >= MAX_ITEMS ? cur : { ...cur, [q]: [...cur[q], blank()] }));
  }
  function remove(q: QuadrantKey, idx: number) {
    setQuads((cur) => ({ ...cur, [q]: cur[q].filter((_, i) => i !== idx) }));
  }

  const readOnly = !canEdit;
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      size="xl"
      title={readOnly ? swot?.title ?? "SWOT analysis" : swot ? "Edit SWOT analysis" : "New SWOT analysis"}
      description={readOnly ? swot?.subject : "Label every point with the evidence behind it. Points without a source stay marked as unverified."}
      footer={
        readOnly ? <Button variant="secondary" onClick={onClose}>Close</Button> : (
          <>
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button loading={save.isPending} disabled={title.trim().length < 3 || subject.trim().length < 3} onClick={() => save.mutate()}>
              {swot ? "Save SWOT" : "Create SWOT"}
            </Button>
          </>
        )
      }
    >
      {!readOnly && (
        <div className="mb-5 grid gap-4 md:grid-cols-2">
          <Field label="Title" htmlFor="swot-title" required error={errs.title}>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
          </Field>
          <Field label="Subject" htmlFor="swot-subject" required error={errs.subject} hint="The business, idea or location being assessed.">
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={300} />
          </Field>
        </div>
      )}
      {swot?.generated_by.startsWith("agent") && (
        <Notice tone="warning" className="mb-4">
          Drafted by the research agent{swot.generated_by === "agent+analyst" ? " and edited by an analyst" : ""}. Check each point against its evidence before relying on it.
        </Notice>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {QUADRANTS.map((q) => (
          <section key={q.key} className="rounded-[12px] border border-line bg-surface-2 p-4" aria-labelledby={`q-${q.key}`}>
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h3 id={`q-${q.key}`} className="text-[16px] font-semibold text-ink">{q.title}</h3>
              <span className="text-[14px] text-muted">{q.hint}</span>
            </div>
            {readOnly ? (
              quads[q.key].length ? (
                <ul className="space-y-2.5">
                  {quads[q.key].map((it, i) => (
                    <li key={i} className="text-[15.5px] leading-5 text-ink">
                      <div className="flex items-start justify-between gap-2">
                        <span>{it.text}</span>
                        <EvidenceBadge type={it.evidence_type} className="shrink-0" />
                      </div>
                      {it.basis && <p className="mt-0.5 text-[14.5px] text-muted">Basis: {it.basis}</p>}
                    </li>
                  ))}
                </ul>
              ) : <p className="text-[15px] text-muted">Nothing recorded.</p>
            ) : (
              <div className="space-y-3">
                {quads[q.key].map((it, i) => (
                  <div key={i} className={cn("space-y-1.5 rounded-[10px] border border-line bg-surface p-2.5")}>
                    <div className="flex gap-2">
                      <Input aria-label={`${q.title} point ${i + 1}`} placeholder="Write the point" value={it.text} maxLength={400}
                        onChange={(e) => update(q.key, i, { text: e.target.value })} />
                      <Button variant="ghost" size="icon" aria-label={`Remove ${q.title.toLowerCase()} point ${i + 1}`} onClick={() => remove(q.key, i)}>
                        <Trash2 />
                      </Button>
                    </div>
                    <div className="grid gap-1.5 sm:grid-cols-[180px_1fr]">
                      <NativeSelect aria-label={`Evidence for ${q.title.toLowerCase()} point ${i + 1}`} value={it.evidence_type}
                        onChange={(e) => update(q.key, i, { evidence_type: e.target.value as EvidenceType })}>
                        {evidenceTypes.map((t) => <option key={t} value={t}>{EVIDENCE_LABEL[t] ?? t}</option>)}
                      </NativeSelect>
                      <Input aria-label={`Basis for ${q.title.toLowerCase()} point ${i + 1}`} placeholder="Basis or source (optional)"
                        value={it.basis ?? ""} maxLength={400} onChange={(e) => update(q.key, i, { basis: e.target.value })} />
                    </div>
                  </div>
                ))}
                <Button variant="ghost" size="sm" onClick={() => add(q.key)} disabled={quads[q.key].length >= MAX_ITEMS}>
                  <Plus />Add point
                </Button>
              </div>
            )}
          </section>
        ))}
      </div>
    </Dialog>
  );
}
