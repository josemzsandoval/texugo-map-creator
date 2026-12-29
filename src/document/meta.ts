/**
 * The map document is a MapLibre style (v8). Everything the composer needs on top
 * of the style lives under `metadata.texugo_map_creator`:
 *
 * - on the style: title, description, how each source was added, deck.gl layers;
 * - on each managed style layer: symbology, filter, labels, … (TexugoMapCreatorLayerMeta).
 *
 * See public/schemas/texugo-map-creator-v1.schema.json for the published contract.
 */
import type { StyleSpecification } from 'maplibre-gl';

import type { DeckLayerSpec } from '@/deck/types';

export const META_KEY = 'texugo_map_creator';
export const SCHEMA_VERSION = 1;
export const SCHEMA_URL = './schemas/texugo-map-creator-v1.schema.json';

/** How a source was added (decides the panels shown for its layers). */
export type SourceKind =
  | 'geojson-url'
  | 'geojson-file'
  | 'vector-xyz'
  | 'tilejson'
  | 'pmtiles'
  | 'flatgeobuf'
  | 'geozarr'
  | 'cog'
  | 'raster-xyz'
  | 'wms'
  | 'ogcapi'
  | 'wfs'
  | 'arcgis-map'
  | 'arcgis-feature';

export const SOURCE_KINDS: readonly SourceKind[] = [
  'geojson-url',
  'geojson-file',
  'vector-xyz',
  'tilejson',
  'pmtiles',
  'flatgeobuf',
  'geozarr',
  'cog',
  'raster-xyz',
  'wms',
  'ogcapi',
  'wfs',
  'arcgis-map',
  'arcgis-feature',
];

/** An inner layer of a vector tile source (`source-layer`). */
export interface InnerLayer {
  id: string;
  /** Attribute names → type ('Number', 'String', 'Boolean'), when the source says. */
  fields?: Record<string, string>;
}

/** `metadata.texugo_map_creator.sources[sourceId]`. */
export interface SourceInfo {
  kind: SourceKind;
  title: string;
  /** The address the user gave (service, file or tile template). */
  url?: string;
  /** Service details: WMS/WFS layer names, OGC API collection, ArcGIS layer ids, limits… */
  params?: Record<string, string | number | boolean>;
  /** Lon/lat [west, south, east, north], when known ("Zoom to layer"). */
  extent?: [number, number, number, number];
  /** Vector tiles: the inner layers. */
  inner_layers?: InnerLayer[];
  /** WMS: one legend image per layer (LegendURL or GetLegendGraphic). */
  legends?: SourceLegend[];
  /** GeoJSON and FlatGeobuf: how many features the data had when it was added. */
  feature_count?: number;
  /**
   * Large GeoJSON and FlatGeobuf, and GeoZarr and COG without overviews: below its layers' lowest minzoom the
   * map draws only the extent (a derived rectangle, see src/document/compile.ts). `minzoom` is the zoom the
   * layers were given when the source was added.
   */
  overview?: { minzoom: number };
}

/** A legend image of a map service layer. */
export interface SourceLegend {
  /** The service layer name. */
  layer: string;
  title: string;
  /** The legend image address. */
  url: string;
}

/** `metadata.texugo_map_creator` on the style. */
export interface MapMeta {
  schema_version: number;
  title?: string;
  description?: string;
  sources?: Record<string, SourceInfo>;
  deck?: DeckLayerSpec[];
}

export function mapMetaOf(style: StyleSpecification): MapMeta {
  const m = (style.metadata as Record<string, unknown> | undefined)?.[META_KEY];
  return m && typeof m === 'object'
    ? { schema_version: SCHEMA_VERSION, ...(m as Partial<MapMeta>) }
    : { schema_version: SCHEMA_VERSION };
}

export function withMapMeta(
  style: StyleSpecification,
  fn: (m: MapMeta) => MapMeta,
): StyleSpecification {
  const metadata = (style.metadata ?? {}) as Record<string, unknown>;
  return { ...style, metadata: { ...metadata, [META_KEY]: fn(mapMetaOf(style)) } };
}

export function sourceInfoOf(style: StyleSpecification, sourceId: string): SourceInfo | null {
  return mapMetaOf(style).sources?.[sourceId] ?? null;
}

export function deckLayersOf(style: StyleSpecification): DeckLayerSpec[] {
  return mapMetaOf(style).deck ?? [];
}

/** True for kinds whose features are GeoJSON the app can read (stats, fields, deck.gl). */
export function isGeoJsonKind(kind: SourceKind | undefined): boolean {
  return (
    kind === 'geojson-url' ||
    kind === 'geojson-file' ||
    kind === 'ogcapi' ||
    kind === 'wfs' ||
    kind === 'arcgis-feature'
  );
}

export function isVectorTileKind(kind: SourceKind | undefined): boolean {
  return (
    kind === 'vector-xyz' || kind === 'tilejson' || kind === 'pmtiles' || kind === 'flatgeobuf'
  );
}

/** A short random id with a prefix: `lyr_1a2b3c4d`. */
export function newId(prefix: string): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return prefix + '_' + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}
