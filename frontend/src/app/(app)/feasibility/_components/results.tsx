"use client";

import { AlertTriangle } from "lucide-react";

import { Donut, TrendChart } from "@/components/charts";
import { EvidenceBadge } from "@/components/evidence";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Details, InfoTip } from "@/components/ui/misc";
import { inr, inrCompact, num, pct, titleCase } from "@/lib/format";
import type { FeasibilityResult, ScenarioResult } from "@/lib/types";
import { cn } from "@/lib/utils";

import { TornadoChart } from "./tornado-chart";

const SCENARIOS = [
  { key: "pessimistic", label: "Pessimistic", note: "Fewer customers, lower bills, higher fixed costs" },
  { key: "base", label: "Base case", note: "Your figures as entered" },
  { key: "optimistic", label: "Optimistic", note: "More customers and higher bills" },
] as const;

const payback = (m: number | null) => (m === null ? "Not within 5 years" : `${num(m, 1)} months`);

export function Results({ result }: { result: FeasibilityResult }) {
  const base = result.scenarios.base;
  const cash = base.cash_flow.map((c, i) => ({
    month: c.month === 0 ? "Start" : `M${c.month}`,
    pessimistic: result.scenarios.pessimistic.cash_flow[i]?.cumulative ?? null,
    base: c.cumulative,
    optimistic: result.scenarios.optimistic.cash_flow[i]?.cumulative ?? null,
  }));
  const expenses = base.expense_breakdown.filter((e) => e.monthly > 0).map((e) => ({ name: e.name, value: e.monthly }));
  const loss = base.monthly_operating_profit <= 0;

  return (
    <div className="space-y-4">
      <div className={cn(
        "rounded-[14px] border px-5 py-4",
        loss ? "border-danger/25 bg-danger-soft" : "border-primary/20 bg-primary-soft/60",
      )}>
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-display text-[20px] leading-7 text-ink">{result.headline}</p>
          <EvidenceBadge type="calculated" />
        </div>
        <p className="mt-2 flex items-start gap-2 text-[13px] leading-5 text-ink-2">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" />
          {result.disclaimer}
        </p>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        {SCENARIOS.map((s) => (
          <ScenarioCard key={s.key} label={s.label} note={s.note} r={result.scenarios[s.key]} accent={s.key === "base"} />
        ))}
      </div>

      <Card>
        <CardHeader
          title="Cumulative cash flow"
          description="Month by month over five years, starting from the initial investment. The line crosses zero at payback."
          action={<EvidenceBadge type="calculated" />}
        />
        <CardBody>
          <TrendChart data={cash} xKey="month" format={inrCompact} height={280} zeroLine
            series={[
              { key: "pessimistic", name: "Pessimistic", dashed: true },
              { key: "base", name: "Base case" },
              { key: "optimistic", name: "Optimistic", dashed: true },
            ]} />
        </CardBody>
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Where the money goes" description="Monthly costs in the base case, at full footfall" />
          <CardBody>
            {expenses.length ? <Donut data={expenses} format={inrCompact} height={180} /> : <p className="text-[13px] text-muted">No costs entered.</p>}
          </CardBody>
        </Card>
        <Card>
          <CardHeader
            title="What moves profit most"
            description={`Monthly operating profit when one driver alone moves ${result.sensitivity[0]?.step_pct ?? 10}% either way, base case`}
            action={<InfoTip>Each driver is changed on its own while everything else stays at your base figures. The longest bars are the assumptions most worth checking.</InfoTip>}
          />
          <CardBody>
            <TornadoChart rows={result.sensitivity} />
          </CardBody>
        </Card>
      </div>

      <Details summary="Formulas and provenance">
        <div className="grid gap-5 md:grid-cols-2">
          <div>
            <p className="mb-2 font-medium text-ink">Formulas</p>
            <dl className="space-y-2">
              {Object.entries(result.formulas).map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[12.5px] text-muted">{titleCase(k)}</dt>
                  <dd className="text-ink">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div>
            <p className="mb-2 font-medium text-ink">Provenance</p>
            <dl className="space-y-2">
              {Object.entries(result.provenance).map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[12.5px] text-muted">{titleCase(k)}</dt>
                  <dd className="text-ink">{titleCase(v)}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-[12.5px] leading-5 text-muted">
              All figures are computed on the server by a deterministic formula engine. No language model is involved. Results are
              pre-tax and exclude loan repayments and depreciation unless you include them in your costs.
            </p>
          </div>
        </div>
      </Details>

    </div>
  );
}

function ScenarioCard({ label, note, r, accent }: { label: string; note: string; r: ScenarioResult; accent?: boolean }) {
  const loss = r.monthly_operating_profit <= 0;
  const rows: { label: string; value: string; info?: string; tone?: string }[] = [
    { label: "Monthly revenue", value: inrCompact(r.monthly_revenue), info: `${inr(r.annual_revenue)} a year at full footfall.` },
    { label: "Operating margin", value: pct(r.operating_margin_pct), tone: loss ? "text-danger" : undefined },
    { label: "Break-even revenue", value: `${inrCompact(r.break_even_monthly_revenue)} / month`, info: "Monthly sales needed to cover all costs." },
    { label: "Break-even customers", value: `${num(r.break_even_daily_customers, 1)} / day`, info: `Headroom over break-even: ${pct(r.break_even_headroom_pct)}.` },
    { label: "Payback", value: payback(r.payback_months), info: "Months until cumulative cash flow recovers the initial investment, including the ramp-up." },
    { label: "Annual return on investment", value: pct(r.annual_roi_pct), info: "Annual operating profit at full footfall divided by the total investment." },
    { label: "Year 1 net cash flow", value: inrCompact(r.year1_net_cash_flow), info: "Sum of the first 12 months, including the ramp-up.", tone: r.year1_net_cash_flow < 0 ? "text-danger" : undefined },
  ];
  return (
    <div className={cn("rounded-[14px] border bg-surface p-4 shadow-sm", accent ? "border-primary/30 ring-1 ring-primary/15" : "border-line")}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[14px] font-semibold text-ink">{label}</p>
          <p className="text-[12px] text-muted">{note}</p>
        </div>
        {accent && <Badge tone="primary">Your figures</Badge>}
      </div>
      <p className="mt-3 text-[12.5px] text-muted">Monthly operating profit</p>
      <p className={cn("tabular font-display text-[28px] leading-tight", loss ? "text-danger" : "text-ink")}>{inrCompact(r.monthly_operating_profit)}</p>
      <dl className="mt-3 divide-y divide-line border-t border-line text-[13px]">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-3 py-1.5">
            <dt className="flex items-center gap-1 text-muted">{row.label}{row.info && <InfoTip>{row.info}</InfoTip>}</dt>
            <dd className={cn("tabular text-right font-medium text-ink", row.tone)}>{row.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
