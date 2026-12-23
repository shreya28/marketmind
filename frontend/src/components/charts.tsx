"use client";

import { useTheme } from "next-themes";
import * as React from "react";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, LineChart, Pie, PieChart,
  ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

import { num } from "@/lib/format";

export interface Palette {
  series: string[]; grid: string; ink: string; muted: string; surface: string; primary: string; danger: string; line: string;
}

const FALLBACK: Palette = {
  series: ["#2e6e68", "#15233b", "#8da68c", "#c3973f", "#6c7fa5", "#a8726e", "#4f9c93", "#9aa5b8"],
  grid: "#ebe7dd", ink: "#15233b", muted: "#6b7587", surface: "#ffffff", primary: "#2e6e68", danger: "#b4443c", line: "#e4dfd3",
};

/** Reads the chart tokens from CSS so charts follow light/dark mode. */
export function usePalette(): Palette {
  const { resolvedTheme } = useTheme();
  // Read the CSS tokens for the active theme; next-themes sets the class before resolvedTheme changes.
  return React.useMemo(() => {
    if (typeof window === "undefined" || !resolvedTheme) return FALLBACK;
    const s = getComputedStyle(document.documentElement);
    const v = (k: string, d: string) => s.getPropertyValue(k).trim() || d;
    return {
      series: FALLBACK.series.map((d, i) => v(`--chart-${i + 1}`, d)),
      grid: v("--chart-grid", FALLBACK.grid), ink: v("--ink", FALLBACK.ink), muted: v("--muted", FALLBACK.muted),
      surface: v("--surface", FALLBACK.surface), primary: v("--primary", FALLBACK.primary),
      danger: v("--danger", FALLBACK.danger), line: v("--border", FALLBACK.line),
    };
  }, [resolvedTheme]);
}

const axisTick = (p: Palette) => ({ fill: p.muted, fontSize: 11.5 });

function TooltipBox({ active, payload, label, format }: {
  active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string | number;
  format: (v: number) => string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-[10px] border border-line bg-surface px-3 py-2 text-[14.5px] shadow-md">
      {label !== undefined && <p className="mb-1 font-medium text-ink">{label}</p>}
      {payload.map((e) => (
        <p key={e.name} className="flex items-center gap-2 text-ink-2">
          <span className="size-2 rounded-full" style={{ background: e.color }} />
          <span>{e.name}</span>
          <span className="tabular ml-auto pl-3 font-medium text-ink">{format(e.value)}</span>
        </p>
      ))}
    </div>
  );
}

type Row = Record<string, string | number | null>;

/** Horizontal ranked bars: categories with long labels read better sideways. */
export function RankedBars({
  data, nameKey = "name", valueKey = "value", format = (v) => num(v), height, color, label = "Count",
}: { data: Row[]; nameKey?: string; valueKey?: string; format?: (v: number) => string; height?: number; color?: string; label?: string }) {
  const p = usePalette();
  const h = height ?? Math.max(160, data.length * 30 + 20);
  return (
    <ResponsiveContainer width="100%" height={h}>
      <BarChart data={data} layout="vertical" margin={{ left: 4, right: 36, top: 4, bottom: 4 }} barCategoryGap={6}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey={nameKey} width={130} tickLine={false} axisLine={false} tick={axisTick(p)} interval={0} />
        <Tooltip cursor={{ fill: p.grid, opacity: 0.5 }} content={<TooltipBox format={format} />} />
        <Bar dataKey={valueKey} name={label} fill={color ?? p.primary} radius={[0, 5, 5, 0]} maxBarSize={18}
          label={{ position: "right", fill: p.muted, fontSize: 11.5, formatter: (v: unknown) => format(Number(v)) }} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function ColumnChart({
  data, xKey, series, format = (v) => num(v), height = 240, stacked, integers,
}: { data: Row[]; xKey: string; series: { key: string; name: string; color?: string }[]; format?: (v: number) => string; height?: number; stacked?: boolean; /** Counts: whole-number axis ticks only. */ integers?: boolean }) {
  const p = usePalette();
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={p.grid} />
        <XAxis dataKey={xKey} tickLine={false} axisLine={{ stroke: p.line }} tick={axisTick(p)} />
        <YAxis tickLine={false} axisLine={false} tick={axisTick(p)} tickFormatter={(v) => format(v)} width={64} allowDecimals={!integers} />
        <Tooltip cursor={{ fill: p.grid, opacity: 0.5 }} content={<TooltipBox format={format} />} />
        {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: p.muted }} />}
        {series.map((s, i) => (
          <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color ?? p.series[i % 8]} stackId={stacked ? "a" : undefined}
            radius={stacked ? 0 : [4, 4, 0, 0]} maxBarSize={36} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function TrendChart({
  data, xKey, series, format = (v) => num(v), height = 220, area, zeroLine,
}: { data: Row[]; xKey: string; series: { key: string; name: string; color?: string; dashed?: boolean }[]; format?: (v: number) => string; height?: number; area?: boolean; zeroLine?: boolean }) {
  const p = usePalette();
  const Chart = area ? AreaChart : LineChart;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <Chart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={p.grid} />
        <XAxis dataKey={xKey} tickLine={false} axisLine={{ stroke: p.line }} tick={axisTick(p)} minTickGap={24} />
        <YAxis tickLine={false} axisLine={false} tick={axisTick(p)} tickFormatter={(v) => format(v)} width={64} />
        <Tooltip content={<TooltipBox format={format} />} />
        {zeroLine && <ReferenceLine y={0} stroke={p.muted} strokeDasharray="3 3" />}
        {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: p.muted }} />}
        {series.map((s, i) =>
          area ? (
            <Area key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color ?? p.series[i % 8]} strokeWidth={2}
              fill={s.color ?? p.series[i % 8]} fillOpacity={0.12} dot={false} />
          ) : (
            <Line key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color ?? p.series[i % 8]} strokeWidth={2}
              dot={false} strokeDasharray={s.dashed ? "5 4" : undefined} />
          ),
        )}
      </Chart>
    </ResponsiveContainer>
  );
}

