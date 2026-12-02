/**
 * Fill/stroke helpers shared by the composer, both map engines and the legend.
 *
 * Polygons: MapLibre's `fill-outline-color` is always 1 px wide and has no opacity
 * of its own, so a polygon's stroke lives in `metadata.texugo_map_creator.stroke` and both
 * engines draw it as a separate line (MapLibreAdapter's `__outline` layer, deck's
 * stroke). Older maps without it keep their `fill-outline-color`, 1 px, at the fill's opacity.
 */
import type { VectorStyleLayer as DataStyleLayer, PolygonStroke } from '@/map/types';

export const DEFAULT_STROKE_WIDTH = 1;

const num = (v: unknown, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;

/** The polygon outline of a fill layer. */
export function polygonStroke(sl: DataStyleLayer): PolygonStroke {
  const paint = (sl.paint ?? {}) as Record<string, unknown>;
  const s = sl.metadata.texugo_map_creator.stroke;
  const legacy = paint['fill-outline-color'] ?? paint['fill-color'] ?? '#000000';
  // Older maps: MapLibre drew the outline at the fill's opacity, 1 px wide.
  const legacyOpacity = num(paint['fill-opacity'], 1);
  return {
    color: s?.color ?? legacy,
    opacity: Math.min(1, Math.max(0, num(s?.opacity, legacyOpacity))),
    width: Math.max(0, num(s?.width, DEFAULT_STROKE_WIDTH)),
  };
}

/**
 * Change the polygon outline. `fill-outline-color` is dropped from the paint: the
 * fill's own 1 px outline then uses the fill colour, so only the stroke shows.
 */
export function withPolygonStroke(
  sl: DataStyleLayer,
  patch: Partial<PolygonStroke>,
): DataStyleLayer {
  const stroke = { ...polygonStroke(sl), ...patch };
  const paint = { ...(sl.paint ?? {}) } as Record<string, unknown>;
  delete paint['fill-outline-color'];
  return {
    ...sl,
    paint,
    metadata: { ...sl.metadata, texugo_map_creator: { ...sl.metadata.texugo_map_creator, stroke } },
  } as DataStyleLayer;
}

/** `#rrggbb` + opacity → `rgba(...)` (other colour strings pass through unchanged). */
export function withAlpha(color: string, opacity: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (!m || opacity >= 1) return color;
  const [r, g, b] = m.slice(1).map((h) => parseInt(h, 16));
  const a = Math.round(Math.min(1, Math.max(0, opacity)) * 100) / 100;
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}
