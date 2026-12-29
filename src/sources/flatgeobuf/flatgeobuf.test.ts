import { readFileSync } from 'node:fs';

import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { adoptStyle, validateDocument } from '@/document/validate';
import { flatgeobufSource } from '@/sources/build';
import { formatOfUrl } from '@/sources/vector/formats';
import { vectorFromFile } from '@/sources/vector';

import type { Extent } from '../raster/crs';
import type { TileCoords } from '../raster/model';
import { checkAmount, openFlatgeobuf, type Dataset } from './dataset';
import { flatgeobufProtocol } from './protocol';
import { renderVectorTile } from './tile';
import { flatgeobufTiles, parseFlatgeobufUrl } from './url';
import { minZoomOf } from './zoom';

/**
 * Files made with GDAL. The grids hold 8 × 8 rectangles "c<i>-<j>", whose south-west
 * corners are at -9 + 0.12 i, 37 + 0.24 j, and which measure 0.1 × 0.2 degrees.
 */
const bytesOf = (name: string) => new Uint8Array(readFileSync(`src/test/fgb/${name}.fgb`));

function reader(name: string) {
  const bytes = bytesOf(name);
  const requests: [number, number][] = [];
  const read = async (offset: number, length: number) => {
    requests.push([offset, length]);
    return bytes.slice(offset, offset + length).buffer;
  };
  return { read, requests };
}
const open = (name: string) => openFlatgeobuf(`https://a.test/${name}.fgb`, reader(name).read);

const ringOf = (f?: GeoJSON.Feature) =>
  ((f?.geometry as GeoJSON.Polygon | undefined)?.coordinates[0] ?? []) as [number, number][];

/** The rectangles that meet a box. */
function expected([w, s, e, n]: Extent): string[] {
  const names: string[] = [];
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      const [x, y] = [-9 + i * 0.12, 37 + j * 0.24];
      if (x <= e && x + 0.1 >= w && y <= n && y + 0.2 >= s) names.push(`c${i}-${j}`);
    }
  }
  return names.sort();
}

function tileAt(lon: number, lat: number, z: number): TileCoords {
  const phi = (lat * Math.PI) / 180;
  const y = (1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2;
  return { z, x: Math.floor((lon / 360 + 0.5) * 2 ** z), y: Math.floor(y * 2 ** z) };
}

function decode(data: ArrayBuffer, { z, x, y }: TileCoords) {
  const layer = new VectorTile(new Pbf(new Uint8Array(data))).layers.features;
  return Array.from({ length: layer?.length ?? 0 }, (_, i) => layer!.feature(i).toGeoJSON(x, y, z));
}

function serve(name: string, status = 206) {
  const bytes = bytesOf(name);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: { headers?: { Range?: string } }) => {
      const [from, to] = (/(\d+)-(\d+)/.exec(init?.headers?.Range ?? '') ?? [])
        .slice(1)
        .map(Number);
      return new Response(status === 206 ? bytes.slice(from, (to as number) + 1) : bytes, {
        status,
      });
    }),
  );
}
afterEach(() => vi.unstubAllGlobals());

