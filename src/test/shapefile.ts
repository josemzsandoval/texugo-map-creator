/** Small zipped point shapefiles in memory, for the tests. */
import { zipSync } from 'fflate';

export interface DbfColumn {
  name: string;
  type: string;
  length: number;
}

export function makeDbf(
  columns: DbfColumn[],
  rows: string[][],
  /** Extra bytes after the column list, as some programs write. */
  padding = 0,
  encode = (s: string) => new TextEncoder().encode(s),
): Uint8Array {
  const size = 1 + columns.reduce((n, c) => n + c.length, 0);
  const start = 32 + columns.length * 32 + 1 + padding;
  const out = new Uint8Array(start + rows.length * size).fill(0x20, start);
  const view = new DataView(out.buffer);
  view.setUint32(4, rows.length, true);
  view.setUint16(8, start, true);
  view.setUint16(10, size, true);
  columns.forEach((c, i) => {
    const o = 32 + i * 32;
    out.set(encode(c.name), o);
    out[o + 11] = c.type.charCodeAt(0);
    out[o + 16] = c.length;
  });
  out[32 + columns.length * 32] = 0x0d;
  rows.forEach((row, r) => {
    let o = start + r * size + 1;
    columns.forEach((c, i) => {
      out.set(encode(row[i] ?? '').subarray(0, c.length), o);
      o += c.length;
    });
  });
  return out;
}

/** Points; null is a record without a shape. */
export function makeShp(points: ([number, number] | null)[]): Uint8Array {
  const parts = points.map((p, i) => {
    const b = new DataView(new ArrayBuffer(p ? 28 : 12));
    b.setInt32(0, i + 1);
    b.setInt32(4, p ? 10 : 2);
    if (p) {
      b.setInt32(8, 1, true);
      b.setFloat64(12, p[0], true);
      b.setFloat64(20, p[1], true);
    }
    return new Uint8Array(b.buffer);
  });
  const length = parts.reduce((n, p) => n + p.length, 100);
  const out = new Uint8Array(length);
  const view = new DataView(out.buffer);
  view.setInt32(0, 9994);
  view.setInt32(24, length / 2);
  view.setInt32(28, 1000, true);
  view.setInt32(32, 1, true);
  let o = 100;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function zip(files: Record<string, string | Uint8Array>): Uint8Array {
  const text = new TextEncoder();
  return zipSync(
    Object.fromEntries(
      Object.entries(files).map(([k, v]) => [
        k,
        // A copy: jsdom has typed arrays of its own.
        typeof v === 'string' ? new Uint8Array(text.encode(v)) : v,
      ]),
    ),
  );
}
