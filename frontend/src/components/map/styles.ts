/**
 * Free vector basemaps from OpenFreeMap (https://openfreemap.org): no API key, no usage fees,
 * OpenStreetMap data (ODbL). Attribution is shown by the map's attribution control.
 */
export const MAP_STYLES = {
  light: "https://tiles.openfreemap.org/styles/positron",
  dark: "https://tiles.openfreemap.org/styles/dark",
  streets: "https://tiles.openfreemap.org/styles/liberty",
} as const;

/** One colour per industry, tuned to sit with the teal/navy/sage/ochre palette in both themes. */
export const INDUSTRY_COLOURS: Record<string, [number, number, number]> = {
  Healthcare: [46, 130, 120],
  Retail: [203, 156, 64],
  "Food & Hospitality": [190, 110, 98],
  Education: [102, 128, 186],
  "Financial Services": [60, 82, 128],
  Community: [141, 166, 140],
  "Public Services": [150, 160, 178],
  Automotive: [132, 108, 170],
  Transport: [72, 165, 170],
  "Professional Services": [96, 112, 140],
  "Personal Services": [196, 124, 156],
  Other: [128, 134, 144],
};

export function industryColour(industry: string): [number, number, number] {
  return INDUSTRY_COLOURS[industry] ?? [120, 128, 140];
}

export const rgb = (c: [number, number, number]) => `rgb(${c[0]} ${c[1]} ${c[2]})`;
