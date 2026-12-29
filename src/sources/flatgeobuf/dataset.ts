/** A FlatGeobuf file read by parts: its header, and the features of an area. */
import { ByteBuffer } from 'flatbuffers';
import type { CrsMeta } from 'flatgeobuf/lib/mjs/crs-meta.js';
import { Feature as FgbFeature } from 'flatgeobuf/lib/mjs/flat-geobuf/feature.js';
import { fromFeature } from 'flatgeobuf/lib/mjs/geojson/feature.js';
import { fromByteBuffer, type HeaderMeta } from 'flatgeobuf/lib/mjs/header-meta.js';
import { calcTreeSize } from 'flatgeobuf/lib/mjs/packedrtree.js';
import type { Feature, Geometry, Position } from 'geojson';

import type { Extent, XY } from '../raster/crs';
import { RasterError } from '../raster/error';
import { httpRanges, type ReadRange } from '../ranges';
import { mapPositions } from '../vector/geometry';
import { crsOfHeader } from './crs';
import { IndexTree, type Hit } from './index-tree';
import { Pages } from './pages';

/** A tile that needs more than this is refused: it would freeze the browser. */
export const MAX_TILE_FEATURES = 100_000;
export const MAX_TILE_BYTES = 32 * 1024 * 1024;

/** Before the header: 8 magic bytes and the header's size. */
const PROLOGUE = 12;
const MAX_HEADER = 10 * 1024 * 1024;

const damaged = () => new RasterError('The FlatGeobuf file is damaged.');

/** True for the first bytes of any version of the format. */
export const isFlatgeobuf = (b: Uint8Array) => b[0] === 0x66 && b[1] === 0x67 && b[2] === 0x62;

/** Read the header from the start of a file, or say how many bytes it takes. */
export function readHeader(bytes: Uint8Array): { header: HeaderMeta; end: number } | number {
  if (!isFlatgeobuf(bytes)) throw new RasterError('This is not a FlatGeobuf file.');
  if (bytes[3] !== 3) {
    throw new RasterError(`Version ${bytes[3]} of the FlatGeobuf format is not supported.`);
  }
  if (bytes.length < PROLOGUE) throw damaged();
  const size = new DataView(bytes.buffer, bytes.byteOffset).getUint32(8, true);
  if (size < 8 || size > MAX_HEADER) throw damaged();
  const end = PROLOGUE + size;
  if (bytes.length < end) return end;
  try {
    // A copy from the size prefix on: the reader needs its numbers aligned.
    return { header: fromByteBuffer(new ByteBuffer(bytes.slice(8, end))), end };
  } catch {
    throw damaged();
  }
}

export const indexSize = (h: HeaderMeta) =>
  h.indexNodeSize > 0 && h.featuresCount > 0 ? calcTreeSize(h.featuresCount, h.indexNodeSize) : 0;

/** One feature, from its size prefix on, in the file's coordinates. */
export function readFeature(
  bytes: Uint8Array,
  index: number,
  header: HeaderMeta,
): Feature<Geometry | null> {
  const buffer = new ByteBuffer(bytes.slice());
  const f = fromFeature(
    index,
    FgbFeature.getSizePrefixedRootAsFeature(buffer),
    header,
  ) as Feature<Geometry | null>;
  // Binary attributes have no use on a map.
  for (const c of header.columns ?? []) if (c.type === 14) delete f.properties?.[c.name];
  // Curves and surfaces (circular strings, TIN…) have no GeoJSON form.
  return f.geometry && !drawable(f.geometry) ? { ...f, geometry: null } : f;
}

function drawable(g: Geometry): boolean {
  if (g.type === 'GeometryCollection') return g.geometries.every(drawable);
  return Array.isArray(g.coordinates) && /^(Multi)?(Point|LineString|Polygon)$/.test(g.type);
}

/** Refuse, before downloading them, more features than a tile can hold. */
export function checkAmount(hits: Hit[]): void {
  let bytes = 0;
  for (const h of hits) bytes += h.length ?? 0;
  if (hits.length > MAX_TILE_FEATURES || bytes > MAX_TILE_BYTES) {
    throw new RasterError('There is too much data here to draw at this zoom level: zoom in.');
  }
}

export interface Dataset {
  url: string;
  header: HeaderMeta;
  index: IndexTree;
  /** Lon/lat. East can pass 180, when the data crosses the date line. */
  extent: Extent;
  /** On an older datum whose shift is not known: some 100 m off. */
  approximate: boolean;
  /** x/y of the file → lon/lat within `extent`. */
  toLonLat: (p: XY) => XY | null;
  /** The features that meet a lon/lat box, in lon/lat. */
  within: (box: Extent, signal?: AbortSignal) => Promise<Feature[]>;
  /** Some features, spread over the file. */
  sample: (n: number) => Promise<Feature[]>;
}

const STEPS = 16;

