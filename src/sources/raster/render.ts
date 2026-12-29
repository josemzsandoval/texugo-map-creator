/**
 * Draws a map tile (Web Mercator) from a raster dataset. Pure: values in, RGBA out.
 */
import type { XY } from './crs';
import { RasterError } from './error';
import {
  applyAffine,
  type ChunkValues,
  type Level,
  type RasterDataset,
  type RasterSpec,
  type TileCoords,
  type Variable,
} from './model';

export const TILE_SIZE = 256;
/** A tile that needs more chunks than this is refused, not left to flood the network. */
const MAX_CHUNKS = 256;

/** Lon/lat of a point of the world map (0…1 across and down). */
function lonLatOf(wx: number, wy: number): XY {
  return [wx * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * wy))) * 180) / Math.PI];
}

function worldY(lat: number): number {
  const s = Math.sin((Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
}

/** The pixels of a tile that a variable can cover: `[x0, y0, x1, y1]`, or null. */
function windowOf(
  v: Variable,
  t: TileCoords,
  size: number,
): [number, number, number, number] | null {
  const n = 2 ** t.z;
  const [w, s, e, north] = v.extent;
  const px = (lon: number) => (((lon + 180) / 360) * n - t.x) * size;
  const py = (lat: number) => (worldY(lat) * n - t.y) * size;
  const x0 = Math.max(0, Math.floor(px(w)) - 1);
  const x1 = Math.min(size, Math.ceil(px(e)) + 1);
  const y0 = Math.max(0, Math.floor(py(north)) - 1);
  const y1 = Math.min(size, Math.ceil(py(s)) + 1);
  return x0 < x1 && y0 < y1 ? [x0, y0, x1, y1] : null;
}

/** The coarsest level that still has a cell for each pixel; else the finest. */
export function levelFor(levels: Level[], unitsPerPixel: number): Level {
  for (let i = levels.length - 1; i > 0; i--) {
    const l = levels[i] as Level;
    if (l.resolution <= unitsPerPixel * 1.2) return l;
  }
  return levels[0] as Level;
}

/**
 * CRS coordinates of a tile's pixel centres. The projection runs on a grid over the
 * window and is interpolated between its nodes: 65,536 projections per tile are slow.
 */
function project(v: Variable, t: TileCoords, win: [number, number, number, number], size: number) {
  const n = 2 ** t.z;
  const step = t.z < 6 ? 4 : 16;
  const [x0, y0, x1, y1] = win;
  // Pixels where the grid's nodes lie. The last ones stay inside the window: past the
  // edge of the world the projection jumps to the other side.
  const nodes = (from: number, to: number) =>
    Array.from({ length: Math.max(2, Math.ceil((to - 1 - from) / step) + 1) }, (_, i) =>
      Math.min(from + i * step, to - 1),
    );
  const nx = nodes(x0, x1);
  const ny = nodes(y0, y1);
  const cols = nx.length;
  const rows = ny.length;
  const gx = new Float64Array(cols * rows);
  const gy = new Float64Array(cols * rows);
  ny.forEach((py, r) =>
    nx.forEach((px, c) => {
      const lonLat = lonLatOf((t.x + (px + 0.5) / size) / n, (t.y + (py + 0.5) / size) / n);
      const xy = v.crs.forward(lonLat);
      gx[r * cols + c] = xy ? xy[0] : NaN;
      gy[r * cols + c] = xy ? xy[1] : NaN;
    }),
  );
  /** The cell a pixel is in, and how far along it (0…1). */
  const locate = (at: number[], p: number): [number, number] => {
    const i = Math.min(Math.floor((p - (at[0] as number)) / step), at.length - 2);
    const from = at[i] as number;
    return [i, (p - from) / ((at[i + 1] as number) - from || 1)];
  };
  const at = (g: Float64Array, px: number, py: number): number => {
    const [c, u] = locate(nx, px);
    const [r, w] = locate(ny, py);
    const i = r * cols + c;
    const top = (g[i] as number) * (1 - u) + (g[i + 1] as number) * u;
    const bottom = (g[i + cols] as number) * (1 - u) + (g[i + cols + 1] as number) * u;
    return top * (1 - w) + bottom * w;
  };
  // CRS units per pixel, the smallest in the window (skipping what doesn't project).
  let units = Infinity;
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const i = r * cols + c;
      const w = (nx[c + 1] as number) - (nx[c] as number);
      const h = (ny[r + 1] as number) - (ny[r] as number);
      const ax = (gx[i + 1] as number) - (gx[i] as number);
      const ay = (gy[i + 1] as number) - (gy[i] as number);
      const bx = (gx[i + cols] as number) - (gx[i] as number);
      const by = (gy[i + cols] as number) - (gy[i] as number);
      const u = Math.sqrt(Math.abs(ax * by - ay * bx) / (w * h));
      if (u > 0 && u < units) units = u;
    }
  }
  return {
    x: (px: number, py: number) => at(gx, px, py),
    y: (px: number, py: number) => at(gy, px, py),
    units,
  };
}

