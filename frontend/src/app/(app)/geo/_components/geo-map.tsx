"use client";

import "maplibre-gl/dist/maplibre-gl.css";

import { ContourLayer, HeatmapLayer, HexagonLayer } from "@deck.gl/aggregation-layers";
import type { Layer, PickingInfo } from "@deck.gl/core";
import { GeoJsonLayer, PolygonLayer, ScatterplotLayer } from "@deck.gl/layers";
import { MapboxOverlay } from "@deck.gl/mapbox";
import { gridForZoom, type ContourGrid } from "./contour-grids";
import * as maplibregl from "maplibre-gl";
import { useTheme } from "next-themes";
import * as React from "react";

import { industryColour } from "@/components/map/styles";
import { useMapLibre } from "@/components/map/use-maplibre";
import type { MapPoint, Region } from "@/lib/types";

export type LayerMode = "contours" | "points" | "heat" | "hex" | "gaps" | "clusters";

/** What the map needs of a business. State-wide points carry no name, to keep the download small. */
export type MapDot = Pick<MapPoint, "id" | "latitude" | "longitude" | "industry"> & Partial<MapPoint>;

export interface DistrictShapes {
  type: "FeatureCollection";
  features: { type: "Feature"; id: number; properties: { id: number; name: string }; geometry: GeoJSON.MultiPolygon }[];
}

export interface GapCell { lat: number; lon: number; activity: number; target: number }
export interface Cluster { cid: number; size: number; lat: number; lon: number; dominant_category: string; dominant_label: string }

export interface MapHandle { flyTo: (lon: number, lat: number, zoom?: number) => void; resize: () => void }

const START_ZOOM = { state: 6.6, district: 9.6 };
const HEX_M = { state: 4000, district: 450 };
const BUILDINGS_ID = "mm-3d-buildings";

function addBuildings(map: maplibregl.Map, dark: boolean) {
  if (map.getLayer(BUILDINGS_ID) || !map.getSource("openmaptiles")) return;
  map.addLayer({
    id: BUILDINGS_ID,
    type: "fill-extrusion",
    source: "openmaptiles",
    "source-layer": "building",
    minzoom: 13,
    paint: {
      "fill-extrusion-color": dark ? "#2a3a5a" : "#d9d3c4",
      "fill-extrusion-height": ["coalesce", ["get", "render_height"], 6],
      "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
      "fill-extrusion-opacity": 0.85,
    },
  });
}

