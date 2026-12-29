import { describe, expect, it } from 'vitest';

import { tileCoords } from '@/sources/raster/protocol';
import { levelFor, renderTile, suggestRange, zoomRange } from '@/sources/raster/render';
import { MemoryZarr, WORLD, worldAttrs } from '@/test/zarr';

import { fillAttribute } from './chunks';
import { crsOf } from './crs';
import { openDataset } from './metadata';
import { geozarrTiles, parseGeoZarrUrl, type GeoZarrSpec } from './url';

const URL_ = 'https://data.test/s.zarr';
const yx = ['y', 'x'];
const geo = { 'proj:code': 'EPSG:3857', 'spatial:dimensions': yx };

/** measurements: a pyramid with `a` at 8 and 4 cells, and `b` only at 4. */
function pyramid(): MemoryZarr {
  return new MemoryZarr()
    .group('', { 'proj:code': 'EPSG:4326' })
    .group('m', {
      ...geo,
      multiscales: {
        layout: [
          { asset: 'fine', ...worldAttrs(8) },
          // A wrong relative scale, as in published stores: it must not be used.
          {
            asset: 'coarse',
            derived_from: 'fine',
            transform: { scale: [16, 16] },
            ...worldAttrs(4),
          },
        ],
      },
    })
    .group('m/fine')
    .group('m/coarse')
    .array('m/fine/a', { shape: [8, 8], names: yx, chunks: [4, 4], value: (r, c) => r * 8 + c })
    .array('m/coarse/a', { shape: [4, 4], names: yx, value: (r) => r })
    .array('m/coarse/b', { shape: [4, 4], names: yx, value: () => 5 })
    .array('m/fine/x', { shape: [8], names: ['x'], value: (c) => c });
}

const spec = (o: Partial<GeoZarrSpec> = {}): GeoZarrSpec => ({
  url: URL_,
  variables: ['m/a'],
  range: [0, 3],
  colors: ['#000000', '#ffffff'],
  ...o,
});

const pixel = (rgba: Uint8ClampedArray | null, x: number, y: number, size: number) =>
  rgba && [...rgba.slice((y * size + x) * 4, (y * size + x) * 4 + 4)];

describe('tile URL', () => {
  it('round-trips, with awkward names and store addresses', () => {
    const s: GeoZarrSpec = {
      url: 'https://h.test/a b.zarr?token=x&y=1',
      variables: ['m/a,b', 'c&d', 'e'],
      range: [-0.5, 1e6],
      select: { 'step:h': 3 },
    };
    expect(parseGeoZarrUrl(geozarrTiles(s))).toEqual(s);
    const one = { ...s, variables: ['v'], ramp: 'Viridis', colors: ['#440154', '#fde725'] };
    expect(parseGeoZarrUrl(geozarrTiles(one))).toEqual(one);
  });

  it('rejects what it cannot draw', () => {
    for (const bad of [
      'https://t/{z}/{x}/{y}.png',
      'geozarr://tile/0/0/0?var=a&range=0,1',
      'geozarr://tile/0/0/0?url=u&var=a&var=b&range=0,1',
      'geozarr://tile/0/0/0?url=u&var=a&range=0',
      'geozarr://tile/0/0/0?url=u&var=a&range=,',
      undefined,
    ])
      expect(parseGeoZarrUrl(bad)).toBeNull();
    expect(tileCoords('geozarr://tile/3/2/1?url=u')).toEqual({ z: 3, x: 2, y: 1 });
  });
});