/** A variable's values at each pixel of a tile (NaN: no data), or null when it has none. */
async function valuesAt(
  ds: RasterDataset,
  v: Variable,
  t: TileCoords,
  select: RasterSpec['select'],
  size: number,
): Promise<Float32Array | null> {
  const win = windowOf(v, t, size);
  if (!win) return null;
  const p = project(v, t, win, size);
  const level = levelFor(v.levels, p.units);
  const [a, b, c, d, e, f] = level.transform;
  const det = a * e - b * d;
  // Longitudes of the data can run 0–360: bring each one to the data's own turn.
  const xs = [0, level.width].flatMap((col) =>
    [0, level.height].map((row) => applyAffine(level.transform, col, row)[0]),
  );
  const west = v.crs.geographic ? Math.min(...xs) : null;

  const reader = await ds.reader(v, level, select);
  const [x0, y0, x1, y1] = win;
  const cells = new Int32Array(size * size).fill(-1);
  const cellRows = new Int32Array(size * size);
  const wanted = new Map<number, { row: number; col: number }>();
  const across = Math.ceil(level.width / reader.chunkWidth);
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      let x = p.x(px, py);
      if (west !== null) x = west + ((((x - west) % 360) + 360) % 360);
      const y = p.y(px, py);
      const col = Math.floor((e * (x - c) - b * (y - f)) / det);
      const row = Math.floor((a * (y - f) - d * (x - c)) / det);
      if (!(col >= 0 && col < level.width && row >= 0 && row < level.height)) continue;
      const i = py * size + px;
      cells[i] = col;
      cellRows[i] = row;
      const cc = Math.floor(col / reader.chunkWidth);
      const cr = Math.floor(row / reader.chunkHeight);
      wanted.set(cr * across + cc, { row: cr, col: cc });
    }
  }
  if (!wanted.size) return null;
  if (wanted.size > MAX_CHUNKS) {
    throw new RasterError(`"${v.name}" has no overviews for this zoom level: zoom in to see it.`);
  }
  const chunks = new Map<number, ChunkValues>();
  await Promise.all(
    [...wanted].map(async ([key, k]) => chunks.set(key, await reader.chunk(k.row, k.col))),
  );
  const out = new Float32Array(size * size).fill(NaN);
  for (let i = 0; i < cells.length; i++) {
    const col = cells[i] as number;
    if (col < 0) continue;
    const row = cellRows[i] as number;
    const cc = Math.floor(col / reader.chunkWidth);
    const cr = Math.floor(row / reader.chunkHeight);
    const chunk = chunks.get(cr * across + cc) as ChunkValues;
    out[i] = chunk.at(row - cr * reader.chunkHeight, col - cc * reader.chunkWidth);
  }
  return out;
}

const GREYS = ['#000000', '#ffffff'];

/** 256 colours between the given ones, as RGB triples. */
function lookup(colors: string[]): Uint8Array {
  const stops = (colors.length > 1 ? colors : GREYS).map((c) => [
    parseInt(c.slice(1, 3), 16),
    parseInt(c.slice(3, 5), 16),
    parseInt(c.slice(5, 7), 16),
  ]);
  const out = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const at = (i / 255) * (stops.length - 1);
    const k = Math.min(Math.floor(at), stops.length - 2);
    for (let ch = 0; ch < 3; ch++) {
      const lo = stops[k]?.[ch] as number;
      const hi = stops[k + 1]?.[ch] as number;
      out[i * 3 + ch] = Math.round(lo + (hi - lo) * (at - k));
    }
  }
  return out;
}

