/**
 * The `flatgeobuf://` protocol for MapLibre GL JS:
 *
 *   maplibregl.addProtocol('flatgeobuf', flatgeobufProtocol);
 */
import { RasterError } from '../raster/error';
import { openOnce, tileCoords } from '../raster/protocol';
import { openFlatgeobuf } from './dataset';
import { renderVectorTile } from './tile';
import { parseFlatgeobufUrl } from './url';

/** Open a file once per page (a failed one is tried again). */
export const dataset = openOnce((url) => openFlatgeobuf(url));

export async function flatgeobufProtocol(
  request: { url: string },
  abort: AbortController,
): Promise<{ data: ArrayBuffer }> {
  const url = parseFlatgeobufUrl(request.url);
  const tile = tileCoords(request.url);
  if (!url || !tile) throw new RasterError(`Not a tile address: ${request.url}`);
  const ds = await dataset(url);
  abort.signal.throwIfAborted();
  return { data: await renderVectorTile(ds, tile, abort.signal) };
}