/** The box around a box in another coordinate system, by a grid of points over it. */
function boxThrough(box: Extent, convert: (p: XY) => XY | null): Extent | null {
  const out: Extent = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i <= STEPS; i++) {
    for (let j = 0; j <= STEPS; j++) {
      const p = convert([
        box[0] + ((box[2] - box[0]) * i) / STEPS,
        box[1] + ((box[3] - box[1]) * j) / STEPS,
      ]);
      if (!p) continue;
      out[0] = Math.min(out[0], p[0]);
      out[1] = Math.min(out[1], p[1]);
      out[2] = Math.max(out[2], p[0]);
      out[3] = Math.max(out[3], p[1]);
    }
  }
  return out[0] <= out[2] ? out : null;
}

const meets = (a: Extent, b: Extent): Extent | null => {
  const box: Extent = [
    Math.max(a[0], b[0]),
    Math.max(a[1], b[1]),
    Math.min(a[2], b[2]),
    Math.min(a[3], b[3]),
  ];
  return box[0] <= box[2] && box[1] <= box[3] ? box : null;
};

export async function openFlatgeobuf(
  url: string,
  read: ReadRange = httpRanges(url),
): Promise<Dataset> {
  const pages = new Pages(read);
  const start = async (length: number) => (await pages.read([{ offset: 0, length }]))[0];
  let found = readHeader((await start(32 * 1024)) as Uint8Array);
  if (typeof found === 'number') found = readHeader((await start(found)) as Uint8Array);
  if (typeof found === 'number') throw damaged();
  const { header, end } = found;
  if (!header.indexNodeSize) {
    throw new RasterError(
      'This FlatGeobuf file has no spatial index, which reading it by parts needs. Create it again with one: ogr2ogr -f FlatGeobuf output.fgb input.fgb',
    );
  }
  if (!header.featuresCount) throw new RasterError('The file has no features.');

  const index = new IndexTree(pages, end, header.featuresCount, header.indexNodeSize);
  const featuresStart = end + indexSize(header);
  const own = await index.extent();
  if (!own.every(Number.isFinite)) throw new RasterError('The file has no features.');
  const { crs, approximate, lonLat } = await crsOfHeader(header.crs as CrsMeta | null, own);

  // Near the date line a projection gives longitudes on both sides of 180. Data that spans
  // less than half the world is kept together, around its centre.
  const middle = crs.inverse([(own[0] + own[2]) / 2, (own[1] + own[3]) / 2]);
  const around = ([lon, lat]: XY): XY => [
    middle ? lon - 360 * Math.round((lon - middle[0]) / 360) : lon,
    lat,
  ];
  const plain = (p: XY) => crs.inverse(p);
  const unwrapped = (p: XY) => {
    const q = crs.inverse(p);
    return q && around(q);
  };
  const together = lonLat || crs.geographic ? null : boxThrough(own, unwrapped);
  const regional = !!together && together[2] - together[0] < 180;
  const toLonLat = lonLat ? (p: XY) => p : regional ? unwrapped : plain;
  const extent = lonLat ? own : regional ? together : boxThrough(own, plain);
  if (!extent) throw new RasterError('The coordinates of the file do not fit its system.');

  const load = async (hits: Hit[]): Promise<Feature[]> => {
    const unknown = hits.filter((h) => h.length === null);
    const sizes = await pages.read(
      unknown.map((h) => ({ offset: featuresStart + h.offset, length: 4 })),
    );
    unknown.forEach((h, i) => {
      const b = sizes[i] as Uint8Array;
      if (b.length < 4) throw damaged();
      h.length = 4 + new DataView(b.buffer, b.byteOffset).getUint32(0, true);
      if (h.length > MAX_TILE_BYTES) throw damaged();
    });
    const parts = await pages.read(
      hits.map((h) => ({ offset: featuresStart + h.offset, length: h.length as number })),
    );
    const features: Feature[] = [];
    parts.forEach((bytes, i) => {
      const { index: id, length } = hits[i] as Hit;
      if (bytes.length < (length as number)) throw damaged();
      const f = readFeature(bytes, id, header);
      if (!f.geometry) return;
      let valid = true;
      const geometry = mapPositions(f.geometry, (p): Position => {
        const q = toLonLat(p as XY);
        if (q) return [q[0], q[1]];
        valid = false;
        return [0, 0];
      });
      if (valid) features.push({ ...f, geometry });
    });
    return features;
  };

  return {
    url,
    header,
    index,
    extent,
    approximate,
    toLonLat,
    async within(box, signal) {
      const inside = meets(box, extent);
      if (!inside) return [];
      let own: Extent | null = inside;
      if (!lonLat) {
        own = boxThrough(inside, (p) => crs.forward(p));
        if (!own) return [];
        // Curved edges can pass a little outside the grid of points.
        // The rest is for rounding: the box of a single point has no width.
        const margin = (from: number, to: number) =>
          (to - from) / STEPS + 1e-9 * Math.max(1, Math.abs(from), Math.abs(to));
        const [dx, dy] = [margin(own[0], own[2]), margin(own[1], own[3])];
        own = [own[0] - dx, own[1] - dy, own[2] + dx, own[3] + dy];
      }
      const hits = await index.search(own, checkAmount);
      signal?.throwIfAborted();
      return load(hits);
    },
    sample: async (n) => load(await index.leaves(n)),
  };
}