/** The tile's RGBA pixels, or null when no data falls in it. */
export async function renderTile(
  ds: RasterDataset,
  spec: RasterSpec,
  tile: TileCoords,
  size = TILE_SIZE,
): Promise<Uint8ClampedArray<ArrayBuffer> | null> {
  const variables = await Promise.all(spec.variables.map((name) => ds.variable(name)));
  const channels = await Promise.all(
    variables.map((v) => valuesAt(ds, v, tile, spec.select, size)),
  );
  if (channels.some((c) => !c)) return null;
  const [min, max] = spec.range;
  const span = max - min || 1;
  const byte = (value: number) => Math.round(Math.min(1, Math.max(0, (value - min) / span)) * 255);
  const out = new Uint8ClampedArray(size * size * 4);
  const palette = spec.palette ? variables[0]?.palette : undefined;
  if (spec.palette && !palette) throw new RasterError('The data gives no colours for its values.');
  const ramp = channels.length === 1 ? lookup(spec.colors ?? GREYS) : null;
  const [r, g, b] = channels as Float32Array[];
  for (let i = 0; i < size * size; i++) {
    const v0 = r?.[i] as number;
    const o = i * 4;
    if (palette) {
      const k = v0 * 3;
      if (!(k >= 0 && k < palette.length)) continue;
      out[o] = palette[k] as number;
      out[o + 1] = palette[k + 1] as number;
      out[o + 2] = palette[k + 2] as number;
    } else if (ramp) {
      if (Number.isNaN(v0)) continue;
      const k = byte(v0) * 3;
      out[o] = ramp[k] as number;
      out[o + 1] = ramp[k + 1] as number;
      out[o + 2] = ramp[k + 2] as number;
    } else {
      const v1 = g?.[i] as number;
      const v2 = b?.[i] as number;
      const missing = [v0, v1, v2].filter(Number.isNaN).length;
      if (missing > (ds.rgbNeedsOne ? 2 : 0)) continue;
      // A missing value (NaN) is written as 0.
      out[o] = byte(v0);
      out[o + 1] = byte(v1);
      out[o + 2] = byte(v2);
    }
    out[o + 3] = 255;
  }
  return out;
}

/** Zoom levels: where the finest cells match the screen, and from where to draw. */
export function zoomRange(v: Variable): { minzoom: number; maxzoom: number } {
  const [w, s, e, n] = v.extent;
  const lon = (w + e) / 2;
  const lat = Math.max(-84, Math.min(84, (s + n) / 2));
  const centre = v.crs.forward([lon, lat]);
  // Metres on the ground of one CRS unit, measured near the middle of the data.
  const eps = 1e-4;
  const near = v.crs.forward([lon, lat + eps]);
  const units = centre && near ? Math.hypot(near[0] - centre[0], near[1] - centre[1]) / eps : 1;
  const zoomOf = (l: Level) => {
    const mercatorDegrees = l.resolution / units / Math.cos((lat * Math.PI) / 180);
    return Math.log2(360 / TILE_SIZE / mercatorDegrees);
  };
  const finest = v.levels[0] as Level;
  const coarsest = v.levels.at(-1) as Level;
  const maxzoom = Math.max(0, Math.min(22, Math.ceil(zoomOf(finest) - 0.25)));
  // Without overviews a far-away tile would download the whole array: allow 2048²
  // cells per tile (3 zoom levels further out), or all of a small one.
  const small = coarsest.width * coarsest.height <= 4096 * 4096;
  const minzoom = small
    ? 0
    : Math.max(0, Math.min(maxzoom, Math.ceil(zoomOf(coarsest) - 0.25) - 3));
  return { minzoom, maxzoom };
}

function round(n: number): number {
  return Number(n.toPrecision(4));
}

/** A range that shows most values (2nd–98th percentile), from the coarsest level. */
export async function suggestRange(
  ds: RasterDataset,
  names: string[],
  select?: RasterSpec['select'],
): Promise<[number, number]> {
  const values: number[] = [];
  for (const name of names) {
    const v = await ds.variable(name);
    const level = v.levels.at(-1) as Level;
    const reader = await ds.reader(v, level, select);
    const { chunkHeight: h, chunkWidth: w } = reader;
    const rows = Math.ceil(level.height / h);
    const cols = Math.ceil(level.width / w);
    // The chunks nearest the middle, where data is most likely: up to four.
    const near = Array.from({ length: Math.min(rows, 50) * Math.min(cols, 50) }, (_, i) => {
      const nc = Math.min(cols, 50);
      const row = Math.floor((rows - Math.min(rows, 50)) / 2) + Math.floor(i / nc);
      const col = Math.floor((cols - nc) / 2) + (i % nc);
      return { row, col, far: Math.hypot(row - (rows - 1) / 2, col - (cols - 1) / 2) };
    })
      .sort((a, b) => a.far - b.far)
      .slice(0, 4);
    for (const k of near) {
      const chunk = await reader.chunk(k.row, k.col);
      const height = Math.min(h, level.height - k.row * h);
      const width = Math.min(w, level.width - k.col * w);
      const step = Math.max(1, Math.floor(Math.sqrt((height * width) / 20000)));
      for (let r = 0; r < height; r += step) {
        for (let c = 0; c < width; c += step) {
          const value = chunk.at(r, c);
          if (Number.isFinite(value)) values.push(value);
        }
      }
    }
  }
  if (!values.length) return [0, 1];
  values.sort((a, b) => a - b);
  const at = (q: number) => values[Math.round(q * (values.length - 1))] as number;
  const lo = round(at(0.02));
  const hi = round(at(0.98));
  return lo < hi ? [lo, hi] : [lo, lo + 1];
}
