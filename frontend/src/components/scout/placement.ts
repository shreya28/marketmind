/**
 * Where Scout and his speech bubble may sit. Pure geometry, no DOM, so it is unit-tested.
 *
 * Rules: Scout never overlaps anything on the "avoid" list (maps, tables, dialogs, the panel being discussed);
 * the bubble never overlaps the avoid list or the panel being discussed. When nothing fits, Scout docks as a small
 * tab in the page gutter and the bubble becomes a "tap me" dot.
 */

export interface Rect { x: number; y: number; w: number; h: number }
export interface Viewport { w: number; h: number }

export const intersects = (a: Rect, b: Rect, pad = 0) =>
  a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;

const inside = (r: Rect, v: Viewport, top: number) => r.x >= 0 && r.y >= top && r.x + r.w <= v.w && r.y + r.h <= v.h;
const clear = (r: Rect, blockers: Rect[], pad: number) => blockers.every((b) => !intersects(r, b, pad));

/** Corner spots for Scout at rest, in order of preference: bottom-right first, then up the right side, then left. */
export function homeSpots(v: Viewport, size: number, margin: number, top: number, leftEdge: number): Rect[] {
  const s = { w: size, h: size * 1.1 };
  const right = v.w - s.w - margin;
  const bottom = v.h - s.h - margin;
  const mid = Math.max(top + margin, Math.round((v.h - s.h) / 2));
  return [
    { x: right, y: bottom, ...s },
    { x: right, y: mid, ...s },
    { x: right, y: top + margin, ...s },
    { x: leftEdge + margin, y: bottom, ...s },
  ];
}

/** Spots beside a target panel: right of it, left of it, below, above (each vertically/horizontally centred). */
export function besideSpots(t: Rect, size: number, gap: number): Rect[] {
  const s = { w: size, h: size * 1.1 };
  const cy = t.y + Math.min(t.h, 240) / 2 - s.h / 2;
  const cx = t.x + t.w / 2 - s.w / 2;
  return [
    { x: t.x + t.w + gap, y: cy, ...s },
    { x: t.x - s.w - gap, y: cy, ...s },
    { x: cx, y: t.y + t.h + gap, ...s },
    { x: cx, y: t.y - s.h - gap, ...s },
  ];
}

export function placeScout(opts: {
  viewport: Viewport; size: number; blockers: Rect[]; target?: Rect | null;
  top?: number; leftEdge?: number; margin?: number; lift?: number;
}): { rect: Rect; docked: boolean } {
  const { viewport: v, size, blockers, target, top = 64, leftEdge = 0, margin = 20, lift = 0 } = opts;
  const all = target ? [...blockers, target] : blockers;
  const lifted = (r: Rect) => ({ ...r, y: r.y - lift });
  const candidates = [...(target ? besideSpots(target, size, 14) : []), ...homeSpots(v, size, margin, top, leftEdge).map(lifted)];
  for (const c of candidates) if (inside(c, v, top) && clear(c, all, 6)) return { rect: c, docked: false };
  // Nothing free: a slim tab in the right-hand gutter, vertically where the home spot would be.
  return { rect: { x: v.w - 16, y: Math.max(top + 8, v.h - 120 - lift), w: 16, h: 44 }, docked: true };
}

export type Side = "left" | "right" | "top" | "bottom";

export function placeBubble(opts: {
  scout: Rect; bubble: { w: number; h: number }; viewport: Viewport; blockers: Rect[]; target?: Rect | null; top?: number;
}): { rect: Rect; side: Side } | null {
  const { scout: s, bubble: b, viewport: v, blockers, target, top = 64 } = opts;
  const all = target ? [...blockers, target] : blockers;
  const gap = 10;
  const clampX = (x: number) => Math.min(Math.max(8, x), v.w - b.w - 8);
  const tries: { rect: Rect; side: Side }[] = [
    { side: "left", rect: { x: s.x - b.w - gap, y: s.y + s.h - b.h, ...b } },
    { side: "top", rect: { x: clampX(s.x + s.w - b.w), y: s.y - b.h - gap, ...b } },
    { side: "right", rect: { x: s.x + s.w + gap, y: s.y + s.h - b.h, ...b } },
    { side: "bottom", rect: { x: clampX(s.x + s.w - b.w), y: s.y + s.h + gap, ...b } },
  ];
  for (const t of tries) if (inside(t.rect, v, top) && clear(t.rect, all, 4)) return t;
  return null;
}

/** The part of a rect that is inside the viewport (null when fully off-screen). Used to ignore hidden blockers. */
export function visiblePart(r: Rect, v: Viewport): Rect | null {
  const x = Math.max(0, r.x);
  const y = Math.max(0, r.y);
  const w = Math.min(v.w, r.x + r.w) - x;
  const h = Math.min(v.h, r.y + r.h) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}
