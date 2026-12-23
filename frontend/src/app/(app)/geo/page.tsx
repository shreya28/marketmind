"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { Box, Crosshair, Expand, Layers, Minimize, Search, SlidersHorizontal, Square, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import * as React from "react";

import { INDUSTRY_COLOURS, rgb } from "@/components/map/styles";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, NativeSelect } from "@/components/ui/form";
import { Skeleton, Tooltip } from "@/components/ui/misc";
import { ErrorState } from "@/components/ui/states";
import { setRegion, useRegion, useRegions, useTaxonomy } from "@/hooks/use-region";
import { api } from "@/lib/api";
import { useScoutCommands } from "@/components/scout/bus";
import { num } from "@/lib/format";
import type { Indicator, LocationAnalysis, MapPoint, Region } from "@/lib/types";
import { cn } from "@/lib/utils";

import { AnalysisPanel } from "./_components/analysis-panel";
import type { Cluster, DistrictShapes, GapCell, LayerMode, MapDot, MapHandle } from "./_components/geo-map";
import { CONTOUR_GRIDS, contourHint, type ContourGrid } from "./_components/contour-grids";

const GeoMap = dynamic(() => import("./_components/geo-map").then((m) => m.GeoMap), {
  ssr: false,
  loading: () => <Skeleton className="absolute inset-0 rounded-none" />,
});

const MODES: { key: LayerMode; label: string; hint: string }[] = [
  { key: "contours", label: "Contours", hint: contourHint(CONTOUR_GRIDS.district) },
  { key: "points", label: "Businesses", hint: "Every mapped business, coloured by industry." },
  { key: "heat", label: "Heat", hint: "Smoothed concentration of businesses." },
  { key: "hex", label: "Hexagons", hint: "Counts in hexagons, 450 m wide for a district and 4 km for the state; extruded in 3D." },
  { key: "gaps", label: "Gaps", hint: "1 km cells with 5+ businesses but none of the chosen type." },
  { key: "clusters", label: "Clusters", hint: "Groups of at least 5 businesses within 300 m of each other (DBSCAN)." },
];

/** A whole state is drawn from compact rows (position and industry only); a district from full records. */
async function loadPoints(region: Region, industry: string): Promise<{ count: number; points: MapDot[] }> {
  if (region.kind === "district") return api.get<{ count: number; points: MapPoint[] }>("/geo/points", { region_id: region.id, industry });
  const d = await api.get<{ count: number; industries: string[]; rows: [number, number, number, number][] }>("/geo/points/compact", { region_id: region.id, industry });
  return { count: d.count, points: d.rows.map(([id, latitude, longitude, i]) => ({ id, latitude, longitude, industry: d.industries[i] })) };
}

const RINGS = [500, 1000, 2000];

