/** Cuts the features of a FlatGeobuf file into vector tiles. */
import { geoJSONToTile } from '@maplibre/geojson-vt';
import { fromGeojsonVt } from '@maplibre/vt-pbf';
import type { Feature } from 'geojson';

import type { Extent } from '../raster/crs';
import type { TileCoords } from '../raster/model';
import { mapPositions } from '../vector/geometry';
import type { Dataset } from './dataset';
import { SOURCE_LAYER } from './url';

/** Closer zoom levels enlarge these tiles, whose grid is then about 15 cm. */
export const MAX_TILE_ZOOM = 16;

const TILE_EXTENT = 4096;
/** Beyond the tile's edges, so that wide lines and circles are not cut there. */
const BUFFER = 128;

function latOf(y: number): number {
  return (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
}

/** The lon/lat box of a tile, with its buffer. */
export function tileBox({ z, x, y }: TileCoords): Extent {
  const n = 2 ** z;
  const b = BUFFER / TILE_EXTENT;
  return [
    ((x - b) / n) * 360 - 180,
    // Data beyond the map's edge belongs to the tiles at that edge.
    y === n - 1 ? -90 : latOf((y + 1 + b) / n),
    ((x + 1 + b) / n) * 360 - 180,
    y === 0 ? 90 : latOf((y - b) / n),
  ];
}

export async function renderVectorTile(
  ds: Dataset,
  tile: TileCoords,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  const [w, s, e, n] = tileBox(tile);
  const features: Feature[] = [];
  // The data can lie one turn away: its longitudes may pass 180.
  for (const turn of [-360, 0, 360]) {
    const found = await ds.within([w + turn, s, e + turn, n], signal);
    signal?.throwIfAborted();
    for (const f of found) features.push(turn ? shifted(f, turn) : f);
  }
  if (!features.length) return new ArrayBuffer(0);
  const cut = geoJSONToTile({ type: 'FeatureCollection', features }, tile.z, tile.x, tile.y, {
    maxZoom: MAX_TILE_ZOOM,
    extent: TILE_EXTENT,
    buffer: BUFFER,
    clip: true,
  });
  const bytes = fromGeojsonVt({ [SOURCE_LAYER]: cut }, { version: 2, extent: TILE_EXTENT });
  return bytes.slice().buffer as ArrayBuffer;
}

function shifted(f: Feature, turn: number): Feature {
  return {
    ...f,
    geometry: mapPositions(f.geometry, ([x, y]) => [(x as number) - turn, y as number]),
  };
}
