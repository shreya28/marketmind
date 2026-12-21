"use client";

import { useMutation, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { FilePlus2, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input, NativeSelect } from "@/components/ui/form";
import { Details, Skeleton } from "@/components/ui/misc";
import { ErrorState, Notice } from "@/components/ui/states";
import { useRegion, useTaxonomy } from "@/hooks/use-region";
import { api, errorMessage, fieldErrors } from "@/lib/api";
import { date } from "@/lib/format";
import type { FeasibilityAssessment, Report, ReportType, ResearchProject, Swot } from "@/lib/types";

/** Optional inputs the builders read but /reports/types does not list (backend/app/reports/builder.py). */
const OPTIONAL_PARAMS: Record<string, string[]> = {
  geographic_intelligence: ["category"],
  pestle: ["subject"],
};

const PESTLE = ["political", "economic", "social", "technological", "legal", "environmental"] as const;
type Factor = { text: string; impact: string; source: string };
type Factors = Record<(typeof PESTLE)[number], Factor[]>;
const emptyFactors = (): Factors => Object.fromEntries(PESTLE.map((d) => [d, []])) as unknown as Factors;

/** Where to create the record a report type depends on, for the empty-list hint. */
const SOURCE_PAGE: Record<string, { href: string; label: string }> = {
  project_id: { href: "/research", label: "Market Research" },
  assessment_id: { href: "/feasibility", label: "Feasibility Analysis" },
};

export function GeneratePanel({ onCreated }: { onCreated: (r: Report) => void }) {
  const qc = useQueryClient();
  const region = useRegion();
  const { data: tax } = useTaxonomy();
  const types = useQuery({ queryKey: ["report-types"], queryFn: () => api.get<ReportType[]>("/reports/types"), staleTime: Infinity });

  const [typeKey, setTypeKey] = React.useState("");
  const [title, setTitle] = React.useState("");
  const [values, setValues] = React.useState<Record<string, string>>({});
  const [factors, setFactors] = React.useState<Factors>(emptyFactors);

  const type = types.data?.find((t) => t.key === typeKey);
  const params = type ? [...type.params, ...(OPTIONAL_PARAMS[type.key] ?? [])] : [];
  const required = new Set(type?.params ?? []);
  const needs = (k: string) => params.includes(k);

  const projects = useQuery({ queryKey: ["research-projects"], enabled: needs("project_id"), queryFn: () => api.get<ResearchProject[]>("/research/projects") });
  const swots = useQuery({ queryKey: ["swot"], enabled: needs("swot_id"), queryFn: () => api.get<Swot[]>("/swot") });
  const assessments = useQuery({ queryKey: ["feasibility"], enabled: needs("assessment_id"), queryFn: () => api.get<FeasibilityAssessment[]>("/feasibility") });

  const create = useMutation({
    mutationFn: () => {
      const p: Record<string, unknown> = {};
      for (const k of params) {
        if (k === "region_id") { if (region) p.region_id = region.id; continue; }
        if (k === "factors") {
          p.factors = Object.fromEntries(PESTLE.map((d) => [d, factors[d].filter((f) => f.text.trim()).map((f) => ({
            text: f.text.trim(), impact: f.impact || "—", source: f.source.trim() || null,
          }))]));
          continue;
        }
        const v = values[k];
        if (!v) continue;
        p[k] = ["project_id", "swot_id", "assessment_id"].includes(k) ? Number(v) : v;
      }
      return api.post<Report>("/reports", { report_type: typeKey, title: title.trim() || undefined, params: p });
    },
    onSuccess: (r) => {
      toast.success("Report created");
      qc.invalidateQueries({ queryKey: ["reports"] });
      setTitle("");
      onCreated(r);
    },
    onError: (err) => {
      const fe = fieldErrors(err);
      toast.error(`Couldn't create the report: ${fe.title ?? errorMessage(err)}`);
    },
  });

  const missing = params.filter((k) => required.has(k) && k !== "region_id" && k !== "factors" && !values[k]);
  const hasFactor = PESTLE.some((d) => factors[d].some((f) => f.text.trim()));
  const ready = !!type && missing.length === 0 && (!required.has("factors") || hasFactor) && (!required.has("region_id") || !!region);

  const set = (k: string, v: string) => setValues((s) => ({ ...s, [k]: v }));

  function recordSelect<T extends { id: number }>(key: string, label: string, q: UseQueryResult<T[]>, describe: (r: T) => string) {
    if (q.isError) return <ErrorState key={key} error={q.error} onRetry={() => q.refetch()} />;
    if (q.isLoading) return <Skeleton key={key} className="h-14" />;
    const rows = q.data ?? [];
    const src = SOURCE_PAGE[key];
    return (
      <Field key={key} label={label} htmlFor={`param-${key}`} required
        hint={rows.length === 0 ? (src ? <>None saved yet. Create one in <Link className="text-primary hover:underline" href={src.href}>{src.label}</Link> first.</> : "None saved yet. Create one first.") : undefined}>
        <NativeSelect value={values[key] ?? ""} onChange={(e) => set(key, e.target.value)} disabled={rows.length === 0}>
          <option value="">Choose…</option>
          {rows.map((r) => <option key={r.id} value={r.id}>{describe(r)}</option>)}
        </NativeSelect>
      </Field>
    );
  }

  function renderParam(k: string) {
    switch (k) {
      case "region_id":
        return (
          <div key={k} className="rounded-[10px] border border-line bg-surface-2 px-3 py-2 text-[13px]">
            <span className="text-muted">Study area: </span>
            <span className="text-ink">{region ? `${region.name}, ${region.state}` : "Loading…"}</span>
          </div>
        );
      case "project_id":
        return recordSelect(k, "Research project", projects, (r: ResearchProject) => `${r.title} (${date(r.updated_at)})`);
      case "swot_id":
        return recordSelect(k, "SWOT analysis", swots, (r: Swot) => `${r.title} (${date(r.updated_at)})`);
      case "assessment_id":
        return recordSelect(k, "Feasibility assessment", assessments, (r: FeasibilityAssessment) => `${r.title}, ${r.location_label}`);
      case "category":
        return (
          <Field key={k} label="Business category" htmlFor="param-category" required={required.has(k)}
            hint={required.has(k) ? "The category whose competitors and gaps the report examines." : "Optional. Leave blank to cover every category."}>
            <NativeSelect value={values.category ?? ""} onChange={(e) => set("category", e.target.value)}>
              <option value="">{required.has(k) ? "Choose…" : "All categories"}</option>
              {tax?.industries.map((ind) => (
                <optgroup key={ind} label={ind}>
                  {tax.categories.filter((c) => c.industry === ind).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                </optgroup>
              ))}
            </NativeSelect>
          </Field>
        );
      case "industry":
        return (
          <Field key={k} label="Industry" htmlFor="param-industry" required>
            <NativeSelect value={values.industry ?? ""} onChange={(e) => set("industry", e.target.value)}>
              <option value="">Choose…</option>
              {tax?.industries.map((i) => <option key={i} value={i}>{i}</option>)}
            </NativeSelect>
          </Field>
        );
      case "subject":
        return (
          <Field key={k} label="Subject" htmlFor="param-subject" hint="Optional. Defaults to the study area name.">
            <Input value={values.subject ?? ""} onChange={(e) => set("subject", e.target.value)} maxLength={120} />
          </Field>
        );
      case "factors":
        return <FactorsEditor key={k} factors={factors} onChange={setFactors} />;
      default:
        return (
          <Field key={k} label={k} htmlFor={`param-${k}`} required={required.has(k)}>
            <Input value={values[k] ?? ""} onChange={(e) => set(k, e.target.value)} />
          </Field>
        );
    }
  }

  return (
    <Card>
      <CardHeader title="New report" icon={<FilePlus2 />} description="Reports are assembled from saved records and the directory. Figures are calculated, never typed in." />
      <CardBody>
        {types.isError ? <ErrorState error={types.error} onRetry={() => types.refetch()} /> : (
          <form className="space-y-3.5" onSubmit={(e) => { e.preventDefault(); if (ready) create.mutate(); }}>
            <Field label="Report type" htmlFor="report-type" required>
              <NativeSelect value={typeKey} disabled={!types.data}
                onChange={(e) => { setTypeKey(e.target.value); setValues({}); setFactors(emptyFactors()); }}>
                <option value="">{types.data ? "Choose a report type…" : "Loading…"}</option>
                {types.data?.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </NativeSelect>
            </Field>
            {params.map(renderParam)}
            {type && (
              <Field label="Title" htmlFor="report-title" hint="Optional. A title is generated from the inputs if you leave this blank.">
                <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
              </Field>
            )}
            <Button type="submit" className="w-full" disabled={!ready} loading={create.isPending}>Generate report</Button>
            {type && required.has("factors") && !hasFactor && (
              <p className="text-[12.5px] text-muted">Add at least one factor to generate a PESTLE report.</p>
            )}
          </form>
        )}
      </CardBody>
    </Card>
  );
}

function FactorsEditor({ factors, onChange }: { factors: Factors; onChange: (f: Factors) => void }) {
  const update = (d: keyof Factors, i: number, patch: Partial<Factor>) =>
    onChange({ ...factors, [d]: factors[d].map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  return (
    <div className="space-y-2">
      <p className="text-[13px] font-medium text-ink-2">PESTLE factors</p>
      <Notice className="text-[12.5px] leading-5">Name a source for each factor. Unsourced factors are labelled as opinions in the report.</Notice>
      {PESTLE.map((d) => (
        <Details key={d} summary={`${d[0].toUpperCase()}${d.slice(1)} (${factors[d].length})`}>
          <div className="space-y-3">
            {factors[d].map((f, i) => (
              <div key={i} className="space-y-2 rounded-[10px] border border-line bg-surface p-2.5">
                <Field label="Factor" htmlFor={`f-${d}-${i}-text`}>
                  <Input value={f.text} onChange={(e) => update(d, i, { text: e.target.value })} />
                </Field>
                <div className="grid grid-cols-[110px_1fr] gap-2">
                  <Field label="Impact" htmlFor={`f-${d}-${i}-impact`}>
                    <NativeSelect value={f.impact} onChange={(e) => update(d, i, { impact: e.target.value })}>
                      <option value="">Not set</option>
                      <option value="Positive">Positive</option>
                      <option value="Negative">Negative</option>
                      <option value="Mixed">Mixed</option>
                    </NativeSelect>
                  </Field>
                  <Field label="Source" htmlFor={`f-${d}-${i}-source`}>
                    <Input value={f.source} onChange={(e) => update(d, i, { source: e.target.value })} />
                  </Field>
                </div>
                <Button type="button" variant="ghost" size="sm" onClick={() => onChange({ ...factors, [d]: factors[d].filter((_, j) => j !== i) })}>
                  <Trash2 />Remove factor
                </Button>
              </div>
            ))}
            <Button type="button" variant="subtle" size="sm" onClick={() => onChange({ ...factors, [d]: [...factors[d], { text: "", impact: "", source: "" }] })}>
              <Plus />Add factor
            </Button>
          </div>
        </Details>
      ))}
    </div>
  );
}
