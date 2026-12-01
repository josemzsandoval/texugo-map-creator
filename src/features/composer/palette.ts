/**
 * Default layer colours: 12 distinct hues that read on the OSM basemap.
 * A layer always gets the same one: index = hash(layer_id) mod 12.
 */
export const PALETTE = [
  '#e6194b', // red
  '#3cb44b', // green
  '#4363d8', // blue
  '#f58231', // orange
  '#911eb4', // purple
  '#0fa3b1', // teal
  '#f032e6', // magenta
  '#808000', // olive
  '#9a6324', // brown
  '#800000', // maroon
  '#000075', // navy
  '#e6a700', // amber
] as const;

/** FNV-1a, 32-bit: small, fast and stable across browsers. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function defaultColor(layerId: string): string {
  return PALETTE[hashString(layerId.toLowerCase()) % PALETTE.length] as string;
}

/** A darker shade of a #rrggbb colour (polygon outlines). */
export function darken(hex: string, amount = 0.35): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (shift: number) => Math.round(((n >> shift) & 0xff) * (1 - amount));
  return `#${[16, 8, 0].map((s) => ch(s).toString(16).padStart(2, '0')).join('')}`;
}
