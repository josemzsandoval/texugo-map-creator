/** The parts of a MapLibre protocol that all raster formats share. */
import { RasterError } from './error';
import type { RasterDataset, RasterSpec, TileCoords } from './model';
import { renderTile, TILE_SIZE } from './render';

/** Open each dataset once per page (a failed one is tried again). */
export function openOnce<D>(open: (url: string) => Promise<D>): (url: string) => Promise<D> {
  const datasets = new Map<string, Promise<D>>();
  return (url) => {
    let ds = datasets.get(url);
    if (!ds) {
      ds = open(url);
      datasets.set(url, ds);
      ds.catch(() => datasets.delete(url));
    }
    return ds;
  };
}

/** The tile a concrete `<scheme>://tile/z/x/y?…` URL asks for. */
export function tileCoords(url: string): TileCoords | null {
  const m = /^[a-z]+:\/\/tile\/(\d+)\/(\d+)\/(\d+)\?/.exec(url);
  return m ? { z: Number(m[1]), x: Number(m[2]), y: Number(m[3]) } : null;
}

/** A function for `maplibregl.addProtocol`. */
export function rasterProtocol(
  parse: (url: string) => RasterSpec | null,
  dataset: (url: string) => Promise<RasterDataset>,
) {
  return async (
    request: { url: string },
    abort: AbortController,
  ): Promise<{ data: ImageBitmap }> => {
    const spec = parse(request.url);
    const tile = tileCoords(request.url);
    if (!spec || !tile) throw new RasterError(`Not a tile address: ${request.url}`);
    const ds = await dataset(spec.url);
    abort.signal.throwIfAborted();
    const rgba = await renderTile(ds, spec, tile);
    // A tile without data must still be an image: MapLibre waits forever for null.
    const image = rgba
      ? new ImageData(rgba, TILE_SIZE, TILE_SIZE)
      : new ImageData(TILE_SIZE, TILE_SIZE);
    return { data: await createImageBitmap(image) };
  };
}
