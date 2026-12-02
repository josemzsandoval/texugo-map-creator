/**
 * Working document ⇄ exported style.
 *
 * The composer edits a style whose managed layers keep some settings only in
 * `metadata.texugo_map_creator` (labels, polygon stroke, image markers, layer opacity).
 * `compileStyle` turns that into a plain MapLibre style any viewer can draw:
 *
 *   <id>            the data layer; layer opacity folded into its opacity paint
 *                   as ["*", base, opacity] (an image-marker circle as ["*", base, 0])
 *   <id>__icon      image markers (symbol layer)
 *   <id>__outline   polygon stroke (line layer)
 *   <id>__label     labels (symbol layer), plus `glyphs`
 *
 * Derived layers are tagged `metadata.texugo_map_creator.derived`. `decompileStyle` removes
 * them and unwraps the opacity products, so import(export(doc)) gives the document back.
 * The live map draws the compiled style too, so what you see is what you export.
 */
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';

import { isDataLayer, isVectorLayer } from '@/map/styleDoc';
import type { DataStyleLayer, VectorStyleLayer } from '@/map/types';
import { GLYPHS_URL, labelLayerFor } from '@/symbology/labels';
import { iconLayerFor, markerOf } from '@/symbology/markers';
import { polygonStroke } from '@/symbology/stroke';

import { META_KEY } from './meta';

export const ICON_SUFFIX = '__icon';
export const OUTLINE_SUFFIX = '__outline';
export const LABEL_SUFFIX = '__label';
const DERIVED = { [META_KEY]: { derived: true } };

/** The opacity paint properties of each managed layer type. */
const OPACITY_PROPS: Record<string, string[]> = {
  circle: ['circle-opacity', 'circle-stroke-opacity'],
  line: ['line-opacity'],
  fill: ['fill-opacity'],
  raster: ['raster-opacity'],
};

function getOpacity(sl: DataStyleLayer): number {
  const v = sl.metadata.texugo_map_creator.opacity;
  return typeof v === 'number' ? v : 1;
}

/** Zoom expressions must stay at the top level: they can't be multiplied. */
function usesZoom(v: unknown): boolean {
  if (!Array.isArray(v)) return false;
  if (v[0] === 'zoom' && v.length === 1) return true;
  return v.some(usesZoom);
}

/** How much a layer's opacity paint is scaled by in the compiled style. */
export function opacityFactor(sl: DataStyleLayer): number {
  if (sl.type === 'circle' && markerOf(sl as VectorStyleLayer)) return 0;
  return getOpacity(sl);
}

function scaledPaint(sl: DataStyleLayer): Record<string, unknown> | undefined {
  const factor = opacityFactor(sl);
  const paint = { ...((sl.paint ?? {}) as Record<string, unknown>) };
  if (factor === 1) return sl.paint as Record<string, unknown> | undefined;
  for (const prop of OPACITY_PROPS[sl.type] ?? []) {
    const base = paint[prop] ?? 1;
    if (usesZoom(base)) continue;
    paint[prop] = ['*', base, factor];
  }
  return paint;
}

function unscaledPaint(sl: DataStyleLayer): Record<string, unknown> | undefined {
  const factor = opacityFactor(sl);
  if (factor === 1 || !sl.paint) return sl.paint as Record<string, unknown> | undefined;
  const paint = { ...(sl.paint as Record<string, unknown>) };
  for (const prop of OPACITY_PROPS[sl.type] ?? []) {
    const v = paint[prop];
    if (Array.isArray(v) && v.length === 3 && v[0] === '*' && v[2] === factor) paint[prop] = v[1];
  }
  return paint;
}

/** What the derived layers share with their data layer. */
function shared(sl: DataStyleLayer): Record<string, unknown> {
  const hidden = (sl.layout as { visibility?: string } | undefined)?.visibility === 'none';
  const z = sl as { minzoom?: number; maxzoom?: number };
  return {
    source: sl.source,
    ...(sl['source-layer'] ? { 'source-layer': sl['source-layer'] } : {}),
    ...(z.minzoom !== undefined ? { minzoom: z.minzoom } : {}),
    ...(z.maxzoom !== undefined ? { maxzoom: z.maxzoom } : {}),
    ...(sl.filter ? { filter: sl.filter } : {}),
    ...(hidden ? { layout: { visibility: 'none' } } : {}),
  };
}

