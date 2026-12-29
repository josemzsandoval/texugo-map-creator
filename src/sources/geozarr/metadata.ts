/**
 * Reads the structure of a GeoZarr dataset: which variables it has, their resolution
 * levels, where each level lies and in which coordinate system.
 *
 * GeoZarr is Zarr version 3 plus three conventions: `proj` (CRS), `spatial` (array index
 * → coordinates) and `multiscales` (resolution levels). They are recognised by their
 * properties, not by the versioned addresses in `zarr_conventions`: published data uses
 * several, and the attributes are the same.
 *
 * Not trusted: `multiscales` relative `scale` values (public stores have wrong ones).
 * Each level uses its own `spatial:transform` and the real shape of its array.
 */
import * as zarr from 'zarrita';

import { crsOf, type Crs, type Extent, type XY } from './crs';
import { GeoZarrError } from './error';

/** `[a, b, c, d, e, f]`: x = a·col + b·row + c, y = d·col + e·row + f (cell corners). */
export type Affine = [number, number, number, number, number, number];

export type Store = zarr.Readable;
export type StoreFactory = (url: string) => Store;

export interface Level {
  /** Path of the array in the store. */
  path: string;
  width: number;
  height: number;
  transform: Affine;
  /** Cell size in CRS units. */
  resolution: number;
  /** Position of y and x among the array's dimensions. */
  yAxis: number;
  xAxis: number;
}

export interface Dimension {
  name: string;
  size: number;
}

export interface Variable {
  name: string;
  title: string;
  units?: string;
  crs: Crs;
  /** Finest first. */
  levels: Level[];
  /** The dimensions that are not x or y (time, band…). */
  dimensions: Dimension[];
  /** Lon/lat. */
  extent: Extent;
}

export interface Dataset {
  /** Where the variables' names start from (an array's URL gives its group). */
  url: string;
  store: Store;
  /** Empty when the store does not list its content; ask `variable()` by name. */
  variables: Variable[];
  /** A variable by name (also one that is not listed). */
  variable: (name: string) => Promise<Variable>;
}

type Attrs = Record<string, unknown>;

interface ZarrNode {
  node_type: 'group' | 'array';
  attributes?: Attrs;
  shape?: number[];
  data_type?: unknown;
  dimension_names?: (string | null)[];
}

interface LayoutItem extends Attrs {
  asset: string;
}

const NUMERIC = /^(u?int(8|16|32|64)|float(16|32|64))$/;

/** Reads over HTTP. Buckets that forbid listing answer 403 for a key that is missing. */
function httpStore(url: string): Store {
  return new zarr.FetchStore(url, {
    fetch: async (request) => {
      const res = await fetch(request);
      return res.status === 403 ? new Response(null, { status: 404 }) : res;
    },
  });
}

const join = (...parts: string[]) => parts.filter((p) => p && p !== '.').join('/');
const parentOf = (path: string) => path.split('/').slice(0, -1).join('/');
const leafOf = (path: string) => path.split('/').at(-1) ?? '';

/** The URL one level up (keeps the query string), or null at the server's root. */
function parentUrl(url: string): string | null {
  const u = new URL(url);
  const parts = u.pathname.split('/').filter(Boolean);
  if (parts.length < 2) return null;
  u.pathname = `/${parts.slice(0, -1).join('/')}`;
  return u.href;
}

function layoutOf(node: ZarrNode | null): LayoutItem[] | null {
  const ms = node?.attributes?.multiscales as { layout?: unknown } | undefined;
  if (!Array.isArray(ms?.layout)) return null;
  const items = ms.layout.filter(
    (l): l is LayoutItem => typeof (l as LayoutItem | null)?.asset === 'string',
  );
  return items.length ? items : null;
}

function asAffine(v: unknown): Affine | null {
  if (!Array.isArray(v) || v.length !== 6 || !v.every((n) => Number.isFinite(n))) return null;
  const t = v as Affine;
  return t[0] * t[4] - t[1] * t[3] !== 0 ? t : null;
}

const resolutionOf = (t: Affine) => Math.sqrt(Math.abs(t[0] * t[4] - t[1] * t[3]));

