/**
 * Reads FlatGeobuf files from a URL and cuts them into vector tiles, downloading only the
 * parts of the file that the map shows. It does not depend on the rest of the app: the
 * build also publishes it as `flatgeobuf-protocol.js`, for other MapLibre viewers
 * (vite.protocols.config.ts).
 */
export { RasterError as FlatgeobufError } from '../raster/error';
export { openFlatgeobuf, type Dataset } from './dataset';
export { dataset, flatgeobufProtocol } from './protocol';
export { MAX_TILE_ZOOM, renderVectorTile } from './tile';
export { flatgeobufTiles, parseFlatgeobufUrl, SOURCE_LAYER } from './url';
export { minZoomOf } from './zoom';
