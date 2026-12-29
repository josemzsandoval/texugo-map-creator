/** Small Zarr version 3 stores in memory, for the GeoZarr tests. */
import type { Store } from '@/sources/geozarr/metadata';

type Attrs = Record<string, unknown>;

const encode = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));

export interface ArraySpec {
  shape: number[];
  names?: string[];
  chunks?: number[];
  attributes?: Attrs;
  fill?: number;
  type?: 'float32' | 'int64' | 'uint8';
  /** Value of the cell at these indices. */
  value?: (...index: number[]) => number;
}

const TYPES = { float32: Float32Array, int64: BigInt64Array, uint8: Uint8Array };

export class MemoryZarr {
  readonly files = new Map<string, Uint8Array>();
  private nodes: Record<string, unknown> = {};
  readonly requests: string[] = [];

  constructor(private rootUrl = 'https://data.test/s.zarr') {}

  group(path: string, attributes: Attrs = {}): this {
    return this.node(path, { zarr_format: 3, node_type: 'group', attributes });
  }

  array(path: string, a: ArraySpec): this {
    const type = a.type ?? 'float32';
    const chunks = a.chunks ?? a.shape;
    this.node(path, {
      zarr_format: 3,
      node_type: 'array',
      shape: a.shape,
      data_type: type,
      chunk_grid: { name: 'regular', configuration: { chunk_shape: chunks } },
      chunk_key_encoding: { name: 'default', configuration: { separator: '/' } },
      fill_value: a.fill ?? (type === 'float32' ? 'NaN' : 0),
      codecs: [{ name: 'bytes', configuration: { endian: 'little' } }],
      ...(a.names ? { dimension_names: a.names } : {}),
      attributes: a.attributes ?? {},
    });
    const counts = a.shape.map((s, i) => Math.ceil(s / (chunks[i] as number)));
    const each = (sizes: number[], fn: (at: number[]) => void, at: number[] = []): void => {
      if (at.length === sizes.length) return fn(at);
      for (let i = 0; i < (sizes[at.length] as number); i++) each(sizes, fn, [...at, i]);
    };
    if (a.value) {
      each(counts, (chunk) => {
        const data = new TYPES[type](chunks.reduce((x, y) => x * y, 1));
        let k = 0;
        each(chunks, (at) => {
          const v = a.value!(...at.map((n, i) => n + chunk[i]! * chunks[i]!));
          data[k++] = (type === 'int64' ? BigInt(v) : v) as never;
        });
        this.files.set(
          `/${[path, 'c', ...chunk].filter(String).join('/')}`,
          new Uint8Array(data.buffer),
        );
      });
    }
    return this;
  }

  private node(path: string, meta: unknown): this {
    this.nodes[path] = meta;
    this.files.set(`/${path ? `${path}/` : ''}zarr.json`, encode(meta));
    return this;
  }

  /** List every node in the root's metadata. */
  consolidate(): this {
    const { '': root, ...metadata } = this.nodes;
    this.files.set(
      '/zarr.json',
      encode({ ...(root as object), consolidated_metadata: { kind: 'inline', metadata } }),
    );
    return this;
  }

  /** Opens the store, or a part of it, by URL. */
  open = (url: string): Store => {
    const base = url.replace(/\/$/, '').slice(this.rootUrl.length);
    const inside = url.startsWith(this.rootUrl);
    return {
      get: async (key: string) => {
        this.requests.push(base + key);
        return inside ? this.files.get(base + key) : undefined;
      },
    } as Store;
  };
}

/** A pyramid in Web Mercator that covers the world: 8×8 and 4×4 cells. */
export const WORLD = 20037508.342789244;

export function worldAttrs(cells: number): Attrs {
  const cell = (2 * WORLD) / cells;
  return { 'spatial:transform': [cell, 0, -WORLD, 0, -cell, WORLD] };
}
