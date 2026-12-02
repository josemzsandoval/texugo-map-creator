/**
 * Optional labels. The source of truth is `metadata.texugo_map_creator.label` on the data
 * layer; the exported style also carries a derived `<id>__label` symbol layer (right
 * above the data layer) and `glyphs` (src/document/compile.ts).
 */
import type { LayerSpecification } from 'maplibre-gl';

import { zoomRangeOf, type ZoomRange } from '@/map/zoomRange';
import type { VectorStyleLayer as DataStyleLayer, LabelAnchor, LabelConfig } from '@/map/types';

import { withAlpha } from './stroke';

/** Glyphs for labels (MapLibre's demo font server; any `glyphs` URL in the style wins). */
export const GLYPHS_URL = 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf';
/**
 * One font only: MapLibre requests a font *stack* as one file
 * (`/font/Open Sans Semibold,Noto Sans Regular/…`), which the glyph server doesn't
 * have (404). A failed glyph request fails the whole source, so the layer's
 * features disappeared too as soon as labels were turned on.
 */
export const LABEL_FONT = ['Open Sans Semibold'];
export const LABEL_SUFFIX = '__label';

export const DEFAULT_LABEL: Omit<LabelConfig, 'field'> = {
  size: 12,
  color: '#1f2937',
  halo: '#ffffff',
  opacity: 1,
  halo_opacity: 1,
  halo_width: 1.2,
};
export const MAX_HALO_WIDTH = 4;

export function labelId(styleLayerId: string): string {
  return styleLayerId + LABEL_SUFFIX;
}

export function labelOf(sl: DataStyleLayer): LabelConfig | null {
  const l = sl.metadata.texugo_map_creator.label;
  return l && typeof l.field === 'string' && l.field ? l : null;
}

export function withLabel(sl: DataStyleLayer, label: LabelConfig | null): DataStyleLayer {
  const texugo_map_creator = { ...sl.metadata.texugo_map_creator, label };
  if (!label) delete (texugo_map_creator as { label?: unknown }).label;
  return { ...sl, metadata: { ...sl.metadata, texugo_map_creator } } as DataStyleLayer;
}

type Geometry = DataStyleLayer['type'];

/** Every placement field of a label, resolved. */
export type LabelPlacement = Required<
  Pick<
    LabelConfig,
    | 'placement'
    | 'anchor'
    | 'offset'
    | 'distance'
    | 'rotate'
    | 'rotation_alignment'
    | 'pitch_alignment'
    | 'keep_upright'
    | 'spacing'
    | 'max_angle'
    | 'justify'
    | 'max_width'
    | 'line_height'
    | 'letter_spacing'
    | 'transform'
    | 'overlap'
    | 'ignore_placement'
    | 'padding'
    | 'avoid_edges'
  >
>;

/**
 * Defaults per geometry; they reproduce how labels looked before placement was
 * configurable (lines follow the line, points sit below the point).
 */
export function defaultPlacement(type: Geometry): LabelPlacement {
  return {
    placement: type === 'line' ? 'line' : 'point',
    anchor: type === 'circle' ? 'top' : 'center',
    offset: type === 'circle' ? [0, 0.6] : [0, 0],
    distance: type === 'circle' ? 0.6 : 0,
    rotate: 0,
    rotation_alignment: 'auto',
    pitch_alignment: 'auto',
    keep_upright: true,
    spacing: 250,
    max_angle: 45,
    justify: 'center',
    max_width: 10,
    line_height: 1.2,
    letter_spacing: 0,
    transform: 'none',
    overlap: 'never',
    ignore_placement: false,
    padding: 2,
    avoid_edges: false,
  };
}

export function placementOf(type: Geometry, label: LabelConfig): LabelPlacement {
  const d = defaultPlacement(type);
  const out = { ...d };
  for (const k of Object.keys(d) as (keyof LabelPlacement)[]) {
    if (label[k] !== undefined && label[k] !== null) (out as Record<string, unknown>)[k] = label[k];
  }
  return out;
}

/** Positions tried, in order, when the anchor is 'auto'. */
export const AUTO_ANCHORS: Record<Geometry, LabelAnchor[]> = {
  circle: [
    'top',
    'bottom',
    'left',
    'right',
    'top-left',
    'top-right',
    'bottom-left',
    'bottom-right',
  ],
  fill: ['center', 'top', 'bottom', 'left', 'right'],
  line: ['center', 'top', 'bottom', 'left', 'right'],
};

