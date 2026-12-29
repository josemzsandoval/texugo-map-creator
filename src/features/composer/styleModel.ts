/**
 * Pure operations on the composer's working document (a MapLibre style v8).
 * The store (composerSlice) calls these; they never mutate their input.
 */
import type { LayerSpecification, SourceSpecification, StyleSpecification } from 'maplibre-gl';

import {
  META_KEY,
  SCHEMA_VERSION,
  mapMetaOf,
  newId,
  withMapMeta,
  type SourceInfo,
} from '@/document/meta';
import type { DeckLayerSpec } from '@/deck/types';
import { dataLayers, isDataLayer } from '@/map/styleDoc';
import { geometryFilter, type GeometryKind } from '@/sources/geojson';
import type { DataLayerType, DataStyleLayer } from '@/map/types';

import { BASEMAPS, DEFAULT_BASEMAP, basemapSource } from './basemaps';
import { darken, defaultColor } from './palette';

export type LonLat = [number, number];
export type BBox = [number, number, number, number];

export interface MapView {
  center: LonLat;
  zoom: number;
  /** Rotation in degrees (0 = north up). Missing means 0. */
  bearing?: number;
  pitch?: number;
}

/** One style layer to create for a new source. */
export interface NewLayer {
  type: DataLayerType;
  /** Vector tiles: the inner layer. */
  source_layer?: string;
  /** Mixed GeoJSON: draw only this geometry kind. */
  geometry?: GeometryKind;
  color?: string;
  /** Draw from this zoom on (large datasets). */
  minzoom?: number;
  /** Raster: keep the cells' own colours when they are enlarged. */
  nearest?: boolean;
}

/** What the add-layer dialog hands over: a source, how it was added, and its first layers. */
export interface AddableSource {
  id: string;
  source: SourceSpecification;
  info: SourceInfo;
  layers: NewLayer[];
}

/** The id of the basemap style layer and source (managed by the basemap picker). */
export const BASEMAP_ID = 'basemap';

export const WORLD_VIEW: MapView = { center: [0, 20], zoom: 1.5 };

/** A new map: the default basemap only. */
export function newMapStyle(title = 'Untitled map'): StyleSpecification {
  const base = BASEMAPS[DEFAULT_BASEMAP];
  return {
    version: 8,
    name: title,
    center: [...WORLD_VIEW.center],
    zoom: WORLD_VIEW.zoom,
    sources: base ? { [BASEMAP_ID]: basemapSource(base) } : {},
    layers: base ? [{ id: BASEMAP_ID, type: 'raster', source: BASEMAP_ID }] : [],
    metadata: { [META_KEY]: { schema_version: SCHEMA_VERSION, title, sources: {}, deck: [] } },
  };
}

/** The simple paint new layers start with. */
export function defaultPaint(type: DataLayerType, color: string): Record<string, unknown> {
  switch (type) {
    case 'circle':
      return {
        'circle-radius': 4,
        'circle-color': color,
        'circle-opacity': 1,
        'circle-stroke-width': 0.5,
        'circle-stroke-color': '#ffffff',
      };
    case 'line':
      return { 'line-color': color, 'line-width': 2, 'line-opacity': 1 };
    case 'fill':
      return { 'fill-color': color, 'fill-opacity': 0.4, 'fill-outline-color': darken(color) };
    case 'raster':
      return { 'raster-opacity': 1 };
  }
}

/** A managed style layer drawing `sourceId` (and its inner layer, for vector tiles). */
export function newStyleLayer(sourceId: string, id: string, l: NewLayer): DataStyleLayer {
  const color = l.color ?? defaultColor(id);
  return {
    id,
    type: l.type,
    source: sourceId,
    ...(l.source_layer ? { 'source-layer': l.source_layer } : {}),
    ...(l.geometry ? { filter: geometryFilter(l.geometry) } : {}),
    ...(l.minzoom ? { minzoom: l.minzoom } : {}),
    paint: {
      ...defaultPaint(l.type, color),
      ...(l.nearest ? { 'raster-resampling': 'nearest' } : {}),
    },
    metadata: {
      [META_KEY]: {
        layer_id: sourceId,
        ...(l.source_layer ? { source_layer: l.source_layer } : {}),
        ...(l.geometry ? { geometry: l.geometry } : {}),
        ...(l.type === 'raster' ? {} : { renderer: { type: 'simple' }, filter: null }),
      },
    },
  } as DataStyleLayer;
}

