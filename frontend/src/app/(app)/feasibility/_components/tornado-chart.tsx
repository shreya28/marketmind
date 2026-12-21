"use client";

import { Bar, BarChart, CartesianGrid, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { usePalette } from "@/components/charts";
import { inr, inrCompact } from "@/lib/format";
import type { FeasibilityResult } from "@/lib/types";

type Row = FeasibilityResult["sensitivity"][number] & { minus: number; plus: number };

function Tip({ active, payload }: { active?: boolean; payload?: { payload: Row }[] }) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  return (
    <div className="rounded-[10px] border border-line bg-surface px-3 py-2 text-[12.5px] shadow-md">
      <p className="mb-1 font-medium text-ink">{r.label}</p>
      <p className="tabular text-ink-2">{r.step_pct}% lower: {inr(r.profit_at_minus)} a month</p>
      <p className="tabular text-ink-2">{r.step_pct}% higher: {inr(r.profit_at_plus)} a month</p>
      <p className="tabular mt-1 text-muted">Base case: {inr(r.base_profit)} a month</p>
    </div>
  );
}

/**
 * Tornado: one bar pair per driver, showing monthly operating profit when that driver alone moves down or up by
 * the backend's step. Bars are drawn relative to the base-case profit; the profits themselves come from the API.
 */
export function TornadoChart({ rows }: { rows: FeasibilityResult["sensitivity"] }) {
  const pal = usePalette();
  // Offsets from the base are for drawing only; labels and tooltips show the backend's profit figures.
  const data: Row[] = [...rows]
    .sort((a, b) => b.swing - a.swing)
    .map((r) => ({ ...r, minus: r.profit_at_minus - r.base_profit, plus: r.profit_at_plus - r.base_profit }));
  const step = rows[0]?.step_pct ?? 10;
  return (
    <ResponsiveContainer width="100%" height={Math.max(200, data.length * 44 + 60)}>
      <BarChart data={data} layout="vertical" stackOffset="sign" margin={{ left: 4, right: 16, top: 4, bottom: 4 }} barCategoryGap={10}>
        <CartesianGrid horizontal={false} stroke={pal.grid} />
        <XAxis type="number" tickLine={false} axisLine={{ stroke: pal.line }} tick={{ fill: pal.muted, fontSize: 11.5 }}
          tickFormatter={(v: number) => (v > 0 ? `+${inrCompact(v)}` : inrCompact(v))} />
        <YAxis type="category" dataKey="label" width={130} tickLine={false} axisLine={false} tick={{ fill: pal.ink, fontSize: 12 }} interval={0} />
        <Tooltip cursor={{ fill: pal.grid, opacity: 0.5 }} content={<Tip />} />
        <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: pal.muted }} />
        <ReferenceLine x={0} stroke={pal.ink} strokeWidth={1} />
        <Bar dataKey="minus" name={`Driver ${step}% lower`} stackId="s" fill={pal.series[3]} radius={3} maxBarSize={18} />
        <Bar dataKey="plus" name={`Driver ${step}% higher`} stackId="s" fill={pal.primary} radius={3} maxBarSize={18} />
      </BarChart>
    </ResponsiveContainer>
  );
}