describe('openDataset', () => {
  it('lists the variables of a store, each with the levels it has', async () => {
    const z = pyramid().consolidate();
    const ds = await openDataset(URL_, z.open);
    expect(z.requests).toEqual(['/zarr.json']); // `m/fine/b` is known to be missing
    expect(ds.variables.map((v) => [v.name, v.levels.map((l) => l.width)])).toEqual([
      ['m/a', [8, 4]],
      ['m/b', [4]],
    ]);
  });

  it("uses the group's CRS, not the store root's", async () => {
    const ds = await openDataset(URL_, pyramid().consolidate().open);
    expect(ds.variables[0]!.crs.geographic).toBe(false);
    expect(ds.variables[0]!.extent[3]).toBeCloseTo(85.0511, 3);
  });

  it('finds a variable by name when the store does not list its content', async () => {
    const ds = await openDataset(URL_, pyramid().open);
    expect(ds.variables).toEqual([]);
    expect((await ds.variable('m/a')).levels).toHaveLength(2);
    await expect(ds.variable('m/zzz')).rejects.toThrow('There is no variable "m/zzz"');
  });

  it('opens an array inside a pyramid from its group', async () => {
    const ds = await openDataset(`${URL_}/m/fine/a`, pyramid().open);
    expect(ds.url).toBe(`${URL_}/m`);
    expect(ds.variables[0]!.name).toBe('a');
    expect(ds.variables[0]!.levels).toHaveLength(2);
  });

  it('opens a self-describing array, and a pyramid of arrays', async () => {
    const alone = new MemoryZarr().array('', {
      shape: [4, 4],
      names: yx,
      attributes: { ...geo, ...worldAttrs(4) },
    });
    expect((await openDataset(URL_, alone.open)).variables[0]!.levels[0]!.path).toBe('');
    const arrays = new MemoryZarr()
      .group('', {
        ...geo,
        multiscales: {
          layout: [
            { asset: '1', ...worldAttrs(4) },
            { asset: '0', ...worldAttrs(8) },
          ],
        },
      })
      .array('0', { shape: [8, 8], names: yx })
      .array('1', { shape: [4, 4], names: yx })
      .consolidate();
    const ds = await openDataset(URL_, arrays.open);
    expect(ds.variables.map((v) => v.name)).toEqual(['.']);
    expect(ds.variables[0]!.levels.map((l) => l.path)).toEqual(['0', '1']);
  });

  it('places levels from the shapes when only the group has a transform', async () => {
    const z = new MemoryZarr()
      .group('', {
        ...geo,
        ...worldAttrs(8),
        multiscales: { layout: [{ asset: 'f' }, { asset: 'c' }] },
      })
      .array('f/v', { shape: [8, 8], names: yx })
      .array('c/v', { shape: [2, 2], names: yx })
      .group('f')
      .group('c')
      .consolidate();
    const v = (await openDataset(URL_, z.open)).variables[0]!;
    expect(v.levels[1]!.transform[0]).toBeCloseTo(WORLD);
  });

  it('moves a node-registered transform to the corner of the cells', async () => {
    const z = new MemoryZarr().array('', {
      shape: [4, 4],
      names: yx,
      attributes: {
        ...geo,
        'spatial:registration': 'node',
        'spatial:transform': [10, 0, 5, 0, -10, 35],
      },
    });
    const v = (await openDataset(URL_, z.open)).variables[0]!;
    expect(v.levels[0]!.transform).toEqual([10, 0, 0, 0, -10, 40]);
  });

  it('says what is wrong with data that is not GeoZarr', async () => {
    const one = (attributes: Record<string, unknown>, names = yx) =>
      openDataset(URL_, new MemoryZarr().array('', { shape: [4, 4], names, attributes }).open);
    await expect(one({})).rejects.toThrow('no coordinate system');
    await expect(one({ 'proj:code': 'EPSG:4326' })).rejects.toThrow('does not say where it lies');
    await expect(one(geo)).rejects.toThrow('no spatial:transform');
    await expect(one({ ...geo, ...worldAttrs(4) }, ['a', 'b'])).rejects.toThrow(
      'no dimensions named',
    );
    await expect(one({ ...geo, 'spatial:transform_type': 'rpc' })).rejects.toThrow('rpc');
    await expect(one({ ...geo, ...worldAttrs(4), 'proj:code': 'EPSG:2154' })).rejects.toThrow(
      'EPSG:2154',
    );
    await expect(openDataset(URL_, new MemoryZarr().open)).rejects.toThrow('no zarr.json');
    const v2 = new MemoryZarr();
    v2.files.set('/.zgroup', new Uint8Array([1]));
    await expect(openDataset(URL_, v2.open)).rejects.toThrow('version 2');
  });
});

describe('crsOf', () => {
  it('reads codes, derived UTM codes and WKT2', () => {
    expect(crsOf({ 'proj:code': 'OGC:CRS84' }).geographic).toBe(true);
    const [x, y] = crsOf({ 'proj:code': 'EPSG:25830' }).forward([-3, 40])!;
    expect(x).toBeCloseTo(500000, 0);
    expect(y).toBeCloseTo(4427757, 0);
  });

  it('gives nothing far outside a projection', () => {
    expect(crsOf({ 'proj:code': 'EPSG:32630' }).forward([87, 0])).toBeNull();
  });
});

