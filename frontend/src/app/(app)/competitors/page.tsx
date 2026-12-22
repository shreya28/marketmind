"use client";

import { useQuery } from "@tanstack/react-query";
import { Columns3, PencilLine, ScatterChart as ScatterIcon, Swords, Users, X } from "lucide-react";
import * as React from "react";

import { VerificationBadge } from "@/components/evidence";
import { Kpi } from "@/components/kpi";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { type Column, DataTable } from "@/components/ui/data-table";
import { Field, NativeSelect } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/misc";
import { EmptyState, ErrorState, Notice } from "@/components/ui/states";
import { useCan } from "@/hooks/use-auth";
import { useRegion, useTaxonomy } from "@/hooks/use-region";
import { api } from "@/lib/api";
import { metres, num } from "@/lib/format";
import type { CompetitorProfile } from "@/lib/types";

import { CompareDialog } from "./_components/compare-dialog";
import { type Place, PlaceSearch } from "./_components/place-search";
import { PositioningChart } from "./_components/positioning-chart";
import { ProfileDialog } from "./_components/profile-dialog";
import { type CompetitorRow, type NearbyResult, PriceLevel } from "./_components/shared";

const RADII = [500, 1000, 2000, 5000, 10000];
const PAGE_SIZE = 25;
const MAX_COMPARE = 4;

