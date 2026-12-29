/** Small GeoTIFFs in memory (uncompressed), for the COG tests. */
import type { ReadRange } from '@/sources/cog/source';

const SIDE = 20037508.342789244;

export interface TiffImage {
  width: number;
  height: number;
  /** Tile side; without it the image has strips of `rows` rows. */
  tile?: number;
  rows?: number;
  samples?: number;
  type?: 'uint8' | 'uint16' | 'float32';
  /** 1 grey, 2 RGB, 3 palette, 4 mask. */
  photometric?: number;
  /** One block for each sample. */
  apart?: boolean;
  subfile?: number;
  compression?: number;
  /** More tags: a number list (SHORT, or DOUBLE for `tag > 33000`) or text. */
  tags?: Record<number, number[] | string>;
  value: (row: number, col: number, sample: number) => number;
}

/** The tags of an image that covers the whole Web Mercator world. */
export const worldTags = (cells: number): Record<number, number[] | string> => ({
  33550: [(2 * SIDE) / cells, (2 * SIDE) / cells, 0],
  33922: [0, 0, 0, -SIDE, SIDE, 0],
  34735: geoKeys({ 1024: 1, 1025: 1, 3072: 3857 }),
});

export function geoKeys(keys: Record<number, number>): number[] {
  const all = Object.entries(keys);
  return [1, 1, 0, all.length, ...all.flatMap(([k, v]) => [Number(k), 0, 1, v])];
}

const SIZE = { uint8: 1, uint16: 2, float32: 4 };

export function makeTiff(images: TiffImage[], littleEndian = true): Uint8Array {
  const bytes: number[] = [];
  const buffer = new DataView(new ArrayBuffer(8));
  const number = (v: number, size: number, float = false): number[] => {
    if (size === 1) return [v & 255];
    if (size === 2) buffer.setUint16(0, v, littleEndian);
    else if (size === 8) buffer.setFloat64(0, v, littleEndian);
    else if (float) buffer.setFloat32(0, v, littleEndian);
    else buffer.setUint32(0, v, littleEndian);
    return Array.from({ length: size }, (_, i) => buffer.getUint8(i));
  };
  const put = (at: number, v: number[]) => v.forEach((b, i) => (bytes[at + i] = b));
  bytes.push(...(littleEndian ? [0x49, 0x49] : [0x4d, 0x4d]), ...number(42, 2), 0, 0, 0, 0);
  let link = 4;

  for (const im of images) {
    const { width, height, samples = 1, type = 'uint8', apart = false } = im;
    const size = SIZE[type];
    const bw = im.tile ?? width;
    const bh = im.tile ?? im.rows ?? height;
    const offsets: number[] = [];
    const counts: number[] = [];
    for (let s = 0; s < (apart ? samples : 1); s++) {
      for (let y = 0; y < height; y += bh) {
        for (let x = 0; x < width; x += bw) {
          offsets.push(bytes.length);
          const start = bytes.length;
          const rows = im.tile ? bh : Math.min(bh, height - y);
          for (let r = y; r < y + rows; r++) {
            for (let c = x; c < x + bw; c++) {
              const inside = r < height && c < width;
              for (const k of apart ? [s] : Array.from({ length: samples }, (_, i) => i)) {
                bytes.push(...number(inside ? im.value(r, c, k) : 0, size, type === 'float32'));
              }
            }
          }
          counts.push(bytes.length - start);
        }
      }
    }
    type Entry = [tag: number, type: number, count: number, data: number[]];
    const short = (tag: number, v: number[]): Entry => [
      tag,
      3,
      v.length,
      v.flatMap((n) => number(n, 2)),
    ];
    const long = (tag: number, v: number[]): Entry => [
      tag,
      4,
      v.length,
      v.flatMap((n) => number(n, 4)),
    ];
    const each = (v: number) => Array.from({ length: samples }, () => v);
    const entries: Entry[] = [
      long(254, [im.subfile ?? 0]),
      long(256, [width]),
      long(257, [height]),
      short(258, each(size * 8)),
      short(259, [im.compression ?? 1]),
      short(262, [im.photometric ?? 1]),
      short(277, [samples]),
      short(284, [apart ? 2 : 1]),
      short(339, each(type === 'float32' ? 3 : 1)),
      ...(im.tile
        ? [short(322, [bw]), short(323, [bh]), long(324, offsets), long(325, counts)]
        : [long(273, offsets), long(278, [bh]), long(279, counts)]),
      ...Object.entries(im.tags ?? {}).map(([k, v]): Entry => {
        const tag = Number(k);
        if (typeof v === 'string') {
          const text = [...new TextEncoder().encode(v), 0];
          return [tag, 2, text.length, text];
        }
        return tag > 33000 && tag !== 34735
          ? [tag, 12, v.length, v.flatMap((n) => number(n, 8))]
          : short(tag, v);
      }),
    ].sort((a, b) => a[0] - b[0]);
    const placed = entries.map(([tag, t, count, data]) => {
      if (data.length <= 4) return { tag, t, count, field: [...data, 0, 0, 0, 0].slice(0, 4) };
      const at = bytes.length;
      bytes.push(...data);
      return { tag, t, count, field: number(at, 4) };
    });
    put(link, number(bytes.length, 4));
    bytes.push(...number(placed.length, 2));
    for (const e of placed) {
      bytes.push(...number(e.tag, 2), ...number(e.t, 2), ...number(e.count, 4), ...e.field);
    }
    link = bytes.length;
    bytes.push(0, 0, 0, 0);
  }
  return new Uint8Array(bytes);
}

/** Reads ranges of a file in memory, and counts them. */
export function memoryRanges(file: Uint8Array): ReadRange & { reads: [number, number][] } {
  const reads: [number, number][] = [];
  const read = async (offset: number, length: number) => {
    reads.push([offset, length]);
    return new Uint8Array(file.slice(offset, offset + length)).buffer;
  };
  return Object.assign(read, { reads });
}
