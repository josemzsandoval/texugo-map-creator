/** Coordinate systems written out as WKT. */
import proj4 from 'proj4';

import { makeCrs, type Crs } from './crs';

/**
 * Shifts to WGS 84 by the datum name in WKT (a shapefile's .prj), for datums that proj4 doesn't know by that
 * name or has wrong (Belgium). Checked with GDAL in their countries: see the tests.
 */
const SHIFTS: Record<string, string> = {
  Belge_1972: '-106.8686,52.2978,-103.7239,0.3366,-0.457,1.8422,-1.2747',
  GGRS_1987: '-199.87,74.79,246.62,0,0,0,0',
  European_1950: '-87,-98,-121,0,0,0,0',
  Datum_73: '-223.237,110.193,36.649,0,0,0,0',
  Lisbon_1937: '-304.046,-60.576,103.64,0,0,0,0',
  Lisbon: '-304.046,-60.576,103.64,0,0,0,0',
  Deutsches_Hauptdreiecksnetz: '598.1,73.7,418.2,0.202,0.045,-2.455,6.7',
};

/** The definition with the shift of its datum. */
function withShift(wkt: string): string {
  const datum = /DATUM\s*\[\s*"(?:D_)?([^"]+)"/i.exec(wkt)?.[1]?.replace(/_\(.*\)$/, '') ?? '';
  const shift = Object.hasOwn(SHIFTS, datum) && !/TOWGS84/i.test(wkt) ? SHIFTS[datum] : null;
  return shift ? wkt.replace(/(SPHEROID\s*\[[^\]]*\])/i, `$1,TOWGS84[${shift}]`) : wkt;
}

/** True when a system is on an older datum and proj4 has no shift for it. */
function lacksShift(wkt: string): boolean {
  const { a, datum } = new proj4.Proj(wkt) as unknown as {
    a: number;
    datum?: { datum_params?: number[] };
  };
  // WGS 84 and today's national systems share this radius, and are within about a metre.
  return a !== 6378137 && !datum?.datum_params?.some((n) => n !== 0);
}

/** Throws when proj4 can't read it. */
export function crsOfWkt(text: string): { crs: Crs; approximate: boolean } {
  const wkt = withShift(text);
  return { crs: makeCrs(wkt), approximate: lacksShift(wkt) };
}
