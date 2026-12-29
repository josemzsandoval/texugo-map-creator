/**
 * The tile URL of a GeoZarr layer. It is the only record of what the layer draws, so
 * an exported style needs nothing else:
 *
 *   geozarr://tile/{z}/{x}/{y}?url=<store>&var=b04&range=0,0.4&ramp=Viridis&colors=440154-fde725
 *
 * One `var` is drawn through the colours; three are red, green and blue. `sel=time:3`
 * picks the position along a dimension that is not x or y (default 0).
 */
import type { RasterSpec } from '../raster/model';
import { parseSpecQuery, specQuery } from '../raster/url';

export const GEOZARR_SCHEME = 'geozarr';

/** `url`: the Zarr store, group or array. */
export type GeoZarrSpec = Omit<RasterSpec, 'palette'>;

/** The `tiles` template of a MapLibre raster source. */
export function geozarrTiles(spec: GeoZarrSpec): string {
  return `${GEOZARR_SCHEME}://tile/{z}/{x}/{y}?${specQuery(spec, 'var')}`;
}

export function isGeoZarrUrl(url: unknown): url is string {
  return typeof url === 'string' && url.startsWith(`${GEOZARR_SCHEME}://`);
}

/** Read a tile URL (or template) back; null when it is not a usable GeoZarr one. */
export function parseGeoZarrUrl(url: unknown): GeoZarrSpec | null {
  return isGeoZarrUrl(url) ? parseSpecQuery(url, 'var') : null;
}
