/** Decoded chunks, shared between tiles and kept up to a memory limit. */
import * as zarr from 'zarrita';

import type { Dataset, Level, Variable } from './metadata';

const MAX_CACHE_BYTES = 256 * 1024 * 1024;

interface Entry {
  data: Promise<ChunkValues>;
  bytes: number;
}

export interface ChunkValues {
  /** Value at a row and column of the chunk; NaN where there is no data. */
  at: (row: number, col: number) => number;
}

/** One level of a variable, cut at a position of its other dimensions. */
export interface LevelReader {
  chunkWidth: number;
  chunkHeight: number;
  chunk: (row: number, col: number) => Promise<ChunkValues>;
}

type NumericArray = ArrayLike<number | bigint> & { byteLength?: number };

const cache = new Map<string, Entry>();
const arrays = new WeakMap<Dataset, Map<string, Promise<zarr.Array<zarr.DataType>>>>();
const datasetIds = new WeakMap<Dataset, number>();
let nextId = 0;
let cachedBytes = 0;

function openArray(ds: Dataset, path: string): Promise<zarr.Array<zarr.DataType>> {
  let open = arrays.get(ds);
  if (!open) arrays.set(ds, (open = new Map()));
  let a = open.get(path);
  if (!a) {
    const root = zarr.root(ds.store);
    a = zarr.open.v3(path ? root.resolve(path) : root, { kind: 'array' });
    open.set(path, a);
    a.catch(() => open.delete(path));
  }
  return a;
}

/** A `_FillValue` attribute: a number, or the base64 of its bytes (xarray). */
export function fillAttribute(v: unknown): number | null {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string') return null;
  if (/^-?(nan|infinity)$/i.test(v)) return Number(v.replace(/nan/i, 'NaN'));
  try {
    const bytes = Uint8Array.from(atob(v), (c) => c.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    if (bytes.length === 8) return view.getFloat64(0, true);
    if (bytes.length === 4) return view.getFloat32(0, true);
  } catch {
    /* not base64 */
  }
  return null;
}

function number(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function evict(): void {
  for (const [key, e] of cache) {
    if (cachedBytes <= MAX_CACHE_BYTES) return;
    if (!e.bytes) continue; // still loading
    cache.delete(key);
    cachedBytes -= e.bytes;
  }
}

/** The reader of a level (`select`: positions along the other dimensions). */
export async function levelReader(
  ds: Dataset,
  variable: Variable,
  level: Level,
  select: Record<string, number> = {},
): Promise<LevelReader> {
  const array = await openArray(ds, level.path);
  let id = datasetIds.get(ds);
  if (id === undefined) datasetIds.set(ds, (id = nextId++));

  const attrs = array.attrs as Record<string, unknown>;
  const scale = number(attrs.scale_factor, 1);
  const offset = number(attrs.add_offset, 0);
  // Without a `_FillValue` attribute the array's own fill value means "no data".
  const noData = [fillAttribute(attrs._FillValue), fillAttribute(attrs.missing_value)].filter(
    (v) => v !== null,
  );
  if (!noData.length && array.fillValue !== null) noData.push(Number(array.fillValue));

  const { xAxis, yAxis } = level;
  const names = array.dimensionNames ?? [];
  const chunkCoords = array.chunks.map(() => 0);
  const inChunk = array.chunks.map(() => 0);
  array.shape.forEach((size, i) => {
    if (i === xAxis || i === yAxis) return;
    const wanted = select[names[i] ?? `dim_${i}`] ?? 0;
    const at = Math.min(Math.max(0, wanted), size - 1);
    const chunk = array.chunks[i] as number;
    chunkCoords[i] = Math.floor(at / chunk);
    inChunk[i] = at % chunk;
  });

  const load = async (row: number, col: number): Promise<ChunkValues & { bytes: number }> => {
    const coords = [...chunkCoords];
    coords[yAxis] = row;
    coords[xAxis] = col;
    const c = await array.getChunk(coords);
    const data = c.data as unknown as NumericArray;
    const base = inChunk.reduce((sum, at, i) => sum + at * (c.stride[i] as number), 0);
    const dy = c.stride[yAxis] as number;
    const dx = c.stride[xAxis] as number;
    return {
      bytes: data.byteLength ?? data.length * 8,
      at: (r, k) => {
        const v = Number(data[base + r * dy + k * dx]);
        return noData.includes(v) ? NaN : v * scale + offset;
      },
    };
  };

  return {
    chunkHeight: array.chunks[yAxis] as number,
    chunkWidth: array.chunks[xAxis] as number,
    chunk: (row, col) => {
      const key = [id, level.path, variable.name, chunkCoords, inChunk, row, col].join('|');
      const hit = cache.get(key);
      if (hit) {
        cache.delete(key); // most recently used goes last
        cache.set(key, hit);
        return hit.data;
      }
      // Never cancelled with the tile that asked first: other tiles share it.
      const loading = load(row, col);
      const entry: Entry = { data: loading, bytes: 0 };
      cache.set(key, entry);
      loading.then(
        (c) => {
          entry.bytes = Math.max(1, c.bytes);
          cachedBytes += entry.bytes;
          evict();
        },
        () => cache.delete(key),
      );
      return loading;
    },
  };
}
