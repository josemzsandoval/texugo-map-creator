/**
 * Symbology files: a layer's style (renderer, symbol paint, polygon stroke,
 * labels, zoom range, filter) as a portable JSON document, so it can be exported
 * from one layer and imported onto another layer of the same geometry.
 *
 * The format is described by public/schemas/texugo-map-creator-symbology-v1.schema.json (for
 * editors and other tools) and validated here with zod. Keep the two in step.
 * See docs/symbology-json.md.
 */
import { z } from 'zod';

import { astFields, type FieldInfo, type FilterNode } from '@/cql/ast';
import { applyFilter, filterOf } from '@/cql/layerFilter';
import type { VectorStyleLayer as DataStyleLayer, LabelConfig } from '@/map/types';
import { withZoomRange, zoomRangeOf, MAX_ZOOM, MIN_ZOOM } from '@/map/zoomRange';

import { labelOf, withLabel } from './labels';
import { markerOf, MAX_MARKER_SIZE, publicImageUrl, withMarker, withPublicImages } from './markers';
import {
  applyRenderer,
  constantColor,
  MAX_CLASSES,
  MIN_CLASSES,
  rendererFields,
  rendererOf,
  withPaint,
  type Renderer,
} from './renderers';
import { polygonStroke, withPolygonStroke } from './stroke';

export const SYMBOLOGY_FORMAT = 'texugo-map-creator/symbology';
export const SYMBOLOGY_VERSION = 1;
/** Served from `public/` (see Vite's BASE_URL). */
export const SYMBOLOGY_SCHEMA_PATH = 'schemas/texugo-map-creator-symbology-v1.schema.json';
/** Larger files are refused before parsing. */
export const MAX_SYMBOLOGY_FILE_BYTES = 1024 * 1024;

export type SymbologyGeometry = 'point' | 'line' | 'polygon';
type LayerKind = DataStyleLayer['type'];

export function geometryOf(kind: LayerKind): SymbologyGeometry {
  return kind === 'circle' ? 'point' : kind === 'line' ? 'line' : 'polygon';
}

/** Constant paint values a file carries, per geometry (colours come from the renderer). */
export const PAINT_KEYS: Record<LayerKind, readonly string[]> = {
  circle: [
    'circle-radius',
    'circle-opacity',
    'circle-stroke-color',
    'circle-stroke-width',
    'circle-stroke-opacity',
  ],
  line: ['line-width', 'line-opacity'],
  fill: ['fill-opacity'],
};

// ---------------------------------------------------------------- zod schema

