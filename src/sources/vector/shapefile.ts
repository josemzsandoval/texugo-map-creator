/** A zipped shapefile: shapes (.shp), attributes (.dbf) and coordinate system (.prj). */
import type { Geometry, Position } from 'geojson';
import { parseShp } from 'shpjs';

import i18n from '@/i18n';

import { SourceError } from '../error';
import type { Crs } from '../raster/crs';
import { crsOfWkt } from '../raster/wkt';
import { readDbf } from './dbf';
import { mapPositions } from './geometry';
import { QuestionError, type Answers, type Parsed } from './model';
import { decodeText } from './text';

/** The files a shapefile needs, of those in a zip. */
export const SHAPEFILE_PARTS = ['shp', 'dbf', 'prj', 'cpg'];

function crsOf(prj: string | null): { crs: Crs | null; approximate: boolean } {
  // Without a .prj: longitude and latitude, or `finish` says that they are not.
  if (!prj) return { crs: null, approximate: false };
  try {
    return crsOfWkt(prj);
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
