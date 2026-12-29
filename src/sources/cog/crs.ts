/** The coordinate system that a GeoTIFF's geokeys describe. */
import { definitionOf, makeCrs, type Crs, type XY } from '../raster/crs';
import { RasterError } from '../raster/error';

export type GeoKeys = Record<string, unknown>;

const USER_DEFINED = 32767;

/**
 * Shifts to WGS 84 of systems on older national datums, which the table of codes leaves
 * out (without them the data is drawn some 100 m away). Only values that were checked: against
 * epsg.io (Belgium, Switzerland) or a known point (Great Britain, Netherlands: see the tests).
 */
const SHIFTS: [codes: number[], towgs84: string][] = [
  [[27700], '446.448,-125.157,542.06,0.1502,0.247,0.8421,-20.4894'], // Great Britain
  [[28992], '565.4171,50.3319,465.5524,-0.398957,0.343988,-1.877402,4.0725'], // Netherlands
  [[31370], '-106.8686,52.2978,-103.7239,0.3366,-0.457,1.8422,-1.2747'], // Belgium
  [[2056, 21781], '674.374,15.056,405.346,0,0,0,0'], // Switzerland
];

export interface FileCrs {
  crs: Crs;
  /** On an older datum whose shift is not known: some 100 m off. */
  approximate: boolean;
}

export async function crsOfGeoKeys(keys: GeoKeys): Promise<FileCrs> {
  const projected = keys.ProjectedCSTypeGeoKey;
  const code = projected ?? keys.GeographicTypeGeoKey;
  const known = typeof code === 'number' && code !== USER_DEFINED ? code : null;
  const definition = known === null ? null : definitionOf(`EPSG:${known}`);
  if (definition) return { crs: makeCrs(definition), approximate: false };

  // Every other EPSG code, and systems written out in full. A large table: loaded on demand.
  const { toProj4 } = await import('geotiff-geokeys-to-proj4');
  const asked = { ...keys };
  // The geographic system beside a projected code would take its place.
  if (known !== null && projected) delete asked.GeographicTypeGeoKey;
  let found: ReturnType<typeof toProj4> | null = null;
  try {
    found = toProj4(asked as Parameters<typeof toProj4>[0]);
  } catch {
    /* reported below */
  }
  // Heights don't matter here; neither do keys that are only redundant.
  const fatal = Object.keys(found?.errors ?? {}).some(
    (k) => /NotSupported$|^specialCase/.test(k) && !/^vertical/i.test(k),
  );
  if (!found?.proj4 || found.isZRequired || fatal) {
    throw new RasterError(
      `The coordinate system ${known === null ? 'of the file' : `EPSG:${known}`} is not supported.`,
    );
  }
  const shift = SHIFTS.find(([codes]) => known !== null && codes.includes(known))?.[1];
  const crs = makeCrs(shift ? `${found.proj4} +towgs84=${shift}` : found.proj4);
  const ellipsoid = /\+ellps=(\S+)/.exec(found.proj4)?.[1];
  const approximate = !shift && !!ellipsoid && !/^(WGS84|GRS80|sphere)$/i.test(ellipsoid);

  // The factors bring the file's units to metres. With `to_meter` proj4 does that itself.
  const { x, y } = found.conversionParameters;
  if ((x === 1 && y === 1) || found.proj4.includes('+to_meter')) return { crs, approximate };
  return {
    approximate,
    crs: {
      geographic: crs.geographic,
      inverse: (xy) => crs.inverse([xy[0] * x, xy[1] * y]),
      forward: (lonLat) => {
        const xy = crs.forward(lonLat);
        return xy && ([xy[0] / x, xy[1] / y] as XY);
      },
    },
  };
}
