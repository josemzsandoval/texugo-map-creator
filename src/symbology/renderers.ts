/**
 * Renderers (stored in `metadata.texugo_map_creator.renderer`) → MapLibre paint expressions.
 * Pure functions; both engines draw from the resulting paint (styleToDeck
 * evaluates the same expressions with the style-spec engine).
 */
import type { VectorStyleLayer as DataStyleLayer } from '@/map/types';

export type LayerKind = DataStyleLayer['type'];
export type ClassMethod = 'quantile' | 'equal' | 'jenks' | 'manual';
export type CategoryValue = string | number | boolean;

export interface SimpleRenderer {
  type: 'simple';
  /** Constant colour (older maps keep it only in paint). */
  color?: string;
}

export interface GraduatedRenderer {
  type: 'graduated';
  field: string;
  method: ClassMethod;
  /** Number of classes (2–9). */
  classes: number;
  /** Inner class boundaries, ascending (classes − 1 values). */
  breaks: number[];
  min: number;
  max: number;
  ramp: string;
  /** One colour per class, low → high. */
  colors: string[];
  mode: 'classed' | 'continuous';
  /** Points only: radius grows with the class, from → to (pixels). */
  size?: { from: number; to: number } | null;
  /** Colour for features where the field is null. */
  null_color?: string;
}

export interface Category {
  value: CategoryValue;
  color: string;
  label?: string | null;
  /** Image points (metadata.texugo_map_creator.marker): this category's own image URL. */
  image?: string | null;
}

export interface CategorizedRenderer {
  type: 'categorized';
  field: string;
  ramp: string;
  categories: Category[];
  other_color: string;
}

export type Renderer = SimpleRenderer | GraduatedRenderer | CategorizedRenderer;

export const NULL_COLOR = '#bdbdbd';
export const OTHER_COLOR = '#cccccc';
export const MIN_CLASSES = 2;
export const MAX_CLASSES = 9;

export function colorProp(kind: LayerKind): 'circle-color' | 'line-color' | 'fill-color' {
  return `${kind}-color`;
}

/** Breaks sorted, de-duplicated and strictly inside (min, max). */
export function cleanBreaks(breaks: number[], min?: number, max?: number): number[] {
  const out: number[] = [];
  for (const b of [...breaks].filter(Number.isFinite).sort((a, b) => a - b)) {
    if (min !== undefined && b <= min) continue;
    if (max !== undefined && b >= max) continue;
    if (out.length && b <= (out[out.length - 1] as number)) continue;
    out.push(b);
  }
  return out;
}

/**
 * `/stats` returns classes + 1 boundaries (min … max); renderers keep the
 * inner ones.
 */
export function innerBreaks(boundaries: number[]): { min: number; max: number; breaks: number[] } {
  const min = boundaries[0] ?? 0;
  const max = boundaries[boundaries.length - 1] ?? min;
  return { min, max, breaks: cleanBreaks(boundaries.slice(1, -1), min, max) };
}

const get = (field: string) => ['get', field];
const num = (field: string) => ['to-number', get(field)];
const isNull = (field: string) => ['==', get(field), null];

/** `["step", …]` (classed) or `["interpolate", …]` (continuous), null-safe. */
export function graduatedColor(r: GraduatedRenderer): unknown {
  const nullColor = r.null_color ?? NULL_COLOR;
  const colors = r.colors.length ? r.colors : [NULL_COLOR];
  let expr: unknown;
  if (r.mode === 'continuous') {
    if (colors.length === 1 || !(r.max > r.min)) {
      expr = colors[0];
    } else {
      const stops: unknown[] = [];
      colors.forEach((c, i) => stops.push(r.min + ((r.max - r.min) * i) / (colors.length - 1), c));
      expr = ['interpolate', ['linear'], num(r.field), ...stops];
    }
  } else {
    const breaks = cleanBreaks(r.breaks).slice(0, colors.length - 1);
    if (!breaks.length) {
      expr = colors[0];
    } else {
      const parts: unknown[] = ['step', num(r.field), colors[0]];
      breaks.forEach((b, i) => parts.push(b, colors[i + 1] ?? colors[colors.length - 1]));
      expr = parts;
    }
  }
  return ['case', isNull(r.field), nullColor, expr];
}