function withLayout(
  base: Record<string, unknown>,
  layout: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const merged = { ...((base.layout as object) ?? {}), ...(layout ?? {}) };
  return Object.keys(merged).length ? { ...base, layout: merged } : base;
}

function iconFor(sl: VectorStyleLayer, opacity: number): LayerSpecification | null {
  const icon = iconLayerFor(sl, null, opacity);
  if (!icon) return null;
  const common = shared(sl);
  return {
    ...withLayout(common, (icon as { layout?: Record<string, unknown> }).layout),
    id: sl.id + ICON_SUFFIX,
    type: 'symbol',
    paint: (icon as { paint?: object }).paint,
    metadata: DERIVED,
  } as LayerSpecification;
}

function outlineFor(sl: VectorStyleLayer, opacity: number): LayerSpecification | null {
  if (sl.type !== 'fill') return null;
  const s = polygonStroke(sl);
  if (!(s.width > 0)) return null;
  return {
    ...withLayout(shared(sl), { 'line-join': 'round' }),
    id: sl.id + OUTLINE_SUFFIX,
    type: 'line',
    paint: { 'line-color': s.color, 'line-width': s.width, 'line-opacity': s.opacity * opacity },
    metadata: DERIVED,
  } as LayerSpecification;
}

function labelFor(sl: VectorStyleLayer, opacity: number): LayerSpecification | null {
  const label = labelLayerFor(sl) as
    (LayerSpecification & { minzoom?: number; maxzoom?: number; paint?: object }) | null;
  if (!label) return null;
  const common = shared(sl) as { minzoom?: number; maxzoom?: number };
  // The label's own range, inside the layer's range.
  const min = Math.max(common.minzoom ?? 0, label.minzoom ?? 0);
  const max = Math.min(common.maxzoom ?? 24, label.maxzoom ?? 24);
  const out = {
    ...withLayout(common, (label as { layout?: Record<string, unknown> }).layout),
    id: sl.id + LABEL_SUFFIX,
    type: 'symbol',
    paint: { ...label.paint, ...(opacity !== 1 ? { 'text-opacity': opacity } : {}) },
    metadata: DERIVED,
  } as Record<string, unknown>;
  delete out.minzoom;
  delete out.maxzoom;
  if (min > 0) out.minzoom = min;
  if (max < 24) out.maxzoom = max;
  return out as unknown as LayerSpecification;
}

export function isDerivedLayer(l: LayerSpecification): boolean {
  const m = (l as { metadata?: Record<string, { derived?: unknown } | undefined> }).metadata;
  return m?.[META_KEY]?.derived === true;
}

/** The plain MapLibre style for a working document (export, and the live map). */
export function compileStyle(doc: StyleSpecification): StyleSpecification {
  const layers: LayerSpecification[] = [];
  let anyLabel = false;
  for (const l of doc.layers) {
    if (isDerivedLayer(l)) continue; // stale copies from an imported file
    if (!isDataLayer(l)) {
      layers.push(l);
      continue;
    }
    const paint = scaledPaint(l);
    layers.push((paint ? { ...l, paint } : l) as LayerSpecification);
    if (!isVectorLayer(l)) continue;
    const opacity = getOpacity(l);
    const marker = l.type === 'circle' ? markerOf(l) : null;
    const helpers = [
      marker ? iconFor(l, opacity) : null,
      outlineFor(l, opacity),
      labelFor(l, opacity),
    ];
    if (helpers[2]) anyLabel = true;
    for (const h of helpers) if (h) layers.push(h);
  }
  const out: StyleSpecification = { ...doc, layers };
  if (anyLabel && !out.glyphs) out.glyphs = GLYPHS_URL;
  return out;
}

/** The working document for an exported (or hand-written) style. */
export function decompileStyle(style: StyleSpecification): StyleSpecification {
  const layers = style.layers
    .filter((l) => !isDerivedLayer(l))
    .map((l) => {
      if (!isDataLayer(l)) return l;
      const paint = unscaledPaint(l);
      return (paint ? { ...l, paint } : l) as LayerSpecification;
    });
  return { ...style, layers };
}
