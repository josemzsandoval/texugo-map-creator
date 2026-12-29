/**
 * The tile URL of a GeoZarr layer. It is the only record of what the layer draws, so
 * an exported style needs nothing else:
 *
 *   geozarr://tile/{z}/{x}/{y}?url=<store>&var=b04&range=0,0.4&ramp=Viridis&colors=440154-fde725
 *
 * One `var` is drawn through the colours; three are red, green and blue. `sel=time:3`
 * picks the position along a dimension that is not x or y (default 0).
 */
export const GEOZARR_SCHEME = 'geozarr';

export interface GeoZarrSpec {
  /** The Zarr store, group or array. */
  url: string;
  /** One variable (colour ramp) or three (red, green, blue). */
  variables: string[];
  /** The values drawn with the first and the last colour (RGB: dark and bright). */
  range: [number, number];
  /** The ramp's name, for the editor; the colours are what is drawn. */
  ramp?: string;
  /** `#rrggbb`, low to high. */
  colors?: string[];
  /** Position along the dimensions that are not x or y. */
  select?: Record<string, number>;
}

export interface TileCoords {
  z: number;
  x: number;
  y: number;
}

const HEX = /^[0-9a-f]{6}$/i;

/** The `tiles` template of a MapLibre raster source. */
export function geozarrTiles(spec: GeoZarrSpec): string {
  const q = new URLSearchParams({ url: spec.url });
  for (const v of spec.variables) q.append('var', v);
  q.set('range', spec.range.join(','));
  if (spec.variables.length === 1) {
    if (spec.ramp) q.set('ramp', spec.ramp);
    if (spec.colors?.length) {
      q.set('colors', spec.colors.map((c) => c.replace('#', '')).join('-'));
    }
  }
  for (const [name, i] of Object.entries(spec.select ?? {})) if (i) q.append('sel', `${name}:${i}`);
  return `${GEOZARR_SCHEME}://tile/{z}/{x}/{y}?${q}`;
}

export function isGeoZarrUrl(url: unknown): url is string {
  return typeof url === 'string' && url.startsWith(`${GEOZARR_SCHEME}://`);
}

/** Read a tile URL (or template) back; null when it is not a usable GeoZarr one. */
export function parseGeoZarrUrl(url: unknown): GeoZarrSpec | null {
  if (!isGeoZarrUrl(url)) return null;
  const q = new URLSearchParams(url.slice(url.indexOf('?') + 1));
  const store = q.get('url');
  const variables = q.getAll('var');
  const range = (q.get('range') ?? '').split(',').map((s) => (s.trim() ? Number(s) : NaN));
  if (!store || (variables.length !== 1 && variables.length !== 3)) return null;
  if (range.length !== 2 || !range.every(Number.isFinite)) return null;
  const colors = (q.get('colors') ?? '').split('-').filter((c) => HEX.test(c));
  const ramp = q.get('ramp');
  const select: Record<string, number> = {};
  for (const s of q.getAll('sel')) {
    const at = s.lastIndexOf(':');
    const i = Number(s.slice(at + 1));
    if (at > 0 && Number.isInteger(i) && i >= 0) select[s.slice(0, at)] = i;
  }
  return {
    url: store,
    variables,
    range: range as [number, number],
    ...(ramp ? { ramp } : {}),
    ...(colors.length ? { colors: colors.map((c) => `#${c}`) } : {}),
    ...(Object.keys(select).length ? { select } : {}),
  };
}

/** The tile a concrete URL asks for. */
export function tileCoords(url: string): TileCoords | null {
  const m = /^geozarr:\/\/tile\/(\d+)\/(\d+)\/(\d+)\?/.exec(url);
  return m ? { z: Number(m[1]), x: Number(m[2]), y: Number(m[3]) } : null;
}
