/**
 * The raster formats read straight from a URL. This part is light: the readers load when
 * one is opened.
 */
import { cogTiles, parseCogUrl } from '../cog/url';
import { geozarrTiles, parseGeoZarrUrl } from '../geozarr/url';
import type { RasterDataset, RasterSpec } from './model';

export type RasterFormat = 'geozarr' | 'cog';

export const isRasterFormat = (kind: unknown): kind is RasterFormat =>
  kind === 'geozarr' || kind === 'cog';

export const rasterTiles = (format: RasterFormat, spec: RasterSpec): string =>
  format === 'cog' ? cogTiles(spec) : geozarrTiles(spec);

/** What a raster source draws, when it is one of these formats. */
export function rasterSpecOf(source: unknown): { format: RasterFormat; spec: RasterSpec } | null {
  const tiles = (source as { tiles?: unknown } | null | undefined)?.tiles;
  const url: unknown = Array.isArray(tiles) ? tiles[0] : null;
  const cog = parseCogUrl(url);
  if (cog) return { format: 'cog', spec: cog };
  const zarr = parseGeoZarrUrl(url);
  return zarr ? { format: 'geozarr', spec: zarr } : null;
}

export async function openRaster(format: RasterFormat, url: string): Promise<RasterDataset> {
  return format === 'cog'
    ? (await import('../cog')).dataset(url)
    : (await import('../geozarr')).dataset(url);
}
