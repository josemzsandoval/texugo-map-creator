/**
 * Check a JSON document before loading it:
 *
 *   1. the MapLibre style spec's validator (`validateStyleMin`),
 *   2. `metadata.texugo_map_creator` against the zod schemas (src/document/schema.ts),
 *   3. references: deck.gl sources and `beforeId`, managed layers' sources.
 *
 * Plain MapLibre styles (no `metadata.texugo_map_creator`) are accepted too: their circle,
 * line, fill and raster layers become editable layers (`adoptStyle`).
 */
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import type { LayerSpecification, SourceSpecification, StyleSpecification } from 'maplibre-gl';

import { parseFlatgeobufUrl } from '@/sources/flatgeobuf/url';
import { rasterSpecOf } from '@/sources/raster/formats';

import { decompileStyle } from './compile';
import { META_KEY, SCHEMA_VERSION, mapMetaOf, type SourceInfo, type SourceKind } from './meta';
import { layerMetaSchema, mapMetaSchema, zodMessages } from './schema';

export interface ValidationResult {
  /** The style to load (adopted and decompiled), when there are no errors. */
  style: StyleSpecification | null;
  errors: string[];
  warnings: string[];
}

const ADOPTABLE = new Set(['circle', 'line', 'fill', 'raster']);

/** The FlatGeobuf file that a source reads, if it is one of those. */
function flatgeobufOf(src: SourceSpecification | undefined): string | null {
  return src?.type === 'vector' ? parseFlatgeobufUrl(src.tiles?.[0]) : null;
}

function kindOf(src: SourceSpecification): SourceKind | null {
  if (src.type === 'geojson') {
    return typeof (src as { data?: unknown }).data === 'string' ? 'geojson-url' : 'geojson-file';
  }
  const url = (src as { url?: string }).url;
  if (src.type === 'vector') {
    if (flatgeobufOf(src)) return 'flatgeobuf';
    return url?.startsWith('pmtiles://') ? 'pmtiles' : url ? 'tilejson' : 'vector-xyz';
  }
  if (src.type === 'raster') {
    const tiles = (src as { tiles?: string[] }).tiles ?? [];
    if (url?.startsWith('pmtiles://')) return 'pmtiles';
    const drawn = rasterSpecOf(src);
    if (drawn) return drawn.format;
    if (tiles.some((t) => /request=getmap/i.test(t))) return 'wms';
    return url ? 'tilejson' : 'raster-xyz';
  }
  return null;
}

function hasMeta(l: LayerSpecification): boolean {
  return !!(l as { metadata?: Record<string, unknown> }).metadata?.[META_KEY];
}

/**
 * Make a plain style editable: its circle/line/fill/raster layers get
 * `metadata.texugo_map_creator` (simple renderer, current paint kept) and their sources a
 * `metadata.texugo_map_creator.sources` entry. Other layers (symbol, background…) stay as
 * they are: drawn and exported, but not listed in the composer.
 */
export function adoptStyle(style: StyleSpecification): {
  style: StyleSpecification;
  adopted: number;
} {
  const meta = mapMetaOf(style);
  const sources: Record<string, SourceInfo> = { ...(meta.sources ?? {}) };
  let adopted = 0;
  const layers = style.layers.map((l) => {
    const src = (l as { source?: string }).source;
    if (!src || hasMeta(l) || !ADOPTABLE.has(l.type) || l.id === 'basemap') return l;
    const spec = style.sources[src];
    const kind = spec ? kindOf(spec) : null;
    if (!kind) return l;
    const sourceLayer = (l as { 'source-layer'?: string })['source-layer'];
    const file = rasterSpecOf(spec)?.spec.url ?? flatgeobufOf(spec);
    sources[src] ??= {
      kind,
      title: src,
      ...(file ? { url: file } : {}),
      ...(typeof (spec as { url?: string }).url === 'string'
        ? { url: (spec as { url: string }).url }
        : {}),
      ...(typeof (spec as { data?: unknown }).data === 'string'
        ? { url: (spec as { data: string }).data }
        : {}),
    };
    adopted++;
    return {
      ...l,
      metadata: {
        ...((l as { metadata?: object }).metadata ?? {}),
        [META_KEY]: {
          layer_id: src,
          ...(sourceLayer ? { source_layer: sourceLayer } : {}),
          ...(l.type === 'raster' ? {} : { renderer: { type: 'simple' }, filter: null }),
        },
      },
    } as LayerSpecification;
  });
  const out: StyleSpecification = {
    ...style,
    layers,
    metadata: {
      ...((style.metadata as object) ?? {}),
      [META_KEY]: {
        ...meta,
        schema_version: SCHEMA_VERSION,
        title: meta.title ?? style.name ?? 'Imported map',
        sources,
        deck: meta.deck ?? [],
      },
    },
  };
  return { style: out, adopted };
}

