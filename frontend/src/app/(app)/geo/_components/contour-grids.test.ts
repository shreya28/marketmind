import { describe, expect, it } from "vitest";
import { CONTOUR_GRIDS, DISTRICT_FROM_ZOOM, LOCAL_FROM_ZOOM, contourHint, gridForZoom } from "./contour-grids";

describe("contour grids", () => {
  it("uses the 8 km grid when the whole state is in view", () => {
    expect(gridForZoom(6.5, "state")).toBe(CONTOUR_GRIDS.state);
    expect(gridForZoom(DISTRICT_FROM_ZOOM, "state")).toBe(CONTOUR_GRIDS.district);
    expect(contourHint(CONTOUR_GRIDS.state)).toContain("8 km grid");
    expect(contourHint(CONTOUR_GRIDS.state)).toContain("Zoom in for a 2 km grid.");
  });

  it("uses the 2 km grid at district zoom and 700 m when zoomed in", () => {
    expect(gridForZoom(10.6, "district")).toBe(CONTOUR_GRIDS.district);
    expect(gridForZoom(LOCAL_FROM_ZOOM - 0.01, "district")).toBe(CONTOUR_GRIDS.district);
    expect(gridForZoom(LOCAL_FROM_ZOOM, "district")).toBe(CONTOUR_GRIDS.local);
    expect(gridForZoom(15, "state")).toBe(CONTOUR_GRIDS.local);
  });

  it("never uses the state grid for one district, however far out it opens", () => {
    expect(gridForZoom(7, "district")).toBe(CONTOUR_GRIDS.district);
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