export function applyAffine(t: Affine, col: number, row: number): XY {
  return [t[0] * col + t[1] * row + t[2], t[3] * col + t[4] * row + t[5]];
}

/** The lon/lat box of a level: inside points too, for areas around a pole. */
function extentOf(level: Level, crs: Crs): Extent {
  const N = 20;
  const e: Extent = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i <= N; i++) {
    for (let j = 0; j <= N; j++) {
      const xy = applyAffine(level.transform, (level.width * i) / N, (level.height * j) / N);
      const p = crs.geographic ? xy : crs.inverse(xy);
      if (!p) continue;
      e[0] = Math.min(e[0], p[0]);
      e[1] = Math.min(e[1], p[1]);
      e[2] = Math.max(e[2], p[0]);
      e[3] = Math.max(e[3], p[1]);
    }
  }
  if (e[0] > e[2]) throw new GeoZarrError('The position of the data could not be worked out.');
  if (e[0] >= 180) {
    e[0] -= 360;
    e[2] -= 360;
  } else if (e[2] > 180 + 1e-6 || e[0] < -180 - 1e-6) {
    // Longitudes 0–360, or across the antimeridian.
    e[0] = -180;
    e[2] = 180;
  }
  return [Math.max(e[0], -180), Math.max(e[1], -90), Math.min(e[2], 180), Math.min(e[3], 90)];
}

class Reader {
  private nodes = new Map<string, Promise<ZarrNode | null>>();
  private found = new Map<string, Promise<Variable>>();

  /** `listed`: the paths that exist, when the store says (nothing else is asked for). */
  constructor(
    readonly store: Store,
    private readonly listed?: Set<string>,
  ) {}

  node(path: string): Promise<ZarrNode | null> {
    let p = this.nodes.get(path);
    if (!p) {
      p = this.read(path);
      this.nodes.set(path, p);
      p.catch(() => this.nodes.delete(path));
    }
    return p;
  }

  private async read(path: string): Promise<ZarrNode | null> {
    if (this.listed && !this.listed.has(path)) return null;
    const bytes = await this.store.get(`/${join(path, 'zarr.json')}`);
    if (!bytes) return null;
    let json: { zarr_format?: unknown; node_type?: unknown };
    try {
      json = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return null; // a web server's own page
    }
    return json?.node_type === 'array' || json?.node_type === 'group' ? (json as ZarrNode) : null;
  }

  variable(name: string): Promise<Variable> {
    let p = this.found.get(name);
    if (!p) {
      p = this.resolve(name);
      this.found.set(name, p);
      p.catch(() => this.found.delete(name));
    }
    return p;
  }

  private async resolve(name: string): Promise<Variable> {
    const path = join(name);
    // 1. An array in each level of a pyramid: <group>/<level>/<leaf>.
    const parentPath = parentOf(path);
    const parent = path ? await this.node(parentPath) : null;
    const layout = layoutOf(parent);
    if (layout) {
      const v = await this.pyramid(name, parentPath, parent as ZarrNode, layout, leafOf(path));
      if (v) return v;
    }
    const node = await this.node(path);
    // 2. A pyramid whose levels are arrays.
    const own = layoutOf(node);
    if (node && own) {
      const v = await this.pyramid(name, path, node, own, '');
      if (v) return v;
    }
    // 3. A single array.
    if (node?.node_type !== 'array') throw new GeoZarrError(`There is no variable "${name}".`);
    const chain = [node.attributes ?? {}, ...(path ? [parent?.attributes ?? {}] : [])];
    // One level of a pyramid of arrays, asked for by itself, still has its layout item.
    const item = layout?.find((l) => join(parentPath, l.asset) === path) ?? {};
    return this.build(name, [{ path, node, chain, item }], null);
  }

  private async pyramid(
    name: string,
    groupPath: string,
    group: ZarrNode,
    layout: LayoutItem[],
    leaf: string,
  ): Promise<Variable | null> {
    const parts = await Promise.all(
      layout.map(async (item) => {
        const path = join(groupPath, item.asset, leaf);
        const node = await this.node(path);
        if (node?.node_type !== 'array') return null;
        const up = parentOf(path);
        const between = up === groupPath ? {} : ((await this.node(up))?.attributes ?? {});
        return {
          path,
          node,
          item: item as Attrs,
          chain: [node.attributes ?? {}, between, group.attributes ?? {}],
        };
      }),
    );
    // A variable can be missing at some levels (a band with a coarser resolution).
    const found = parts.filter((p) => p !== null);
    return found.length ? this.build(name, found, group.attributes ?? {}) : null;
  }