export const GeoMap = React.forwardRef<MapHandle, {
  region: Region;
  districts?: DistrictShapes;
  onSelectDistrict: (id: number) => void;
  points: MapDot[];
  mode: LayerMode;
  threeD: boolean;
  gaps: GapCell[];
  gapCellM: number;
  clusters: Cluster[];
  site: { lat: number; lon: number } | null;
  rings: number[];
  highlightIds: Set<number>;
  pins: { lat: number; lon: number; label: string }[];
  picking: boolean;
  onPick: (lat: number, lon: number) => void;
  onSelectPoint: (p: MapDot) => void;
  /** Called when zooming moves the contours to the other grid. */
  onContourGrid?: (grid: ContourGrid) => void;
}>(function GeoMap(props, ref) {
  const container = React.useRef<HTMLDivElement>(null);
  const { map } = useMapLibre(container, { center: [props.region.center_lon, props.region.center_lat], zoom: START_ZOOM[props.region.kind], pitch: props.threeD ? 52 : 0, bearing: props.threeD ? -18 : 0 });
  const [overlay, setOverlay] = React.useState<MapboxOverlay | null>(null);
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === "dark";
  const latest = React.useRef(props);
  React.useEffect(() => { latest.current = props; });
  const [grid, setGrid] = React.useState<ContourGrid>(() => gridForZoom(START_ZOOM[props.region.kind], props.region.kind));

  // Follow the zoom band (not every zoom step) so contours re-aggregate only when the grid changes.
  React.useEffect(() => {
    if (!map) return;
    const sync = () => setGrid(gridForZoom(map.getZoom(), props.region.kind));
    sync();
    map.on("zoomend", sync);
    return () => { map.off("zoomend", sync); };
  }, [map, props.region.kind]);
  React.useEffect(() => { latest.current.onContourGrid?.(grid); }, [grid]);

  React.useImperativeHandle(ref, () => ({
    flyTo: (lon, lat, zoom = 14.5) => map?.flyTo({ center: [lon, lat], zoom, essential: true }),
    resize: () => map?.resize(),
  }), [map]);

  // Frame the chosen area. Runs on load and whenever another district (or the state) is picked.
  const { id: regionId, kind, bbox_west, bbox_south, bbox_east, bbox_north } = props.region;
  React.useEffect(() => {
    if (!map) return;
    const pitch = latest.current.threeD ? 52 : 0, bearing = latest.current.threeD ? -18 : 0;
    const { clientWidth: w, clientHeight: h } = map.getContainer();
    // Tilting squashes the area vertically, so allow it more height than the flat fit would (hence the negative padding).
    const spare = pitch ? h * 0.15 : 0;
    const camera = map.cameraForBounds([[bbox_west, bbox_south], [bbox_east, bbox_north]], {
      bearing, padding: { top: 32 - spare, bottom: 32 - spare, left: w >= 900 ? 364 : 24, right: w >= 900 ? 56 : 24 }, // clear of the options panel
    });
    if (camera) map.easeTo({ ...camera, pitch, bearing, duration: 1200 });
  }, [map, regionId, bbox_west, bbox_south, bbox_east, bbox_north]);

  // deck.gl overlay + navigation controls, once per map instance.
  React.useEffect(() => {
    if (!map) return;
    const o = new MapboxOverlay({ interleaved: false, layers: [] });
    map.addControl(o);
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-right");
    setOverlay(o);
    return () => {
      setOverlay(null);
      try { map.removeControl(o); } catch { /* map already removed */ }
    };
  }, [map]);

  // 3D buildings follow the toggle and survive basemap (theme) swaps.
  React.useEffect(() => {
    if (!map) return;
    const sync = () => {
      if (latest.current.threeD) addBuildings(map, dark);
      else if (map.getLayer(BUILDINGS_ID)) map.removeLayer(BUILDINGS_ID);
    };
    if (map.isStyleLoaded()) sync();
    map.on("style.load", sync);
    return () => { map.off("style.load", sync); };
  }, [map, props.threeD, dark]);
  const tilted = React.useRef(props.threeD);
  React.useEffect(() => {
    if (!map || tilted.current === props.threeD) return; // the first tilt comes with framing the area
    tilted.current = props.threeD;
    map.easeTo({ pitch: props.threeD ? 52 : 0, bearing: props.threeD ? -18 : 0, duration: 900 });
  }, [map, props.threeD]);

  // Map clicks for site analysis.
  React.useEffect(() => {
    if (!map) return;
    map.getCanvas().style.cursor = props.picking ? "crosshair" : "";
    const click = (e: maplibregl.MapMouseEvent) => {
      if (latest.current.picking) latest.current.onPick(+e.lngLat.lat.toFixed(6), +e.lngLat.lng.toFixed(6));
    };
    map.on("click", click);
    return () => { map.off("click", click); };
  }, [map, props.picking]);

  const layers = React.useMemo(() => {
    const L: Layer[] = [];
    const pts = props.points;
    const pos = (d: MapDot) => [d.longitude, d.latitude] as [number, number];
    const teal: [number, number, number] = dark ? [95, 176, 166] : [46, 110, 104];
    const ink: [number, number, number] = dark ? [230, 235, 242] : [21, 35, 59];

    if (props.districts) {
      const whole = kind === "state";
      L.push(new GeoJsonLayer<{ id: number; name: string }>({
        id: "districts", data: props.districts as never, pickable: whole, stroked: true, filled: true,
        getFillColor: whole ? [...teal, 10] : [0, 0, 0, 0], autoHighlight: whole, highlightColor: [...teal, 45],
        getLineColor: (f) => (f.properties.id === regionId ? [...ink, 230] : [...ink, 85]),
        getLineWidth: (f) => (f.properties.id === regionId ? 2.5 : 1), lineWidthUnits: "pixels",
        updateTriggers: { getLineColor: [regionId, dark], getLineWidth: [regionId], getFillColor: [whole, dark] },
      }));
    }
    if (props.mode === "contours") {
      L.push(new ContourLayer<MapDot>({
        id: `contours-${grid.cellM}`, data: pts, getPosition: pos, cellSize: grid.cellM, aggregation: "SUM", getWeight: 1, gpuAggregation: false,
        contours: [
          { threshold: [grid.levels[0], 100000], color: [...teal, 40] },
          { threshold: [grid.levels[1], 100000], color: [...teal, 52] },
          { threshold: [grid.levels[2], 100000], color: [...teal, 68] },
          { threshold: grid.levels[0], color: [...teal, 170], strokeWidth: 1.5 },
          { threshold: grid.levels[1], color: [...teal, 220], strokeWidth: 2 },
          { threshold: grid.levels[2], color: [...ink, 230], strokeWidth: 2.5 },
          { threshold: grid.levels[3], color: [...ink, 255], strokeWidth: 3 },
        ],
      }));
    }
    if (props.mode === "heat") {
      L.push(new HeatmapLayer<MapDot>({
        id: "heat", data: pts, getPosition: pos, radiusPixels: 42, intensity: 1.1, threshold: 0.04,
        colorRange: dark
          ? [[24, 54, 58], [46, 110, 104], [95, 176, 166], [156, 183, 155], [217, 174, 91], [240, 215, 150]]
          : [[228, 239, 237], [170, 205, 196], [95, 160, 150], [46, 110, 104], [195, 151, 63], [168, 114, 110]],
      }));
    }
    if (props.mode === "hex") {
      L.push(new HexagonLayer<MapDot>({
        id: "hex", data: pts, getPosition: pos, radius: HEX_M[kind], extruded: props.threeD, elevationScale: kind === "state" ? 60 : 18, coverage: 0.88,
        pickable: true, upperPercentile: 99,
        colorRange: [[236, 241, 234], [190, 210, 188], [141, 166, 140], [79, 156, 147], [46, 110, 104], [21, 35, 59]],
        material: { ambient: 0.6, diffuse: 0.5, shininess: 20 },
      }));
    }
    if (props.mode === "gaps") {
      const half = props.gapCellM / 2 / 111320;
      L.push(new PolygonLayer<GapCell>({
        id: "gaps", data: props.gaps, pickable: true, stroked: true, filled: true, extruded: props.threeD,
        getPolygon: (g) => [[g.lon - half, g.lat - half * Math.cos((g.lat * Math.PI) / 180)], [g.lon + half, g.lat - half * Math.cos((g.lat * Math.PI) / 180)],
          [g.lon + half, g.lat + half * Math.cos((g.lat * Math.PI) / 180)], [g.lon - half, g.lat + half * Math.cos((g.lat * Math.PI) / 180)]],
        getFillColor: (g) => [195, 151, 63, Math.min(200, 60 + g.activity * 8)],
        getLineColor: [168, 122, 36, 230], lineWidthMinPixels: 1.5,
        getElevation: (g) => g.activity * 40,
      }));
    }
    if (props.mode === "clusters") {
      L.push(new ScatterplotLayer<Cluster>({
        id: "clusters", data: props.clusters, pickable: true, getPosition: (c) => [c.lon, c.lat],
        getRadius: (c) => 120 + Math.sqrt(c.size) * 70, radiusUnits: "meters", stroked: true,
        getFillColor: [...teal, 60], getLineColor: [...teal, 230], lineWidthMinPixels: 2,
      }));
    }
    // Individual businesses sit on top in every mode except heat/hex, where they would hide the aggregate.
    if (props.mode !== "heat" && props.mode !== "hex" && (kind === "district" || props.mode === "points")) {
      const small = kind === "state"; // tens of thousands of dots: tiny, no outline
      L.push(new ScatterplotLayer<MapDot>({
        id: "points", data: pts, pickable: true, getPosition: pos,
        getRadius: (d) => (props.highlightIds.has(d.id) ? 7 : small ? 1.8 : 4), radiusUnits: "pixels", radiusMinPixels: small ? 1.5 : 2.5,
        getFillColor: (d) => [...industryColour(d.industry), props.highlightIds.size && !props.highlightIds.has(d.id) ? 110 : 235],
        stroked: !small, getLineColor: dark ? [14, 22, 38, 255] : [255, 255, 255, 255], lineWidthMinPixels: 1,
        updateTriggers: { getRadius: [props.highlightIds, small], getFillColor: [props.highlightIds, dark] },
      }));
    }
    if (props.site) {
      L.push(new ScatterplotLayer<number>({
        id: "rings", data: props.rings, getPosition: () => [props.site!.lon, props.site!.lat], getRadius: (r) => r, radiusUnits: "meters",
        stroked: true, filled: true, getFillColor: [...teal, 14], getLineColor: [...ink, 170], lineWidthMinPixels: 1.4,
        updateTriggers: { getPosition: [props.site] },
      }));
      L.push(new ScatterplotLayer({
        id: "site", data: [props.site], getPosition: (s: { lon: number; lat: number }) => [s.lon, s.lat], getRadius: 9, radiusUnits: "pixels",
        getFillColor: [...ink, 255], stroked: true, getLineColor: [255, 255, 255, 255], lineWidthMinPixels: 3,
      }));
    }
    if (props.pins.length) {
      L.push(new ScatterplotLayer({
        id: "pins", data: props.pins, getPosition: (p: { lon: number; lat: number }) => [p.lon, p.lat], getRadius: 7, radiusUnits: "pixels",
        getFillColor: [195, 151, 63, 255], stroked: true, getLineColor: [255, 255, 255, 255], lineWidthMinPixels: 2,
      }));
    }
    return L;
  }, [props.points, props.mode, props.threeD, props.gaps, props.gapCellM, props.clusters, props.site, props.rings, props.highlightIds, props.pins, props.districts, regionId, kind, dark, grid]);

  React.useEffect(() => {
    overlay?.setProps({
      layers,
      getTooltip: ({ object, layer }: PickingInfo) => {
        if (!object || !layer) return null;
        const style = { background: dark ? "#142036" : "#ffffff", color: dark ? "#e6ebf2" : "#15233b", border: `1px solid ${dark ? "#243150" : "#e4dfd3"}`, borderRadius: "10px", fontSize: "12.5px", padding: "8px 10px", fontFamily: "var(--font-sans)", boxShadow: "0 8px 24px rgba(21,35,59,.12)" };
        if (layer.id === "points") {
          const p = object as MapDot;
          if (!p.name) return { html: `<strong>${escapeHtml(p.industry)}</strong><br/><span style="opacity:.7">Click to open the record</span>`, style };
          return { html: `<strong>${escapeHtml(p.name)}</strong><br/>${escapeHtml(p.category_label ?? "")}${p.locality ? `, ${escapeHtml(p.locality)}` : ""}<br/><span style="opacity:.7">${(p.verification_status ?? "").replace("_", " ")}${p.is_demo ? ", demo record" : ""}</span>`, style };
        }
        if (layer.id === "hex") {
          const n = (object as { count?: number; points?: unknown[] }).count ?? (object as { points?: unknown[] }).points?.length ?? 0;
          return { html: `<strong>${n}</strong> businesses in this ${latest.current.region.kind === "state" ? "4 km" : "450 m"} hexagon`, style };
        }
        if (layer.id === "gaps") {
          const g = object as GapCell;
          return { html: `<strong>${g.activity}</strong> businesses, none of the chosen type<br/><span style="opacity:.7">A lead to investigate, not proof of demand</span>`, style };
        }
        if (layer.id === "clusters") {
          const c = object as Cluster;
          return { html: `<strong>Cluster of ${c.size}</strong><br/>Mostly ${escapeHtml(c.dominant_label)}`, style };
        }
        if (layer.id === "districts") {
          const f = object as { properties: { name: string } };
          return { html: `<strong>${escapeHtml(f.properties.name)}</strong><br/><span style="opacity:.7">Click to study this district</span>`, style };
        }
        return null;
      },
      onClick: (info: PickingInfo) => {
        if (latest.current.picking) return;
        if (info.layer?.id === "points" && info.object) latest.current.onSelectPoint(info.object as MapDot);
        if (info.layer?.id === "districts" && info.object) latest.current.onSelectDistrict((info.object as { properties: { id: number } }).properties.id);
      },
    });
  }, [overlay, layers, dark]);

  return (
    <div className="absolute inset-0">
      <div ref={container} className="h-full w-full" role="application" aria-label="Map of businesses in the study area" />
    </div>
  );
});

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
