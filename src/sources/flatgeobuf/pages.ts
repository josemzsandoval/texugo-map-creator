/**
 * Reads parts of a file by pages that all tiles share, so that neighbouring tiles and
 * other zoom levels don't download the same features again.
 */
import { cached, newCacheId } from '../raster/cache';
import type { ReadRange } from '../ranges';

const PAGE = 64 * 1024;
/** Pages this close are read with one request, together with those between them. */
const MAX_GAP = 2;
/** The longest request, in pages: longer reads run side by side. */
const MAX_RUN = 64;

export interface Range {
  offset: number;
  length: number;
}

interface Page {
  bytes: number;
  data: Uint8Array;
}

interface Waiting {
  resolve: (p: Page) => void;
  reject: (e: unknown) => void;
}

export class Pages {
  private readonly id = newCacheId();

  constructor(private readonly readRange: ReadRange) {}

  /** The bytes of each range; fewer where the file ends. */
  async read(ranges: Range[]): Promise<Uint8Array[]> {
    const wanted = new Set<number>();
    for (const { offset, length } of ranges) {
      if (length <= 0) continue;
      const last = Math.floor((offset + length - 1) / PAGE);
      for (let i = Math.floor(offset / PAGE); i <= last; i++) wanted.add(i);
    }
    const missing = new Map<number, Waiting>();
    const page = (i: number) =>
      // `cached` calls this at once when it doesn't have the page.
      cached<Page>(
        `fgb:${this.id}:${i}`,
        () => new Promise((resolve, reject) => missing.set(i, { resolve, reject })),
      );
    const order = [...wanted].sort((a, b) => a - b);
    const loading = order.map(page);
    this.fetch(missing);
    const pages = new Map<number, Uint8Array>();
    (await Promise.all(loading)).forEach((p, k) => pages.set(order[k] as number, p.data));
    return ranges.map((r) => join(pages, r));
  }

  private fetch(missing: Map<number, Waiting>): void {
    const order = [...missing.keys()];
    for (let k = 0; k < order.length;) {
      const first = order[k] as number;
      let last = first;
      for (k++; k < order.length; k++) {
        const next = order[k] as number;
        if (next - last > MAX_GAP + 1 || next - first >= MAX_RUN) break;
        last = next;
      }
      const run = order.filter((i) => i >= first && i <= last);
      this.readRange(first * PAGE, (last - first + 1) * PAGE).then(
        (buffer) => {
          for (const i of run) {
            // A copy: a view would keep the whole answer in memory.
            const data = new Uint8Array(buffer.slice((i - first) * PAGE, (i - first + 1) * PAGE));
            missing.get(i)?.resolve({ bytes: data.length, data });
          }
        },
        (e: unknown) => run.forEach((i) => missing.get(i)?.reject(e)),
      );
    }
  }
}

function join(pages: Map<number, Uint8Array>, { offset, length }: Range): Uint8Array {
  const out = new Uint8Array(Math.max(0, length));
  let filled = 0;
  while (filled < length) {
    const at = offset + filled;
    const data = pages.get(Math.floor(at / PAGE)) as Uint8Array;
    const part = data.subarray(at % PAGE, (at % PAGE) + length - filled);
    if (!part.length) break; // the end of the file
    out.set(part, filled);
    filled += part.length;
  }
  return filled < length ? out.slice(0, filled) : out;
}
