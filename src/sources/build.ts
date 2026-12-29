/**
 * Turn what the user typed (a URL, a file, a service address) into a MapLibre source
 * plus the details the composer keeps in `metadata.texugo_map_creator.sources`.
 *
 * Every source is self-describing in the exported style: GeoJSON by URL or inline,
 * OGC API Features and WFS as GeoJSON request URLs, tiles by template or TileJSON,
 * PMTiles through the `pmtiles://` protocol, FlatGeobuf through `flatgeobuf://` tiles
 * (src/sources/flatgeobuf), GeoZarr and COG through `geozarr://` and
 * `cog://` tiles (src/sources/raster), WMS as a GetMap tile template, ArcGIS map services
 * as tile or export templates and ArcGIS feature layers as GeoJSON query URLs.
 * All requests come from the browser, so services must allow cross-origin use (CORS).
 */
import type { RasterSourceSpecification, SourceSpecification } from 'maplibre-gl';
import { PMTiles } from 'pmtiles';

import { asCollection, fetchGeoJson, MAX_BROWSER_BYTES, probeSize } from '@/data/features';
import { newId, type InnerLayer, type SourceInfo, type SourceLegend } from '@/document/meta';
import type { AddableSource, NewLayer } from '@/features/composer/styleModel';
import i18n from '@/i18n';
import type { GeoCollection } from '@/map/types';
import { DEFAULT_RASTER_RAMP, getRamp } from '@/symbology/ramps';

import {
  arcgisAttribution,
  arcgisExtent,
  arcgisLayers,
  arcgisTileGrid,
  arcgisTitle,
  parseArcgisUrl,
  serviceErrorOf,
  type ArcgisAddress,
  type ArcgisLayer,
  type ArcgisTileGrid,
} from './arcgis';
import { SourceError } from './error';
import { flatgeobufTiles, SOURCE_LAYER } from './flatgeobuf/url';
import { extentOf, geometryKinds, layersFor } from './geojson';
import { DEFAULT_OVERVIEW_THRESHOLD, extentCenter, overviewZoom } from './overview';
import { RasterError } from './raster/error';
import { openRaster, rasterTiles, type RasterFormat } from './raster/formats';
import type { RasterDataset, RasterSpec, Variable } from './raster/model';

type Extent = [number, number, number, number];

export { SourceError };

/**
 * MapLibre layers can't draw GeoJSON with more features than this: the browser
 * freezes for minutes while MapLibre loads it (measured in Chrome: 1,000,000 points
 * load in about 14 s, 1,500,000 never finish). deck.gl draws such data fine.
 */
export const MAX_MAPLIBRE_FEATURES = 1_000_000;

/**
 * A GeoJSON URL with more than MAX_MAPLIBRE_FEATURES features: not added as a
 * MapLibre layer. Carries what's needed to draw it with deck.gl instead (the data
 * itself stays in the download cache).
 */
export class TooManyFeaturesError extends SourceError {
  constructor(
    readonly href: string,
    readonly info: SourceInfo,
    /** True when every feature is a point (a scatterplot can draw it). */
    readonly points: boolean,
  ) {
    super(
      i18n.t(
        'This dataset has {{features}} features, more than map layers can draw in a browser (about {{max}}). Draw it with deck.gl, which handles millions of points, or convert it to PMTiles.',
        {
          features: (info.feature_count ?? 0).toLocaleString(i18n.language),
          max: MAX_MAPLIBRE_FEATURES.toLocaleString(i18n.language),
        },
      ),
    );
  }
}

/** Default feature limit for OGC API Features, WFS and ArcGIS requests. */
export const DEFAULT_FEATURE_LIMIT = 1000;

function absolute(url: string): string {
  try {
    return new URL(url.trim(), location.href).href;
  } catch {
    throw new SourceError(`Not a valid URL: ${url}`);
  }
}

function titleFromUrl(url: string): string {
  try {
    const u = new URL(url);
    const last = u.pathname.split('/').filter(Boolean).pop() ?? u.hostname;
    return decodeURIComponent(last).replace(/\.(geo)?json$/i, '') || u.hostname;
  } catch {
    return url;
  }
}

async function getJson(url: string): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { Accept: 'application/json' } });
  } catch {
    throw new SourceError(
      `Could not reach ${url} (the server may be down or not allow cross-origin requests).`,
    );
  }
  if (!res.ok) throw new SourceError(`${url} answered ${res.status} ${res.statusText}`.trim());
  let json: Record<string, unknown>;
  try {
    json = (await res.json()) as Record<string, unknown>;
  } catch {
    throw new SourceError(`${url} did not answer with JSON.`);
  }
  const error = serviceErrorOf(json);
  if (error) throw new SourceError(i18n.t('The service answered: {{error}}', { error }));
  return json;
}

async function getXml(url: string): Promise<Document> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new SourceError(
      `Could not reach ${url} (the server may be down or not allow cross-origin requests).`,
    );
  }
  if (!res.ok) throw new SourceError(`${url} answered ${res.status} ${res.statusText}`.trim());
  const doc = new DOMParser().parseFromString(await res.text(), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) {
    throw new SourceError(`${url} did not answer with XML capabilities.`);
  }
  const ex = byTag(doc, 'ExceptionText')[0] ?? byTag(doc, 'ServiceException')[0];
  if (ex) throw new SourceError(ex.textContent?.trim() || 'The service reported an error.');
  return doc;
}

