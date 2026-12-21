"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Upload } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input, NativeSelect } from "@/components/ui/form";
import { Switch } from "@/components/ui/misc";
import { Notice } from "@/components/ui/states";
import { api, errorMessage } from "@/lib/api";
import { num } from "@/lib/format";
import type { PipelineRun } from "@/lib/types";

import { RunStatusBadge } from "./run-status";

const REQUIRED = ["name", "category", "latitude", "longitude"];
const OPTIONAL = ["address", "locality", "city", "state", "postal_code", "phone", "website", "opening_hours", "description"];

const SOURCE_TYPES = [
  { value: "user_entered", label: "Entered by our team" },
  { value: "primary", label: "Primary research (surveyed or visited)" },
  { value: "secondary", label: "Secondary source (published list or directory)" },
  { value: "official", label: "Official publication" },
];

export function CsvImport({ canRun }: { canRun: boolean }) {
  const qc = useQueryClient();
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [file, setFile] = React.useState<File | null>(null);
  const [org, setOrg] = React.useState("");
  const [title, setTitle] = React.useState("");
  const [sourceType, setSourceType] = React.useState("user_entered");
  const [isDemo, setIsDemo] = React.useState(false);
  const [result, setResult] = React.useState<PipelineRun | null>(null);

  const upload = useMutation({
    mutationFn: async () => {
      const form = new FormData();
      form.append("file", file!);
      form.append("source_organisation", org.trim());
      form.append("source_title", title.trim());
      form.append("source_type", sourceType);
      form.append("is_demo", String(isDemo));
      const { run_id } = await api.upload<{ run_id: number }>("/pipelines/csv_business_import/upload", form);
      const runs = await api.get<PipelineRun[]>("/pipelines/csv_business_import/runs", { limit: 5 });
      return runs.find((r) => r.id === run_id) ?? null;
    },
    onSuccess: (run) => {
      setResult(run);
      qc.invalidateQueries({ queryKey: ["pipelines"] });
      qc.invalidateQueries({ queryKey: ["pipeline-runs", "csv_business_import"] });
      if (run?.status === "failed") toast.error("The import failed. See the summary for the reason.");
      else toast.success(`Imported ${num(run?.records_inserted ?? 0)} businesses`);
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
    },
    onError: (err) => toast.error(`Couldn't import: ${errorMessage(err)}`),
  });

  const ready = !!file && org.trim().length > 0 && title.trim().length > 0;

  return (
    <Card>
      <CardHeader title="Import businesses from CSV" icon={<Upload />}
        description="Each row is validated and checked for duplicates exactly like the directory form, and attributed to the source you name." />
      <CardBody className="grid gap-6 lg:grid-cols-[1fr_1.1fr]">
        <div className="space-y-3 text-[13px] leading-6 text-ink-2">
          <div>
            <p className="font-medium text-ink">Required columns</p>
            <p className="font-mono text-[12.5px]">{REQUIRED.join(", ")}</p>
          </div>
          <div>
            <p className="font-medium text-ink">Optional columns</p>
            <p className="font-mono text-[12.5px]">{OPTIONAL.join(", ")}</p>
          </div>
          <p className="text-muted">
            The first row must be the header. Use UTF-8, up to 5 MB. <span className="font-mono">category</span> must be a
            category key from the taxonomy (for example <span className="font-mono">supermarket</span>); latitude and longitude
            are decimal degrees. Rows that fail validation or duplicate a nearby business are rejected and listed in the run.
          </p>
          <Notice tone="warning">
            Upload business records only. Do not include personal data about individuals (owners&apos; private phone numbers,
            customer lists) unless you have a lawful basis under India&apos;s Digital Personal Data Protection Act, 2023.
          </Notice>
        </div>

        {canRun ? (
          <form
            className="space-y-3.5"
            onSubmit={(e) => { e.preventDefault(); if (ready) upload.mutate(); }}
          >
            <Field label="CSV file" htmlFor="csv-file" required>
              <Input ref={fileRef} type="file" accept=".csv,text/csv" className="pt-1.5"
                onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult(null); }} />
            </Field>
            <div className="grid gap-3.5 sm:grid-cols-2">
              <Field label="Source organisation" htmlFor="csv-org" required hint="Who compiled the data">
                <Input value={org} onChange={(e) => setOrg(e.target.value)} maxLength={200} />
              </Field>
              <Field label="Source title" htmlFor="csv-title" required hint="Name of the list or survey">
                <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} />
              </Field>
            </div>
            <Field label="Source type" htmlFor="csv-type">
              <NativeSelect value={sourceType} onChange={(e) => setSourceType(e.target.value)} disabled={isDemo}>
                {SOURCE_TYPES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </NativeSelect>
            </Field>
            <label className="flex items-center gap-2.5 text-[13px] text-ink-2">
              <Switch checked={isDemo} onCheckedChange={setIsDemo} aria-label="Mark rows as demo data" />
              Mark every row as synthetic demo data
            </label>
            <div className="flex items-center gap-3 pt-1">
              <Button type="submit" disabled={!ready} loading={upload.isPending}><Upload />Import CSV</Button>
              {!ready && <span className="text-[12.5px] text-muted">Choose a file and name its source to continue.</span>}
            </div>
            {result && <ImportSummary run={result} />}
          </form>
        ) : (
          <Notice>You need the analyst role to import data. Ask an administrator if you need it.</Notice>
        )}
      </CardBody>
    </Card>
  );
}

function ImportSummary({ run }: { run: PipelineRun }) {
  return (
    <div className="rounded-[12px] border border-line bg-surface-2 px-4 py-3 text-[13px]" role="status">
      <div className="flex items-center gap-2">
        <RunStatusBadge status={run.status} />
        <span className="text-ink">Import finished</span>
      </div>
      <p className="tabular mt-1.5 text-ink-2">
        {num(run.records_processed)} rows read, {num(run.records_inserted)} inserted, {num(run.records_rejected)} rejected.
      </p>
      {run.error_message && <p className="mt-1 text-danger">{run.error_message}</p>}
      {run.errors.length > 0 && (
        <ul className="mt-2 max-h-40 space-y-0.5 overflow-auto text-[12.5px] text-muted">
          {run.errors.slice(0, 20).map((e, i) => <li key={i}><span className="text-ink-2">{e.record}:</span> {e.reason}</li>)}
          {run.errors.length > 20 && <li>The full list is in the run history above.</li>}
        </ul>
      )}
    </div>
  );
}
