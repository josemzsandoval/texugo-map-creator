/** The coordinate system that a FlatGeobuf header names. */
import type { CrsMeta } from 'flatgeobuf/lib/mjs/crs-meta.js';

import { crsOfGeoKeys, type FileCrs } from '../cog/crs';
import { definitionOf, makeCrs, type Extent } from '../raster/crs';
import { RasterError } from '../raster/error';
import { crsOfWkt } from '../raster/wkt';

/** Longitude and latitude: nothing to convert. */
export const LON_LAT: FileCrs & { lonLat: true } = {
  crs: makeCrs('EPSG:4326'),
  approximate: false,
  lonLat: true,
};

export async function crsOfHeader(
  crs: CrsMeta | null,
  extent: Extent,
): Promise<FileCrs & { lonLat?: boolean }> {
  const code = crs?.code || Number(/^\d+$/.exec(crs?.code_string ?? '')?.[0] ?? 0);
  const epsg = code && /^(EPSG)?$/i.test(crs?.org ?? '') ? code : 0;
  if (epsg) {
    const definition = definitionOf(`EPSG:${epsg}`);
    // NAD 83 is within a metre or two of WGS 84, and proj4 takes them for the same.
    if (definition === 'EPSG:4326' || definition === 'EPSG:4269') return LON_LAT;
    if (definition) return { crs: makeCrs(definition), approximate: false };
    // A code names either a projected system or a geographic one.
    for (const key of ['ProjectedCSTypeGeoKey', 'GeographicTypeGeoKey']) {
      try {
        return await crsOfGeoKeys({ [key]: epsg });
      } catch {
        /* the next one, or the written definition */
      }
    }
  }
  if (crs?.wkt) {
    try {
      return crsOfWkt(crs.wkt);
    } catch {
      /* reported below */
    }
  }
  const [w, s, e, n] = extent;
  if (!crs || (!code && !crs.wkt)) {
    if (w >= -360 && e <= 360 && s >= -90 && n <= 90) return LON_LAT;
    throw new RasterError(
      'The file does not say its coordinate system, and its coordinates are not longitude and latitude.',
    );
  }
  const name = code ? `${crs.org || 'EPSG'}:${code}` : (crs.name ?? 'of the file');
  throw new RasterError(`The coordinate system ${name} is not supported.`);
}
