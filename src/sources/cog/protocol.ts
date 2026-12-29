/**
 * The `cog://` protocol for MapLibre GL JS:
 *
 *   maplibregl.addProtocol('cog', cogProtocol);
 */
import { openOnce, rasterProtocol } from '../raster/protocol';
import { openCog } from './metadata';
import { parseCogUrl } from './url';

/** Open a file once per page (a failed one is tried again). */
export const dataset = openOnce((url) => openCog(url));

export const cogProtocol = rasterProtocol(parseCogUrl, dataset);
