/**
 * Reads GeoZarr data from a URL and draws it as raster tiles. Like the raster code it
 * shares with COG (../raster), it does not depend on the rest of the app: the build also
 * publishes it as `geozarr-protocol.js`, for other MapLibre viewers
 * (vite.protocols.config.ts).
 */
export { RasterError as GeoZarrError } from '../raster/error';
export { renderTile, suggestRange, zoomRange } from '../raster/render';
export { openDataset, type Dataset, type Dimension, type Variable } from './metadata';
export { dataset, geozarrProtocol } from './protocol';
export { geozarrTiles, isGeoZarrUrl, parseGeoZarrUrl, type GeoZarrSpec } from './url';