describe('renderTile', () => {
  const open = () => openDataset(URL_, pyramid().consolidate().open);

  it('draws the values through the colours', async () => {
    // 4 px wide: the 4-cell level, whose value is its row.
    const t = await renderTile(await open(), spec(), { z: 0, x: 0, y: 0 }, 4);
    expect([0, 1, 2, 3].map((y) => pixel(t, 1, y, 4)?.[0])).toEqual([0, 85, 170, 255]);
    expect(pixel(t, 1, 0, 4)?.[3]).toBe(255);
  });

  it('uses the finer level when zoomed in', async () => {
    const t = await renderTile(await open(), spec({ range: [0, 255] }), { z: 1, x: 1, y: 1 }, 4);
    expect(pixel(t, 0, 0, 4)?.[0]).toBe(4 * 8 + 4);
    expect(pixel(t, 3, 3, 4)?.[0]).toBe(63);
  });

  it('draws three variables as red, green and blue', async () => {
    const s = spec({ variables: ['m/a', 'm/b', 'm/b'], range: [0, 5] });
    const t = await renderTile(await open(), s, { z: 0, x: 0, y: 0 }, 4);
    expect(pixel(t, 0, 0, 4)).toEqual([0, 255, 255, 255]);
  });

  it('leaves no-data and missing chunks transparent, and applies scale and offset', async () => {
    const attributes = { ...geo, ...worldAttrs(4), scale_factor: 10, add_offset: 1, _FillValue: 9 };
    const z = new MemoryZarr().array('', {
      shape: [4, 4],
      names: yx,
      type: 'int64',
      attributes,
      value: (r, c) => (c === 0 ? 9 : r),
    });
    const s = spec({ variables: ['.'], range: [0, 255] });
    const t = await renderTile(await openDataset(URL_, z.open), s, { z: 0, x: 0, y: 0 }, 4);
    expect(pixel(t, 0, 2, 4)?.[3]).toBe(0);
    expect(pixel(t, 1, 2, 4)).toEqual([21, 21, 21, 255]);

    const empty = new MemoryZarr().array('', {
      shape: [4, 4],
      names: yx,
      attributes: { ...geo, ...worldAttrs(4) },
    });
    const none = await renderTile(await openDataset(URL_, empty.open), s, { z: 0, x: 0, y: 0 }, 4);
    expect([...none!].every((b) => b === 0)).toBe(true);
  });

  it('reads the chosen position of the other dimensions, in any order', async () => {
    const z = new MemoryZarr().array('', {
      shape: [4, 3, 4],
      names: ['x', 'time', 'y'],
      chunks: [2, 2, 4],
      attributes: { ...geo, ...worldAttrs(4) },
      value: (x, time, y) => x * 100 + time * 10 + y,
    });
    const ds = await openDataset(URL_, z.open);
    expect(ds.variables[0]!.dimensions).toEqual([{ name: 'time', size: 3 }]);
    const s = spec({ variables: ['.'], range: [0, 255], select: { time: 2 } });
    const t = await renderTile(ds, s, { z: 0, x: 0, y: 0 }, 4);
    expect(pixel(t, 1, 3, 4)?.[0]).toBe(123);
  });

  it('draws longitudes 0–360 on both sides of Greenwich', async () => {
    const z = new MemoryZarr().array('', {
      shape: [2, 4],
      names: yx,
      attributes: {
        'proj:code': 'EPSG:4326',
        'spatial:dimensions': yx,
        'spatial:transform': [90, 0, 0, 0, -90, 90],
      },
      value: (_, c) => c,
    });
    const ds = await openDataset(URL_, z.open);
    expect(ds.variables[0]!.extent).toEqual([-180, -90, 180, 90]);
    const t = await renderTile(ds, spec({ variables: ['.'] }), { z: 0, x: 0, y: 0 }, 4);
    expect([0, 1, 2, 3].map((x) => pixel(t, x, 1, 4)?.[0])).toEqual([170, 255, 0, 85]);
  });

  it('gives null away from the data, and reads each chunk once', async () => {
    const z = new MemoryZarr().array('', {
      shape: [10, 10],
      names: yx,
      attributes: {
        'proj:code': 'EPSG:32630',
        'spatial:dimensions': yx,
        'spatial:transform': [10000, 0, 500000, 0, -10000, 4430000],
      },
      value: () => 1,
    });
    const ds = await openDataset(URL_, z.open);
    const s = spec({ variables: ['.'] });
    expect(await renderTile(ds, s, { z: 1, x: 1, y: 1 })).toBeNull();
    // About ten pixels of a tile that spans 22 degrees.
    const world = await renderTile(ds, s, { z: 4, x: 7, y: 6 });
    expect(world!.some((b) => b > 0)).toBe(true);
    await renderTile(ds, s, { z: 5, x: 15, y: 12 });
    expect(z.requests.filter((r) => r.includes('/c/'))).toHaveLength(1);
  });
});

describe('defaults', () => {
  it('suggests a range and zoom levels', async () => {
    const ds = await openDataset(URL_, pyramid().consolidate().open);
    expect(await suggestRange(ds, ['m/a'])).toEqual([0, 3]);
    expect(await suggestRange(ds, ['m/b'])).toEqual([5, 6]);
    expect(zoomRange(ds.variables[0]!)).toEqual({ minzoom: 0, maxzoom: 0 });
  });

  it('waits for a closer zoom on a large array without overviews', async () => {
    const n = 2 ** 17;
    const z = new MemoryZarr().array('', {
      shape: [n, n],
      names: yx,
      chunks: [1024, 1024],
      attributes: { ...geo, ...worldAttrs(n) },
    });
    const v = (await openDataset(URL_, z.open)).variables[0]!;
    expect(zoomRange(v)).toEqual({ minzoom: 6, maxzoom: 9 });
  });

  it('picks the coarsest level that is sharp enough', () => {
    const levels = [10, 20, 60].map((resolution) => ({ resolution })) as never[];
    expect((levelFor(levels, 25) as { resolution: number }).resolution).toBe(20);
    expect((levelFor(levels, 1) as { resolution: number }).resolution).toBe(10);
  });

  it('reads fill values written as numbers, text or base64', () => {
    expect(fillAttribute(-9999)).toBe(-9999);
    expect(fillAttribute('NaN')).toBeNaN();
    expect(fillAttribute('AAAAAAAA+H8=')).toBeNaN();
    expect(fillAttribute(undefined)).toBeNull();
  });
});
