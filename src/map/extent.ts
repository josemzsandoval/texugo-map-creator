import type { Map as MlMap } from 'maplibre-gl';

/** Lon/lat `[minx, miny, maxx, maxy]`. */
export type BBox = [minx: number, miny: number, maxx: number, maxy: number];

/** A usable lon/lat extent `[minx, miny, maxx, maxy]`, or null. */
export function layerExtent(extent: readonly number[] | null | undefined): BBox | null {
  if (!extent || extent.length !== 4 || !extent.every(Number.isFinite)) return null;
  const [minx, miny, maxx, maxy] = extent as [number, number, number, number];
  if (minx > maxx || miny > maxy) return null;
  // Clamp to what Web Mercator can show.
  return [Math.max(minx, -180), Math.max(miny, -85), Math.min(maxx, 180), Math.min(maxy, 85)];
}

/** Fits the map to a layer's extent (a single point zooms to street level, not beyond). */
export function zoomToExtent(map: MlMap, extent: BBox) {
  map.fitBounds(
    [
      [extent[0], extent[1]],
      [extent[2], extent[3]],
    ],
    { padding: 40, maxZoom: 17 },
  );
}
