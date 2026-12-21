"use client";

import { useQuery } from "@tanstack/react-query";
import * as React from "react";

import { Donut, RankedBars } from "@/components/charts";
import { EvidenceBadge } from "@/components/evidence";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/misc";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { useRegion, useTaxonomy } from "@/hooks/use-region";
import { api } from "@/lib/api";
import { num } from "@/lib/format";

import type { MarketStructure } from "./types";

/** Directory-based market structure for the study area, optionally narrowed to one industry. */
export function MarketStructurePanel({ defaultIndustry }: { defaultIndustry: string | null }) {
  const region = useRegion();
  const { data: tax } = useTaxonomy();
  const [industry, setIndustry] = React.useState(defaultIndustry ?? "");

  const q = useQuery({
    queryKey: ["market-structure", region?.id, industry],
    enabled: !!region,
    queryFn: () => api.get<MarketStructure>("/research/market-structure", { region_id: region!.id, industry }),
  });
  const d = q.data;
  const categories = (d?.by_category ?? []).slice(0, 10).map((c) => ({ name: c.label, value: c.n }));
  const towns = (d?.by_town ?? []).filter((t) => t.n > 0).slice(0, 8).map((t) => ({ name: t.town, value: t.n }));
  const industryTotal = industry ? (d?.by_category ?? []).reduce((a, c) => a + c.n, 0) : d?.total;

  return (
    <Card>
      <CardHeader
        title="Market structure"
        description={region ? `Businesses recorded in the directory for ${region.name}` : "Businesses recorded in the directory"}
        action={
          <label className="flex items-center gap-2 text-[12.5px] text-muted">
            <span className="sr-only md:not-sr-only">Industry</span>
            <NativeSelect value={industry} onChange={(e) => setIndustry(e.target.value)} className="w-48">
              <option value="">All industries</option>
              {tax?.industries.map((i) => <option key={i} value={i}>{i}</option>)}
            </NativeSelect>
          </label>
        }
      />
      <CardBody>
        {q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : !d ? (
          <div className="grid gap-4 md:grid-cols-2"><Skeleton className="h-56" /><Skeleton className="h-56" /></div>
        ) : d.total === 0 || (industry && industryTotal === 0) ? (
          <EmptyState title="No businesses recorded" className="py-6">
            {industry ? "Nothing in the directory for this industry yet. Choose another industry or run the data pipeline." : "Run the data pipeline to load businesses for this area."}
          </EmptyState>
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <p className="text-[13.5px] text-ink-2">
                <span className="tabular font-display text-2xl text-ink">{num(industryTotal)}</span>{" "}
                {industry ? `${industry.toLowerCase()} businesses` : "businesses in all industries"}
              </p>
              <EvidenceBadge type="open_data" />
            </div>
            <div className="grid gap-6 xl:grid-cols-2">
              <div>
                <h3 className="mb-2 text-[13px] font-medium text-ink-2">{industry ? "Categories" : "Industry share"}</h3>
                {industry ? (
                  <RankedBars data={categories} label="Businesses" />
                ) : (
                  <Donut data={d.by_industry.slice(0, 8).map((r) => ({ name: r.industry, value: r.n }))} height={180} />
                )}
              </div>
              <div>
                <h3 className="mb-2 text-[13px] font-medium text-ink-2">Towns with the most businesses</h3>
                {towns.length ? <RankedBars data={towns} label="Businesses" /> : <p className="text-[13px] text-muted">No town centres matched.</p>}
              </div>
            </div>
            <p className="mt-4 text-[12.5px] leading-5 text-muted">
              {d.basis} Coverage of community-mapped data is incomplete, so treat counts as a lower bound.
            </p>
          </>
        )}
      </CardBody>
    </Card>
  );
}
