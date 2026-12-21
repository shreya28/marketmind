"use client";

import * as maplibregl from "maplibre-gl";
import { useTheme } from "next-themes";
import * as React from "react";

import { MAP_STYLES } from "./styles";

// See scripts/copy-maplibre-worker.mjs: the worker is served from /public.
if (typeof window !== "undefined") maplibregl.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");

/** Creates a MapLibre map in `container`, swapping the basemap with the colour theme. */
export function useMapLibre(
  container: React.RefObject<HTMLDivElement | null>,
  opts: { center: [number, number]; zoom: number; pitch?: number; bearing?: number; interactive?: boolean },
) {
  const [map, setMap] = React.useState<maplibregl.Map | null>(null);
  const [ready, setReady] = React.useState(false);
  const { resolvedTheme } = useTheme();
  const initial = React.useRef(opts);

  React.useEffect(() => {
    if (!container.current) return;
    const m = new maplibregl.Map({
      container: container.current,
      style: resolvedTheme === "dark" ? MAP_STYLES.dark : MAP_STYLES.light,
      center: initial.current.center,
      zoom: initial.current.zoom,
      pitch: initial.current.pitch ?? 0,
      bearing: initial.current.bearing ?? 0,
      maxPitch: 75,
      interactive: initial.current.interactive ?? true,
      attributionControl: { compact: true },
    });
    m.on("load", () => setReady(true));
    setMap(m);
    return () => {
      m.remove();
      setMap(null);
      setReady(false);
    };
    // The theme is handled by the effect below; recreating the map on theme change would lose the view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [container]);

  React.useEffect(() => {
    if (!map) return;
    const url = resolvedTheme === "dark" ? MAP_STYLES.dark : MAP_STYLES.light;
    // setStyle drops custom layers; consumers re-add theirs on "style.load".
    map.setStyle(url);
  }, [map, resolvedTheme]);

  return { map, ready };
}
