/** A zipped shapefile: shapes (.shp), attributes (.dbf) and coordinate system (.prj). */
import type { Geometry, Position } from 'geojson';
import proj4 from 'proj4';
import { parseShp } from 'shpjs';

import i18n from '@/i18n';

import { SourceError } from '../error';
import { makeCrs, type Crs } from '../raster/crs';
import { readDbf } from './dbf';
import { mapPositions } from './geometry';
import { QuestionError, type Answers, type Parsed } from './model';
import { decodeText } from './text';

/** The files a shapefile needs, of those in a zip. */
export const SHAPEFILE_PARTS = ['shp', 'dbf', 'prj', 'cpg'];

/**
 * Shifts to WGS 84 by the datum name in a .prj, for datums that proj4 doesn't know by that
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

/** The .prj with the shift of its datum. */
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

function crsOf(prj: string | null): { crs: Crs | null; approximate: boolean } {
  // Without a .prj: longitude and latitude, or `finish` says that they are not.
  if (!prj) return { crs: null, approximate: false };
  try {
    const wkt = withShift(prj);
    return { crs: makeCrs(wkt), approximate: lacksShift(wkt) };
  } catch {
    throw new SourceError(
      i18n.t(
        'The coordinate system of the shapefile (.prj) could not be read. Save it as WGS 84 (EPSG:4326) and try again.',
      ),
    );
  }
}

export function readShapefile(files: Map<string, Uint8Array>, answers: Answers): Parsed {
  const layers = [...files.keys()].filter((n) => /\.shp$/i.test(n)).map((n) => n.slice(0, -4));
  if (layers.length > 1 && !layers.includes(answers.layer ?? '')) {
    throw new QuestionError({ kind: 'layer', layers });
  }
  const layer = layers.length > 1 ? (answers.layer as string) : (layers[0] as string);
  const part = (extension: string) => {
    const wanted = `${layer}.${extension}`.toLowerCase();
    for (const [name, bytes] of files) if (name.toLowerCase() === wanted) return bytes;
    return null;
  };
  const [dbf, prj, cpg] = [part('dbf'), part('prj'), part('cpg')];
  let shapes: (Geometry | null)[];
  let rows: Record<string, unknown>[];
  try {
    shapes = parseShp(part('shp') as Uint8Array);
    rows = dbf ? readDbf(dbf, cpg && decodeText(cpg)) : [];
  } catch {
    throw new SourceError(i18n.t('The shapefile could not be read: it is damaged.'));
  }
  const { crs, approximate } = crsOf(prj && decodeText(prj).trim());
  const toLonLat = (p: Position): Position => {
    const lonLat = crs?.inverse([p[0] as number, p[1] as number]) ?? [NaN, NaN];
    return [...lonLat, ...p.slice(2, 3)];
  };
  return {
    format: 'shapefile',
    approximate,
    ...(layers.length > 1 ? { layer: layer.slice(layer.lastIndexOf('/') + 1) } : {}),
    features: shapes.map((shape, i) => ({
      type: 'Feature',
      geometry: shape && crs ? mapPositions(shape, toLonLat) : shape,
      properties: rows[i] ?? {},
    })),
  };
}
