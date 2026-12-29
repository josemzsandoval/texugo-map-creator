/**
 * The `geozarr://` protocol for MapLibre GL JS:
 *
 *   maplibregl.addProtocol('geozarr', geozarrProtocol);
 */
import { GeoZarrError } from './error';
import { openDataset, type Dataset } from './metadata';
import { renderTile, TILE_SIZE } from './render';
import { parseGeoZarrUrl, tileCoords } from './url';

const datasets = new Map<string, Promise<Dataset>>();

/** Open a dataset once per page (a failed one is tried again). */
export function dataset(url: string): Promise<Dataset> {
  let ds = datasets.get(url);
  if (!ds) {
    ds = openDataset(url);
    datasets.set(url, ds);
    ds.catch(() => datasets.delete(url));
  }
  return ds;
}

export async function geozarrProtocol(
  request: { url: string },
  abort: AbortController,
): Promise<{ data: ImageBitmap }> {
  const spec = parseGeoZarrUrl(request.url);
  const tile = tileCoords(request.url);
  if (!spec || !tile) throw new GeoZarrError(`Not a GeoZarr tile address: ${request.url}`);
  const ds = await dataset(spec.url);
  abort.signal.throwIfAborted();
  const rgba = await renderTile(ds, spec, tile);
  // A tile without data must still be an image: MapLibre waits forever for null.
  const image = rgba
    ? new ImageData(rgba, TILE_SIZE, TILE_SIZE)
    : new ImageData(TILE_SIZE, TILE_SIZE);
  return { data: await createImageBitmap(image) };
}
