"use client";

import "maplibre-gl/dist/maplibre-gl.css";

import * as maplibregl from "maplibre-gl";
import * as React from "react";

import { useMapLibre } from "./use-maplibre";

/** Small map for choosing a point: click to place, drag the marker to adjust. */
export function LocationPicker({
  value, onChange, center, height = 240,
}: {
  value: { lat: number; lon: number } | null;
  onChange: (v: { lat: number; lon: number }) => void;
  center: [number, number];
  height?: number;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const { map } = useMapLibre(ref, { center: value ? [value.lon, value.lat] : center, zoom: value ? 15 : 12 });
  const marker = React.useRef<maplibregl.Marker | null>(null);
  const cb = React.useRef(onChange);
  React.useEffect(() => { cb.current = onChange; }, [onChange]);

  React.useEffect(() => {
    if (!map) return;
    const click = (e: maplibregl.MapMouseEvent) => cb.current({ lat: +e.lngLat.lat.toFixed(6), lon: +e.lngLat.lng.toFixed(6) });
    map.on("click", click);
    map.getCanvas().style.cursor = "crosshair";
    return () => { map.off("click", click); };
  }, [map]);

  React.useEffect(() => {
    if (!map) return;
    if (!value) {
      marker.current?.remove();
      marker.current = null;
      return;
    }
    if (!marker.current) {
      const el = document.createElement("div");
      el.className = "size-4 rounded-full border-2 border-white bg-[var(--primary)] shadow-md";
      marker.current = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([value.lon, value.lat]).addTo(map);
      marker.current.on("dragend", () => {
        const p = marker.current!.getLngLat();
        cb.current({ lat: +p.lat.toFixed(6), lon: +p.lng.toFixed(6) });
      });
    } else {
      marker.current.setLngLat([value.lon, value.lat]);
    }
  }, [map, value]);

  return <div ref={ref} style={{ height }} className="overflow-hidden rounded-[12px] border border-line" role="application" aria-label="Map: click to set the location" />;
}
