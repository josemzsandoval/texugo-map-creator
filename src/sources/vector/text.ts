/** Text whose encoding has to be guessed, and the types of columns of text. */

/**
 * Text as UTF-8 or UTF-16 (with its mark), or in the encoding given. Without one, bytes that
 * are not UTF-8 are taken as Windows-1252, what Excel writes in western Europe and America.
 */
export function decodeText(bytes: Uint8Array, encoding?: string | null): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  if (encoding) {
    try {
      return new TextDecoder(encoding).decode(bytes);
    } catch {
      /* not an encoding browsers know: guess */
    }
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;
/** 1234,5 or 1.234,5 */
const COMMA_NUMBER = /^[+-]?(\d+|\d{1,3}(\.\d{3})+)(,\d+)?$/;
/** Codes, not amounts: postcodes (08001) and identifiers longer than a number can hold. */
const isCode = (s: string) => /^[+-]?0\d/.test(s) || s.replace(/\D/g, '').length > 15;

/**
 * How to read a column: as numbers only when every value is one, so that a column never
 * mixes types. `commas`: decimal commas are possible (they are not when commas separate
 * the columns, where 1,234 may well be a thousand).
 */
export function columnReader(
  values: Iterable<string>,
  commas = false,
): (text: string) => string | number {
  let plain = true;
  let comma = commas;
  let seen = false;
  let decimal = false;
  for (const v of values) {
    if (!v) continue;
    seen = true;
    if (isCode(v)) return (s) => s;
    plain &&= NUMBER.test(v);
    comma &&= COMMA_NUMBER.test(v);
    decimal ||= v.includes(',');
    if (!plain && !comma) return (s) => s;
  }
  if (!seen) return (s) => s;
  if (plain) return Number;
  return comma && decimal ? (s) => Number(s.replace(/\./g, '').replace(',', '.')) : (s) => s;
}
