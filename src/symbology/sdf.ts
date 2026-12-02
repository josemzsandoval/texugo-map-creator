/**
 * Signed distance fields for single-colour icons, so MapLibre can tint them
 * (`addImage(…, {sdf: true})` + `icon-color`, with a proper `icon-halo`).
 *
 * The encoding follows @mapbox/tiny-sdf, which MapLibre's SDF shader expects:
 * alpha = 255 − 255·(d / RADIUS + CUTOFF), d the signed distance in pixels (negative
 * inside), so the shape's edge sits at alpha ≈ 191 (0.75).
 */

export const SDF_RADIUS = 8;
export const SDF_CUTOFF = 0.25;
const INF = 1e20;

/** 1-D squared euclidean distance transform (Felzenszwalb & Huttenlocher). */
function edt1d(
  grid: Float64Array,
  offset: number,
  stride: number,
  length: number,
  f: Float64Array,
  v: Uint16Array,
  z: Float64Array,
) {
  for (let q = 0; q < length; q++) f[q] = grid[offset + q * stride] as number;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1, k = 0; q < length; q++) {
    let s: number;
    do {
      const r = v[k] as number;
      s = ((f[q] as number) - (f[r] as number) + q * q - r * r) / (q - r) / 2;
    } while (s <= (z[k] as number) && --k > -1);
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  for (let q = 0, k = 0; q < length; q++) {
    while ((z[k + 1] as number) < q) k++;
    const r = v[k] as number;
    grid[offset + q * stride] = (f[r] as number) + (q - r) * (q - r);
  }
}

function edt(grid: Float64Array, width: number, height: number) {
  const n = Math.max(width, height);
  const f = new Float64Array(n);
  const v = new Uint16Array(n);
  const z = new Float64Array(n + 1);
  for (let x = 0; x < width; x++) edt1d(grid, x, width, height, f, v, z);
  for (let y = 0; y < height; y++) edt1d(grid, y * width, 1, width, f, v, z);
}

/**
 * How much of each pixel the shape covers, 0–1: opaque pixels of any darker colour
 * count fully (font-gis fills are navy, black, red…), white or transparent ones don't
 * (so white details in an icon become holes).
 */
export function coverage(rgba: ArrayLike<number>, width: number, height: number): Float64Array {
  const out = new Float64Array(width * height);
  for (let i = 0; i < out.length; i++) {
    const a = (rgba[i * 4 + 3] as number) / 255;
    if (!a) continue;
    const r = rgba[i * 4] as number;
    const g = rgba[i * 4 + 1] as number;
    const b = rgba[i * 4 + 2] as number;
    // Integer weights: exactly 1 for white.
    const luma = (2126 * r + 7152 * g + 722 * b) / 2550000;
    // Anything darker than mid-grey is ink; lighter shades fade out towards white.
    out[i] = a * Math.min(1, Math.max(0, 2 * (1 - luma)));
  }
  return out;
}

/** An SDF (white RGB, distance in alpha) from per-pixel coverage. */
export function sdfFromCoverage(
  cover: Float64Array,
  width: number,
  height: number,
): Uint8ClampedArray {
  const size = width * height;
  const outer = new Float64Array(size);
  const inner = new Float64Array(size);
  for (let i = 0; i < size; i++) {
    const a = cover[i] as number;
    if (a >= 1) {
      outer[i] = 0;
      inner[i] = INF;
    } else if (a <= 0) {
      outer[i] = INF;
      inner[i] = 0;
    } else {
      // Anti-aliased edge: sub-pixel offset, as tiny-sdf does.
      const d = 0.5 - a;
      outer[i] = d > 0 ? d * d : 0;
      inner[i] = d < 0 ? d * d : 0;
    }
  }
  edt(outer, width, height);
  edt(inner, width, height);
  const out = new Uint8ClampedArray(size * 4);
  for (let i = 0; i < size; i++) {
    const d = Math.sqrt(outer[i] as number) - Math.sqrt(inner[i] as number);
    out[i * 4] = 255;
    out[i * 4 + 1] = 255;
    out[i * 4 + 2] = 255;
    out[i * 4 + 3] = Math.round(255 - 255 * (d / SDF_RADIUS + SDF_CUTOFF));
  }
  return out;
}

/** An RGBA image of a single-colour shape → its SDF (same size). */
export function toSdf(rgba: ArrayLike<number>, width: number, height: number): Uint8ClampedArray {
  return sdfFromCoverage(coverage(rgba, width, height), width, height);
}