export default function CompetitorsPage() {
  const region = useRegion();
  const { data: tax } = useTaxonomy();
  const can = useCan();
  const canEdit = can("analyst");

  const [category, setCategory] = React.useState("supermarket");
  const [place, setPlace] = React.useState<Place | null>(null);
  const [radius, setRadius] = React.useState(2000);
  const [sort, setSort] = React.useState("name");
  const [page, setPage] = React.useState(1);
  const [selected, setSelected] = React.useState<number[]>([]);
  const [comparing, setComparing] = React.useState(false);
  const [profile, setProfile] = React.useState<CompetitorRow | null>(null);

  const list = useQuery({
    queryKey: ["competitors", category, region?.id],
    enabled: !!region,
    queryFn: () => api.get<{ category: string; competitors: CompetitorProfile[] }>("/competitors", { category, region_id: region!.id }),
  });
  const nearby = useQuery({
    queryKey: ["competitors-nearby", category, place?.latitude, place?.longitude, radius],
    enabled: !!place,
    queryFn: () =>
      api.get<{ results: NearbyResult[] }>("/geo/nearby", { lat: place!.latitude, lon: place!.longitude, radius_m: radius, category }),
  });

  const distances = React.useMemo(
    () => new Map((nearby.data?.results ?? []).map((r) => [r.id, r.distance_m])),
    [nearby.data],
  );

  const rows: CompetitorRow[] = React.useMemo(() => {
    const all = list.data?.competitors ?? [];
    const base: CompetitorRow[] = place
      ? all.filter((c) => distances.has(c.business_id)).map((c) => ({ ...c, distance_m: distances.get(c.business_id) }))
      : all;
    const dir = sort.startsWith("-") ? -1 : 1;
    const key = sort.replace(/^-/, "");
    const val = (r: CompetitorRow): number | string =>
      key === "distance" ? r.distance_m ?? Infinity : key === "price" ? r.price_level ?? 99 : key === "gaps" ? r.unavailable.length : r.name.toLowerCase();
    return [...base].sort((a, b) => (val(a) < val(b) ? -dir : val(a) > val(b) ? dir : 0));
  }, [list.data, place, distances, sort]);

  const pageRows = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const loading = list.isPending || (!!place && nearby.isPending);
  const error = list.error ?? nearby.error;
  const categoryLabel = tax?.categories.find((c) => c.key === category)?.label ?? category;

  function toggleSelect(id: number) {
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length < MAX_COMPARE ? [...cur, id] : cur));
  }
  function resetView() { setPage(1); setSelected([]); }

  const columns: Column<CompetitorRow>[] = [
    {
      id: "select",
      header: <span className="sr-only">Select for comparison</span>,
      width: "44px",
      cell: (r) => {
        const on = selected.includes(r.business_id);
        return (
          <input type="checkbox" className="size-4 cursor-pointer accent-[var(--primary)]" checked={on}
            disabled={!on && selected.length >= MAX_COMPARE}
            aria-label={`Select ${r.name} for comparison`}
            onClick={(e) => e.stopPropagation()} onChange={() => toggleSelect(r.business_id)} />
        );
      },
    },
    {
      id: "name",
      header: "Competitor",
      sortKey: "name",
      cell: (r) => (
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 font-medium text-ink">{r.name}{r.has_profile && <Badge tone="primary">Profiled</Badge>}</p>
          <p className="text-[14px] text-muted">{[r.category_label, r.locality].filter(Boolean).join(", ")}</p>
        </div>
      ),
    },
    ...(place ? [{
      id: "distance", header: "Distance", sortKey: "distance", align: "right" as const,
      cell: (r: CompetitorRow) => metres(r.distance_m),
    }] : []),
    { id: "verification", header: "Record", cell: (r) => <VerificationBadge status={r.verification_status} /> },
    { id: "price", header: "Price level", sortKey: "price", cell: (r) => <PriceLevel level={r.price_level} verified={r.price_verified} /> },
    {
      id: "gaps",
      header: "Not yet available",
      sortKey: "gaps",
      cell: (r) => r.unavailable.length ? (
        <div className="flex max-w-64 flex-wrap gap-1">{r.unavailable.map((u) => <Badge key={u} tone="outline">{u}</Badge>)}</div>
      ) : <span className="text-[14.5px] text-success">Complete</span>,
    },
    {
      id: "actions",
      header: <span className="sr-only">Actions</span>,
      align: "right",
      cell: (r) => (
        <Button variant="ghost" size="sm" onClick={(e) => { e.stopPropagation(); setProfile(r); }}>
          {canEdit ? <><PencilLine />{r.has_profile ? "Edit" : "Profile"}</> : "View"}
        </Button>
      ),
    },
  ];

  const profiled = rows.filter((r) => r.has_profile).length;
  const verifiedPrice = rows.filter((r) => r.price_verified).length;
  const verifiedRecords = rows.filter((r) => r.verification_status === "verified").length;

  return (
    <>
      <PageHeader
        title="Competitor intelligence"
        description="Who competes for the same customers, what is known about each, and what still needs checking."
      />

      <div className="mb-6 flex flex-wrap items-end gap-3 rounded-[14px] border border-line bg-surface-2 p-3">
        <Field label="Business category" htmlFor="cmp-category" className="w-full sm:w-60">
          <NativeSelect value={category} onChange={(e) => { setCategory(e.target.value); resetView(); }}>
            {tax ? tax.industries.map((ind) => (
              <optgroup key={ind} label={ind}>
                {tax.categories.filter((c) => c.industry === ind).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </optgroup>
            )) : <option value={category}>Loading categories</option>}
          </NativeSelect>
        </Field>
        <Field label="Near a place" htmlFor="cmp-place" className="w-full sm:w-72" hint={place ? undefined : "Optional. Adds distance and limits to a radius."}>
          <PlaceSearch id="cmp-place" value={place} onChange={(p) => { setPlace(p); resetView(); if (p) setSort("distance"); else setSort("name"); }} />
        </Field>
        <Field label="Radius" htmlFor="cmp-radius" className="w-32">
          <NativeSelect value={radius} disabled={!place} onChange={(e) => { setRadius(Number(e.target.value)); resetView(); }}>
            {RADII.map((r) => <option key={r} value={r}>{metres(r)}</option>)}
          </NativeSelect>
        </Field>
      </div>

      {error && <ErrorState error={error} onRetry={() => { list.refetch(); if (place) nearby.refetch(); }} className="mb-6" />}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {loading ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[106px] rounded-[14px]" />) : (
          <>
            <Kpi label="Competitors listed" icon={Swords} value={num(rows.length)} accent
              sub={place ? `Within ${metres(radius)} of ${place.name}` : region ? `Across ${region.name}` : undefined}
              info="Directory records in this category and the categories that compete with it. Mostly from OpenStreetMap, so some outlets may be missing." />
            <Kpi label="With a profile" icon={Users} value={num(profiled)} sub="Analyst-recorded details" />
            <Kpi label="Verified price level" value={num(verifiedPrice)} sub="Checked against observed prices" />
            <Kpi label="Verified records" value={num(verifiedRecords)} sub="Name and location confirmed" />
          </>
        )}
      </div>

      <Card className="mt-4" data-scout-panel="competitors.list">
        <CardHeader
          title={`${categoryLabel} competitors`}
          description="Select two to four rows to compare them side by side."
          action={
            selected.length > 0 ? (
              <>
                <span className="tabular text-[15px] text-muted">{selected.length} selected</span>
                <Button variant="ghost" size="sm" onClick={() => setSelected([])}><X />Clear</Button>
                <Button size="sm" disabled={selected.length < 2} data-scout-react="compare" onClick={() => setComparing(true)}><Columns3 />Compare</Button>
              </>
            ) : undefined
          }
        />
        <div className="border-t border-line">
          <DataTable
            rows={pageRows}
            columns={columns}
            getRowId={(r) => r.business_id}
            loading={loading}
            sort={sort}
            onSort={(s) => { setSort(s); setPage(1); }}
            onRowClick={(r) => setProfile(r)}
            caption={`${categoryLabel} competitors`}
            page={page}
            pageSize={PAGE_SIZE}
            total={rows.length}
            onPage={setPage}
            rowClassName={(r) => (selected.includes(r.business_id) ? "bg-primary-soft/40" : undefined)}
            empty={
              <EmptyState icon={Swords} title="No competitors found">
                {place ? `Nothing in this category within ${metres(radius)} of ${place.name}. Try a wider radius or clear the place.` : "The directory has no businesses in this category for the area yet. Try another category."}
              </EmptyState>
            }
          />
        </div>
      </Card>

      <Card className="mt-4" data-scout-panel="competitors.positioning">
        <CardHeader icon={<ScatterIcon />} title="Positioning map" description="Price level against breadth of range, for competitors whose profile records both." />
        <CardBody>
          <Notice className="mb-4">
            Positions are analyst judgements recorded in each profile, not measured data. Hollow markers mean the price level has not been checked against observed prices.
          </Notice>
          {loading ? <Skeleton className="h-72" /> : rows.some((r) => r.price_level !== null && r.positioning_range !== null) ? (
            <PositioningChart rows={rows} />
          ) : (
            <EmptyState title="Nothing to plot yet" className="py-6">
              {canEdit ? "Open a competitor, record its price level and range positioning, and it will appear here." : "Competitors appear here once an analyst records their price level and range."}
            </EmptyState>
          )}
        </CardBody>
      </Card>

      {list.data?.competitors.some((c) => c.verification_status !== "verified") && (
        <p className="mt-6 max-w-3xl text-[14.5px] leading-5 text-muted">
          Business records come from OpenStreetMap and analyst entries. Unverified records may be out of date. Profile fields are only shown when an analyst has recorded them.
        </p>
      )}

      {comparing && <CompareDialog ids={selected} distances={distances} onClose={() => setComparing(false)} />}
      {profile && <ProfileDialog key={profile.business_id} row={profile} canEdit={canEdit} onClose={() => setProfile(null)} />}
    </>
  );
}
