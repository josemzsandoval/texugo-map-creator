/** Reads parts of a remote file with HTTP range requests. */
import { RasterError } from './raster/error';

/** Bytes from `offset`; fewer than `length` at the end of the file. */
export type ReadRange = (offset: number, length: number) => Promise<ArrayBuffer>;

/** Reads over HTTP. The server must support ranges: these files can be very large. */
export function httpRanges(url: string): ReadRange {
  return async (offset, length) => {
    const res = await fetch(url, { headers: { Range: `bytes=${offset}-${offset + length - 1}` } });
    if (res.status === 206) return res.arrayBuffer();
    void res.body?.cancel();
    if (res.status === 416) return new ArrayBuffer(0); // past the end
    throw new RasterError(
      res.ok
        ? 'The server does not support range requests, which reading part of a file needs.'
        : `The server answered ${res.status} for this file.`,
    );
  };
}