/** #rgb, #rrggbb, #rrggbbaa, rgb()/rgba()/hsl()/hsla() or a CSS colour name. */
const COLOR_RE = /^(#[0-9a-f]{3}|#[0-9a-f]{6}|#[0-9a-f]{8}|(rgba?|hsla?)\([^()]*\)|[a-z]+)$/i;
const color = z.string().regex(COLOR_RE, 'Not a colour');
const unit = z.number().min(0).max(1);
const px = z.number().min(0).max(100);
const zoom = z.number().min(MIN_ZOOM).max(MAX_ZOOM);
/** Image URLs: public http(s) addresses the browser loads directly. */
const imageUrl = z.preprocess(
  (v) => (typeof v === 'string' ? publicImageUrl(v) : v),
  z
    .string()
    .max(2048)
    .regex(/^https?:\/\/[^\s]+$/i, 'Must be an http(s) address'),
);

const simpleSchema = z.object({ type: z.literal('simple'), color: color.optional() });

const graduatedSchema = z.object({
  type: z.literal('graduated'),
  field: z.string().min(1),
  method: z.enum(['quantile', 'equal', 'jenks', 'manual']),
  classes: z.number().int().min(MIN_CLASSES).max(MAX_CLASSES),
  breaks: z.array(z.number()).max(MAX_CLASSES - 1),
  min: z.number(),
  max: z.number(),
  ramp: z.string(),
  colors: z.array(color).min(1).max(MAX_CLASSES),
  mode: z.enum(['classed', 'continuous']),
  size: z.object({ from: px, to: px }).nullable().optional(),
  null_color: color.optional(),
});

const categorizedSchema = z.object({
  type: z.literal('categorized'),
  field: z.string().min(1),
  ramp: z.string(),
  categories: z
    .array(
      z.object({
        value: z.union([z.string(), z.number(), z.boolean()]),
        color,
        label: z.string().nullable().optional(),
        image: imageUrl.nullable().optional(),
      }),
    )
    .max(1000),
  other_color: color,
});

const rendererSchema = z.discriminatedUnion('type', [
  simpleSchema,
  graduatedSchema,
  categorizedSchema,
]);

const paintSchema = z
  .object({
    'circle-radius': px,
    'circle-opacity': unit,
    'circle-stroke-color': color,
    'circle-stroke-width': px,
    'circle-stroke-opacity': unit,
    'line-width': px,
    'line-opacity': unit,
    'fill-opacity': unit,
  })
  .partial();

const strokeSchema = z.object({ color, opacity: unit, width: px });

const labelSchema = z.object({
  field: z.string().min(1),
  size: z.number().min(1).max(200),
  color,
  halo: color,
  opacity: unit.optional(),
  halo_opacity: unit.optional(),
  halo_width: px.optional(),
  min_zoom: zoom.nullable().optional(),
  max_zoom: zoom.nullable().optional(),
  placement: z.enum(['point', 'line', 'line-center']).optional(),
  anchor: z
    .enum([
      'auto',
      'center',
      'left',
      'right',
      'top',
      'bottom',
      'top-left',
      'top-right',
      'bottom-left',
      'bottom-right',
    ])
    .optional(),
  offset: z.tuple([z.number(), z.number()]).optional(),
  distance: z.number().optional(),
  rotate: z.number().optional(),
  rotation_alignment: z.enum(['auto', 'map', 'viewport', 'viewport-glyph']).optional(),
  pitch_alignment: z.enum(['auto', 'map', 'viewport']).optional(),
  keep_upright: z.boolean().optional(),
  spacing: z.number().min(0).optional(),
  max_angle: z.number().optional(),
  justify: z.enum(['auto', 'left', 'center', 'right']).optional(),
  max_width: z.number().min(0).optional(),
  line_height: z.number().optional(),
  letter_spacing: z.number().optional(),
  transform: z.enum(['none', 'uppercase', 'lowercase']).optional(),
  overlap: z.enum(['never', 'always', 'cooperative']).optional(),
  ignore_placement: z.boolean().optional(),
  padding: z.number().min(0).optional(),
  avoid_edges: z.boolean().optional(),
});

/** CQL2-JSON shaped node; the ops and field types are checked when it's applied. */
const filterNodeSchema = z
  .object({ op: z.string().min(1), args: z.array(z.unknown()) })
  .passthrough();

const filterSchema = z.object({
  mode: z.enum(['builder', 'text']),
  ast: filterNodeSchema.nullable(),
  cql2_text: z.string().min(1),
});

const zoomRangeSchema = z.object({ min: zoom.nullable(), max: zoom.nullable() });

const markerSchema = z.object({
  url: imageUrl,
  size: z.number().min(1).max(MAX_MARKER_SIZE),
  opacity: unit.optional(),
  rotate: z.number().min(-360).max(360).optional(),
  allow_overlap: z.boolean().optional(),
  /** Tinted (font-gis) icons: outline; null = none. */
  halo: z
    .object({ color, width: z.number().min(0).max(10) })
    .nullable()
    .optional(),
});

export const symbologyFileSchema = z.object({
  $schema: z.string().optional(),
  format: z.literal(SYMBOLOGY_FORMAT),
  version: z.literal(SYMBOLOGY_VERSION),
  exported_at: z.string().optional(),
  source: z.object({
    layer_id: z.string().optional(),
    title: z.string().optional(),
    geometry: z.enum(['point', 'line', 'polygon']),
  }),
  symbology: z.object({
    renderer: rendererSchema,
    paint: paintSchema.default({}),
    stroke: strokeSchema.nullable().default(null),
    label: labelSchema.nullable().default(null),
    zoom_range: zoomRangeSchema.default({ min: null, max: null }),
    filter: filterSchema.nullable().default(null),
    /** Points only: an image instead of the circle (src/symbology/markers.ts). */
    marker: markerSchema.nullable().default(null),
    // `extrusion` (3D polygons, removed in phase 40): old files may still have it; zod
    // drops unknown keys, so it is ignored.
  }),
});

export type SymbologyFile = z.infer<typeof symbologyFileSchema>;

// ---------------------------------------------------------------- export

/** The symbology of a style layer as a file document. */
export function exportSymbology(
  sl: DataStyleLayer,
  title: string,
  opts: { schemaUrl?: string; now?: Date } = {},
): SymbologyFile {
  const paint = (sl.paint ?? {}) as Record<string, unknown>;
  const kind = sl.type;
  let renderer = rendererOf(sl);
  if (renderer.type === 'simple' && !renderer.color) {
    renderer = { type: 'simple', color: constantColor(sl) ?? '#3388ff' };
  }

  const outPaint: Record<string, unknown> = {};
  for (const key of PAINT_KEYS[kind]) {
    const v = paint[key];
    // Expressions (e.g. graduated radius) are rebuilt from the renderer.
    if (typeof v === 'number' || (typeof v === 'string' && key.endsWith('-color'))) {
      outPaint[key] = v;
    }
  }

  let stroke: SymbologyFile['symbology']['stroke'] = null;
  if (kind === 'fill') {
    const s = polygonStroke(sl);
    // Older maps may hold a colour expression; files carry plain colours only.
    const c = typeof s.color === 'string' ? s.color : (constantColor(sl) ?? '#000000');
    stroke = { color: c, opacity: s.opacity, width: s.width };
  }

  const filter = filterOf(sl);
  const marker = markerOf(sl);
  return {
    $schema: opts.schemaUrl ?? SYMBOLOGY_SCHEMA_PATH,
    format: SYMBOLOGY_FORMAT,
    version: SYMBOLOGY_VERSION,
    exported_at: (opts.now ?? new Date()).toISOString(),
    source: {
      layer_id: sl.metadata.texugo_map_creator.layer_id,
      title,
      geometry: geometryOf(kind),
    },
    symbology: {
      renderer: withPublicImages(
        structuredClone(renderer),
      ) as SymbologyFile['symbology']['renderer'],
      paint: outPaint as SymbologyFile['symbology']['paint'],
      stroke,
      label: (labelOf(sl)
        ? structuredClone(labelOf(sl))
        : null) as SymbologyFile['symbology']['label'],
      zoom_range: zoomRangeOf(sl),
      filter: filter ? structuredClone(filter) : null,
      marker: marker ? { ...structuredClone(marker), url: publicImageUrl(marker.url) } : null,
    },
  };
}

/** The image URLs a file uses (its marker, then categories' own images). */
export function fileMarkerUrls(file: SymbologyFile): string[] {
  const s = file.symbology;
  if (!s.marker || file.source.geometry !== 'point') return [];
  const urls = [s.marker.url];
  if (s.renderer.type === 'categorized') {
    for (const c of s.renderer.categories) if (c.image) urls.push(c.image);
  }
  return [...new Set(urls)];
}

/** A file name for an exported layer. */
export function symbologyFileName(slug: string): string {
  return `${slug || 'layer'}.symbology.json`;
}

// ---------------------------------------------------------------- parse

export type ParseResult = { ok: true; file: SymbologyFile } | { ok: false; errors: string[] };

/** Parse and validate a file's text. */
export function parseSymbologyFile(text: string): ParseResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['The file is not valid JSON.'] };
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    return { ok: false, errors: ['The file is not a symbology file.'] };
  }
  const head = json as { format?: unknown; version?: unknown };
  if (head.format !== SYMBOLOGY_FORMAT) {
    return { ok: false, errors: ['The file is not a symbology file.'] };
  }
  if (typeof head.version === 'number' && head.version > SYMBOLOGY_VERSION) {
    return {
      ok: false,
      errors: [`The file uses format version ${head.version}; this app reads version 1.`],
    };
  }
  const parsed = symbologyFileSchema.safeParse(json);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues
        .slice(0, 10)
        .map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message)),
    };
  }
  return { ok: true, file: parsed.data };
}

