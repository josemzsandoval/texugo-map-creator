/**
 * Features of a source, for what MapLibre can't answer by itself: field lists,
 * class breaks, categories, filter counts, and deck.gl layers.
 *
 * - GeoJSON sources (inline, URL, OGC API, WFS, ArcGIS): the whole FeatureCollection,
 *   fetched once per URL and cached.
 * - Vector tiles: the features of the tiles loaded on the map now (a sample).
 */
import type { Map as MlMap, StyleSpecification } from 'maplibre-gl';

import type { GeoCollection, GeoFeature } from '@/map/types';
import { serviceErrorOf } from '@/sources/arcgis';

import { currentMap } from './mapRef';

const EMPTY: GeoCollection = { type: 'FeatureCollection', features: [] };
const cache = new Map<string, Promise<GeoCollection>>();

/** A FeatureCollection from anything GeoJSON-like (a collection, one feature, a geometry). */
export function asCollection(json: unknown): GeoCollection {
  const j = json as { type?: string; features?: unknown[] } | null;
  if (!j || typeof j !== 'object') return EMPTY;
  if (j.type === 'FeatureCollection' && Array.isArray(j.features)) return j as GeoCollection;
  if (j.type === 'Feature') return { type: 'FeatureCollection', features: [j as GeoFeature] };
  if (typeof j.type === 'string' && 'coordinates' in j) {
    return {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', geometry: j as never, properties: {} }],
    };
  }
  return EMPTY;
}

/** Fetch a GeoJSON URL once (later calls share the same promise). */
export function fetchGeoJson(url: string): Promise<GeoCollection> {
  let p = cache.get(url);
  if (!p) {
    p = fetch(url, { headers: { Accept: 'application/geo+json, application/json' } })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`.trim());
        return res.json();
      })
      .then((json: unknown) => {
        const error = serviceErrorOf(json);
        if (error) throw new Error(error);
        return asCollection(json);
      });
    p.catch(() => cache.delete(url)); // a failed fetch can be retried
    cache.set(url, p);
  }
  return p;
}

/** URLs larger than this (when the server says) ask before downloading. */
export const LARGE_URL_BYTES = 100 * 1024 * 1024;
/**
 * GeoJSON larger than this can't be read by a browser at all: the text must fit in
 * one string, and Chrome's longest is about 512 MB (the download fails, often as a
 * bare "Failed to fetch").
 */
export const MAX_BROWSER_BYTES = 512 * 1024 * 1024;

/**
 * The size of a URL in bytes, from a HEAD request's Content-Length, before
 * downloading it. Null when unknown: no answer, or no length (compressed or
 * chunked responses often leave it out).
 */
export async function probeSize(url: string): Promise<number | null> {
  try {
    // A server that never answers HEAD must not block adding the layer.
    const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const n = Number(res.headers.get('Content-Length'));
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

/** Forget cached URLs (tests, or "reload"). */
export function clearGeoJsonCache(): void {
  cache.clear();
}

/** The data of a GeoJSON source: inline object, or a promise for a URL. */
export function geoJsonOf(
  style: StyleSpecification,
  sourceId: string,
): GeoCollection | Promise<GeoCollection> | null {
  const src = style.sources[sourceId];
  if (!src || src.type !== 'geojson') return null;
  const data = (src as { data?: unknown }).data;
  if (typeof data === 'string') return fetchGeoJson(new URL(data, location.href).href);
  return asCollection(data);
}

function sampleTiles(map: MlMap, sourceId: string, sourceLayer: string | null): GeoFeature[] {
  const hits = map.querySourceFeatures(sourceId, sourceLayer ? { sourceLayer } : undefined);
  const seen = new Set<string>();
  const out: GeoFeature[] = [];
  for (const h of hits) {
    // A feature crossing tile edges comes once per tile: keep the first copy.
    const key = h.id !== undefined ? `id:${h.id}` : JSON.stringify(h.properties);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      type: 'Feature',
      ...(h.id !== undefined ? { id: h.id } : {}),
      geometry: h.geometry,
      properties: { ...(h.properties as Record<string, unknown>) },
    });
  }
  return out;
}

export interface SourceFeatures {
  features: GeoFeature[];
  /** True when the features are only the ones in the loaded tiles. */
  sampled: boolean;
}

/** Every feature of a GeoJSON source, or a sample from the loaded tiles of a vector source. */
export async function sourceFeatures(
  style: StyleSpecification,
  sourceId: string,
  sourceLayer: string | null = null,
): Promise<SourceFeatures> {
  const src = style.sources[sourceId];
  if (!src) throw new Error(`Unknown source: ${sourceId}`);
  if (src.type === 'geojson') {
    const fc = await geoJsonOf(style, sourceId);
    return { features: fc?.features ?? [], sampled: false };
  }
  if (src.type === 'vector') {
    const map = currentMap();
    return { features: map ? sampleTiles(map, sourceId, sourceLayer) : [], sampled: true };
  }
  return { features: [], sampled: false };
}
