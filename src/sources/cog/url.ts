/**
 * The tile URL of a COG layer. It is the only record of what the layer draws, so an
 * exported style needs nothing else:
 *
 *   cog://tile/{z}/{x}/{y}?url=<file>&band=1&range=0,3000&ramp=Viridis&colors=440154-fde725
 *
 * One `band` (from 1) is drawn through the colours, or with `palette=1` through those in
 * the file; three are red, green and blue.
 */
import type { RasterSpec } from '../raster/model';
import { parseSpecQuery, specQuery } from '../raster/url';

/** Other tools use `cog://` with the file's address after it: those are not ours. */
const PREFIX = 'cog://tile/';

/** `url`: the file; `variables`: band numbers, from 1. */
export type CogSpec = Omit<RasterSpec, 'select'>;

/** The `tiles` template of a MapLibre raster source. */
export function cogTiles(spec: CogSpec): string {
  return `${PREFIX}{z}/{x}/{y}?${specQuery(spec, 'band')}`;
}

export function isCogUrl(url: unknown): url is string {
  return typeof url === 'string' && url.startsWith(PREFIX);
}

/** Read a tile URL (or template) back; null when it is not a usable COG one. */
export function parseCogUrl(url: unknown): CogSpec | null {
  return isCogUrl(url) ? parseSpecQuery(url, 'band') : null;
}
