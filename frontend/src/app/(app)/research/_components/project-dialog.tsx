"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/form";
import { useRegion, useTaxonomy } from "@/hooks/use-region";
import { api, errorMessage, fieldErrors } from "@/lib/api";
import type { ResearchProject } from "@/lib/types";
import { cn } from "@/lib/utils";

import { DIMENSION_SUGGESTIONS, projectBody, type ProjectBody } from "./types";

const MAX_DIMENSIONS = 12;

/**
 * Create a research project, or edit the details of an existing one. Mount it only while open so the form
 * starts from the current values each time.
 */
export function ProjectDialog({
  project, onClose, onSaved,
}: { project?: ResearchProject; onClose: () => void; onSaved?: (p: ResearchProject) => void }) {
  const qc = useQueryClient();
  const region = useRegion();
  const { data: tax } = useTaxonomy();
  const [title, setTitle] = React.useState(project?.title ?? "");
  const [objective, setObjective] = React.useState(project?.objective ?? "");
  const [industry, setIndustry] = React.useState(project?.industry ?? "");
  const [dimensions, setDimensions] = React.useState<string[]>(project?.dimensions ?? []);
  const [custom, setCustom] = React.useState("");

  const save = useMutation({
    mutationFn: () => {
      const patch = {
        title: title.trim(), objective: objective.trim(), industry: industry || null, dimensions,
      };
      if (project) return api.put<ResearchProject>(`/research/projects/${project.id}`, projectBody(project, patch));
      const body: ProjectBody = { ...patch, region_id: region?.id ?? null, status: "draft", sections: {} };
      return api.post<ResearchProject>("/research/projects", body);
    },
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: ["research-projects"] });
      qc.setQueryData(["research-project", p.id], p);
      toast.success(project ? "Project details saved" : "Research project created");
      onSaved?.(p);
      onClose();
    },
    onError: (err) => toast.error(`Couldn't save: ${errorMessage(err)}`),
  });
  const errs = fieldErrors(save.error);

  function toggle(d: string) {
    setDimensions((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : cur.length < MAX_DIMENSIONS ? [...cur, d] : cur));
  }
  function addCustom() {
    const v = custom.trim();
    if (v && !dimensions.includes(v) && dimensions.length < MAX_DIMENSIONS) setDimensions([...dimensions, v]);
    setCustom("");
  }

  const customDims = dimensions.filter((d) => !DIMENSION_SUGGESTIONS.includes(d));

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={project ? "Edit project details" : "New research project"}
      description={project ? undefined : "Set out what you want to learn. You can write the 15 report sections afterwards."}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} onClick={() => save.mutate()}
            disabled={title.trim().length < 3 || objective.trim().length < 10}>
            {project ? "Save details" : "Create project"}
          </Button>
        </>
      }
    >
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="Title" htmlFor="rp-title" required error={errs.title} hint="At least 3 characters.">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
        </Field>
        <Field label="Research objective" htmlFor="rp-objective" required error={errs.objective}
          hint="The question this research should answer, in a sentence or two.">
          <Textarea value={objective} onChange={(e) => setObjective(e.target.value)} maxLength={4000} rows={3} />
        </Field>
        <Field label="Industry" htmlFor="rp-industry" error={errs.industry} hint="Optional. Used as the default for the market structure panel.">
          <NativeSelect value={industry} onChange={(e) => setIndustry(e.target.value)}>
            <option value="">Not specific to one industry</option>
            {tax?.industries.map((i) => <option key={i} value={i}>{i}</option>)}
          </NativeSelect>
        </Field>
        <div className="space-y-2">
          <p className="text-[13px] font-medium text-ink-2">Research dimensions</p>
          <p className="text-[12.5px] text-muted">The angles this project covers. Choose up to {MAX_DIMENSIONS}.</p>
          <div className="flex flex-wrap gap-1.5">
            {DIMENSION_SUGGESTIONS.map((d) => {
              const on = dimensions.includes(d);
              return (
                <button key={d} type="button" aria-pressed={on} onClick={() => toggle(d)}
                  className={cn(
                    "h-7 cursor-pointer rounded-full border px-3 text-[12.5px] transition-colors",
                    on ? "border-primary/40 bg-primary-soft text-primary" : "border-line-strong bg-surface text-ink-2 hover:border-ink-2/40",
                  )}>
                  {d}
                </button>
              );
            })}
          </div>
          {customDims.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {customDims.map((d) => (
                <Badge key={d} tone="primary" className="pr-1">
                  {d}
                  <button type="button" aria-label={`Remove ${d}`} onClick={() => toggle(d)} className="cursor-pointer rounded-full hover:text-ink">
                    <X />
                  </button>
                </Badge>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <Input aria-label="Add your own dimension" placeholder="Add your own" value={custom} maxLength={60}
              onChange={(e) => setCustom(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } }} />
            <Button type="button" variant="secondary" onClick={addCustom} disabled={!custom.trim() || dimensions.length >= MAX_DIMENSIONS}>
              <Plus />Add
            </Button>
          </div>
          {errs.dimensions && <p className="text-[12.5px] text-danger" role="alert">{errs.dimensions}</p>}
        </div>
      </form>
    </Dialog>
  );
}