/** Points: radius by class (same breaks as the colour). */
export function graduatedSize(r: GraduatedRenderer, fallback: number): unknown {
  if (!r.size) return fallback;
  const breaks = cleanBreaks(r.breaks);
  const n = breaks.length + 1;
  const { from, to } = r.size;
  const size = (i: number) =>
    Math.round((n === 1 ? from : from + ((to - from) * i) / (n - 1)) * 10) / 10;
  if (!breaks.length) return size(0);
  const parts: unknown[] = ['step', num(r.field), size(0)];
  breaks.forEach((b, i) => parts.push(b, size(i + 1)));
  return ['case', isNull(r.field), from, parts];
}

/** `["match", ["to-string", ["get", f]], "v1", c1, …, other]`. */
export function categorizedColor(r: CategorizedRenderer): unknown {
  const seen = new Set<string>();
  const pairs: unknown[] = [];
  for (const c of r.categories) {
    const key = String(c.value);
    if (seen.has(key)) continue;
    seen.add(key);
    pairs.push(key, c.color);
  }
  if (!pairs.length) return r.other_color;
  return ['match', ['to-string', get(r.field)], ...pairs, r.other_color];
}

/** The renderer's colour expression (simple → its constant colour). */
export function rendererColor(r: Renderer, fallback: string): unknown {
  if (r.type === 'graduated') return graduatedColor(r);
  if (r.type === 'categorized') return categorizedColor(r);
  return r.color ?? fallback;
}

export function rendererOf(sl: DataStyleLayer): Renderer {
  const r = sl.metadata.texugo_map_creator.renderer as Renderer | null | undefined;
  return r && (r.type === 'graduated' || r.type === 'categorized' || r.type === 'simple')
    ? r
    : { type: 'simple' };
}

/** The constant colour currently painted (simple), or null. */
export function constantColor(sl: DataStyleLayer): string | null {
  const v = (sl.paint as Record<string, unknown> | undefined)?.[colorProp(sl.type)];
  return typeof v === 'string' ? v : null;
}

/** Fields a renderer reads. */
export function rendererFields(r: Renderer): string[] {
  return r.type === 'simple' ? [] : [r.field];
}

/**
 * Apply a renderer: writes the colour (and graduated size) paint, stores the
 * renderer in metadata and clears `needs_review`.
 */
export function applyRenderer(
  sl: DataStyleLayer,
  renderer: Renderer,
  opts: { baseSize?: number } = {},
): DataStyleLayer {
  const paint = { ...(sl.paint ?? {}) } as Record<string, unknown>;
  const fallback = constantColor(sl) ?? '#3388ff';
  const r: Renderer =
    renderer.type === 'simple' ? { type: 'simple', color: renderer.color ?? fallback } : renderer;
  paint[colorProp(sl.type)] = rendererColor(r, fallback);
  if (sl.type === 'circle') {
    const current = paint['circle-radius'];
    const base = opts.baseSize ?? (typeof current === 'number' ? current : 4);
    paint['circle-radius'] = r.type === 'graduated' && r.size ? graduatedSize(r, base) : base;
  }
  const texugo_map_creator = {
    ...sl.metadata.texugo_map_creator,
    renderer: r as unknown as Record<string, unknown>,
  };
  delete (texugo_map_creator as { needs_review?: boolean }).needs_review;
  return { ...sl, paint, metadata: { ...sl.metadata, texugo_map_creator } } as DataStyleLayer;
}

/** Merge constant paint values (size, stroke, opacity…). */
export function withPaint(sl: DataStyleLayer, patch: Record<string, unknown>): DataStyleLayer {
  return { ...sl, paint: { ...(sl.paint ?? {}), ...patch } } as DataStyleLayer;
}
