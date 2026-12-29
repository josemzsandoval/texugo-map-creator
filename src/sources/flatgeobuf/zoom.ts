/** From which zoom level a file can be drawn, by how much data its tiles would need. */
import { OVERVIEW_BUDGET, overviewZoom } from '../overview';
import type { XY } from '../raster/crs';
import { MAX_TILE_BYTES, MAX_TILE_FEATURES, type Dataset } from './dataset';
import { MAX_TILE_ZOOM } from './tile';

/** Roughly how much one screen should download. */
const SCREEN_BYTES = 16 * 1024 * 1024;
/** Index nodes read to find where the data is dense (160 KB). */
const NODES = 4096;

export async function minZoomOf(ds: Dataset): Promise<number> {
  const { count } = ds.index;
  const each = Math.max(1, (await ds.index.lastOffset()) / count);
  const budget = Math.min(OVERVIEW_BUDGET, SCREEN_BYTES / each);
  if (count <= budget) return 0;
  const zoom = Math.min(MAX_TILE_ZOOM, overviewZoom(count, ds.extent, budget));

  // That expects data spread evenly. Cities are not: no tile may pass what one can hold.
  const { nodes, features } = await ds.index.summary(NODES);
  const places = nodes.flatMap(({ box }) => {
    const p = ds.toLonLat([(box[0] + box[2]) / 2, (box[1] + box[3]) / 2] as XY);
    return p ? [mercator(p)] : [];
  });
  // A few nodes only tell about where their features are: too many in a tile by chance.
  const most = Math.max(4 * features, Math.min(MAX_TILE_FEATURES, MAX_TILE_BYTES / each));
  for (let z = zoom; z < MAX_TILE_ZOOM; z++) {
    const tiles = new Map<string, number>();
    let densest = 0;
    for (const [x, y] of places) {
      const key = `${Math.floor(x * 2 ** z)}/${Math.floor(y * 2 ** z)}`;
      const n = (tiles.get(key) ?? 0) + features;
      tiles.set(key, n);
      densest = Math.max(densest, n);
    }
    if (densest <= most) return z;
  }
  return MAX_TILE_ZOOM;
}

/** Position on the world's square, from 0 to 1. */
function mercator([lon, lat]: XY): XY {
  const phi = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return [lon / 360 + 0.5, (1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2];
}
