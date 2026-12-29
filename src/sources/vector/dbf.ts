/** The attribute table of a shapefile (dBASE). */
import { decodeText } from './text';

/** The encoding a `.cpg` file names, as browsers call it: "UTF-8", "1252", "ISO 88591"… */
export function encodingOf(cpg: string | null): string | null {
  const s = cpg?.trim().toLowerCase() ?? '';
  if (/utf-?8|65001/.test(s)) return 'utf-8';
  const windows = /(?:^|\D)(125[0-8])$/.exec(s)?.[1];
  if (windows) return `windows-${windows}`;
  const iso = /8859[-_ ]?(\d{1,2})$/.exec(s)?.[1];
  return iso ? `iso-8859-${iso}` : s || null;
}

interface Column {
  name: string;
  type: string;
  at: number;
  length: number;
}

function valueOf(type: string, text: string): unknown {
  const s = text.replace(/\0[^]*$/, '').trim();
  switch (type) {
    case 'N':
    case 'F': {
      if (!s || !Number.isFinite(Number(s))) return null; // blank, or **** when it didn't fit
      // Longer than a number can hold: an identifier.
      return /^\d{16,}$/.test(s) ? s : Number(s);
    }
    case 'D':
      return /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : null;
    case 'L':
      return /^[yt]$/i.test(s) ? true : /^[nf]$/i.test(s) ? false : null;
    default:
      return s || null;
  }
}

/** One row per record, also for deleted ones: rows and shapes match by position. */
export function readDbf(bytes: Uint8Array, cpg: string | null): Record<string, unknown>[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(4, true);
  const start = view.getUint16(8, true);
  const size = view.getUint16(10, true);
  let encoding = encodingOf(cpg);
  if (!encoding) {
    // Guess once for the whole table, so that every value is read alike.
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(start));
      encoding = 'utf-8';
    } catch {
      encoding = 'windows-1252';
    }
  }
  const columns: Column[] = [];
  // Each record starts with a byte that marks deleted ones.
  for (let o = 32, at = 1; o + 32 <= start && bytes[o] !== 0x0d; o += 32) {
    const name = decodeText(bytes.subarray(o, o + 11), encoding)
      .replace(/\0[^]*$/, '')
      .trim();
    const type = String.fromCharCode(bytes[o + 11] as number);
    const length = bytes[o + 16] as number;
    // Others (memos, binary numbers) are rare and not text.
    if ('CNFDL'.includes(type) && name) columns.push({ name, type, at, length });
    at += length;
  }
  const rows: Record<string, unknown>[] = [];
  for (let r = 0; r < count && start + (r + 1) * size <= bytes.length; r++) {
    const o = start + r * size;
    rows.push(
      Object.fromEntries(
        columns.map((c) => [
          c.name,
          valueOf(c.type, decodeText(bytes.subarray(o + c.at, o + c.at + c.length), encoding)),
        ]),
      ),
    );
  }
  return rows;
}
