/**
 * Reads GeoZarr data from a URL and draws it as raster tiles. It does not depend on the
 * rest of the app: the build also publishes it as `geozarr-protocol.js`, for other
 * MapLibre viewers (vite.geozarr.config.ts).
 */
export { GeoZarrError } from './error';
export { openDataset, type Dataset, type Dimension, type Variable } from './metadata';
export { dataset, geozarrProtocol } from './protocol';
export { renderTile, suggestRange, zoomRange } from './render';
export { geozarrTiles, isGeoZarrUrl, parseGeoZarrUrl, type GeoZarrSpec } from './url';
