"use client";

import { useMutation } from "@tanstack/react-query";
import { CircleCheck, FileUp, TriangleAlert } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";

import { ForecastChart } from "@/components/charts";
import { EvidenceBadge } from "@/components/evidence";
import { Kpi } from "@/components/kpi";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form";
import { Details } from "@/components/ui/misc";
import { Notice } from "@/components/ui/states";
import { api, ApiError, errorMessage } from "@/lib/api";
import { date, num } from "@/lib/format";
import type { ForecastResult } from "@/lib/types";

const FREQUENCY: Record<string, string> = { MS: "Monthly", W: "Weekly", QS: "Quarterly", D: "Daily" };

const TEMPLATE = `date,value
2023-01-01,<number>
2023-02-01,<number>
2023-03-01,<number>
...
2024-12-01,<number>`;

type ChartRow = { date: string; actual?: number | null; predicted?: number | null; forecast?: number | null; lower?: number | null; band?: number | null };

function chartData(r: ForecastResult): ChartRow[] {
  const rows = new Map<string, ChartRow>();
  for (const h of r.history) rows.set(h.date, { date: h.date, actual: h.value });
  for (const h of r.holdout) {
    const row = rows.get(h.date) ?? { date: h.date };
    row.predicted = h.predicted;
    rows.set(h.date, row);
  }
  // Join the forecast line to the last observation so the chart reads as one continuous series.
  const last = r.history[r.history.length - 1];
  if (last) rows.get(last.date)!.forecast = last.value;
  for (const f of r.forecast) {
    rows.set(f.date, { date: f.date, forecast: f.value, lower: f.lower, band: Math.max(0, f.upper - f.lower) });
  }
  return [...rows.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((row) => ({ ...row, date: date(row.date) }));
}

export function ForecastPanel() {
  const [file, setFile] = React.useState<File | null>(null);
  const [horizon, setHorizon] = React.useState("6");
  const [dateColumn, setDateColumn] = React.useState("");
  const [valueColumn, setValueColumn] = React.useState("");
  const inputRef = React.useRef<HTMLInputElement>(null);

  const run = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append("file", file!);
      form.append("horizon", String(Math.max(1, Math.min(24, Number(horizon) || 6))));
      if (dateColumn.trim()) form.append("date_column", dateColumn.trim());
      if (valueColumn.trim()) form.append("value_column", valueColumn.trim());
      return api.upload<ForecastResult>("/ml/forecast", form);
    },
    onSuccess: () => toast.success("Forecast ready"),
    onError: (err) => toast.error(`Couldn't forecast: ${errorMessage(err)}`),
  });

  const r = run.data;
  const data = React.useMemo(() => (r ? chartData(r) : []), [r]);
  const insufficient = run.error instanceof ApiError && run.error.code === "insufficient_data";

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Forecast a time series"
          description="Upload your own series, for example monthly sales or footfall counts. The last part is held back to test the model before it forecasts ahead."
        />
        <CardBody>
          <form
            className="grid gap-5 lg:grid-cols-[1fr_1fr]"
            onSubmit={(e) => { e.preventDefault(); if (file) run.mutate(); }}
          >
            <div className="space-y-4">
              <Field
                label="CSV file"
                htmlFor="forecast-file"
                required
                hint="Two columns: a date and a number. Dates must be evenly spaced (daily, weekly, monthly or quarterly). At least 18 rows, up to 5 MB."
              >
                <Input
                  ref={inputRef}
                  type="file"
                  accept=".csv,text/csv"
                  className="h-auto py-1.5 file:mr-3 file:rounded-[8px] file:border-0 file:bg-primary-soft file:px-3 file:py-1 file:text-[13px] file:font-medium file:text-primary"
                  onChange={(e) => { setFile(e.target.files?.[0] ?? null); run.reset(); }}
                />
              </Field>
              <Field label="Periods to forecast" htmlFor="forecast-horizon" hint="Between 1 and 24 periods of the series' own frequency.">
                <Input type="number" min={1} max={24} value={horizon} onChange={(e) => setHorizon(e.target.value)} className="w-32" />
              </Field>
              <Details summary="Column names (optional)">
                <p className="mb-3 text-[12.5px] leading-5 text-muted">
                  By default the first column is read as the date and the second as the value. Name them here if your file is laid out differently.
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Date column" htmlFor="forecast-date-col">
                    <Input value={dateColumn} onChange={(e) => setDateColumn(e.target.value)} placeholder="date" />
                  </Field>
                  <Field label="Value column" htmlFor="forecast-value-col">
                    <Input value={valueColumn} onChange={(e) => setValueColumn(e.target.value)} placeholder="value" />
                  </Field>
                </div>
              </Details>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={!file} loading={run.isPending}><FileUp />Run forecast</Button>
                {(file || r) && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => { setFile(null); run.reset(); if (inputRef.current) inputRef.current.value = ""; }}
                  >
                    Clear
                  </Button>
                )}
              </div>
            </div>
            <div>
              <p className="mb-1.5 text-[13px] font-medium text-ink-2">Expected format</p>
              <pre className="relative overflow-x-auto rounded-[10px] border border-line bg-sunken px-3.5 py-3 font-mono text-[12.5px] leading-6 text-ink-2">
                <code>{TEMPLATE}</code>
              </pre>
              <p className="mt-1.5 text-[12px] leading-5 text-muted">
                Replace each placeholder with your figure. Dates in ISO form (YYYY-MM-DD) parse most reliably. Blank
                values are filled by interpolation and reported.
              </p>
            </div>
          </form>
        </CardBody>
      </Card>

      {run.isError && (
        <Notice tone={insufficient ? "warning" : "danger"} title={insufficient ? "Not enough data to forecast" : "The forecast could not be run"}>
          {errorMessage(run.error)}
        </Notice>
      )}

      {r && (
        <>
          <Notice tone={r.metrics.beats_naive ? "success" : "warning"}>
            <span className="flex items-start gap-2">
              {r.metrics.beats_naive
                ? <CircleCheck className="mt-1 size-4 shrink-0 text-success" />
                : <TriangleAlert className="mt-1 size-4 shrink-0 text-warning" />}
              <span>
                <span className="font-medium text-ink">
                  {r.metrics.beats_naive ? "Beats the naive baseline" : "Does not beat the naive baseline — treat with caution"}
                </span>
                . On the {r.metrics.holdout_points} held-out periods the model missed by {num(r.metrics.mae, 2)} on average,
                against {num(r.metrics.naive_mae, 2)} for simply repeating the last known value.
              </span>
            </span>
          </Notice>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi label="Hold-out MAE" value={num(r.metrics.mae, 2)} sub={`Naive baseline ${num(r.metrics.naive_mae, 2)}`}
              info="Mean absolute error on the held-out periods, which the model did not see while fitting. Lower is better." accent />
            <Kpi label="Hold-out RMSE" value={num(r.metrics.rmse, 2)} sub="Penalises large misses more"
              info="Root mean squared error on the same held-out periods." />
            <Kpi label="Held-out periods" value={num(r.metrics.holdout_points)} sub="The last 20% of the series, at least 3" />
            <Kpi label="Observations" value={num(r.observations)}
              sub={r.missing_values_interpolated ? `${num(r.missing_values_interpolated)} blank values interpolated` : "No blank values"} />
          </div>

          <Card>
            <CardHeader
              title="History, hold-out test and forecast"
              description={`${FREQUENCY[r.frequency] ?? r.frequency} series, ${r.training_period}. The shaded band spans ±1.96 residual standard deviations and widens with the horizon; treat it as approximate.`}
              action={<EvidenceBadge type="calculated" />}
            />
            <CardBody>
              <ForecastChart data={data} height={300} />
              <p className="mt-2 text-[12px] leading-5 text-muted">
                Forecast values are estimates from {r.algorithm}, fitted to your upload. They are not observations.
              </p>
            </CardBody>
          </Card>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader title="Forecast values" description="Estimate with lower and upper bounds for each period" />
              <div className="relative overflow-x-auto border-t border-line">
                <table className="w-full text-[13.5px]">
                  <caption className="sr-only">Forecast values with interval bounds</caption>
                  <thead>
                    <tr className="border-b border-line bg-surface-2 text-left text-[12px] text-muted">
                      <th scope="col" className="px-4 py-2 font-medium">Period</th>
                      <th scope="col" className="px-4 py-2 text-right font-medium">Estimate</th>
                      <th scope="col" className="px-4 py-2 text-right font-medium">Lower</th>
                      <th scope="col" className="px-4 py-2 text-right font-medium">Upper</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.forecast.map((f) => (
                      <tr key={f.date} className="border-b border-line last:border-0">
                        <td className="px-4 py-2 text-ink-2">{date(f.date)}</td>
                        <td className="tabular px-4 py-2 text-right font-medium text-ink">{num(f.value, 1)}</td>
                        <td className="tabular px-4 py-2 text-right text-ink-2">{num(f.lower, 1)}</td>
                        <td className="tabular px-4 py-2 text-right text-ink-2">{num(f.upper, 1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
            <Card>
              <CardHeader title="Method and limitations" />
              <CardBody className="space-y-3 text-[13px] leading-5">
                <dl className="space-y-1.5">
                  <div><dt className="inline text-muted">Method: </dt><dd className="inline text-ink-2">{r.algorithm}</dd></div>
                  <div><dt className="inline text-muted">Data: </dt><dd className="inline text-ink-2">{r.dataset}, uploaded by you. Not checked against any other source.</dd></div>
                  <div><dt className="inline text-muted">Period: </dt><dd className="inline text-ink-2">{r.training_period}</dd></div>
                </dl>
                <ul className="list-disc space-y-1.5 pl-5 text-ink-2">
                  {r.limitations.map((l) => <li key={l}>{l}</li>)}
                </ul>
              </CardBody>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