// ---------------------------------------------------------------- apply

export type ApplyError = { code: 'geometry'; file: SymbologyGeometry; layer: SymbologyGeometry };

export type ApplyResult =
  | { ok: true; layer: DataStyleLayer; missingFields: string[]; filterSkipped: boolean }
  | { ok: false; error: ApplyError };

/**
 * Apply a file's symbology to a style layer of the same geometry. Fields the
 * file uses that the layer lacks are reported and flag the layer for review;
 * a filter that can't be built for this layer is skipped (the layer keeps its own).
 */
export function applySymbology(
  sl: DataStyleLayer,
  file: SymbologyFile,
  fields: FieldInfo[],
): ApplyResult {
  const geometry = geometryOf(sl.type);
  if (file.source.geometry !== geometry) {
    return { ok: false, error: { code: 'geometry', file: file.source.geometry, layer: geometry } };
  }
  const s = file.symbology;
  const known = new Set(fields.map((f) => f.name));
  const missing = new Set<string>();
  const check = (names: string[]) => names.forEach((n) => !known.has(n) && missing.add(n));

  // Paint (allow-listed for this geometry), then the renderer's colour/size expressions.
  const patch: Record<string, unknown> = {};
  const filePaint = s.paint as Record<string, unknown>;
  for (const key of PAINT_KEYS[sl.type]) {
    if (filePaint[key] !== undefined) patch[key] = filePaint[key];
  }
  let next = withPaint(sl, patch);
  const radius = filePaint['circle-radius'];
  next = applyRenderer(next, s.renderer as Renderer, {
    baseSize: typeof radius === 'number' ? radius : undefined,
  });
  check(rendererFields(s.renderer as Renderer));

  if (sl.type === 'fill' && s.stroke) next = withPolygonStroke(next, s.stroke);

  if (sl.type === 'circle') {
    next = withMarker(next, s.marker ? structuredClone(s.marker) : null);
  }

  next = withLabel(next, s.label ? (structuredClone(s.label) as LabelConfig) : null);
  if (s.label) check([s.label.field]);

  next = withZoomRange(next, s.zoom_range);

  let filterSkipped = false;
  if (!s.filter) {
    next = applyFilter(next, null, fields);
  } else {
    // A malformed or incompatible filter is skipped; the layer keeps its own.
    try {
      const ast = s.filter.ast as FilterNode | null;
      const filterFields = astFields(ast);
      check(filterFields);
      if (filterFields.some((f) => !known.has(f))) filterSkipped = true;
      else next = applyFilter(next, { ...s.filter, ast: structuredClone(ast) }, fields);
    } catch {
      filterSkipped = true;
    }
  }

  if (missing.size) {
    next = {
      ...next,
      metadata: {
        ...next.metadata,
        texugo_map_creator: { ...next.metadata.texugo_map_creator, needs_review: true },
      },
    } as DataStyleLayer;
  }
  return { ok: true, layer: next, missingFields: [...missing], filterSkipped };
}
