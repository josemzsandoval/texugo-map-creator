/** The coordinate system of GeoZarr data (the `proj` convention). */
import { definitionOf, makeCrs, type Crs } from '../raster/crs';
import { RasterError } from '../raster/error';

/** The CRS that a node's `proj:code`, `proj:wkt2` or `proj:projjson` identifies. */
export function crsOf(attrs: Record<string, unknown>): Crs {
  const code = attrs['proj:code'];
  const known = typeof code === 'string' ? definitionOf(code) : null;
  const definition = known ?? attrs['proj:wkt2'] ?? attrs['proj:projjson'];
  if (!definition) {
    throw new RasterError(
      `The coordinate system ${String(code)} is not supported (the data gives no WKT2 or PROJJSON definition for it).`,
    );
  }
  return makeCrs(definition);
}