  private build(
    name: string,
    parts: { path: string; node: ZarrNode; chain: Attrs[]; item: Attrs }[],
    group: Attrs | null,
  ): Variable {
    const first = parts[0] as (typeof parts)[number];
    /** The nearest node that has `key`: the array, its group, the pyramid's group. */
    const nearest = (chain: Attrs[], key: string) => chain.find((a) => a[key] !== undefined)?.[key];

    const proj = first.chain.find((a) => a['proj:code'] || a['proj:wkt2'] || a['proj:projjson']);
    if (!proj) {
      throw new GeoZarrError(
        `"${name}" has no coordinate system: this is not GeoZarr data (no proj:code, proj:wkt2 or proj:projjson).`,
      );
    }
    if (!NUMERIC.test(String(first.node.data_type))) {
      throw new GeoZarrError(`"${name}" does not hold numbers (${String(first.node.data_type)}).`);
    }

    // Older data gives one transform for the pyramid: that of its largest level.
    const groupTransform = group ? asAffine(group['spatial:transform']) : null;
    const sizes = parts.map((p) => {
      const names = p.node.dimension_names ?? [];
      const shape = p.node.shape ?? [];
      const dims = nearest(p.chain, 'spatial:dimensions');
      if (!Array.isArray(dims) || dims.length !== 2) {
        throw new GeoZarrError(
          `"${name}" does not say where it lies: this is not GeoZarr data (no spatial:dimensions and spatial:transform).`,
        );
      }
      const yAxis = names.indexOf(dims[0] as string);
      const xAxis = names.indexOf(dims[1] as string);
      if (yAxis < 0 || xAxis < 0) {
        throw new GeoZarrError(`"${name}" has no dimensions named ${dims.join(' and ')}.`);
      }
      return { yAxis, xAxis, height: shape[yAxis] ?? 0, width: shape[xAxis] ?? 0 };
    });
    const largest = sizes.reduce((a, b) => (b.width > a.width ? b : a));

    const levels = parts.map((p, i): Level => {
      const size = sizes[i] as (typeof sizes)[number];
      const type = p.item['spatial:transform_type'] ?? nearest(p.chain, 'spatial:transform_type');
      if (type !== undefined && type !== 'affine') {
        throw new GeoZarrError(
          `"${name}" uses a transform that is not supported (${String(type)}).`,
        );
      }
      const inside = group ? p.chain.slice(0, -1) : p.chain;
      let t =
        asAffine(p.item['spatial:transform']) ?? asAffine(nearest(inside, 'spatial:transform'));
      if (!t && groupTransform) {
        const sx = largest.width / size.width;
        const sy = largest.height / size.height;
        const [a, b, c, d, e, f] = groupTransform;
        t = [a * sx, b * sy, c, d * sx, e * sy, f];
      }
      if (!t) {
        throw new GeoZarrError(
          `"${name}" does not say where it lies: this is not GeoZarr data (no spatial:transform).`,
        );
      }
      // `node`: the transform gives cell centres; move it to the cells' corners.
      if (nearest(p.chain, 'spatial:registration') === 'node') {
        t = [t[0], t[1], t[2] - (t[0] + t[1]) / 2, t[3], t[4], t[5] - (t[3] + t[4]) / 2];
      }
      return { path: p.path, ...size, transform: t, resolution: resolutionOf(t) };
    });

    const crs = crsOf(proj);
    const { yAxis, xAxis } = sizes[0] as (typeof sizes)[number];
    const dimensions = (first.node.shape ?? [])
      .map((size, i) => ({ name: first.node.dimension_names?.[i] ?? `dim_${i}`, size }))
      .filter((_, i) => i !== yAxis && i !== xAxis);
    levels.sort((a, b) => a.resolution - b.resolution);
    const { long_name, units } = first.node.attributes ?? {};
    return {
      name,
      title: typeof long_name === 'string' ? long_name : name,
      ...(typeof units === 'string' && units !== '1' ? { units } : {}),
      crs,
      levels,
      dimensions,
      extent: extentOf(levels[0] as Level, crs),
    };
  }

