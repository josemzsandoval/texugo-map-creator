/**
 * Reads Cloud Optimized GeoTIFFs from a URL and draws them as raster tiles. Like the
 * raster code it shares with GeoZarr (../raster), it does not depend on the rest of the
 * app: the build also publishes it as `cog-protocol.js`, for other MapLibre viewers
 * (vite.protocols.config.ts).
 */
export { RasterError as CogError } from '../raster/error';
export { renderTile, suggestRange, zoomRange } from '../raster/render';
export { openCog, type Dataset, type Variable } from './metadata';
export { cogProtocol, dataset } from './protocol';
export { cogTiles, isCogUrl, parseCogUrl, type CogSpec } from './url';