function freeLayerId(style: StyleSpecification): string {
  const taken = new Set(style.layers.map((l) => l.id));
  let id = newId('lyr');
  while (taken.has(id)) id = newId('lyr');
  return id;
}

/** Add a source and its layers on top of the stack. Returns the new style layer ids. */
export function addSource(
  style: StyleSpecification,
  add: AddableSource,
): { style: StyleSpecification; ids: string[] } {
  let next: StyleSpecification = {
    ...style,
    sources: { ...style.sources, [add.id]: add.source },
  };
  next = withMapMeta(next, (m) => ({
    ...m,
    sources: { ...(m.sources ?? {}), [add.id]: add.info },
  }));
  const ids: string[] = [];
  for (const l of add.layers) {
    const id = freeLayerId(next);
    ids.push(id);
    next = {
      ...next,
      layers: [...next.layers, newStyleLayer(add.id, id, l) as LayerSpecification],
    };
  }
  return { style: next, ids };
}

/** True for style layers drawing an inner layer of a vector tile source. */
export function isTilesetMember(l: DataStyleLayer): boolean {
  return typeof l.metadata.texugo_map_creator.source_layer === 'string';
}

/** The data layers that draw `sourceId`, bottom → top. */
export function groupOf(style: StyleSpecification, sourceId: string): DataStyleLayer[] {
  return dataLayers(style).filter((l) => l.metadata.texugo_map_creator.layer_id === sourceId);
}

/** Add another style layer for a source, above the group's top layer. */
export function addInnerLayer(
  style: StyleSpecification,
  sourceId: string,
  entry: NewLayer,
): { style: StyleSpecification; id: string | null } {
  const members = groupOf(style, sourceId);
  const top = members.at(-1);
  if (!top) return { style, id: null };
  const id = freeLayerId(style);
  const sl = newStyleLayer(sourceId, id, entry) as LayerSpecification;
  // Thin lines and small points read better in a basemap-like group.
  const paint = (sl as { paint: Record<string, unknown> }).paint;
  if (entry.type === 'line') paint['line-width'] = 1.2;
  if (entry.type === 'circle') paint['circle-radius'] = 3;
  const at = style.layers.findIndex((l) => l.id === top.id) + 1;
  const layers = [...style.layers.slice(0, at), sl, ...style.layers.slice(at)];
  return { style: { ...style, layers }, id };
}

/** Remove every style layer of a source (and the source). */
export function removeGroup(style: StyleSpecification, sourceId: string): StyleSpecification {
  return groupOf(style, sourceId).reduce((s, l) => removeLayer(s, l.id), style);
}

/** A shallow copy of `obj` without `key`. */
export function omitKey<T extends object>(obj: T, key: string): T {
  return Object.fromEntries(Object.entries(obj).filter(([k]) => k !== key)) as T;
}

function sourceOf(l: LayerSpecification): string | undefined {
  return (l as { source?: string }).source;
}

/** Deck layers that read `sourceId` (they keep the source alive). */
function deckUses(style: StyleSpecification, sourceId: string): boolean {
  return (mapMetaOf(style).deck ?? []).some((d) => d.source === sourceId);
}

/**
 * Remove a style layer, and its source when nothing else uses it. Deck layers drawn
 * below the removed layer move to the next layer up.
 */
export function removeLayer(style: StyleSpecification, id: string): StyleSpecification {
  const at = style.layers.findIndex((l) => l.id === id);
  const target = style.layers[at];
  if (!target) return style;
  const layers = style.layers.filter((l) => l.id !== id);
  let next: StyleSpecification = { ...style, layers };
  const above = layers[at]?.id;
  next = withMapMeta(next, (m) => ({
    ...m,
    deck: (m.deck ?? []).map((d) =>
      d.beforeId === id ? (above ? { ...d, beforeId: above } : omitKey(d, 'beforeId')) : d,
    ),
  }));
  const src = sourceOf(target);
  if (src && !layers.some((l) => sourceOf(l) === src) && !deckUses(next, src)) {
    next = { ...next, sources: omitKey(next.sources, src) };
    next = withMapMeta(next, (m) => ({ ...m, sources: omitKey(m.sources ?? {}, src) }));
  }
  return next;
}

