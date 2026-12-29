/**
 * Reads byte ranges of a remote file for geotiff.js. Its own block cache is not used: it
 * can drop blocks that other reads running at the same time still need.
 */
import { RasterError } from '../raster/error';

/** Bytes from `offset`; fewer than `length` at the end of the file. */
export type ReadRange = (offset: number, length: number) => Promise<ArrayBuffer>;

const PAGE = 64 * 1024;
/** Longer reads are image blocks: they are fetched as they are, and kept decoded. */
const SMALL = 16 * 1024;
const MAX_PAGES = 256;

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

/** Small reads (the file's structure) share pages; long ones go straight through. */
export class PagedSource {
  readonly fileSize = null;
  private pages = new Map<number, Promise<ArrayBuffer>>();

  constructor(private readonly read: ReadRange) {}

  fetch(slices: { offset: number; length: number }[]): Promise<ArrayBuffer[]> {
    return Promise.all(
      slices.map(({ offset, length }) =>
        length > SMALL ? this.read(offset, length) : this.small(offset, length),
      ),
    );
  }

  async fetchSlice(slice: { offset: number; length: number }) {
    return { ...slice, data: (await this.fetch([slice]))[0] as ArrayBuffer };
  }

  async close(): Promise<void> {}

  private page(i: number): Promise<ArrayBuffer> {
    let p = this.pages.get(i);
    this.pages.delete(i); // most recently used goes last
    if (!p) {
      p = this.read(i * PAGE, PAGE);
      p.catch(() => this.pages.delete(i));
    }
    this.pages.set(i, p);
    for (const old of this.pages.keys()) {
      if (this.pages.size <= MAX_PAGES) break;
      this.pages.delete(old);
    }
    return p;
  }

  private async small(offset: number, length: number): Promise<ArrayBuffer> {
    const first = Math.floor(offset / PAGE);
    const last = Math.floor((offset + length - 1) / PAGE);
    const pages = await Promise.all(
      Array.from({ length: last - first + 1 }, (_, i) => this.page(first + i)),
    );
    const bytes = new Uint8Array(length);
    pages.forEach((page, i) => {
      const start = (first + i) * PAGE;
      const from = Math.max(offset, start) - start;
      const part = new Uint8Array(page).subarray(from, Math.max(from, offset + length - start));
      bytes.set(part, start + from - offset);
    });
    return bytes.buffer;
  }
}
