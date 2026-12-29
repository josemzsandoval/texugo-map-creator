/** Coordinate systems of raster data, through proj4. */
import proj4 from 'proj4';

import { RasterError } from './error';

export type Extent = [number, number, number, number];
export type XY = [number, number];

export interface Crs {
  /** True when x and y are longitude and latitude in degrees. */
  geographic: boolean;
  /** Lon/lat → x/y; null outside the area where the projection works. */
  forward: (lonLat: XY) => XY | null;
  /** x/y → lon/lat. */
  inverse: (xy: XY) => XY | null;
}

const finite = (p: number[]): XY | null =>
  Number.isFinite(p[0]) && Number.isFinite(p[1]) ? [p[0] as number, p[1] as number] : null;

/**
 * What proj4 needs for a code like `EPSG:32629`, or null when it doesn't know it. Codes it
 * lacks but whose definition follows from the number (UTM on ETRS89 / NAD83) are included.
 */
export function definitionOf(code: string): string | null {
  if (/^OGC:CRS84$/i.test(code) || code === 'EPSG:4258') return 'EPSG:4326';
  const n = Number(/^EPSG:(\d+)$/i.exec(code)?.[1]);
  if (n >= 25828 && n <= 25838)
    return `+proj=utm +zone=${n - 25800} +ellps=GRS80 +units=m +no_defs`;
  if (n >= 26901 && n <= 26923)
    return `+proj=utm +zone=${n - 26900} +datum=NAD83 +units=m +no_defs`;
  return proj4.defs(code.toUpperCase()) ? code.toUpperCase() : null;
}

/** A CRS from anything proj4 reads: a known code, a proj4 string, WKT2 or PROJJSON. */
export function makeCrs(definition: unknown): Crs {
  let geographic: boolean;
  let converter: proj4.Converter;
  try {
    const projection = new proj4.Proj(definition as string) as unknown as { projName?: string };
    geographic = projection.projName === 'longlat';
    converter = proj4('EPSG:4326', definition as string);
  } catch {
    throw new RasterError('The coordinate system of the data could not be read.');
  }
  const inverse = (xy: XY): XY | null => {
    try {
      return finite(converter.inverse(xy));
    } catch {
      return null;
    }
  };
  return {
    geographic,
    inverse,
    forward: (lonLat) => {
      let xy: XY | null;
      try {
        xy = finite(converter.forward(lonLat));
      } catch {
        return null;
      }
      if (!xy || geographic) return xy;
      // Far from its area a projection can give a valid-looking but wrong place.
      const back = inverse(xy);
      if (!back) return null;
      const dLon = Math.abs(((back[0] - lonLat[0] + 540) % 360) - 180);
      return dLon < 1e-3 && Math.abs(back[1] - lonLat[1]) < 1e-3 ? xy : null;
    },
  };
}