/**
 * Put the data layers in this order (bottom → top). Non-data layers (the
 * basemap) keep their positions; data layers fill the data slots in order.
 */
export function reorderDataLayers(style: StyleSpecification, ids: string[]): StyleSpecification {
  const byId = new Map(dataLayers(style).map((l) => [l.id, l]));
  const ordered = ids.map((id) => byId.get(id)).filter((l): l is DataStyleLayer => !!l);
  if (ordered.length !== byId.size) return style; // ids must be a permutation
  let i = 0;
  const layers = style.layers.map((l) =>
    isDataLayer(l) ? (ordered[i++] as LayerSpecification) : l,
  );
  return { ...style, layers };
}

/** Move a data layer from one data-stack position to another (bottom = 0). */
export function moveDataLayer(
  style: StyleSpecification,
  from: number,
  to: number,
): StyleSpecification {
  const ids = dataLayers(style).map((l) => l.id);
  if (from < 0 || from >= ids.length || to < 0 || to >= ids.length || from === to) return style;
  const [moved] = ids.splice(from, 1);
  ids.splice(to, 0, moved as string);
  return reorderDataLayers(style, ids);
}

/** Replace one data layer via `fn` (identity-preserving if nothing changed). */
export function updateDataLayer(
  style: StyleSpecification,
  id: string,
  fn: (l: DataStyleLayer) => DataStyleLayer,
): StyleSpecification {
  let changed = false;
  const layers = style.layers.map((l) => {
    if (l.id !== id || !isDataLayer(l)) return l;
    const next = fn(l);
    if (next !== l) changed = true;
    return next as LayerSpecification;
  });
  return changed ? { ...style, layers } : style;
}

export function isVisible(l: LayerSpecification | { layout?: unknown }): boolean {
  return (l.layout as { visibility?: string } | undefined)?.visibility !== 'none';
}

export function withVisibility(l: DataStyleLayer, visible: boolean): DataStyleLayer {
  if (isVisible(l as LayerSpecification) === visible) return l;
  const rest = omitKey((l.layout ?? {}) as Record<string, unknown>, 'visibility');
  const layout = visible ? rest : { ...rest, visibility: 'none' };
  const next = { ...l, layout } as DataStyleLayer;
  if (!Object.keys(layout).length) delete (next as { layout?: unknown }).layout;
  return next;
}

/**
 * The whole layer's opacity (`metadata.texugo_map_creator.opacity`, default 1): compileStyle
 * multiplies it over everything the layer draws, so it doesn't touch the
 * symbology's own fill/stroke opacities.
 */
export function getOpacity(l: DataStyleLayer): number {
  const v = l.metadata.texugo_map_creator.opacity;
  return typeof v === 'number' ? v : 1;
}

export function withOpacity(l: DataStyleLayer, opacity: number): DataStyleLayer {
  const o = Math.round(Math.min(1, Math.max(0, opacity)) * 100) / 100;
  if (getOpacity(l) === o) return l;
  const texugo_map_creator =
    o === 1
      ? omitKey(l.metadata.texugo_map_creator, 'opacity')
      : { ...l.metadata.texugo_map_creator, opacity: o };
  return { ...l, metadata: { ...l.metadata, texugo_map_creator } } as DataStyleLayer;
}

// --- map-level settings -------------------------------------------------------------

export function setTitle(style: StyleSpecification, title: string): StyleSpecification {
  return withMapMeta({ ...style, name: title }, (m) => ({ ...m, title }));
}

export function setDescription(style: StyleSpecification, description: string): StyleSpecification {
  return withMapMeta(style, (m) =>
    description ? { ...m, description } : omitKey(m, 'description'),
  );
}

