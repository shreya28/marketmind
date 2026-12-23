/**
 * Contour grids. A 700 m cell is only ~7 px wide at district zoom, so contours there use a 2 km grid and switch to
 * 700 m once the view is close enough for town-scale detail. Levels are businesses per cell, chosen from the
 * Tenkasi data so each level nests visibly (2 km: 55, 23, 10 and 3 cells reach 2, 5, 15 and 30).
 * The whole state uses 8 km cells (590, 197, 50 and 12 cells reach 10, 40, 150 and 500 in the December 2026 data).
 */
export const CONTOUR_GRIDS = {
  state: { cellM: 8000, levels: [10, 40, 150, 500] },
  district: { cellM: 2000, levels: [2, 5, 15, 30] },
  local: { cellM: 700, levels: [2, 6, 15, 30] },
} as const;
export type ContourGrid = (typeof CONTOUR_GRIDS)[keyof typeof CONTOUR_GRIDS];
export const LOCAL_FROM_ZOOM = 11.5;
export const DISTRICT_FROM_ZOOM = 8.8;
/** The 8 km grid is for the whole state only: a large district opens zoomed out, but still needs its own detail. */
export const gridForZoom = (z: number, kind: "state" | "district"): ContourGrid =>
  kind === "state" && z < DISTRICT_FROM_ZOOM ? CONTOUR_GRIDS.state : z < LOCAL_FROM_ZOOM ? CONTOUR_GRIDS.district : CONTOUR_GRIDS.local;

/** Caption for the contours layer, naming the grid in use. */
export function contourHint(g: ContourGrid): string {
  const size = g.cellM >= 1000 ? `${g.cellM / 1000} km` : `${g.cellM} m`;
  return `Density contours on a ${size} grid: lines at ${g.levels.slice(0, -1).join(", ")} and ${g.levels.at(-1)} businesses per cell. Nested rings mark denser centres.${g === CONTOUR_GRIDS.local ? "" : ` Zoom in for a ${g === CONTOUR_GRIDS.state ? "2 km" : "700 m"} grid.`}`;
}
