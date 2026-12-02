/**
 * Where a TextLayer puts a polygon's label (QGIS-like "placement" for polygons):
 *
 *   inside    the polygon's visual centre (pole of inaccessibility, "polylabel"):
 *             the point farthest from the edges, always inside the polygon
 *   centroid  the area centroid (can fall outside a concave polygon)
 *   bbox      the centre of the bounding box (can fall outside too)
 *
 * A multipolygon is labelled on its largest part. Results are cached per geometry.
 */
import type { Geometry, Position } from 'geojson';

import { anchorOf } from './accessors';

export const POLYGON_PLACEMENTS = ['inside', 'centroid', 'bbox'] as const;
export type PolygonPlacement = (typeof POLYGON_PLACEMENTS)[number];

type Ring = Position[];
type Poly = Ring[];

/** Signed area of a ring (shoelace; lon/lat treated as planar). */
function ringArea(ring: Ring): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i] as [number, number];
    const [xj, yj] = ring[j] as [number, number];
    a += (xj - xi) * (yj + yi);
  }
  return a / 2;
}

const polyArea = (p: Poly) =>
  Math.abs(ringArea(p[0] ?? [])) - p.slice(1).reduce((s, r) => s + Math.abs(ringArea(r)), 0);

/** The polygon of a (multi)polygon to label: the largest part. */
function mainPolygon(g: Geometry): Poly | null {
  if (g.type === 'Polygon') return g.coordinates.length ? g.coordinates : null;
  if (g.type !== 'MultiPolygon' || !g.coordinates.length) return null;
  let best: Poly | null = null;
  let bestArea = -Infinity;
  for (const p of g.coordinates) {
    const a = polyArea(p);
    if (a > bestArea) [best, bestArea] = [p, a];
  }
  return best;
}

function bboxOf(ring: Ring): [number, number, number, number] {
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of ring as [number, number][]) {
    if (x < w) w = x;
    if (x > e) e = x;
    if (y < s) s = y;
    if (y > n) n = y;
  }
  return [w, s, e, n];
}

/** Area centroid of a polygon (holes subtracted); the box centre if degenerate. */
export function centroidOf(poly: Poly): Position {
  let cx = 0;
  let cy = 0;
  let area = 0;
  for (const [k, ring] of poly.entries()) {
    const a = ringArea(ring); // signed, so the ring's orientation cancels below
    if (!a) continue;
    let x = 0;
    let y = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i] as [number, number];
      const [xj, yj] = ring[j] as [number, number];
      const f = xj * yi - xi * yj;
      x += (xi + xj) * f;
      y += (yi + yj) * f;
    }
    // Ring centroid = (x, y) / 6a; weight it by its area (holes count negative).
    const w = (k === 0 ? 1 : -1) * Math.abs(a);
    cx += (w * x) / (6 * a);
    cy += (w * y) / (6 * a);
    area += w;
  }
  if (!area) {
    const [w, s, e, n] = bboxOf(poly[0] ?? []);
    return [(w + e) / 2, (s + n) / 2];
  }
  return [cx / area, cy / area];
}

/** Signed distance from a point to the polygon outline (> 0 inside). */
function signedDistance(x: number, y: number, poly: Poly): number {
  let inside = false;
  let min = Infinity;
  for (const ring of poly) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i] as [number, number];
      const [bx, by] = ring[j] as [number, number];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
      min = Math.min(min, segmentDistanceSq(x, y, ax, ay, bx, by));
    }
  }
  return (inside ? 1 : -1) * Math.sqrt(min);
}

function segmentDistanceSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  let x = ax;
  let y = ay;
  let dx = bx - x;
  let dy = by - y;
  if (dx !== 0 || dy !== 0) {
    const t = ((px - x) * dx + (py - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) {
      x = bx;
      y = by;
    } else if (t > 0) {
      x += dx * t;
      y += dy * t;
    }
  }
  dx = px - x;
  dy = py - y;
  return dx * dx + dy * dy;
}

interface Cell {
  x: number;
  y: number;
  h: number;
  d: number;
  /** Best distance a point in this cell could reach. */
  max: number;
}

function cell(x: number, y: number, h: number, poly: Poly): Cell {
  const d = signedDistance(x, y, poly);
  return { x, y, h, d, max: d + h * Math.SQRT2 };
}

/**
 * The pole of inaccessibility (Mapbox's polylabel): grid cells refined best-first
 * until no cell can beat the best point by more than `precision`.
 */
export function polylabel(poly: Poly, precisionRatio = 0.001): Position {
  const [w, s, e, n] = bboxOf(poly[0] ?? []);
  const size = Math.min(e - w, n - s);
  if (!Number.isFinite(size) || size === 0) return [(w + e) / 2, (s + n) / 2];
  const precision = Math.max(e - w, n - s) * precisionRatio;
  const h0 = size / 2;
  const queue: Cell[] = [];
  for (let x = w; x < e; x += size) {
    for (let y = s; y < n; y += size) queue.push(cell(x + h0, y + h0, h0, poly));
  }
  const c = centroidOf(poly) as [number, number];
  let best = cell(c[0], c[1], 0, poly);
  const box = cell(w + (e - w) / 2, s + (n - s) / 2, 0, poly);
  if (box.d > best.d) best = box;
  // A plain array kept sorted by `max` (descending pops from the end): cells are few.
  queue.sort((a, b) => a.max - b.max);
  let guard = 0;
  while (queue.length && guard++ < 10_000) {
    const c0 = queue.pop() as Cell;
    if (c0.d > best.d) best = c0;
    if (c0.max - best.d <= precision) continue;
    const h = c0.h / 2;
    for (const [dx, dy] of [
      [-h, -h],
      [h, -h],
      [-h, h],
      [h, h],
    ] as const) {
      const child = cell(c0.x + dx, c0.y + dy, h, poly);
      // Insert keeping the order (binary search).
      let lo = 0;
      let hi = queue.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if ((queue[mid] as Cell).max < child.max) lo = mid + 1;
        else hi = mid;
      }
      queue.splice(lo, 0, child);
    }
  }
  return [best.x, best.y];
}