/** Rename a source (the title shown in the layer list). */
export function setSourceTitle(
  style: StyleSpecification,
  sourceId: string,
  title: string,
): StyleSpecification {
  const info = mapMetaOf(style).sources?.[sourceId];
  if (!info || info.title === title) return style;
  return withMapMeta(style, (m) => ({
    ...m,
    sources: { ...(m.sources ?? {}), [sourceId]: { ...info, title } },
  }));
}

/** Replace a source's definition (its layers and details stay). */
export function updateSource(
  style: StyleSpecification,
  sourceId: string,
  source: SourceSpecification,
): StyleSpecification {
  const old = style.sources[sourceId];
  if (!old || JSON.stringify(old) === JSON.stringify(source)) return style;
  return { ...style, sources: { ...style.sources, [sourceId]: source } };
}

/** Replace the basemap (key of BASEMAPS, a custom XYZ template, or none). */
export function withBasemap(
  style: StyleSpecification,
  source: SourceSpecification | null,
): StyleSpecification {
  const layers = style.layers.filter((l) => l.id !== BASEMAP_ID);
  const sources = omitKey(style.sources, BASEMAP_ID);
  if (!source) return { ...style, layers, sources };
  return {
    ...style,
    sources: { [BASEMAP_ID]: source, ...sources },
    layers: [{ id: BASEMAP_ID, type: 'raster', source: BASEMAP_ID }, ...layers],
  };
}

// --- deck.gl layers -------------------------------------------------------------------

function withDeck(
  style: StyleSpecification,
  fn: (deck: DeckLayerSpec[]) => DeckLayerSpec[],
): StyleSpecification {
  return withMapMeta(style, (m) => ({ ...m, deck: fn(m.deck ?? []) }));
}

export function addDeckLayer(style: StyleSpecification, spec: DeckLayerSpec): StyleSpecification {
  return withDeck(style, (d) => [...d, spec]);
}

/** Add a deck layer just above `refId` in deck[] (on top if `refId` is gone). */
export function insertDeckLayerAbove(
  style: StyleSpecification,
  refId: string,
  spec: DeckLayerSpec,
): StyleSpecification {
  return withDeck(style, (d) => {
    const at = d.findIndex((x) => x.id === refId);
    return at < 0 ? [...d, spec] : [...d.slice(0, at + 1), spec, ...d.slice(at + 1)];
  });
}

export function updateDeckLayer(
  style: StyleSpecification,
  id: string,
  fn: (d: DeckLayerSpec) => DeckLayerSpec,
): StyleSpecification {
  return withDeck(style, (d) => d.map((x) => (x.id === id ? fn(x) : x)));
}

/** Remove a deck layer, and its source when no style layer or deck layer uses it. */
export function removeDeckLayer(style: StyleSpecification, id: string): StyleSpecification {
  const spec = mapMetaOf(style).deck?.find((d) => d.id === id);
  let next = withDeck(style, (d) => d.filter((x) => x.id !== id));
  const src = spec?.source;
  if (src && !next.layers.some((l) => sourceOf(l) === src) && !deckUses(next, src)) {
    next = { ...next, sources: omitKey(next.sources, src) };
    next = withMapMeta(next, (m) => ({ ...m, sources: omitKey(m.sources ?? {}, src) }));
  }
  return next;
}

/** Add a source used only by deck.gl layers (no style layers). */
export function addDeckSource(
  style: StyleSpecification,
  id: string,
  source: SourceSpecification,
  info: SourceInfo,
): StyleSpecification {
  return withMapMeta({ ...style, sources: { ...style.sources, [id]: source } }, (m) => ({
    ...m,
    sources: { ...(m.sources ?? {}), [id]: info },
  }));
}

/**
 * Restack the map in one step: data layers in this order (bottom → top) and the
 * deck.gl layers replaced by `deck` (same layers, new order and `beforeId`s).
 */
export function applyStack(
  style: StyleSpecification,
  dataIds: string[],
  deck: DeckLayerSpec[],
): StyleSpecification {
  return withDeck(reorderDataLayers(style, dataIds), () => deck);
}

/** Turn a title into a file-name-safe slug. */
export function slugify(title: string): string {
  return title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/-+$/g, '');
}