describe('reading by area', () => {
  const box: Extent = [-8.7, 37.55, -8.4, 38.1];

  it.each(['grid', 'grid-3763', 'grid-4674', 'custom'])(
    'finds the features of %s',
    async (name) => {
      const ds = await open(name);
      const found = await ds.within(box);
      const names = found.map((f) => f.properties?.name as string).sort();
      // The box is a little wider in a projected system, but nothing may be missing.
      for (const n of expected(box)) expect(names).toContain(n);
      expect(names.length).toBeLessThan(name === 'grid' ? expected(box).length + 1 : 30);
      // Around a projected box, the box in degrees is a little larger.
      [-9, 37, -8.06, 38.88].forEach((v, i) => {
        const beyond = ((ds.extent[i] as number) - v) * (i < 2 ? -1 : 1);
        expect(beyond).toBeGreaterThan(-1e-6);
        expect(beyond).toBeLessThan(name.startsWith('grid-3') || name === 'custom' ? 0.05 : 1e-6);
      });
      const f = found.find((x) => x.properties?.name === 'c3-3');
      const [corner] = ringOf(f);
      expect(corner?.[0]).toBeCloseTo(-8.64, 6);
      expect(corner?.[1]).toBeCloseTo(37.72, 6);
    },
  );

  it('reads each part once, also for tiles that ask at the same time', async () => {
    const { read, requests } = reader('grid');
    const ds = await openFlatgeobuf('https://a.test/x.fgb', read);
    await Promise.all([ds.within(box), ds.within(box), ds.within(ds.extent)]);
    expect(requests).toHaveLength(1);
  });

  it('says what is wrong with a file', async () => {
    await expect(open('no-index')).rejects.toThrow('no spatial index');
    await expect(open('no-crs')).rejects.toThrow('does not say its coordinate system');
    const text = new TextEncoder().encode('<html>nothing here</html>');
    await expect(openFlatgeobuf('x', async () => text.slice().buffer)).rejects.toThrow(
      'not a FlatGeobuf',
    );
    const half = bytesOf('grid').slice(0, 200);
    await expect(openFlatgeobuf('x', async (o) => half.slice(o).buffer)).rejects.toThrow('damaged');
  });

  it('goes on after a tile is cancelled', async () => {
    const ds = await open('grid');
    const abort = new AbortController();
    const cancelled = ds.within(box, abort.signal);
    const other = ds.within(box);
    abort.abort();
    await expect(cancelled).rejects.toThrow();
    expect(await other).toHaveLength(expected(box).length);
  });
});

describe('tiles', () => {
  it('holds the features where they are, with their attributes', async () => {
    const tile = tileAt(-8.59, 37.8, 10);
    const found = decode(await renderVectorTile(await open('grid-3763'), tile), tile);
    const f = found.find((x) => x.properties?.name === 'c3-3');
    expect(f?.properties).toEqual({ name: 'c3-3', n: 63, share: 0.15, ok: false });
    expect(f?.id).toBeTypeOf('number');
    const ring = ringOf(f);
    expect(Math.min(...ring.map((p) => p[0]))).toBeCloseTo(-8.64, 3);
    expect(Math.max(...ring.map((p) => p[0]))).toBeCloseTo(-8.54, 3);
  });

  it('finds a single point, in every tile above it', async () => {
    const ds = await open('one-point');
    const [lon, lat] = [ds.extent[0], ds.extent[1]];
    for (let z = 0; z <= 16; z++) {
      const tile = tileAt(lon, lat, z);
      expect(decode(await renderVectorTile(ds, tile), tile).length, `zoom ${z}`).toBeGreaterThan(0);
    }
  });

  it('is empty, not missing, where there is nothing', async () => {
    expect((await renderVectorTile(await open('grid'), tileAt(10, 50, 8))).byteLength).toBe(0);
  });

  it('draws both sides of the date line', async () => {
    const ds = await open('date-line');
    expect(ds.extent[0]).toBeCloseTo(179.5, 5);
    expect(ds.extent[2]).toBeCloseTo(180.5, 5);
    for (const [lon, odd] of [
      [179.5, 0],
      [-179.5, 1],
    ] as const) {
      const tile = tileAt(lon, -40.8, 6);
      const found = decode(await renderVectorTile(ds, tile), tile);
      expect(found).toHaveLength(20);
      expect(found.every((f) => (f.properties?.n as number) % 2 === odd)).toBe(true);
    }
  });
});

describe('large files', () => {
  /** `count` features of `each` bytes over 10 × 10 degrees, or all in one place. */
  const large = (count: number, each: number, spot = false) => {
    const features = Math.ceil(count / 1000);
    const nodes = Array.from({ length: 1000 }, (_, i) => {
      const [x, y] = spot ? [5, 5] : [((i % 32) / 32) * 10, (Math.floor(i / 32) / 32) * 10];
      return { box: [x, y, x + 0.01, y + 0.01], offset: 0 };
    });
    return {
      extent: [0, 0, 10, 10],
      toLonLat: (p: [number, number]) => p,
      index: {
        count,
        lastOffset: async () => count * each,
        summary: async () => ({ nodes, features }),
      },
    } as unknown as Dataset;
  };

  it('start closer the more there is to download', async () => {
    const zooms = await Promise.all(
      [large(3000, 4000), large(1e6, 100), large(1e6, 2000), large(1e7, 2000)].map(minZoomOf),
    );
    expect(zooms[0]).toBe(0);
    expect(zooms).toEqual([...zooms].sort((a, b) => a - b));
    expect(new Set(zooms).size).toBe(4);
  });

  it('start closer when the data is dense in one place', async () => {
    expect(await minZoomOf(large(1e6, 100, true))).toBeGreaterThan(
      await minZoomOf(large(1e6, 100)),
    );
  });

  it('refuses a tile with too much', () => {
    const hits = (n: number, length: number) =>
      Array.from({ length: n }, (_, index) => ({ index, offset: index * length, length }));
    expect(() => checkAmount(hits(1000, 1000))).not.toThrow();
    expect(() => checkAmount(hits(100_001, 10))).toThrow('zoom in');
    expect(() => checkAmount(hits(40, 1024 * 1024))).toThrow('zoom in');
  });
});