function unionOf(extents: Extent[]): Extent {
  return extents.reduce((a, b) => [
    Math.min(a[0], b[0]),
    Math.min(a[1], b[1]),
    Math.max(a[2], b[2]),
    Math.max(a[3], b[3]),
  ]);
}

function geojsonSource(
  id: string,
  data: string | GeoCollection,
  info: SourceInfo,
  layers: NewLayer[],
) {
  const source: SourceSpecification = { type: 'geojson', data: data as never };
  return { id, source, info, layers } satisfies AddableSource;
}

// --- GeoJSON ----------------------------------------------------------------------------

export interface GeoJsonOptions {
  /**
   * With at least this many features the layers start at a zoom level where the screen
   * holds a manageable number of them, and the map draws the extent below it.
   */
  overviewThreshold?: number;
  /** URLs with more features are refused for map layers (default MAX_MAPLIBRE_FEATURES). */
  maxFeatures?: number;
}

/**
 * What the source info records about a collection's size: extent, feature count,
 * and an overview (the zoom its layers start at) when it has `threshold` features or more.
 */
export function sizeInfo(
  fc: GeoCollection,
  threshold = DEFAULT_OVERVIEW_THRESHOLD,
): Pick<SourceInfo, 'extent' | 'feature_count' | 'overview'> {
  const count = fc.features.length;
  const extent = extentOf(fc);
  const minzoom = extent && count >= threshold ? overviewZoom(count, extent) : 0;
  return {
    ...(extent ? { extent } : {}),
    feature_count: count,
    ...(minzoom ? { overview: { minzoom } } : {}),
  };
}

/** The source info and layers for a parsed collection, with an overview when it is large. */
function geojsonParts(
  fc: GeoCollection,
  info: SourceInfo,
  opts: GeoJsonOptions,
): { info: SourceInfo; layers: NewLayer[] } {
  const size = sizeInfo(fc, opts.overviewThreshold);
  const minzoom = size.overview?.minzoom;
  return {
    info: { ...info, ...size },
    layers: layersFor(fc).map((l) => (minzoom ? { ...l, minzoom } : l)),
  };
}

/** True for the errors a browser gives when data is too big to hold in memory. */
function tooBig(e: unknown): boolean {
  return (
    e instanceof RangeError ||
    (e instanceof Error && /string length|out of memory|allocation|too large/i.test(e.message))
  );
}

/** Download and read a GeoJSON URL, with errors worded for the user. */
export async function loadGeoJson(href: string): Promise<GeoCollection> {
  let fc: GeoCollection;
  try {
    fc = await fetchGeoJson(href);
  } catch (e) {
    // A huge file often fails as a bare network error: ask the server for its size.
    const size = tooBig(e) ? null : await probeSize(href);
    if (tooBig(e) || (size !== null && size > MAX_BROWSER_BYTES)) {
      throw new SourceError(
        i18n.t(
          'The file is too large for the browser to read. Convert it to PMTiles (with tippecanoe or Planetiler) and add it as vector tiles.',
        ),
      );
    }
    throw new SourceError(
      `Could not load ${href}: ${e instanceof Error ? e.message : String(e)} (the server must allow cross-origin requests).`,
    );
  }
  if (!fc.features.length) throw new SourceError(i18n.t('The file has no features.'));
  return fc;
}

export async function geojsonFromUrl(
  url: string,
  title?: string,
  opts: GeoJsonOptions = {},
): Promise<AddableSource> {
  const href = absolute(url);
  const fc = await loadGeoJson(href);
  const { info, layers } = geojsonParts(
    fc,
    { kind: 'geojson-url', title: title?.trim() || titleFromUrl(href), url: href },
    opts,
  );
  if (fc.features.length > (opts.maxFeatures ?? MAX_MAPLIBRE_FEATURES)) {
    const kinds = geometryKinds(fc);
    throw new TooManyFeaturesError(href, info, kinds.length === 1 && kinds[0] === 'point');
  }
  return geojsonSource(newId('src'), href, info, layers);
}

/**
 * Files larger than this are refused. Their data is embedded in the map, and the
 * draft autosaved in this browser (localStorage, about 5 MB) must still fit.
 */
export const MAX_INLINE_BYTES = 5 * 1024 * 1024;

/** A source whose data is kept inside the map. */
export function inlineSource(
  fc: GeoCollection,
  about: SourceInfo,
  opts: GeoJsonOptions = {},
): AddableSource {
  const { info, layers } = geojsonParts(fc, about, opts);
  return geojsonSource(newId('src'), fc, info, layers);
}

export async function geojsonFromFile(
  file: File,
  opts: GeoJsonOptions = {},
): Promise<AddableSource> {
  if (file.size > MAX_INLINE_BYTES) {
    throw new SourceError(
      i18n.t('The file is {{size}} MB, larger than 5 MB: host it and add it by URL instead.', {
        size: (file.size / 1024 / 1024).toFixed(1),
      }),
    );
  }
  let fc: GeoCollection;
  try {
    fc = asCollection(JSON.parse(await file.text()));
  } catch {
    throw new SourceError(i18n.t('The file is not valid JSON.'));
  }
  if (!fc.features.length) throw new SourceError(i18n.t('The file has no GeoJSON features.'));
  return inlineSource(
    fc,
    { kind: 'geojson-file', title: file.name.replace(/\.(geo)?json$/i, '') },
    opts,
  );
}

// --- vector and raster tiles -------------------------------------------------------------

export interface TileOptions {
  title?: string;
  minzoom?: number;
  maxzoom?: number;
  attribution?: string;
}

