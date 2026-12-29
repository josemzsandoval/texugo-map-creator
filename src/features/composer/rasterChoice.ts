/** Which variables a raster layer draws: one with a colour ramp or the file's colours, or three. */
export type RasterMode = 'ramp' | 'rgb' | 'palette';

/** Names that usually hold red, green and blue (Sentinel-2 bands, or the colours). */
const RGB_NAMES = [
  ['b04', 'b03', 'b02'],
  ['red', 'green', 'blue'],
  ['r', 'g', 'b'],
];

/** A first choice of variables for a mode, keeping the current first one when it can. */
export function defaultVariables(mode: RasterMode, names: string[], current = ''): string[] {
  const first = current || (names[0] ?? '');
  if (mode !== 'rgb') return [first];
  const group = first.slice(0, first.lastIndexOf('/') + 1);
  for (const wanted of RGB_NAMES) {
    const found = wanted.map((w) =>
      names.find((n) => n.toLowerCase() === `${group}${w}`.toLowerCase()),
    );
    if (found.every((n) => n !== undefined)) return found as string[];
  }
  // Otherwise the first three beside the current one.
  const beside = names.filter((n) => n.startsWith(group));
  return [0, 1, 2].map((i) => beside[i] ?? first);
}