describe('as a source', () => {
  it('knows its address', () => {
    const url = 'https://a.test/a b.fgb?x=1&y={z}';
    expect(parseFlatgeobufUrl(flatgeobufTiles(url))).toBe(url);
    expect(parseFlatgeobufUrl('flatgeobuf://https://a.test/x.fgb')).toBeNull();
    expect(formatOfUrl('https://a.test/x.fgb')).toBe('flatgeobuf');
  });

  it('is added as vector tiles, and read back from a plain style', async () => {
    serve('grid');
    const { added, approximate } = await flatgeobufSource('https://a.test/areas.fgb');
    expect(approximate).toBe(false);
    expect(added.layers).toEqual([{ type: 'fill', source_layer: 'features' }]);
    expect(added.info).toMatchObject({ kind: 'flatgeobuf', title: 'areas', feature_count: 64 });
    expect(added.info.inner_layers?.[0]?.fields).toMatchObject({
      name: 'String',
      n: 'Number',
      ok: 'Boolean',
    });
    const style = {
      version: 8 as const,
      sources: { a: added.source },
      layers: [{ id: 'l', type: 'fill' as const, source: 'a', 'source-layer': 'features' }],
    };
    expect(validateDocument(style).errors).toEqual([]);
    const meta = adoptStyle(style).style.metadata as {
      texugo_map_creator: { sources: Record<string, unknown> };
    };
    expect(meta.texugo_map_creator.sources.a).toMatchObject({
      kind: 'flatgeobuf',
      url: 'https://a.test/areas.fgb',
    });
  });

  it('gives each kind of geometry its layer', async () => {
    serve('mixed');
    const { added } = await flatgeobufSource('https://a.test/mixed.fgb');
    expect(added.layers.map((l) => [l.type, l.geometry])).toEqual([
      ['fill', 'polygon'],
      ['line', 'line'],
      ['circle', 'point'],
    ]);
  });

  it('needs a server that reads by parts', async () => {
    serve('grid', 200);
    await expect(flatgeobufSource('https://a.test/whole.fgb')).rejects.toThrow('range requests');
  });

  it('answers MapLibre', async () => {
    serve('grid');
    const { z, x, y } = tileAt(-8.59, 37.8, 9);
    const url = flatgeobufTiles('https://a.test/p.fgb')
      .replace('{z}', String(z))
      .replace('{x}', String(x))
      .replace('{y}', String(y));
    const { data } = await flatgeobufProtocol({ url }, new AbortController());
    expect(data).toBeInstanceOf(ArrayBuffer);
    expect(decode(data, { z, x, y }).length).toBeGreaterThan(5);
  });
});

describe('local files', () => {
  it.each(['grid', 'grid-3763', 'no-index'])('converts %s', async (name) => {
    const r = await vectorFromFile(new File([bytesOf(name) as BlobPart], `${name}.fgb`));
    expect(r.added.info).toMatchObject({
      kind: 'geojson-file',
      title: name,
      feature_count: 64,
      params: { format: 'flatgeobuf' },
    });
    const { features } = (r.added.source as unknown as { data: GeoJSON.FeatureCollection }).data;
    const f = features.find((x) => x.properties?.name === 'c3-3');
    const [corner] = ringOf(f);
    expect(corner?.[0]).toBeCloseTo(-8.64, 6);
    expect(corner?.[1]).toBeCloseTo(37.72, 6);
  });

  it('says when the coordinates are not degrees', async () => {
    const file = new File([bytesOf('no-crs') as BlobPart], 'x.fgb');
    await expect(vectorFromFile(file)).rejects.toThrow('coordinate system');
  });
});