export function validateDocument(json: unknown): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    return { style: null, errors: ['The file is not a JSON object.'], warnings };
  }
  const doc = json as StyleSpecification;
  if (doc.version !== 8) {
    return { style: null, errors: ['Not a MapLibre style: "version" must be 8.'], warnings };
  }

  for (const e of validateStyleMin(doc)) {
    // URLs the browser resolves (pmtiles://, relative) are fine; everything else counts.
    errors.push(e.message);
  }

  const rawMeta = (doc.metadata as Record<string, unknown> | undefined)?.[META_KEY];
  if (rawMeta !== undefined) {
    const parsed = mapMetaSchema.safeParse(rawMeta);
    if (!parsed.success) errors.push(...zodMessages(`metadata.${META_KEY}`, parsed.error));
  } else {
    warnings.push(
      'A plain MapLibre style: its circle, line, fill and raster layers become editable.',
    );
  }

  const ids = new Set((doc.layers ?? []).map((l) => l.id));
  for (const l of doc.layers ?? []) {
    const m = (l as { metadata?: Record<string, unknown> }).metadata?.[META_KEY] as
      Record<string, unknown> | undefined;
    if (!m || m.derived === true) continue;
    const parsed = layerMetaSchema.safeParse(m);
    if (!parsed.success) {
      errors.push(...zodMessages(`layers.${l.id}.metadata.${META_KEY}`, parsed.error));
      continue;
    }
    const src = (l as { source?: string }).source;
    if (parsed.data.layer_id !== src) {
      warnings.push(
        `Layer "${l.id}": layer_id "${parsed.data.layer_id}" is not its source "${src}".`,
      );
    }
  }

  const meta = mapMetaOf(doc);
  for (const d of meta.deck ?? []) {
    if (d.source) {
      const src = doc.sources?.[d.source];
      if (!src) errors.push(`deck layer "${d.id}": source "${d.source}" does not exist.`);
      else if (src.type !== 'geojson') {
        errors.push(`deck layer "${d.id}": source "${d.source}" is not a GeoJSON source.`);
      }
    }
    if (d.beforeId && !ids.has(d.beforeId)) {
      warnings.push(
        `deck layer "${d.id}": beforeId "${d.beforeId}" is not a layer; it is drawn on top.`,
      );
    }
  }
  const deckIds = (meta.deck ?? []).map((d) => d.id);
  const dup = deckIds.find((id, i) => deckIds.indexOf(id) !== i || ids.has(id));
  if (dup)
    errors.push(
      `deck layer id "${dup}" is used twice (deck ids must differ from each other and from style layer ids).`,
    );

  if (errors.length) return { style: null, errors, warnings };
  const { style, adopted } = adoptStyle(decompileStyle(doc));
  if (adopted && rawMeta !== undefined) {
    warnings.push(
      `${adopted} layer(s) without Texugo Map Creator metadata became editable layers.`,
    );
  }
  return { style, errors, warnings };
}

/** Parse JSON text and validate it. */
export function parseDocument(text: string): ValidationResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    return {
      style: null,
      errors: [`Not valid JSON: ${e instanceof Error ? e.message : String(e)}`],
      warnings: [],
    };
  }
  return validateDocument(json);
}
