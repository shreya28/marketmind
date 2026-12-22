import { describe, expect, it } from "vitest";
import { CONTOUR_GRIDS, LOCAL_FROM_ZOOM, contourHint, gridForZoom } from "./contour-grids";

describe("contour grids", () => {
  it("uses the 2 km grid at district zoom and 700 m when zoomed in", () => {
    expect(gridForZoom(10.6)).toBe(CONTOUR_GRIDS.district);
    expect(gridForZoom(LOCAL_FROM_ZOOM - 0.01)).toBe(CONTOUR_GRIDS.district);
    expect(gridForZoom(LOCAL_FROM_ZOOM)).toBe(CONTOUR_GRIDS.local);
    expect(gridForZoom(15)).toBe(CONTOUR_GRIDS.local);
  });

  it("names the grid and levels actually drawn", () => {
    expect(contourHint(CONTOUR_GRIDS.district)).toBe(
      "Density contours on a 2 km grid: lines at 2, 5, 15 and 30 businesses per cell. Nested rings mark denser centres. Zoom in for a 700 m grid.",
    );
    expect(contourHint(CONTOUR_GRIDS.local)).toBe(
      "Density contours on a 700 m grid: lines at 2, 6, 15 and 30 businesses per cell. Nested rings mark denser centres.",
    );
  });
});