/** Forecast with an uncertainty band (lower/upper) drawn as a stacked transparent area. */
export function ForecastChart({ data, height = 280 }: {
  data: { date: string; actual?: number | null; predicted?: number | null; forecast?: number | null; lower?: number | null; band?: number | null }[];
  height?: number;
}) {
  const p = usePalette();
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={p.grid} />
        <XAxis dataKey="date" tickLine={false} axisLine={{ stroke: p.line }} tick={axisTick(p)} minTickGap={28} />
        <YAxis tickLine={false} axisLine={false} tick={axisTick(p)} width={64} tickFormatter={(v) => num(v)} />
        <Tooltip content={<TooltipBox format={(v) => num(v, 1)} />} />
        <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: p.muted }} />
        <Area dataKey="lower" stackId="band" stroke="none" fill="transparent" name="Lower bound" legendType="none" />
        <Area dataKey="band" stackId="band" stroke="none" fill={p.primary} fillOpacity={0.14} name="95% interval (approx.)" />
        <Line dataKey="actual" name="Actual" stroke={p.ink} strokeWidth={1.8} dot={false} />
        <Line dataKey="predicted" name="Holdout prediction" stroke={p.series[3]} strokeWidth={2} strokeDasharray="5 4" dot={false} />
        <Line dataKey="forecast" name="Forecast" stroke={p.primary} strokeWidth={2.2} dot={false} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function Donut({
  data, nameKey = "name", valueKey = "value", format = (v) => num(v), height = 200, centerLabel,
}: { data: Row[]; nameKey?: string; valueKey?: string; format?: (v: number) => string; height?: number; centerLabel?: React.ReactNode }) {
  const p = usePalette();
  const total = data.reduce((a, r) => a + Number(r[valueKey] ?? 0), 0);
  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row">
      <div className="relative shrink-0" style={{ width: height, height }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey={valueKey} nameKey={nameKey} innerRadius="64%" outerRadius="100%" paddingAngle={1.5} stroke="none" isAnimationActive={false}>
              {data.map((_, i) => <Cell key={i} fill={p.series[i % 8]} />)}
            </Pie>
            <Tooltip content={<TooltipBox format={format} />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          {centerLabel ?? (
            <div>
              <div className="tabular font-display text-2xl text-ink">{format(total)}</div>
              <div className="text-[13.5px] text-muted">total</div>
            </div>
          )}
        </div>
      </div>
      <ul className="w-full min-w-0 space-y-1.5 text-[15px] sm:w-auto sm:flex-1">
        {data.map((r, i) => (
          <li key={String(r[nameKey])} className="flex items-center gap-2">
            <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: p.series[i % 8] }} />
            <span className="truncate text-ink-2">{String(r[nameKey])}</span>
            <span className="tabular ml-auto pl-2 text-ink">{format(Number(r[valueKey]))}</span>
            <span className="tabular w-10 text-right text-muted">{total ? Math.round((Number(r[valueKey]) / total) * 100) : 0}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
