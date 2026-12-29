/** The part of shpjs that is used (its published types describe an older version). */
declare module 'shpjs' {
  import type { Geometry } from 'geojson';

  export function parseShp(shp: Uint8Array): (Geometry | null)[];
}