export default function GeoPage() {
  const region = useRegion();
  const { data: regions } = useRegions();
  const { data: tax } = useTaxonomy();
  const districts = useQuery({ queryKey: ["region-boundaries"], queryFn: () => api.get<DistrictShapes>("/regions/boundaries"), staleTime: Infinity });
  const mapRef = React.useRef<MapHandle>(null);
  const frame = React.useRef<HTMLDivElement>(null);
  const [mode, setMode] = React.useState<LayerMode>("contours");
  const [contourGrid, setContourGrid] = React.useState<ContourGrid>(CONTOUR_GRIDS.district);
  const [threeD, setThreeD] = React.useState(true);
  const [industry, setIndustry] = React.useState("");
  const [target, setTarget] = React.useState("supermarket");
  const [picking, setPicking] = React.useState(false);
  const [panelOpen, setPanelOpen] = React.useState(false); // phones only; the panel is always shown from sm up
  const [site, setSite] = React.useState<{ lat: number; lon: number } | null>(null);
  const [pins, setPins] = React.useState<{ lat: number; lon: number; label: string }[]>([]);
  const [compareOpen, setCompareOpen] = React.useState(false);
  const [full, setFull] = React.useState(false);
  const [search, setSearch] = React.useState("");

  // Scout's view-only commands: filters, layer, 2D/3D and flying to a town. Nothing here writes data.
  useScoutCommands("geo", (a) => {
    if (a.name === "apply_filters") {
      if (a.filters.industry !== undefined) setIndustry(a.filters.industry);
      if (a.filters.category !== undefined) setTarget(a.filters.category);
    }
    if (a.name === "set_map_view") {
      if (a.layer) setMode(a.layer);
      if (a.view) setThreeD(a.view === "3d");
      if (a.place_id) {
        api.get<{ latitude: number; longitude: number }>(`/scout/places/${a.place_id}`)
          .then((p) => mapRef.current?.flyTo(p.longitude, p.latitude, a.zoom ?? 13))
          .catch(() => undefined);
      }
    }
  });

  const points = useQuery({
    queryKey: ["geo-points", region?.id, industry],
    enabled: !!region,
    queryFn: () => loadPoints(region!, industry),
  });
  const gaps = useQuery({
    queryKey: ["geo-gaps", region?.id, target],
    enabled: !!region && mode === "gaps",
    queryFn: () => api.get<{ cells: GapCell[]; note: string }>("/geo/gaps", { region_id: region!.id, category: target, cell_m: 1000 }),
  });
  const clusters = useQuery({
    queryKey: ["geo-clusters", region?.id],
    enabled: !!region && mode === "clusters",
    queryFn: () => api.get<{ clusters: Cluster[] }>("/geo/clusters", { region_id: region!.id, eps_m: 300, min_points: 5 }),
  });
  const places = useQuery({
    queryKey: ["places", search],
    enabled: search.trim().length >= 2,
    queryFn: () => api.get<{ results: { region_name: string | null; name: string; place_type: string; latitude: number; longitude: number }[] }>("/geo/places/search", { q: search.trim() }),
  });
  const analysis = useMutation({
    mutationFn: (p: { lat: number; lon: number }) => api.post<LocationAnalysis>("/geo/location-analysis", { ...p, category: target, radii_m: RINGS }),
  });
  const compare = useMutation({
    mutationFn: () => api.post<{ radius_m: number; locations: { label: string; indicators: Indicator[] }[] }>("/geo/compare", { category: target, locations: pins, radius_m: 1000 }),
  });

  React.useEffect(() => {
    const onFs = () => { setFull(!!document.fullscreenElement); setTimeout(() => mapRef.current?.resize(), 50); };
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const targetLabel = tax?.categories.find((c) => c.key === target)?.label ?? target;
  const highlight = React.useMemo(() => new Set(analysis.data?.competitors.map((c) => c.id) ?? []), [analysis.data]);
  const industriesShown = React.useMemo(() => {
    const counts = new Map<string, number>();
    points.data?.points.forEach((p) => counts.set(p.industry, (counts.get(p.industry) ?? 0) + 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [points.data]);

  // A site or pins from one district make no sense on another's map.
  const regionId = region?.id;
  const [shownRegion, setShownRegion] = React.useState(regionId);
  if (shownRegion !== regionId) {
    setShownRegion(regionId);
    setSite(null);
    setPins([]);
  }
  const resetAnalysis = analysis.reset;
  React.useEffect(() => resetAnalysis(), [regionId, resetAnalysis]);

  function pick(lat: number, lon: number) {
    setSite({ lat, lon });
    setPicking(false);
    analysis.mutate({ lat, lon });
  }

  return (
    <>
      <PageHeader
        title="Geographic intelligence"
        description="Where businesses are, where they cluster and where a category is missing. Click “Analyse a site” and then a point on the map to size up a location."
        meta={!points.isError && <Badge tone="outline" role="status">{points.data ? `${num(points.data.count)} businesses mapped` : "Loading businesses…"}</Badge>}
      />
      {points.isError && <ErrorState error={points.error} onRetry={() => points.refetch()} className="mb-4" />}

      <div ref={frame} data-scout-panel="geo.map" data-scout-react="map" className={cn("relative overflow-hidden rounded-[16px] border border-line bg-sunken shadow-sm", full ? "h-screen rounded-none" : "h-[calc(100vh-15rem)] min-h-[560px]")}>
        {region && (
          <GeoMap
            ref={mapRef}
            region={region}
            districts={districts.data}
            onSelectDistrict={(id) => { const d = regions?.find((r) => r.id === id); if (d) setRegion(d.slug); }}
            points={points.data?.points ?? []}
            mode={mode}
            threeD={threeD}
            gaps={gaps.data?.cells ?? []}
            gapCellM={1000}
            clusters={clusters.data?.clusters ?? []}
            site={site}
            rings={RINGS}
            highlightIds={highlight}
            pins={pins}
            picking={picking}
            onPick={pick}
            onSelectPoint={(p) => window.open(`/directory/${p.id}`, "_self")}
            onContourGrid={setContourGrid}
          />
        )}

        {/* On phones the control panel folds away so the map stays usable; from sm up it is always open. */}
        <Button variant="secondary" size="sm" className="absolute top-3 left-3 z-10 bg-surface/95 shadow-md sm:hidden"
          aria-expanded={panelOpen} aria-controls="map-options" onClick={() => setPanelOpen((o) => !o)}>
          {panelOpen ? <X /> : <SlidersHorizontal />}Map options
        </Button>

        {/* Control panel */}
        <div id="map-options" data-scout-panel="geo.controls" className={cn(
          "absolute top-14 left-3 z-10 w-[min(340px,calc(100%-1.5rem))] space-y-2.5 rounded-[14px] border border-line bg-surface/95 p-3 shadow-md backdrop-blur sm:top-3 sm:block",
          panelOpen ? "block" : "hidden",
        )}>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
            <Input aria-label="Find a place" placeholder="Find a town or village" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
            {places.data && search.length >= 2 && (
              <ul className="absolute inset-x-0 top-10 z-20 max-h-60 overflow-y-auto rounded-[10px] border border-line bg-surface py-1 shadow-lg">
                {places.data.results.length === 0 && <li className="px-3 py-2 text-[15px] text-muted">No place by that name in the gazetteer.</li>}
                {places.data.results.map((p) => (
                  <li key={`${p.name}-${p.latitude}-${p.longitude}`}>
                    <button className="flex w-full cursor-pointer items-center justify-between px-3 py-1.5 text-left text-[15px] hover:bg-sunken"
                      onClick={() => { mapRef.current?.flyTo(p.longitude, p.latitude, 14); setSearch(""); }}>
                      <span className="text-ink">{p.name}</span><span className="text-[14px] text-muted"><span className="capitalize">{p.place_type}</span>{p.region_name && `, ${p.region_name}`}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <p className="mb-1.5 flex items-center gap-1.5 text-[14px] font-medium text-muted"><Layers className="size-3.5" />Show</p>
            <div className="grid grid-cols-3 gap-1">
              {MODES.map((m) => (
                <Tooltip key={m.key} content={m.key === "contours" ? contourHint(contourGrid) : m.hint}>
                  <button onClick={() => setMode(m.key)} aria-pressed={mode === m.key}
                    className={cn("h-8 cursor-pointer rounded-[8px] text-[14.5px] font-medium transition-colors", mode === m.key ? "bg-primary text-primary-ink" : "bg-sunken text-ink-2 hover:text-ink")}>
                    {m.label}
                  </button>
                </Tooltip>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <NativeSelect aria-label="Industry filter" value={industry} onChange={(e) => setIndustry(e.target.value)} className="h-8 text-[14.5px]">
              <option value="">All industries</option>
              {tax?.industries.map((i) => <option key={i} value={i}>{i}</option>)}
            </NativeSelect>
            <NativeSelect aria-label="Business type to plan for" value={target} onChange={(e) => { setTarget(e.target.value); setSite(null); analysis.reset(); setPins([]); }} className="h-8 text-[14.5px]">
              {tax?.categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </NativeSelect>
          </div>
          <p className="-mt-1 text-[13.5px] text-muted">The second list sets the business type for gaps and site analysis.</p>
          <div className="flex gap-2">
            <Button size="sm" variant={picking ? "primary" : "subtle"} className="flex-1" data-scout-react="analyse-site" onClick={() => { if (!picking) setPanelOpen(false); setPicking((p) => !p); }}>
              <Crosshair />{picking ? "Click the map" : "Analyse a site"}
            </Button>
            {pins.length >= 2 && (
              <Button size="sm" variant="secondary" onClick={() => { setCompareOpen(true); compare.mutate(); }}>Compare {pins.length}</Button>
            )}
          </div>
        </div>

        {region?.kind === "state" && (
          <p className="pointer-events-none absolute top-14 right-14 z-10 hidden rounded-[10px] border border-line bg-surface/95 px-3 py-1.5 text-[14.5px] text-ink-2 shadow-md md:block">Click a district to study it</p>
        )}
        {region?.kind === "district" && regions?.[0]?.kind === "state" && (
          <Button variant="secondary" size="sm" className="absolute top-14 right-14 z-10 bg-surface/95 shadow-md" onClick={() => setRegion(regions[0].slug)}>Show all {regions[0].name}</Button>
        )}

        {/* View controls */}
        <div className="absolute top-3 right-14 z-10 flex gap-1.5">
          <div className="flex rounded-[10px] border border-line bg-surface/95 p-0.5 shadow-md backdrop-blur" role="group" aria-label="Map view">
            <button onClick={() => setThreeD(false)} aria-pressed={!threeD} className={cn("flex h-7 cursor-pointer items-center gap-1 rounded-[8px] px-2.5 text-[14.5px] font-medium", !threeD ? "bg-ink text-bg" : "text-ink-2")}><Square className="size-3.5" />2D</button>
            <button onClick={() => setThreeD(true)} aria-pressed={threeD} className={cn("flex h-7 cursor-pointer items-center gap-1 rounded-[8px] px-2.5 text-[14.5px] font-medium", threeD ? "bg-ink text-bg" : "text-ink-2")}><Box className="size-3.5" />3D</button>
          </div>
          <Button variant="secondary" size="icon-sm" className="bg-surface/95 shadow-md" aria-label={full ? "Exit full screen" : "Full screen"}
            onClick={() => (document.fullscreenElement ? document.exitFullscreen() : frame.current?.requestFullscreen())}>
            {full ? <Minimize /> : <Expand />}
          </Button>
        </div>

        {/* Legend */}
        <div data-scout-panel="geo.legend" className="absolute bottom-8 left-3 z-10 max-w-[min(520px,calc(100%-1.5rem))] rounded-[12px] border border-line bg-surface/95 px-3 py-2 shadow-md backdrop-blur">
          {mode === "gaps" ? (
            <p className="flex items-center gap-2 text-[14px] text-ink-2"><span className="size-3 rounded-[3px] border border-ochre bg-ochre/50" />No {targetLabel.toLowerCase()} in a busy 1 km cell ({num(gaps.data?.cells.length ?? 0)} cells). Leads, not proof of demand.</p>
          ) : mode === "contours" ? (
            <p className="text-[14px] text-ink-2">{contourHint(contourGrid)}</p>
          ) : mode === "hex" || mode === "heat" ? (
            <p className="text-[14px] text-ink-2">Darker {mode === "hex" ? "and taller hexagons hold" : "areas hold"} more businesses.</p>
          ) : (
            <ul className="flex flex-wrap gap-x-3 gap-y-1">
              {industriesShown.slice(0, 9).map(([ind, n]) => (
                <li key={ind} className="flex items-center gap-1.5 text-[13.5px] text-ink-2">
                  <span className="size-2.5 rounded-full" style={{ background: rgb(INDUSTRY_COLOURS[ind] ?? [128, 134, 144]) }} />{ind}<span className="text-muted">{num(n)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Site analysis panel */}
        {(site || analysis.isPending) && (
          <aside className="absolute top-3 right-3 bottom-3 z-20 w-[min(380px,calc(100%-1.5rem))] overflow-hidden rounded-[14px] border border-line bg-surface shadow-lg">
            <AnalysisPanel
              data={analysis.data}
              loading={analysis.isPending}
              error={analysis.error}
              categoryLabel={targetLabel}
              onClose={() => { setSite(null); analysis.reset(); }}
              pinned={!!site && pins.some((p) => p.lat === site.lat && p.lon === site.lon)}
              onPin={() => site && setPins((ps) => [...ps, { ...site, label: `Site ${String.fromCharCode(65 + ps.length)}` }].slice(-4))}
              onFocus={(lat, lon) => mapRef.current?.flyTo(lon, lat, 16)}
            />
          </aside>
        )}
      </div>
      <p className="mt-2 text-[14px] text-muted">
        Basemap © OpenFreeMap, © OpenMapTiles, data © OpenStreetMap contributors (ODbL). 3D buildings appear only where OpenStreetMap has footprints.
        {" "}<Link href="/directory" className="text-primary hover:underline">Browse the records</Link>
      </p>

      <Dialog open={compareOpen} onOpenChange={setCompareOpen} size="lg" title="Compare pinned sites" description={`Indicators within 1 km, for a new ${targetLabel.toLowerCase()}.`}
        footer={<Button variant="secondary" onClick={() => { setPins([]); setCompareOpen(false); }}>Clear pins</Button>}>
        {compare.isPending && <Skeleton className="h-40" />}
        {compare.error && <ErrorState error={compare.error} />}
        {compare.data && (
          <div className="relative overflow-x-auto">
            <table className="w-full text-[15.5px]">
              <thead>
                <tr className="border-b border-line text-left text-[14px] text-muted">
                  <th className="py-2 font-medium">Indicator</th>
                  {compare.data.locations.map((l) => <th key={l.label} className="py-2 text-right font-medium">{l.label}</th>)}
                </tr>
              </thead>
              <tbody className="tabular">
                {compare.data.locations[0]?.indicators.map((ind, i) => (
                  <tr key={ind.key} className="border-b border-line last:border-0">
                    <td className="py-2 text-ink-2">{ind.label}</td>
                    {compare.data!.locations.map((l) => {
                      const v = l.indicators[i];
                      return <td key={l.label} className="py-2 text-right text-ink">{v.value === null ? "None" : v.key === "nearest_competitor" ? `${num(v.value)} m` : num(v.value)}{v.level && <span className="ml-1.5 text-[13.5px] text-muted">{v.level}</span>}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-[14.5px] text-muted">Counts of businesses in this directory. Use them to shortlist sites, then check footfall and rents on the ground.</p>
          </div>
        )}
      </Dialog>
    </>
  );
}
