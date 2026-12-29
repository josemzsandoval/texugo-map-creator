/**
 * The `geozarr://` protocol for MapLibre GL JS:
 *
 *   maplibregl.addProtocol('geozarr', geozarrProtocol);
 */
import { openOnce, rasterProtocol } from '../raster/protocol';
import { openDataset } from './metadata';
import { parseGeoZarrUrl } from './url';

/** Open a dataset once per page (a failed one is tried again). */
export const dataset = openOnce((url) => openDataset(url));

export const geozarrProtocol = rasterProtocol(parseGeoZarrUrl, dataset);