/** MapLibre's own defaults: layout values equal to these are left out of the style. */
const SPEC_DEFAULTS: Record<string, unknown> = {
  'symbol-placement': 'point',
  'text-anchor': 'center',
  'text-offset': [0, 0],
  'text-radial-offset': 0,
  'text-rotate': 0,
  'text-rotation-alignment': 'auto',
  'text-pitch-alignment': 'auto',
  'text-keep-upright': true,
  'symbol-spacing': 250,
  'text-max-angle': 45,
  'text-justify': 'center',
  'text-line-height': 1.2,
  'text-letter-spacing': 0,
  'text-transform': 'none',
  'text-overlap': 'never',
  'text-ignore-placement': false,
  'text-padding': 2,
  'symbol-avoid-edges': false,
};

/** The MapLibre symbol layout properties for a label's placement. */
export function placementLayout(type: Geometry, label: LabelConfig): Record<string, unknown> {
  const p = placementOf(type, label);
  const onLine = p.placement !== 'point';
  const props: Record<string, unknown> = {
    'symbol-placement': p.placement,
    'text-rotate': p.rotate,
    'text-rotation-alignment': p.rotation_alignment,
    'text-pitch-alignment': p.pitch_alignment,
    'text-max-width': p.max_width,
    'text-line-height': p.line_height,
    'text-letter-spacing': p.letter_spacing,
    'text-transform': p.transform,
    'text-overlap': p.overlap,
    'text-ignore-placement': p.ignore_placement,
    'text-padding': p.padding,
    'symbol-avoid-edges': p.avoid_edges,
  };
  if (onLine) {
    // Along a line the text follows the line; only a perpendicular shift makes sense.
    props['text-offset'] = [0, p.offset[1]];
    props['text-keep-upright'] = p.keep_upright;
    props['text-max-angle'] = p.max_angle;
    if (p.placement === 'line') props['symbol-spacing'] = p.spacing;
    props['text-justify'] = p.justify;
  } else if (p.anchor === 'auto') {
    props['text-variable-anchor'] = AUTO_ANCHORS[type];
    props['text-radial-offset'] = p.distance;
    // 'auto' justifies the text towards the side the label was placed on.
    props['text-justify'] = label.justify ?? 'auto';
  } else {
    props['text-anchor'] = p.anchor;
    props['text-offset'] = p.offset;
    props['text-justify'] = p.justify;
  }
  return Object.fromEntries(
    Object.entries(props).filter(
      ([k, v]) => JSON.stringify(v) !== JSON.stringify(SPEC_DEFAULTS[k]),
    ),
  );
}

/** The labels' own zoom range (inside the layer's range). */
export function labelZoomRange(label: LabelConfig): ZoomRange {
  return zoomRangeOf({
    minzoom: label.min_zoom ?? undefined,
    maxzoom: label.max_zoom ?? undefined,
  });
}

/** The symbol layer for a data layer's label, or null. */
export function labelLayerFor(sl: DataStyleLayer): LayerSpecification | null {
  const label = labelOf(sl);
  if (!label) return null;
  const hidden = (sl.layout as { visibility?: string } | undefined)?.visibility === 'none';
  const layout: Record<string, unknown> = {
    'text-field': ['to-string', ['coalesce', ['get', label.field], '']],
    'text-font': LABEL_FONT,
    'text-size': label.size,
    ...placementLayout(sl.type, label),
    ...(hidden ? { visibility: 'none' } : {}),
  };
  const zoom = labelZoomRange(label);
  return {
    id: labelId(sl.id),
    type: 'symbol',
    source: sl.source,
    ...(zoom.min !== null ? { minzoom: zoom.min } : {}),
    ...(zoom.max !== null ? { maxzoom: zoom.max } : {}),
    layout,
    paint: {
      // Transparency is in the colours, so text and halo can differ.
      'text-color': withAlpha(label.color, label.opacity ?? 1),
      'text-halo-color': withAlpha(label.halo, label.halo_opacity ?? 1),
      'text-halo-width': label.halo_width ?? DEFAULT_LABEL.halo_width,
    },
    ...(sl.filter ? { filter: sl.filter } : {}),
  } as LayerSpecification;
}

export function isLabelId(id: string): boolean {
  return id.endsWith(LABEL_SUFFIX);
}
