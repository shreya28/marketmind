"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download, ExternalLink, Lock, Pencil, Plus, RefreshCw, Trash2, X } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";

import { ColumnChart, Donut, TrendChart } from "@/components/charts";
import { EvidenceBadge, VerificationBadge } from "@/components/evidence";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/form";
import { Tooltip } from "@/components/ui/misc";
import { useCan } from "@/hooks/use-auth";
import { api, download, errorMessage } from "@/lib/api";
import { date, dateTime, num, titleCase } from "@/lib/format";
import type { Report, ReportSection, Verification } from "@/lib/types";
import { scoutSignal } from "@/components/scout/bus";

const VERIFICATIONS = new Set(["verified", "unverified", "needs_review", "rejected"]);
const LOCK_NOTE = "Tables and charts are calculated from the data and locked, so figures cannot drift from their source. Regenerate the report to refresh them.";

export function ReportDocument({ report, onDeleted }: { report: Report; onDeleted: () => void }) {
  const can = useCan();
  const canEdit = can("analyst");
  const qc = useQueryClient();
  const c = report.content;
  const [confirm, setConfirm] = React.useState<"regenerate" | "delete" | null>(null);
  const [exporting, setExporting] = React.useState<string | null>(null);

  const store = (r: Report) => {
    qc.setQueryData(["report", r.id], r);
    qc.invalidateQueries({ queryKey: ["reports"] });
  };

  const patch = useMutation({
    mutationFn: (body: { summary?: string[]; sections?: { key: string; paragraphs: string[] }[] }) =>
      api.patch<Report>(`/reports/${report.id}`, body),
    onSuccess: (r) => { store(r); toast.success(`Saved as version ${r.version}`); },
    onError: (err) => toast.error(`Couldn't save: ${errorMessage(err)}`),
  });

  const regenerate = useMutation({
    mutationFn: () => api.post<Report>(`/reports/${report.id}/regenerate`),
    onSuccess: (r) => { store(r); setConfirm(null); toast.success(`Regenerated as version ${r.version}`); },
    onError: (err) => toast.error(`Couldn't regenerate: ${errorMessage(err)}`),
  });

  const remove = useMutation({
    mutationFn: () => api.del<void>(`/reports/${report.id}`),
    onSuccess: () => {
      setConfirm(null);
      qc.removeQueries({ queryKey: ["report", report.id] });
      qc.invalidateQueries({ queryKey: ["reports"] });
      toast.success("Report deleted");
      onDeleted();
    },
    onError: (err) => toast.error(`Couldn't delete: ${errorMessage(err)}`),
  });

  async function exportAs(fmt: "pdf" | "xlsx" | "csv") {
    setExporting(fmt);
    try {
      await download(`/reports/${report.id}/export/${fmt}`, `report-${report.id}.${fmt}`);
      scoutSignal("report:exported");
    } catch (err) {
      toast.error(`Couldn't export: ${errorMessage(err)}`);
    } finally {
      setExporting(null);
    }
  }

  const saveSection = (key: string) => (paragraphs: string[]) => patch.mutateAsync({ sections: [{ key, paragraphs }] });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" loading={exporting === "pdf"} onClick={() => exportAs("pdf")}><Download />PDF</Button>
        <Button variant="secondary" size="sm" loading={exporting === "xlsx"} onClick={() => exportAs("xlsx")}><Download />Excel</Button>
        <Button variant="secondary" size="sm" loading={exporting === "csv"} onClick={() => exportAs("csv")}><Download />CSV</Button>
        {canEdit && (
          <div className="ml-auto flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => setConfirm("regenerate")}><RefreshCw />Regenerate</Button>
            <Button variant="ghost" size="sm" className="text-danger hover:text-danger" onClick={() => setConfirm("delete")}><Trash2 />Delete</Button>
          </div>
        )}
      </div>

      <Card className="px-5 py-8 sm:px-10 md:px-14 md:py-12">
        <article className="mx-auto max-w-[720px]">
          <header className="border-b border-line pb-6">
            <p className="text-[15px] text-muted">{c.report_type_label}</p>
            <h1 className="mt-1 font-display text-[30px] leading-[1.2] text-ink md:text-[36px]">{report.title}</h1>
            {c.subtitle && <p className="mt-1.5 text-[17px] text-ink-2">{c.subtitle}</p>}
            <div className="mt-4 flex flex-wrap items-center gap-2 text-[14.5px] text-muted">
              <Badge tone="outline" className="tabular">Version {report.version}</Badge>
              <span>Generated {dateTime(c.generated_at)}</span>
              {report.updated_at !== report.created_at && <span>Last changed {dateTime(report.updated_at)}</span>}
            </div>
          </header>

          {c.summary?.length > 0 && (
            <section className="border-b border-line py-6" aria-labelledby="sum-h">
              <div className="mb-2 flex items-center justify-between gap-3">
                <h2 id="sum-h" className="text-[17px] font-semibold text-ink">Summary</h2>
              </div>
              <EditableParagraphs paragraphs={c.summary} canEdit={canEdit} max={10} label="summary"
                onSave={(p) => patch.mutateAsync({ summary: p })} />
            </section>
          )}

          {c.sections.map((s) => (
            <DocSection key={s.key} section={s} canEdit={canEdit} onSave={saveSection(s.key)} />
          ))}

          {c.references?.length > 0 && (
            <section className="border-b border-line py-6" aria-labelledby="ref-h">
              <h2 id="ref-h" className="mb-3 text-[17px] font-semibold text-ink">References</h2>
              <ol className="list-decimal space-y-3 pl-5 text-[15.5px] leading-6 text-ink-2 marker:text-muted">
                {c.references.map((r, i) => (
                  <li key={i} className="pl-1">
                    <span className="text-ink">{r.organisation}.</span>{" "}
                    {r.url ? (
                      <a href={r.url} target="_blank" rel="noreferrer noopener" className="text-primary hover:underline">
                        {r.title}<ExternalLink className="ml-0.5 inline size-3 align-baseline" aria-hidden />
                      </a>
                    ) : <span className="italic">{r.title}</span>}
                    <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[14.5px] text-muted">
                      <span>{titleCase(r.source_type)}</span>
                      {r.license && <span>{r.license}</span>}
                      {r.publication_date && <span>Published {date(r.publication_date)}</span>}
                      {r.access_date && <span>Accessed {date(r.access_date)}</span>}
                      {VERIFICATIONS.has(r.verification_status)
                        ? <VerificationBadge status={r.verification_status as Verification} />
                        : <Badge>{titleCase(r.verification_status)}</Badge>}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {c.limitations?.length > 0 && (
            <section className="pt-6" aria-labelledby="lim-h">
              <h2 id="lim-h" className="mb-2 text-[17px] font-semibold text-ink">Limitations</h2>
              <ul className="list-disc space-y-1.5 pl-5 text-[15.5px] leading-6 text-ink-2 marker:text-muted">
                {c.limitations.map((l, i) => <li key={i}>{l}</li>)}
              </ul>
            </section>
          )}
        </article>
      </Card>

      <ConfirmDialog
        open={confirm === "regenerate"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Regenerate this report?"
        confirmLabel={`Create version ${report.version + 1}`}
        loading={regenerate.isPending}
        onConfirm={() => regenerate.mutate()}
        description={
          <div className="space-y-2">
            <p>Rebuilds every section, table and chart from the current data with the same inputs, and saves it as version {report.version + 1}.</p>
            <p>Text you edited by hand is replaced by the newly generated text. Export a copy first if you want to keep it.</p>
          </div>
        }
      />
      <ConfirmDialog
        open={confirm === "delete"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Delete this report?"
        tone="danger"
        confirmLabel="Delete report"
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
        description={<p>&quot;{report.title}&quot; and all its edits are permanently removed. This cannot be undone. The records it was built from are not affected.</p>}
      />
    </div>
  );
}

function DocSection({ section: s, canEdit, onSave }: { section: ReportSection; canEdit: boolean; onSave: (p: string[]) => Promise<unknown> }) {
  return (
    <section className="border-b border-line py-6" aria-labelledby={`sec-${s.key}`}>
      <div className="mb-2.5 flex flex-wrap items-center gap-2">
        <h2 id={`sec-${s.key}`} className="mr-1 text-[17px] font-semibold text-ink">{s.title}</h2>
        <EvidenceBadge type={s.evidence} />
        {s.edited && (
          <Tooltip content="The narrative text was edited by an analyst after generation.">
            <span><Badge tone="outline"><Pencil />Edited</Badge></span>
          </Tooltip>
        )}
      </div>
      {s.evidence_label && <p className="mb-3 text-[14.5px] text-muted">Evidence: {s.evidence_label}</p>}

      <EditableParagraphs paragraphs={s.paragraphs} canEdit={canEdit} max={20} label={s.title} onSave={onSave} />

      {s.tables.map((t, i) => (
        <figure key={`t${i}`} className="mt-5">
          <figcaption className="mb-1.5 flex items-center gap-1.5 text-[15px] font-medium text-ink">
            {t.title}
            <Tooltip content={LOCK_NOTE}><span className="text-muted" aria-label="Locked: calculated table"><Lock className="size-3.5" /></span></Tooltip>
          </figcaption>
          <div className="relative overflow-x-auto rounded-[10px] border border-line">
            <table className="w-full text-left text-[15px]">
              <thead>
                <tr className="border-b border-line bg-surface-2">
                  {t.columns.map((col, j) => (
                    <th key={j} scope="col" className="whitespace-nowrap px-3 py-2 text-[14px] font-medium text-muted">{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {t.rows.map((row, r) => (
                  <tr key={r} className="border-b border-line last:border-0">
                    {row.map((cell, j) => (
                      <td key={j} className={typeof cell === "number" ? "tabular px-3 py-1.5 text-right text-ink" : "px-3 py-1.5 text-ink-2"}>
                        {typeof cell === "number" ? num(cell, Number.isInteger(cell) ? 0 : 2) : cell}
                      </td>
                    ))}
                  </tr>
                ))}
                {t.rows.length === 0 && (
                  <tr><td colSpan={t.columns.length} className="px-3 py-3 text-center text-muted">No rows.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </figure>
      ))}

      {s.charts.map((ch, i) => (
        <figure key={`c${i}`} className="mt-5">
          <figcaption className="mb-1.5 flex items-center gap-1.5 text-[15px] font-medium text-ink">
            {ch.title}
            <Tooltip content={LOCK_NOTE}><span className="text-muted" aria-label="Locked: calculated chart"><Lock className="size-3.5" /></span></Tooltip>
          </figcaption>
          <ReportChart chart={ch} />
        </figure>
      ))}

      {canEdit && (s.tables.length > 0 || s.charts.length > 0) && (
        <p className="mt-3 flex items-center gap-1.5 text-[14px] text-muted"><Lock className="size-3" />{LOCK_NOTE}</p>
      )}
    </section>
  );
}

function ReportChart({ chart }: { chart: ReportSection["charts"][number] }) {
  if (!chart.labels.length || !chart.series.length) return <p className="text-[15px] text-muted">No data to chart.</p>;
  if (chart.type === "pie") {
    const s = chart.series[0];
    return <Donut data={chart.labels.map((l, i) => ({ name: l, value: s.values[i] ?? 0 }))} height={180} />;
  }
  const data = chart.labels.map((l, i) => {
    const row: Record<string, string | number | null> = { label: l };
    chart.series.forEach((s, j) => { row[`s${j}`] = s.values[i] ?? null; });
    return row;
  });
  const series = chart.series.map((s, j) => ({ key: `s${j}`, name: s.name }));
  return chart.type === "line"
    ? <TrendChart data={data} xKey="label" series={series} height={240} />
    : <ColumnChart data={data} xKey="label" series={series} height={240} />;
}

function EditableParagraphs({ paragraphs, canEdit, max, label, onSave }: {
  paragraphs: string[]; canEdit: boolean; max: number; label: string; onSave: (p: string[]) => Promise<unknown>;
}) {
  const [draft, setDraft] = React.useState<string[] | null>(null);
  const [saving, setSaving] = React.useState(false);

  async function save() {
    if (!draft) return;
    setSaving(true);
    try {
      await onSave(draft.map((p) => p.trim()).filter(Boolean));
      setDraft(null);
    } catch {
      // The mutation already shows the error toast; keep the draft so nothing is lost.
    } finally {
      setSaving(false);
    }
  }

  if (draft) {
    return (
      <div className="space-y-2.5 rounded-[12px] border border-primary/30 bg-primary-soft/30 p-3">
        {draft.map((p, i) => (
          <div key={i} className="flex items-start gap-2">
            <Textarea aria-label={`${label}, paragraph ${i + 1}`} value={p} maxLength={4000} className="min-h-24 bg-surface font-[inherit]"
              onChange={(e) => setDraft(draft.map((x, j) => (j === i ? e.target.value : x)))} />
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove paragraph ${i + 1}`}
              onClick={() => setDraft(draft.filter((_, j) => j !== i))}><X /></Button>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-2">
          {draft.length < max && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setDraft([...draft, ""])}><Plus />Add paragraph</Button>
          )}
          <span className="ml-auto" />
          <Button type="button" variant="secondary" size="sm" onClick={() => setDraft(null)} disabled={saving}>Cancel</Button>
          <Button type="button" size="sm" onClick={save} loading={saving}>Save text</Button>
        </div>
        <p className="text-[14px] text-muted">Saving creates a new version. Only the narrative text changes.</p>
      </div>
    );
  }

  return (
    <div className="group relative">
      <div className="space-y-3 text-[17px] leading-7 text-ink-2">
        {paragraphs.length ? paragraphs.map((p, i) => <p key={i}>{p}</p>) : <p className="text-muted">No narrative text.</p>}
      </div>
      {canEdit && (
        <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={() => setDraft(paragraphs.length ? [...paragraphs] : [""])}>
          <Pencil />Edit text
        </Button>
      )}
    </div>
  );
}
