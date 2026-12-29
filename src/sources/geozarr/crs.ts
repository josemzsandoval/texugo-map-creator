/** Coordinate systems of GeoZarr data (the `proj` convention), through proj4. */
import proj4 from 'proj4';

import { GeoZarrError } from './error';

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

/** Codes proj4 lacks but whose definition follows from the number (UTM on ETRS89 / NAD83). */
function derivedDefinition(code: string): string | null {
  if (/^OGC:CRS84$/i.test(code) || code === 'EPSG:4258') return 'EPSG:4326';
  const n = Number(/^EPSG:(\d+)$/i.exec(code)?.[1]);
  if (n >= 25828 && n <= 25838)
    return `+proj=utm +zone=${n - 25800} +ellps=GRS80 +units=m +no_defs`;
  if (n >= 26901 && n <= 26923)
    return `+proj=utm +zone=${n - 26900} +datum=NAD83 +units=m +no_defs`;
  return null;
}

/** The CRS that a node's `proj:code`, `proj:wkt2` or `proj:projjson` identifies. */
export function crsOf(attrs: Record<string, unknown>): Crs {
  const code = attrs['proj:code'];
  const known =
    typeof code === 'string'
      ? (derivedDefinition(code) ?? (proj4.defs(code.toUpperCase()) ? code.toUpperCase() : null))
      : null;
  const definition = known ?? attrs['proj:wkt2'] ?? attrs['proj:projjson'];
  if (!definition) {
    throw new GeoZarrError(
      `The coordinate system ${String(code)} is not supported (the data gives no WKT2 or PROJJSON definition for it).`,
    );
  }
  let geographic: boolean;
  let converter: proj4.Converter;
  try {
    const projection = new proj4.Proj(definition as string) as unknown as { projName?: string };
    geographic = projection.projName === 'longlat';
    converter = proj4('EPSG:4326', definition as string);
  } catch {
    throw new GeoZarrError('The coordinate system of the data could not be read.');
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
