"use client";

import { MapPin, Pin, X } from "lucide-react";
import Link from "next/link";

import { Donut } from "@/components/charts";
import { EvidenceBadge } from "@/components/evidence";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Details, Skeleton } from "@/components/ui/misc";
import { ErrorState } from "@/components/ui/states";
import { metres, num } from "@/lib/format";
import type { LocationAnalysis } from "@/lib/types";

const LEVEL_TONE: Record<string, "success" | "warning" | "neutral" | "primary" | "ochre"> = {
  high: "primary", moderate: "ochre", low: "neutral", close: "warning", far: "success",
};

export function AnalysisPanel({
  data, loading, error, categoryLabel, onClose, onPin, pinned, onFocus,
}: {
  data?: LocationAnalysis; loading: boolean; error: unknown; categoryLabel: string; onClose: () => void; onPin: () => void;
  pinned: boolean; onFocus: (lat: number, lon: number) => void;
}) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div>
          <h2 className="font-display text-xl text-ink">Site analysis</h2>
          <p className="mt-0.5 text-[14.5px] text-muted">
            For a new {categoryLabel.toLowerCase()}
            {data && <> at {data.point.lat.toFixed(5)}, {data.point.lon.toFixed(5)}</>}
          </p>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Close site analysis" onClick={onClose}><X /></Button>
      </div>
      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
        {error ? <ErrorState error={error} /> : null}
        {loading && <><Skeleton className="h-28" /><Skeleton className="h-40" /></>}
        {data && (
          <>
            <div className="flex items-center gap-2">
              <EvidenceBadge type="calculated" />
              <span className="text-[14.5px] text-muted">Counts from the directory, not a verdict</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {data.indicators.map((i) => (
                <div key={i.key} className="rounded-[12px] border border-line bg-surface-2 p-3" title={i.explanation}>
                  <p className="text-[14px] text-muted">{i.label}</p>
                  <p className="tabular mt-1 font-display text-2xl text-ink">
                    {i.value === null ? "None" : i.key === "nearest_competitor" ? metres(i.value) : num(i.value)}
                  </p>
                  <p className="mt-0.5 text-[13.5px] leading-4 text-muted">{i.key === "nearest_competitor" ? "straight line" : i.unit}</p>
                  {i.level && <Badge tone={LEVEL_TONE[i.level] ?? "neutral"} className="mt-2 capitalize">{i.level}</Badge>}
                </div>
              ))}
            </div>

            <section>
              <h3 className="mb-2 text-[15px] font-semibold text-ink">By distance</h3>
              <table className="w-full text-[15px]">
                <thead><tr className="text-left text-[14px] text-muted"><th className="py-1 font-medium">Radius</th><th className="py-1 text-right font-medium">All businesses</th><th className="py-1 text-right font-medium">Competitors</th><th className="py-1 text-right font-medium">Per km²</th></tr></thead>
                <tbody className="tabular">
                  {data.rings_all.map((r, idx) => (
                    <tr key={r.radius_m} className="border-t border-line">
                      <td className="py-1.5">{metres(r.radius_m)}</td>
                      <td className="py-1.5 text-right">{num(r.count)}</td>
                      <td className="py-1.5 text-right">{num(data.rings_competitors[idx]?.count)}</td>
                      <td className="py-1.5 text-right text-muted">{num(r.per_km2, 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section>
              <h3 className="mb-2 text-[15px] font-semibold text-ink">Nearest competitors</h3>
              {data.competitors.length === 0 ? (
                <p className="text-[15px] text-muted">No similar outlets recorded within {metres(data.rings_all.at(-1)?.radius_m)}. That may mean an opening, or simply that the map is incomplete here.</p>
              ) : (
                <ul className="space-y-1">
                  {data.competitors.slice(0, 8).map((c) => (
                    <li key={c.id} className="flex items-center gap-2 text-[15px]">
                      <button className="cursor-pointer text-muted hover:text-primary" aria-label={`Show ${c.name} on the map`} onClick={() => onFocus(c.latitude, c.longitude)}><MapPin className="size-3.5" /></button>
                      <Link href={`/directory/${c.id}`} className="min-w-0 flex-1 truncate text-ink hover:underline">{c.name}</Link>
                      <span className="tabular text-muted">{metres(c.distance_m)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {data.industry_mix.length > 0 && (
              <section>
                <h3 className="mb-2 text-[15px] font-semibold text-ink">What else is nearby</h3>
                <Donut data={data.industry_mix.map((m) => ({ name: m.industry, value: m.n }))} height={120} />
              </section>
            )}

            <Details summary="What this doesn’t tell you">
              <ul className="list-disc space-y-1 pl-4">{data.caveats.map((c) => <li key={c}>{c}</li>)}</ul>
            </Details>
          </>
        )}
      </div>
      {data && (
        <div className="flex gap-2 border-t border-line bg-surface-2 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={onPin} disabled={pinned}><Pin />{pinned ? "Pinned" : "Pin to compare"}</Button>
          <Button asChild size="sm" className="ml-auto">
            <Link href={`/feasibility?lat=${data.point.lat}&lon=${data.point.lon}&category=${data.category}`}>Test feasibility here</Link>
          </Button>
        </div>
      )}
    </div>
  );
}