/** XYZ vector tiles: one style layer per inner layer (drawn as `type`). */
export function vectorXyz(
  template: string,
  innerLayers: { id: string; type: 'circle' | 'line' | 'fill' }[],
  opts: TileOptions = {},
): AddableSource {
  if (!/\{z\}/.test(template)) throw new SourceError('The tile URL needs {z}, {x} and {y}.');
  if (!innerLayers.length) throw new SourceError('Give at least one source layer name.');
  const tiles = [template.trim()];
  return {
    id: newId('src'),
    source: {
      type: 'vector',
      tiles,
      minzoom: opts.minzoom ?? 0,
      maxzoom: opts.maxzoom ?? 14,
      ...(opts.attribution ? { attribution: opts.attribution } : {}),
    },
    info: {
      kind: 'vector-xyz',
      title: opts.title?.trim() || titleFromUrl(template.replace(/\{.*$/, '')),
      url: template.trim(),
      inner_layers: innerLayers.map((l) => ({ id: l.id })),
    },
    layers: innerLayers.map((l) => ({ type: l.type, source_layer: l.id })),
  };
}

export function rasterXyz(
  template: string,
  opts: TileOptions & { tileSize?: number } = {},
): AddableSource {
  if (!/\{z\}|\{bbox-epsg-3857\}|\{quadkey\}/.test(template)) {
    throw new SourceError('The tile URL needs {z}, {x} and {y} (or {bbox-epsg-3857}).');
  }
  return {
    id: newId('src'),
    source: {
      type: 'raster',
      tiles: [template.trim()],
      tileSize: opts.tileSize ?? 256,
      minzoom: opts.minzoom ?? 0,
      maxzoom: opts.maxzoom ?? 22,
      ...(opts.attribution ? { attribution: opts.attribution } : {}),
    },
    info: {
      kind: 'raster-xyz',
      title: opts.title?.trim() || titleFromUrl(template.replace(/\{.*$/, '')),
      url: template.trim(),
    },
    layers: [{ type: 'raster' }],
  };
}

interface VectorLayerMeta {
  id: string;
  fields?: Record<string, string>;
  geometry_type?: string;
}

function innerLayersOf(meta: unknown): InnerLayer[] {
  const vl = (meta as { vector_layers?: VectorLayerMeta[] } | null)?.vector_layers;
  return Array.isArray(vl)
    ? vl
        .filter((l) => typeof l?.id === 'string')
        .map((l) => ({ id: l.id, ...(l.fields ? { fields: l.fields } : {}) }))
    : [];
}

/** Guess how to draw an inner layer from TileStats or its name. */
function guessType(meta: unknown, id: string): 'circle' | 'line' | 'fill' {
  const stats = (
    meta as { tilestats?: { layers?: { layer: string; geometry?: string }[] } } | null
  )?.tilestats?.layers?.find((l) => l.layer === id)?.geometry;
  if (stats) return /point/i.test(stats) ? 'circle' : /line/i.test(stats) ? 'line' : 'fill';
  if (/road|street|rail|river|line|transport|boundary|path|waterway/i.test(id)) return 'line';
  if (/poi|place|label|point|housenumber|stop/i.test(id)) return 'circle';
  return 'fill';
}

function boundsOf(b: unknown): Extent | undefined {
  return Array.isArray(b) && b.length === 4 && b.every((n) => typeof n === 'number')
    ? (b as Extent)
    : undefined;
}

export async function tileJson(url: string, title?: string): Promise<AddableSource> {
  const href = absolute(url);
  const tj = await getJson(href);
  const inner = innerLayersOf(tj);
  const extent = boundsOf(tj.bounds);
  const name = title?.trim() || (typeof tj.name === 'string' ? tj.name : titleFromUrl(href));
  if (!Array.isArray(tj.tiles))
    throw new SourceError('This is not a TileJSON document (no "tiles").');
  const vector = inner.length > 0 || tj.format === 'pbf';
  return {
    id: newId('src'),
    source: vector ? { type: 'vector', url: href } : { type: 'raster', url: href, tileSize: 256 },
    info: {
      kind: 'tilejson',
      title: name,
      url: href,
      ...(extent ? { extent } : {}),
      ...(vector ? { inner_layers: inner } : {}),
    },
    layers: vector
      ? inner.map((l) => ({ type: guessType(tj, l.id), source_layer: l.id }))
      : [{ type: 'raster' }],
  };
}

const PMTILES_RASTER = new Set([2, 3, 4, 6]); // png, jpeg, webp, avif

export async function pmtilesSource(url: string, title?: string): Promise<AddableSource> {
  const href = absolute(url.replace(/^pmtiles:\/\//, ''));
  let header;
  let meta: unknown;
  try {
    const file = new PMTiles(href);
    header = await file.getHeader();
    meta = await file.getMetadata();
  } catch (e) {
    throw new SourceError(
      `Could not read the PMTiles file: ${e instanceof Error ? e.message : String(e)} (the server must allow cross-origin range requests).`,
    );
  }
  const extent: Extent = [header.minLon, header.minLat, header.maxLon, header.maxLat];
  const name =
    title?.trim() ||
    (typeof (meta as { name?: unknown })?.name === 'string'
      ? (meta as { name: string }).name
      : titleFromUrl(href).replace(/\.pmtiles$/i, ''));
  const attribution = (meta as { attribution?: unknown })?.attribution;
  const common = {
    url: `pmtiles://${href}`,
    minzoom: header.minZoom,
    maxzoom: header.maxZoom,
    ...(typeof attribution === 'string' ? { attribution } : {}),
  };
  if (PMTILES_RASTER.has(header.tileType)) {
    return {
      id: newId('src'),
      source: { type: 'raster', tileSize: 256, ...common },
      info: { kind: 'pmtiles', title: name, url: href, extent },
      layers: [{ type: 'raster' }],
    };
  }
  const inner = innerLayersOf(meta);
  if (!inner.length) throw new SourceError('The PMTiles file lists no vector layers.');
  return {
    id: newId('src'),
    source: { type: 'vector', ...common },
    info: { kind: 'pmtiles', title: name, url: href, extent, inner_layers: inner },
    layers: inner.map((l) => ({ type: guessType(meta, l.id), source_layer: l.id })),
  };
}

// --- Files read by parts (FlatGeobuf, GeoZarr, COG) --------------------------------------

/** Run something that reads a remote file, with errors worded for the user. */
async function reading<T>(url: string, read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (e) {
    if (e instanceof RasterError) throw new SourceError(e.message);
    throw new SourceError(
      `Could not read ${url}: ${e instanceof Error ? e.message : String(e)} (the server must allow cross-origin requests, including ranges).`,
    );
  }
}

/** What the attribute types of FlatGeobuf are in a vector tile; binary ones are left out. */
const fieldType = (type: number): string | null =>
  type === 14 ? null : type === 2 ? 'Boolean' : type > 10 ? 'String' : 'Number';

const collection = (features: unknown[]) =>
  ({ type: 'FeatureCollection', features }) as GeoCollection;

/** A FlatGeobuf file by URL, drawn as vector tiles that are cut from the parts in view. */
export async function flatgeobufSource(
  url: string,
  title?: string,
): Promise<{
  added: AddableSource;
  skipped: 0;
  approximate: boolean;
  /** Where there is data: the middle of the extent can be empty. */
  place: [number, number] | null;
}> {
  const href = absolute(url);
  return reading(href, async () => {
    const { MAX_TILE_ZOOM, dataset, minZoomOf } = await import('./flatgeobuf');
    const ds = await dataset(href);
    const { header, extent } = ds;
    // 1 to 6: Point, LineString, Polygon and their Multi versions. Others: look at some.
    const one = (['circle', 'line', 'fill'] as const)[(header.geometryType - 1) % 3];
    const features = one && header.geometryType <= 6 ? [] : await ds.sample(40);
    const layers = features.length ? layersFor(collection(features)) : [];
    if (one && header.geometryType <= 6) layers.push({ type: one });
    if (!layers.length) {
      throw new RasterError('The file has no points, lines or polygons that can be drawn.');
    }
    const minzoom = await minZoomOf(ds);
    const middle = minzoom ? extentOf(collection((await ds.sample(2)).slice(-1))) : undefined;
    const [w, s, e, n] = extent;
    const wide = w < -180 || e > 180;
    const columns = (header.columns ?? []).flatMap((c) => {
      const type = fieldType(c.type);
      return type ? [[c.name, type]] : [];
    });
    return {
      added: {
        id: newId('src'),
        source: {
          type: 'vector',
          tiles: [flatgeobufTiles(href)],
          bounds: [wide ? -180 : w, Math.max(s, -85.0511), wide ? 180 : e, Math.min(n, 85.0511)],
          ...(minzoom ? { minzoom } : {}),
          maxzoom: MAX_TILE_ZOOM,
        },
        info: {
          kind: 'flatgeobuf',
          title: title?.trim() || titleFromUrl(href).replace(/\.fgb$/i, ''),
          url: href,
          extent,
          feature_count: header.featuresCount,
          inner_layers: [
            { id: SOURCE_LAYER, fields: Object.fromEntries(columns) as Record<string, string> },
          ],
          ...(minzoom ? { overview: { minzoom } } : {}),
        },
        layers: layers.map((l) => ({
          ...l,
          source_layer: SOURCE_LAYER,
          ...(minzoom ? { minzoom } : {}),
        })),
      },
      skipped: 0,
      approximate: ds.approximate,
      place: middle ? extentCenter(middle) : null,
    };
  });
}

/** Open a GeoZarr store, group or array, or a COG file. */
export async function rasterDataset(format: RasterFormat, url: string): Promise<RasterDataset> {
  const href = format === 'cog' ? absolute(url) : absolute(url).replace(/\/+$/, '');
  return reading(href, () => openRaster(format, href));
}

/** A range that shows most values of these variables. */
export async function rasterRange(
  ds: RasterDataset,
  variables: string[],
  select?: RasterSpec['select'],
): Promise<[number, number]> {
  return reading(ds.url, async () =>
    (await import('./raster/render')).suggestRange(ds, variables, select),
  );
}

/** The raster source that draws `spec`. */
export async function rasterSourceOf(
  format: RasterFormat,
  ds: RasterDataset,
  spec: RasterSpec,
): Promise<{ source: RasterSourceSpecification; variables: Variable[] }> {
  return reading(ds.url, async () => {
    const { zoomRange } = await import('./raster/render');
    const variables = await Promise.all(spec.variables.map((v) => ds.variable(v)));
    const zooms = variables.map(zoomRange);
    const [w, s, e, n] = unionOf(variables.map((v) => v.extent));
    const minzoom = Math.max(...zooms.map((z) => z.minzoom));
    return {
      variables,
      source: {
        type: 'raster',
        tiles: [rasterTiles(format, spec)],
        tileSize: 256,
        bounds: [w, Math.max(s, -85.0511), e, Math.min(n, 85.0511)],
        ...(minzoom ? { minzoom } : {}),
        maxzoom: Math.max(minzoom, ...zooms.map((z) => z.maxzoom)),
      },
    };
  });
}

/** What to draw: one variable (ramp, or the file's own colours) or three (RGB). */
export type RasterView = Pick<RasterSpec, 'variables' | 'palette'>;

/** A full spec for a view, with its range of values and its colours. */
export async function rasterSpec(
  ds: RasterDataset,
  { variables, palette }: RasterView,
  { ramp = DEFAULT_RASTER_RAMP, select }: Pick<RasterSpec, 'ramp' | 'select'> = {},
): Promise<RasterSpec> {
  const base = { url: ds.url, variables, ...(select ? { select } : {}) };
  if (palette) return { ...base, range: [0, 255], palette };
  if (variables.length === 3) {
    return { ...base, range: ds.rgbRange ?? (await rasterRange(ds, variables, select)) };
  }
  const { name, colors } = getRamp(ramp);
  return {
    ...base,
    range: await rasterRange(ds, variables, select),
    ramp: name,
    colors: [...colors],
  };
}

/** A new source and layer that draw this view. */
export async function rasterSource(
  format: RasterFormat,
  ds: RasterDataset,
  view: RasterView,
  title?: string,
): Promise<AddableSource> {
  const { source, variables } = await rasterSourceOf(format, ds, await rasterSpec(ds, view));
  const { minzoom } = source;
  const name = titleFromUrl(ds.url).replace(/\.(zarr|tiff?)$/i, '');
  const only = variables.length === 1 ? variables[0] : undefined;
  const part =
    format === 'geozarr'
      ? only?.name
      : ds.variables.length > 1 && only
        ? only.title === only.name
          ? i18n.t('Band {{band}}', { band: only.name })
          : only.title
        : undefined;
  return {
    id: newId('src'),
    source,
    info: {
      kind: format,
      title: title?.trim() || (part && part !== '.' ? `${name} · ${part}` : name),
      url: ds.url,
      extent: unionOf(variables.map((v) => v.extent)),
      ...(minzoom ? { overview: { minzoom } } : {}),
    },
    layers: [
      {
        type: 'raster',
        ...(minzoom ? { minzoom } : {}),
        // The file's colours stand for classes: blending two gives a class that isn't there.
        ...(view.palette ? { nearest: true } : {}),
      },
    ],
  };
}

// --- OGC services -----------------------------------------------------------------------

function byTag(node: Document | Element, name: string): Element[] {
  return [...node.getElementsByTagNameNS('*', name)];
}

function childText(el: Element, name: string): string {
  for (const c of el.children) if (c.localName === name) return c.textContent?.trim() ?? '';
  return '';
}

function serviceUrl(base: string, params: Record<string, string>): string {
  const u = new URL(absolute(base));
  // Drop the parameters we set ourselves (any case), keep the rest (e.g. map=…).
  const ours = new Set(Object.keys(params).map((k) => k.toLowerCase()));
  for (const k of [...u.searchParams.keys()])
    if (ours.has(k.toLowerCase())) u.searchParams.delete(k);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.href;
}

/** A WMS style of a layer, with its legend image when the service lists one. */
export interface ServiceStyle {
  name: string;
  title: string;
  /** `<LegendURL><OnlineResource xlink:href>`. */
  legend?: string;
}

export interface ServiceLayer {
  name: string;
  title: string;
  extent?: Extent;
  /** WMS: the layer's styles (the first is the default). */
  styles?: ServiceStyle[];
}

/** One legend image of a WMS source (`SourceInfo.legends`). */
export type ServiceLegend = SourceLegend;

function styleOf(el: Element): ServiceStyle | null {
  const name = childText(el, 'Name');
  if (!name) return null;
  const lu = [...el.children].find((c) => c.localName === 'LegendURL');
  const res = lu && [...lu.children].find((c) => c.localName === 'OnlineResource');
  const href =
    res?.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ??
    res?.getAttribute('xlink:href') ??
    null;
  return {
    name,
    title: childText(el, 'Title') || name,
    ...(href?.trim() ? { legend: href.trim() } : {}),
  };
}

/** A GetLegendGraphic request (most servers support it, even without LegendURL). */
export function wmsLegendUrl(base: string, version: string, layer: string, style = ''): string {
  return serviceUrl(base, {
    SERVICE: 'WMS',
    REQUEST: 'GetLegendGraphic',
    VERSION: version.startsWith('1.3') ? '1.3.0' : '1.1.1',
    LAYER: layer,
    ...(style ? { STYLE: style } : {}),
    FORMAT: 'image/png',
    SLD_VERSION: '1.1.0',
  });
}

/** The legend of a layer in a style: its LegendURL, or GetLegendGraphic. */
export function serviceLegendUrl(
  base: string,
  version: string,
  layer: ServiceLayer,
  style?: string,
): string {
  const s = layer.styles?.find((x) => x.name === style) ?? (style ? null : layer.styles?.[0]);
  return s?.legend ?? wmsLegendUrl(base, version, layer.name, style ?? '');
}

export interface WmsCapabilities {
  version: string;
  layers: ServiceLayer[];
}

export async function wmsCapabilities(url: string): Promise<WmsCapabilities> {
  const doc = await getXml(serviceUrl(url, { SERVICE: 'WMS', REQUEST: 'GetCapabilities' }));
  const version = doc.documentElement.getAttribute('version') ?? '1.3.0';
  const layers: ServiceLayer[] = [];
  for (const el of byTag(doc, 'Layer')) {
    const name = childText(el, 'Name');
    if (!name) continue;
    let extent: Extent | undefined;
    const ex = [...el.children].find((c) => c.localName === 'EX_GeographicBoundingBox');
    const ll = [...el.children].find((c) => c.localName === 'LatLonBoundingBox');
    if (ex) {
      const v = [
        'westBoundLongitude',
        'southBoundLatitude',
        'eastBoundLongitude',
        'northBoundLatitude',
      ].map((k) => Number(childText(ex, k)));
      if (v.every(Number.isFinite)) extent = v as Extent;
    } else if (ll) {
      const v = ['minx', 'miny', 'maxx', 'maxy'].map((k) => Number(ll.getAttribute(k)));
      if (v.every(Number.isFinite)) extent = v as Extent;
    }
    // Styles are inherited from the parent layers (WMS 1.3.0 §7.2.4.6.5).
    const styles: ServiceStyle[] = [];
    for (let p: Element | null = el; p && p.localName === 'Layer'; p = p.parentElement) {
      for (const c of p.children) {
        if (c.localName !== 'Style') continue;
        const s = styleOf(c);
        if (s && !styles.some((x) => x.name === s.name)) styles.push(s);
      }
    }
    layers.push({
      name,
      title: childText(el, 'Title') || name,
      ...(extent ? { extent } : {}),
      ...(styles.length ? { styles } : {}),
    });
  }
  if (!layers.length) throw new SourceError('The WMS lists no named layers.');
  return { version, layers };
}

/** A WMS as raster tiles: GetMap with the tile's Web Mercator box. */
export function wmsSource(
  url: string,
  version: string,
  layers: ServiceLayer[],
  opts: {
    title?: string;
    format?: string;
    transparent?: boolean;
    /** Layer name → style name (missing = the server's default style). */
    styles?: Record<string, string>;
  } = {},
): AddableSource {
  if (!layers.length) throw new SourceError('Pick at least one layer.');
  const v13 = version.startsWith('1.3');
  const ver = v13 ? '1.3.0' : '1.1.1';
  const styleNames = layers.map((l) => opts.styles?.[l.name] ?? '');
  const styles = styleNames.some(Boolean) ? styleNames.join(',') : '';
  const legends: ServiceLegend[] = layers.map((l, i) => ({
    layer: l.name,
    title: l.title,
    url: serviceLegendUrl(url, ver, l, styleNames[i] || undefined),
  }));
  const base = serviceUrl(url, {
    SERVICE: 'WMS',
    REQUEST: 'GetMap',
    VERSION: v13 ? '1.3.0' : '1.1.1',
    LAYERS: layers.map((l) => l.name).join(','),
    STYLES: styles,
    FORMAT: opts.format ?? 'image/png',
    TRANSPARENT: opts.transparent === false ? 'FALSE' : 'TRUE',
    [v13 ? 'CRS' : 'SRS']: 'EPSG:3857',
    WIDTH: '256',
    HEIGHT: '256',
  });
  // The placeholder must stay unencoded for MapLibre to fill it in.
  const tile = `${base}&BBOX={bbox-epsg-3857}`;
  const extents = layers.map((l) => l.extent).filter((e): e is Extent => !!e);
  const extent = extents.length ? unionOf(extents) : undefined;
  return {
    id: newId('src'),
    source: { type: 'raster', tiles: [tile], tileSize: 256 },
    info: {
      kind: 'wms',
      title: opts.title?.trim() || layers.map((l) => l.title).join(', '),
      url: absolute(url),
      params: {
        layers: layers.map((l) => l.name).join(','),
        version: ver,
        ...(styles ? { styles } : {}),
      },
      legends,
      ...(extent ? { extent } : {}),
    },
    layers: [{ type: 'raster' }],
  };
}

export interface OgcCollection extends ServiceLayer {
  /** The GeoJSON items URL. */
  items: string;
}

interface OgcLink {
  rel?: string;
  type?: string;
  href?: string;
}

function itemsLink(collection: { id: string; links?: OgcLink[] }, base: string): string {
  const links = collection.links ?? [];
  const items =
    links.find((l) => l.rel === 'items' && /geo\+json/.test(l.type ?? '')) ??
    links.find((l) => l.rel === 'items');
  if (items?.href) return new URL(items.href, base).href;
  return new URL(
    `collections/${encodeURIComponent(collection.id)}/items`,
    base.replace(/\/?$/, '/'),
  ).href;
}

/** The collections of an OGC API Features service (landing page or /collections URL). */
export async function ogcCollections(url: string): Promise<OgcCollection[]> {
  const href = absolute(url).replace(/\?.*$/, '');
  const single = /\/collections\/[^/]+\/?$/.test(href);
  const root = single
    ? href.replace(/\/collections\/[^/]+\/?$/, '/')
    : href.replace(/\/collections\/?$/, '/');
  const listUrl = single ? href : new URL('collections', root.replace(/\/?$/, '/')).href;
  const json = await getJson(`${listUrl}?f=json`);
  const list = (single ? [json] : (json.collections as unknown[])) ?? [];
  if (!Array.isArray(list) || !list.length)
    throw new SourceError('The service lists no collections.');
  return list
    .filter(
      (
        c,
      ): c is {
        id: string;
        title?: string;
        links?: OgcLink[];
        extent?: { spatial?: { bbox?: number[][] } };
      } => typeof (c as { id?: unknown })?.id === 'string',
    )
    .map((c) => {
      const extent = boundsOf(c.extent?.spatial?.bbox?.[0]);
      return {
        name: c.id,
        title: c.title || c.id,
        items: itemsLink(c, root),
        ...(extent ? { extent } : {}),
      };
    });
}

async function sampleLayers(
  url: string,
): Promise<{ fc: GeoCollection; layers: NewLayer[]; extent?: Extent }> {
  try {
    const fc = await fetchGeoJson(url);
    const extent = extentOf(fc);
    return { fc, layers: layersFor(fc), ...(extent ? { extent } : {}) };
  } catch (e) {
    throw new SourceError(
      `Could not load the features: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
}

export async function ogcSource(
  service: string,
  c: OgcCollection,
  limit = DEFAULT_FEATURE_LIMIT,
): Promise<AddableSource> {
  const u = new URL(c.items);
  u.searchParams.set('f', 'json');
  u.searchParams.set('limit', String(limit));
  const data = u.href;
  const { layers, extent } = await sampleLayers(data);
  return geojsonSource(
    newId('src'),
    data,
    {
      kind: 'ogcapi',
      title: c.title,
      url: absolute(service),
      params: { collection: c.name, limit },
      ...((extent ?? c.extent) ? { extent: extent ?? c.extent } : {}),
    },
    layers,
  );
}

export interface WfsCapabilities {
  version: string;
  layers: ServiceLayer[];
}

export async function wfsCapabilities(url: string): Promise<WfsCapabilities> {
  const doc = await getXml(serviceUrl(url, { SERVICE: 'WFS', REQUEST: 'GetCapabilities' }));
  const version = doc.documentElement.getAttribute('version') ?? '2.0.0';
  const layers: ServiceLayer[] = [];
  for (const el of byTag(doc, 'FeatureType')) {
    const name = childText(el, 'Name');
    if (!name) continue;
    let extent: Extent | undefined;
    const wgs = [...el.children].find((c) => c.localName === 'WGS84BoundingBox');
    if (wgs) {
      const lc = childText(wgs, 'LowerCorner').split(/\s+/).map(Number);
      const uc = childText(wgs, 'UpperCorner').split(/\s+/).map(Number);
      const v = [lc[0], lc[1], uc[0], uc[1]];
      if (v.every((n) => Number.isFinite(n))) extent = v as Extent;
    }
    layers.push({ name, title: childText(el, 'Title') || name, ...(extent ? { extent } : {}) });
  }
  if (!layers.length) throw new SourceError('The WFS lists no feature types.');
  return { version, layers };
}

/**
 * A WFS feature type as GeoJSON (WFS 1.1.0 GetFeature, EPSG:4326 in lon/lat order,
 * `outputFormat=application/json`; GeoServer, MapServer and QGIS Server support it).
 */
export async function wfsSource(
  url: string,
  layer: ServiceLayer,
  limit = DEFAULT_FEATURE_LIMIT,
): Promise<AddableSource> {
  const data = serviceUrl(url, {
    SERVICE: 'WFS',
    VERSION: '1.1.0',
    REQUEST: 'GetFeature',
    TYPENAME: layer.name,
    OUTPUTFORMAT: 'application/json',
    SRSNAME: 'EPSG:4326',
    MAXFEATURES: String(limit),
  });
  const { layers, extent } = await sampleLayers(data);
  return geojsonSource(
    newId('src'),
    data,
    {
      kind: 'wfs',
      title: layer.title,
      url: absolute(url),
      params: { typename: layer.name, limit },
      ...((extent ?? layer.extent) ? { extent: extent ?? layer.extent } : {}),
    },
    layers,
  );
}

// --- ArcGIS services --------------------------------------------------------------------

export interface ArcgisService {
  address: ArcgisAddress;
  title: string;
  /** Map services: every layer. Feature services: those that can be queried. */
  layers: ArcgisLayer[];
  /** The layers to start with: the one in the address, or those the service draws. */
  initial: string[];
  /** Set when the map service is drawn from its cached tiles, which hold all its layers. */
  tiles?: ArcgisTileGrid;
  extent?: Extent;
  attribution?: string;
}

const tokenParam = ({ token }: ArcgisAddress): Record<string, string> => (token ? { token } : {});

/**
 * Read an ArcGIS service, to draw it as a map (MapServer only) or to load the features of
 * a layer (FeatureServer, or MapServer: both answer the same query).
 */
export async function arcgisService(url: string, use: 'map' | 'features'): Promise<ArcgisService> {
  const address = parseArcgisUrl(absolute(url));
  if (!address) {
    throw new SourceError(
      i18n.t(
        'This is not the address of an ArcGIS MapServer or FeatureServer (…/rest/services/…/MapServer).',
      ),
    );
  }
  if (use === 'map' && address.type === 'FeatureServer') {
    throw new SourceError(
      i18n.t('This is a FeatureServer, which has no images. Add it in the tab “{{tab}}”.', {
        tab: i18n.t('Feature services'),
      }),
    );
  }
  const json = await getJson(serviceUrl(address.root, { ...tokenParam(address), f: 'json' }));
  const layers = arcgisLayers(json).filter((l) => use === 'map' || l.features);
  const { layerId } = address;
  const named = layers.filter(
    (l) => layerId !== undefined && (l.name === layerId || l.groups.includes(layerId)),
  );
  // Services published as tiles only can't draw anything else.
  const draws = typeof json.capabilities !== 'string' || /\bMap\b/.test(json.capabilities);
  const grid = use === 'map' ? arcgisTileGrid(json) : null;
  const tiles = grid && (!named.length || !draws) ? grid : null;
  if (use === 'map' && !tiles && !draws) {
    throw new SourceError(
      i18n.t('This service only has tiles, on a grid that web maps cannot use.'),
    );
  }
  if (!layers.length && !tiles) throw new SourceError(i18n.t('The service lists no layers.'));
  const extent = await arcgisExtent(json.fullExtent);
  const attribution = arcgisAttribution(json);
  return {
    address,
    title: arcgisTitle(address.root, json),
    layers,
    initial: (named.length ? named : layers.filter((l) => l.visible)).map((l) => l.name),
    ...(tiles ? { tiles } : {}),
    ...(extent ? { extent } : {}),
    ...(attribution ? { attribution } : {}),
  };
}

/** An ArcGIS map service as raster tiles: its cache, or an image drawn for each tile. */
export function arcgisMapSource(
  service: ArcgisService,
  ids: string[],
  opts: { title?: string } = {},
): AddableSource {
  const { address, tiles, extent, attribution } = service;
  const picked = service.layers.filter((l) => ids.includes(l.name));
  if (!tiles && !picked.length) throw new SourceError('Pick at least one layer.');
  // The placeholders must stay unencoded for MapLibre to fill them in.
  let template: string;
  if (tiles) {
    template = `${address.root}/tile/{z}/{y}/{x}${
      address.token ? `?${new URLSearchParams(tokenParam(address))}` : ''
    }`;
  } else {
    const asDrawn = service.layers.every((l) => l.visible === ids.includes(l.name));
    const base = serviceUrl(`${address.root}/export`, {
      ...tokenParam(address),
      bboxSR: '3857',
      imageSR: '3857',
      size: '256,256',
      format: 'png32',
      transparent: 'true',
      ...(asDrawn ? {} : { layers: `show:${picked.map((l) => l.name).join(',')}` }),
      f: 'image',
    });
    template = `${base}&bbox={bbox-epsg-3857}`;
  }
  const only = !tiles && picked.length === 1 ? picked[0] : undefined;
  return {
    id: newId('src'),
    source: {
      type: 'raster',
      tiles: [template],
      tileSize: tiles?.tileSize ?? 256,
      ...(tiles ? { minzoom: tiles.minzoom, maxzoom: tiles.maxzoom } : {}),
      ...(attribution ? { attribution } : {}),
    },
    info: {
      kind: 'arcgis-map',
      title: opts.title?.trim() || (only?.title ?? service.title),
      url: serviceUrl(address.root, tokenParam(address)),
      ...(tiles ? {} : { params: { layers: picked.map((l) => l.name).join(',') } }),
      ...(extent ? { extent } : {}),
    },
    layers: [{ type: 'raster' }],
  };
}

export interface ArcgisFeatures {
  added: AddableSource;
  /** Set when the layer has more features than were loaded. */
  limited?: { shown: number; total?: number };
}

/** An ArcGIS feature layer as one GeoJSON query, up to a number of features. */
export async function arcgisFeatureSource(
  service: ArcgisService,
  layer: ArcgisLayer,
  limit = DEFAULT_FEATURE_LIMIT,
): Promise<ArcgisFeatures> {
  const { address } = service;
  const token = tokenParam(address);
  const root = `${address.root}/${layer.name}`;
  // The layer says what it supports: services often list only JSON, even when it has more.
  const about = await getJson(serviceUrl(root, { ...token, f: 'json' }));
  const formats = about.supportedQueryFormats;
  if (typeof formats === 'string' && !/geojson/i.test(formats)) {
    throw new SourceError(i18n.t('This layer cannot be read as GeoJSON.'));
  }
  const max = Number(about.maxRecordCount) || Infinity;
  const paged = (about.advancedQueryCapabilities as { supportsPagination?: boolean } | undefined)
    ?.supportsPagination;
  const query = { ...token, where: '1=1' };
  const data = serviceUrl(`${root}/query`, {
    ...query,
    outFields: '*',
    outSR: '4326',
    ...(paged ? { resultRecordCount: String(Math.min(limit, max)) } : {}),
    f: 'geojson',
  });
  const { fc, layers, extent } = await sampleLayers(data).catch((e: unknown) => {
    // Servers fail on answers that are too big, such as many detailed outlines.
    const hint = i18n.t('If the layer is large or detailed, try fewer features.');
    throw new SourceError(
      `${e instanceof Error ? e.message : String(e)}. ${hint}`.replace('..', '.'),
    );
  });
  if (!fc.features.length) throw new SourceError(i18n.t('The layer has no features.'));
  const flags = fc as {
    exceededTransferLimit?: boolean;
    properties?: { exceededTransferLimit?: boolean };
  };
  let limited: ArcgisFeatures['limited'];
  if (flags.exceededTransferLimit || flags.properties?.exceededTransferLimit) {
    limited = { shown: fc.features.length };
    try {
      const { count } = await getJson(
        serviceUrl(`${root}/query`, { ...query, returnCountOnly: 'true', f: 'json' }),
      );
      if (typeof count === 'number' && count > limited.shown) limited.total = count;
    } catch {
      /* the notice goes without the total */
    }
  }
  const box = extent ?? service.extent;
  const added = geojsonSource(
    newId('src'),
    data,
    {
      kind: 'arcgis-feature',
      title: layer.title,
      url: serviceUrl(address.root, token),
      params: { layer: layer.name, limit },
      ...(box ? { extent: box } : {}),
    },
    layers,
  );
  const attribution = arcgisAttribution(about) ?? service.attribution;
  return {
    added: attribution
      ? { ...added, source: { ...added.source, attribution } as SourceSpecification }
      : added,
    ...(limited ? { limited } : {}),
  };
}