  /** The names of everything that could be a variable, from consolidated metadata. */
  async names(contents: { path: string; kind: string }[]): Promise<string[]> {
    const arrays = contents.filter((c) => c.kind === 'array').map((c) => c.path.slice(1));
    const names = new Set<string>();
    const inPyramid: string[] = [];
    for (const c of contents) {
      const group = c.path.slice(1);
      const layout = c.kind === 'group' ? layoutOf(await this.node(group)) : null;
      for (const item of layout ?? []) {
        const asset = join(group, item.asset);
        inPyramid.push(asset);
        if (arrays.includes(asset)) names.add(group || '.');
        for (const a of arrays) if (parentOf(a) === asset) names.add(join(group, leafOf(a)));
      }
    }
    for (const a of arrays) {
      if (!inPyramid.some((p) => a === p || a.startsWith(`${p}/`))) names.add(a || '.');
    }
    const flat: string[] = [];
    for (const name of names) {
      // Coordinates and scalars are not drawn. In a pyramid, any level tells.
      const paths = inPyramid.map((p) => join(p, leafOf(name)));
      const path = arrays.find((a) => a === join(name)) ?? arrays.find((a) => paths.includes(a));
      const node = path === undefined ? null : await this.node(path);
      if (!node || (node.shape?.length ?? 0) >= 2) flat.push(name);
    }
    return flat;
  }
}

function hasContents(
  store: Store,
): store is Store & { contents: () => { path: string; kind: string }[] } {
  return typeof (store as { contents?: unknown }).contents === 'function';
}

/**
 * Open a GeoZarr store, group or array. An array that depends on its group (or on the
 * pyramid it is a level of) is opened from there, with that one variable listed.
 */
export async function openDataset(
  url: string,
  makeStore: StoreFactory = httpStore,
): Promise<Dataset> {
  const raw = makeStore(url);
  const store: Store = await zarr
    .withMaybeConsolidatedMetadata(raw as zarr.AsyncReadable, { format: 'v3' })
    .catch((e: unknown) => {
      if (e instanceof SyntaxError) return raw; // not JSON: reported below
      throw e;
    });
  const contents = hasContents(store) ? store.contents() : null;
  const reader = new Reader(
    store,
    contents ? new Set(contents.map((c) => c.path.slice(1))) : undefined,
  );
  const root = await reader.node('');
  if (!root) {
    const old = await Promise.all(['/.zgroup', '/.zarray'].map((k) => raw.get(k as `/${string}`)));
    throw new GeoZarrError(
      old.some(Boolean)
        ? 'This is Zarr version 2; GeoZarr needs version 3.'
        : 'There is no Zarr version 3 data at this address (no zarr.json).',
    );
  }
  const variable = (name: string) => reader.variable(name);

  if (root.node_type === 'array') {
    try {
      return { url, store, variables: [await variable('.')], variable };
    } catch (own) {
      const leaf = decodeURIComponent(leafOf(new URL(url).pathname.replace(/\/+$/, '')));
      let up = parentUrl(url);
      // The group, then the pyramid the group is a level of.
      for (let i = 0; i < 2 && up; i++) {
        const base = up;
        const ds = new Reader(makeStore(base));
        try {
          const v = await ds.variable(leaf);
          return { url: base, store: ds.store, variables: [v], variable: (n) => ds.variable(n) };
        } catch {
          up = parentUrl(base);
        }
      }
      throw own;
    }
  }

  if (!contents) return { url, store, variables: [], variable };
  const variables: Variable[] = [];
  let problem: unknown = null;
  for (const name of await reader.names(contents)) {
    try {
      variables.push(await variable(name));
    } catch (e) {
      if (!(e instanceof GeoZarrError)) throw e;
      problem ??= e;
    }
  }
  if (!variables.length) throw problem ?? new GeoZarrError('The store has no variables to draw.');
  return { url, store, variables, variable };
}
