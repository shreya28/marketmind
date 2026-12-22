"use client";

import { CircleCheck, TriangleAlert } from "lucide-react";
import * as React from "react";

import { RankedBars } from "@/components/charts";
import { EvidenceBadge } from "@/components/evidence";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { InfoTip } from "@/components/ui/misc";
import { Notice } from "@/components/ui/states";
import { date, num, titleCase } from "@/lib/format";
import type { MLModel } from "@/lib/types";
import { cn } from "@/lib/utils";

import { algorithmLabel, featureLabel } from "./types";

function metric(m: MLModel, key: string): number | null {
  const v = (m.metrics as Record<string, unknown>)[key];
  return typeof v === "number" ? v : null;
}

function SectionTitle({ children, info }: { children: React.ReactNode; info?: React.ReactNode }) {
  return (
    <h3 className="mb-2 flex items-center gap-1.5 text-[15.5px] font-semibold text-ink">
      {children}
      {info && <InfoTip>{info}</InfoTip>}
    </h3>
  );
}

export function ModelDetail({ model: m }: { model: MLModel }) {
  const testMae = metric(m, "test_mae");
  const testRmse = metric(m, "test_rmse");
  const testR2 = metric(m, "test_r2");
  const baseMae = metric(m, "baseline_mae");
  const baseRmse = metric(m, "baseline_rmse");
  const cvMean = metric(m, "cv_rmse_mean");
  const cvStd = metric(m, "cv_rmse_std");
  const nTrain = metric(m, "n_train");
  const nTest = metric(m, "n_test");
  const beats = testRmse !== null && baseRmse !== null ? testRmse < baseRmse : null;
  const importance = (m.metrics.feature_importance ?? []).map((f) => ({ name: featureLabel(f.feature), value: f.importance }));
  const candidates = [...(m.candidates ?? [])].sort((a, b) => a.cv_rmse_mean - b.cv_rmse_mean);

  const rows: { label: string; model: number | null; baseline: number | null; lowerIsBetter: boolean; info: string }[] = [
    { label: "Mean absolute error", model: testMae, baseline: baseMae, lowerIsBetter: true, info: "Average size of the miss, in businesses per cell." },
    { label: "Root mean squared error", model: testRmse, baseline: baseRmse, lowerIsBetter: true, info: "Like MAE but penalises large misses more. Also used as the threshold for flagging cells." },
  ];

  return (
    <Card>
      <CardHeader
        title={`${titleCase(m.name)}, version ${m.version}`}
        description={`${algorithmLabel(m.algorithm)}, trained ${date(m.created_at)} on ${num(m.dataset_size)} grid cells`}
        action={<EvidenceBadge type="calculated" />}
      />
      <CardBody className="space-y-6">
        {beats !== null && (
          <Notice tone={beats ? "success" : "warning"}>
            <span className="flex items-start gap-2">
              {beats ? <CircleCheck className="mt-1 size-4 shrink-0 text-success" /> : <TriangleAlert className="mt-1 size-4 shrink-0 text-warning" />}
              <span>
                {beats
                  ? "Beats the mean baseline on the held-out test set. Its predictions are still estimates, not observations."
                  : "Does not beat the mean baseline on the held-out test set. Do not rely on its predictions."}
              </span>
            </span>
          </Notice>
        )}

        <section>
          <SectionTitle info="Cells were split 80/20 before any model selection. The test cells were scored once, after the model was chosen, so these figures estimate performance on unseen data.">
            <span>Held-out test set{nTest !== null && <span className="font-normal text-muted">, {num(nTest)} cells never seen in training</span>}</span>
          </SectionTitle>
          <div className="relative overflow-x-auto rounded-[10px] border border-line">
            <table className="w-full text-[15.5px]">
              <caption className="sr-only">Test-set metrics compared with a mean baseline</caption>
              <thead>
                <tr className="border-b border-line bg-surface-2 text-left text-[14px] text-muted">
                  <th scope="col" className="px-3 py-2 font-medium">Metric</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Model</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Mean baseline</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Difference</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const diff = r.model !== null && r.baseline !== null ? r.model - r.baseline : null;
                  const better = diff !== null && (r.lowerIsBetter ? diff < 0 : diff > 0);
                  return (
                    <tr key={r.label} className="border-b border-line last:border-0">
                      <td className="px-3 py-2 text-ink-2">
                        <span className="inline-flex items-center gap-1.5">{r.label}<InfoTip>{r.info}</InfoTip></span>
                      </td>
                      <td className="tabular px-3 py-2 text-right font-medium text-ink">{num(r.model, 2)}</td>
                      <td className="tabular px-3 py-2 text-right text-ink-2">{num(r.baseline, 2)}</td>
                      <td className={cn("tabular px-3 py-2 text-right", diff === null ? "text-muted" : better ? "text-success" : "text-danger")}>
                        {diff === null ? "—" : `${diff > 0 ? "+" : diff < 0 ? "−" : ""}${num(Math.abs(diff), 2)}`}
                      </td>
                    </tr>
                  );
                })}
                <tr>
                  <td className="px-3 py-2 text-ink-2">
                    <span className="inline-flex items-center gap-1.5">
                      R² (share of variation explained)
                      <InfoTip>1 is perfect; 0 is no better than predicting the average; negative is worse than the average.</InfoTip>
                    </span>
                  </td>
                  <td className="tabular px-3 py-2 text-right font-medium text-ink">{num(testR2, 2)}</td>
                  <td className="tabular px-3 py-2 text-right text-ink-2">0.00</td>
                  <td className="px-3 py-2" />
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-1.5 text-[14px] leading-5 text-muted">
            The mean baseline predicts the training-set average for every cell. A useful model must beat it.
          </p>
        </section>

        <section>
          <SectionTitle info="Five-fold cross-validation on the training split only. It was used to choose between the candidate algorithms, so it is not an independent test.">
            Cross-validation{nTrain !== null && <span className="font-normal text-muted">, training split of {num(nTrain)} cells</span>}
          </SectionTitle>
          <div className="relative overflow-x-auto rounded-[10px] border border-line">
            <table className="w-full text-[15.5px]">
              <caption className="sr-only">Candidate algorithms compared by cross-validated RMSE</caption>
              <thead>
                <tr className="border-b border-line bg-surface-2 text-left text-[14px] text-muted">
                  <th scope="col" className="px-3 py-2 font-medium">Candidate algorithm</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">CV RMSE (mean ± std)</th>
                  <th scope="col" className="px-3 py-2 font-medium"><span className="sr-only">Selection</span></th>
                </tr>
              </thead>
              <tbody>
                {candidates.map((c) => (
                  <tr key={c.algorithm} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-ink">{algorithmLabel(c.algorithm)}</td>
                    <td className="tabular px-3 py-2 text-right text-ink">
                      {num(c.cv_rmse_mean, 2)} <span className="text-muted">± {num(c.cv_rmse_std, 2)}</span>
                    </td>
                    <td className="px-3 py-2 text-right">{c.algorithm === m.algorithm && <Badge tone="primary">Selected</Badge>}</td>
                  </tr>
                ))}
                {candidates.length === 0 && (
                  <tr><td colSpan={3} className="px-3 py-3 text-muted">No candidate comparison was recorded for this version.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          {cvMean !== null && (
            <p className="mt-1.5 text-[14px] leading-5 text-muted">
              The lowest mean wins. Selected model: {num(cvMean, 2)} ± {num(cvStd, 2)}.
            </p>
          )}
        </section>

        <section>
          <SectionTitle info="Permutation importance on the held-out test set: how much the RMSE worsens when one feature's values are shuffled. Near zero or negative means the feature adds little. It shows association, not cause.">
            What the model relies on
          </SectionTitle>
          {importance.length ? (
            <RankedBars data={importance} format={(v) => num(v, 3)} label="Increase in RMSE" />
          ) : (
            <p className="text-[15px] text-muted">No feature importance was recorded for this version.</p>
          )}
        </section>

        <div className="grid gap-4 md:grid-cols-2">
          <section>
            <SectionTitle>Limitations</SectionTitle>
            <ul className="list-disc space-y-1.5 pl-5 text-[15px] leading-5 text-ink-2">
              {m.limitations.map((l) => <li key={l}>{l}</li>)}
            </ul>
          </section>
          <section>
            <SectionTitle>Data provenance</SectionTitle>
            <dl className="space-y-1.5 text-[15px] leading-5">
              <div className="flex items-center gap-2">
                <dt className="text-muted">Source</dt>
                <dd><EvidenceBadge type={m.data_provenance} /></dd>
              </div>
              <div><dt className="inline text-muted">Dataset: </dt><dd className="inline text-ink-2">{m.dataset_name}</dd></div>
              <div><dt className="inline text-muted">Period: </dt><dd className="inline text-ink-2">{m.training_period ?? "Not recorded"}</dd></div>
              <div>
                <dt className="inline text-muted">Features: </dt>
                <dd className="inline text-ink-2">{m.features.map((f) => featureLabel(String(f))).join(", ")}</dd>
              </div>
              {m.name === "commercial_activity" && (
                <div><dt className="inline text-muted">Target: </dt><dd className="inline text-ink-2">Retail and food businesses per cell</dd></div>
              )}
            </dl>
          </section>
        </div>
      </CardBody>
    </Card>
  );
}
