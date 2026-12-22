"use client";

import { CartesianGrid, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";

import { usePalette } from "@/components/charts";

import { PRICE_LEVELS, type CompetitorRow } from "./shared";

interface Point { name: string; price: number; range: number; value: number | null; verified: boolean }

function Tip({ active, payload }: { active?: boolean; payload?: { payload: Point }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  const level = PRICE_LEVELS.find((x) => x.value === p.price);
  return (
    <div className="rounded-[10px] border border-line bg-surface px-3 py-2 text-[14.5px] shadow-md">
      <p className="mb-1 font-medium text-ink">{p.name}</p>
      <p className="text-ink-2">Price level: {level?.symbol} {level?.label}{p.verified ? " (verified)" : " (estimate)"}</p>
      <p className="tabular text-ink-2">Range: {p.range} of 10</p>
      {p.value !== null && <p className="tabular text-ink-2">Value positioning: {p.value} of 10</p>}
    </div>
  );
}

/** Price level (x) against range positioning (y), for profiles where both are recorded. */
export function PositioningChart({ rows }: { rows: CompetitorRow[] }) {
  const pal = usePalette();
  const points: Point[] = rows
    .filter((r) => r.price_level !== null && r.positioning_range !== null)
    .map((r) => ({ name: r.name, price: r.price_level!, range: r.positioning_range!, value: r.positioning_value, verified: r.price_verified }));
  const verified = points.filter((p) => p.verified);
  const estimated = points.filter((p) => !p.verified);
  const tick = { fill: pal.muted, fontSize: 11.5 };

  return (
    <div>
      <ResponsiveContainer width="100%" height={300}>
        <ScatterChart margin={{ left: 0, right: 16, top: 12, bottom: 24 }}>
          <CartesianGrid stroke={pal.grid} />
          <XAxis type="number" dataKey="price" name="Price level" domain={[0.5, 4.5]} ticks={[1, 2, 3, 4]}
            tickFormatter={(v: number) => PRICE_LEVELS.find((x) => x.value === v)?.symbol ?? ""} tick={tick} tickLine={false}
            axisLine={{ stroke: pal.line }}
            label={{ value: "Price level", position: "insideBottom", offset: -14, fill: pal.muted, fontSize: 12 }} />
          <YAxis type="number" dataKey="range" name="Range" domain={[0, 10]} ticks={[0, 2, 4, 6, 8, 10]} tick={tick} tickLine={false}
            axisLine={false} width={40}
            label={{ value: "Range", angle: -90, position: "insideLeft", offset: 12, fill: pal.muted, fontSize: 12 }} />
          <ZAxis range={[90, 90]} />
          <Tooltip cursor={{ strokeDasharray: "3 3", stroke: pal.muted }} content={<Tip />} />
          <Scatter name="Verified price" data={verified} fill={pal.primary} />
          <Scatter name="Estimated price" data={estimated} fill={pal.surface} stroke={pal.series[3]} strokeWidth={2} />
        </ScatterChart>
      </ResponsiveContainer>
      <div className="mt-1 flex flex-wrap gap-4 text-[14px] text-muted">
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-primary" />Verified price</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full border-2 border-ochre" />Estimated price</span>
        <span className="tabular ml-auto">{points.length} of {rows.length} competitors plotted</span>
      </div>
    </div>
  );
}