const cache = new WeakMap<object, Map<PolygonPlacement, Position | null>>();

/** The label point of a geometry; non-polygons use their usual anchor. */
export function labelPoint(
  g: Geometry | null | undefined,
  placement: PolygonPlacement = 'inside',
): Position | null {
  if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) return anchorOf(g);
  let byMode = cache.get(g);
  if (!byMode) cache.set(g, (byMode = new Map()));
  if (byMode.has(placement)) return byMode.get(placement) ?? null;
  const poly = mainPolygon(g);
  let out: Position | null = null;
  if (poly?.[0]?.length) {
    if (placement === 'centroid') out = centroidOf(poly);
    else if (placement === 'bbox') {
      const [w, s, e, n] = bboxOf(poly[0]);
      out = [(w + e) / 2, (s + n) / 2];
    } else out = polylabel(poly);
  }
  byMode.set(placement, out);
  return out;
}

/** Map pixels per degree of longitude at `zoom` (512-px tiles, as MapLibre draws). */
const pxPerDegree = (zoom: number) => (512 * 2 ** zoom) / 360;

/** Whether two segments cross or touch. */
function segmentsCross(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const o = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
    Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  const o1 = o(ax, ay, bx, by, cx, cy);
  const o2 = o(ax, ay, bx, by, dx, dy);
  const o3 = o(cx, cy, dx, dy, ax, ay);
  const o4 = o(cx, cy, dx, dy, bx, by);
  if (o1 !== o2 && o3 !== o4) return true;
  const on = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
    Math.min(px, qx) <= rx &&
    rx <= Math.max(px, qx) &&
    Math.min(py, qy) <= ry &&
    ry <= Math.max(py, qy);
  return (
    (o1 === 0 && on(ax, ay, bx, by, cx, cy)) ||
    (o2 === 0 && on(ax, ay, bx, by, dx, dy)) ||
    (o3 === 0 && on(cx, cy, dx, dy, ax, ay)) ||
    (o4 === 0 && on(cx, cy, dx, dy, bx, by))
  );
}

/** Whether the box [w, s, e, n] lies wholly inside the polygon (holes included). */
export function boxInPolygon(box: [number, number, number, number], poly: Poly): boolean {
  const [w, s, e, n] = box;
  // Inside means: the corners are inside (off any hole) and no ring edge enters the box.
  const corners: [number, number][] = [
    [w, s],
    [e, s],
    [e, n],
    [w, n],
  ];
  if (!corners.every(([x, y]) => signedDistance(x, y, poly) > 0)) return false;
  for (const ring of poly) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[j] as [number, number];
      const [bx, by] = ring[i] as [number, number];
      if (ax > w && ax < e && ay > s && ay < n) return false;
      for (let k = 0; k < 4; k++) {
        const [cx, cy] = corners[k] as [number, number];
        const [dx, dy] = corners[(k + 1) % 4] as [number, number];
        if (segmentsCross(ax, ay, bx, by, cx, cy, dx, dy)) return false;
      }
    }
  }
  return true;
}

/** How the text box sits on its point (deck.gl TextLayer anchors). */
export interface LabelBox {
  /** Text box size in screen pixels. */
  width: number;
  height: number;
  anchor?: 'start' | 'middle' | 'end';
  baseline?: 'top' | 'center' | 'bottom';
}

/**
 * Whether a polygon's label, `box` pixels big at `zoom`, fits wholly inside the
 * polygon (QGIS "only draw labels which fit completely within feature"). Points and
 * lines always fit.
 */
export function labelFits(
  g: Geometry | null | undefined,
  placement: PolygonPlacement,
  box: LabelBox,
  zoom: number,
): boolean {
  if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) return true;
  const p = labelPoint(g, placement);
  const poly = mainPolygon(g);
  if (!p || !poly) return false;
  const [x, y] = p as [number, number];
  const lon = 1 / pxPerDegree(zoom);
  // A degree of latitude spans 1/cos(lat) times more pixels than one of longitude.
  const lat = lon * Math.cos((y * Math.PI) / 180);
  const w = box.width * lon;
  const h = box.height * lat;
  const left = box.anchor === 'start' ? x : box.anchor === 'end' ? x - w : x - w / 2;
  // "top": the text hangs below the point; "bottom": it sits above it.
  const bottom = box.baseline === 'top' ? y - h : box.baseline === 'bottom' ? y : y - h / 2;
  return boxInPolygon([left, bottom, left + w, bottom + h], poly);
}
