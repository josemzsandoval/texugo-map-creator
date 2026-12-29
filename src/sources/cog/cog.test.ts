import { afterEach, describe, expect, it, vi } from 'vitest';

import { tileCoords } from '@/sources/raster/protocol';
import { renderTile, suggestRange, zoomRange } from '@/sources/raster/render';
import { geoKeys, makeTiff, memoryRanges, worldTags, type TiffImage } from '@/test/tiff';

import { crsOfGeoKeys } from './crs';
import { openCog } from './metadata';
import { httpRanges } from '../ranges';
import { PagedSource } from './source';
import { cogTiles, parseCogUrl, type CogSpec } from './url';

const URL_ = 'https://data.test/image.tif';
const WORLD = { z: 0, x: 0, y: 0 };

const image = (o: Partial<TiffImage> = {}): TiffImage => ({
  width: 4,
  height: 4,
  tile: 16,
  value: (r, c) => r * 4 + c,
  tags: worldTags(o.width ?? 4),
  ...o,
});
const open = (images: TiffImage[], littleEndian = true) =>
  openCog(URL_, memoryRanges(makeTiff(images, littleEndian)));
const spec = (o: Partial<CogSpec> = {}): CogSpec => ({
  url: URL_,
  variables: ['1'],
  range: [0, 255],
  ...o,
});
const pixel = (rgba: Uint8ClampedArray | null, x: number, y: number, size = 4) =>
  rgba && [...rgba.slice((y * size + x) * 4, (y * size + x) * 4 + 4)];

describe('tile URL', () => {
  it('round-trips a ramp, RGB and the colours of the file', () => {
    const awkward = 'https://data.test/a b.tif?sig=1&x=%2F';
    for (const s of [
      spec({ url: awkward, range: [-1.5, 2e-7], ramp: 'Viridis', colors: ['#440154', '#fde725'] }),
      spec({ variables: ['4', '3', '2'] }),
      spec({ palette: true }),
    ]) {
      expect(parseCogUrl(cogTiles(s))).toEqual(s);
    }
    expect(tileCoords(cogTiles(spec()).replace('{z}/{x}/{y}', '3/2/1'))).toEqual({
      z: 3,
      x: 2,
      y: 1,
    });
  });

  it('leaves the cog:// addresses of other tools alone', () => {
    expect(parseCogUrl('cog://https://data.test/image.tif#color:BrewerBlues9,0,1')).toBeNull();
    expect(parseCogUrl('cog://tile/{z}/{x}/{y}?url=a&band=1&band=2&range=0,1')).toBeNull();
    expect(parseCogUrl('cog://tile/{z}/{x}/{y}?url=a&band=1')).toBeNull();
  });
});

describe('openCog', () => {
  it('uses overviews as levels, by their real size, and not masks or other pages', async () => {
    const ds = await open([
      image({ width: 5, height: 5 }),
      image({ width: 5, height: 5, subfile: 4, photometric: 4, tags: {} }),
      image({ width: 3, height: 3, subfile: 1, tags: {} }),
      image({ width: 3, height: 3, subfile: 5, photometric: 4, tags: {} }),
      image({ width: 2, height: 2, subfile: 0, tags: {} }),
    ]);
    const levels = ds.variables[0]!.levels;
    expect(levels.map((l) => [l.width, !!l.mask])).toEqual([
      [5, true],
      [3, true],
    ]);
    expect(levels[1]!.transform[0] / levels[0]!.transform[0]).toBeCloseTo(5 / 3);
    expect(ds.variables[0]!.extent[0]).toBeCloseTo(-180);
  });

  it('places the image from a tie point inside it, a matrix, or cell centres', async () => {
    const keys = geoKeys({ 1024: 2, 1025: 1, 2048: 4326 });
    const at = async (tags: TiffImage['tags']) =>
      (await open([image({ tags })])).variables[0]!.extent.map((v) => Math.round(v * 1e6) / 1e6);
    expect(await at({ 33550: [2, 1, 0], 33922: [1, 2, 0, 12, 48, 0], 34735: keys })).toEqual([
      10, 46, 18, 50,
    ]);
    const matrix = [2, 0, 0, 10, 0, -1, 0, 50, 0, 0, 0, 0, 0, 0, 0, 1];
    expect(await at({ 34264: matrix, 34735: keys })).toEqual([10, 46, 18, 50]);
    const centres = geoKeys({ 1024: 2, 1025: 2, 2048: 4326 });
    expect(await at({ 33550: [2, 1, 0], 33922: [0, 0, 0, 11, 49.5, 0], 34735: centres })).toEqual([
      10, 46, 18, 50,
    ]);
  });

  it('names bands, and leaves out the one with the opacity', async () => {
    const xml =
      '<GDALMetadata><Item name="DESCRIPTION" sample="1" role="description">nir</Item></GDALMetadata>';
    const ds = await open([
      image({ samples: 3, tags: { ...worldTags(4), 338: [0, 2], 42112: xml } }),
    ]);
    expect(ds.variables.map((v) => [v.name, v.title])).toEqual([
      ['1', '1'],
      ['2', 'nir'],
    ]);
    expect(ds.natural).toEqual({ variables: ['1'] });
    await expect(ds.variable('3')).rejects.toThrow('no band 3');
  });

  it('says why a file cannot be drawn', async () => {
    const fails = async (o: Partial<TiffImage>, message: string) =>
      expect(open([image(o)])).rejects.toThrow(message);
    await expect(
      openCog(URL_, memoryRanges(new TextEncoder().encode('<html>'.padEnd(2000)))),
    ).rejects.toThrow('not a TIFF');
    await fails({ tags: {} }, 'does not say where it lies');
    await fails({ tags: { ...worldTags(4), 34735: geoKeys({ 1025: 1 }) } }, 'no coordinate system');
    await fails(
      { tags: { ...worldTags(4), 34735: geoKeys({ 1024: 1, 3072: 60000 }) } },
      'EPSG:60000 is not supported',
    );
    await fails({ compression: 34925 }, 'compression (TIFF code 34925)');
    await fails({ photometric: 6, samples: 3 }, 'YCbCr');
    await expect(open([image()], false)).rejects.toThrow('Big-endian');
  });

  it('refuses a large file without tiles before reading its cells', async () => {
    // Only the size is large: the header is all that may be read.
    const file = makeTiff([image({ tile: undefined, width: 4, height: 1 })]);
    const view = new DataView(file.buffer);
    const ifd = view.getUint32(4, true);
    for (let i = 0; i < view.getUint16(ifd, true); i++) {
      const at = ifd + 2 + i * 12;
      if ([256, 257].includes(view.getUint16(at, true))) view.setUint32(at + 8, 5000, true);
    }
    await expect(openCog(URL_, memoryRanges(file))).rejects.toThrow('not cloud-optimized');
  });
});

describe('renderTile', () => {
  const draw = async (images: TiffImage[], s: Partial<CogSpec> = {}) =>
    renderTile(await open(images), spec(s), WORLD, 4);

  it('draws tiles and strips', async () => {
    const value = (r: number, c: number) => 100 + r * 4 + c;
    for (const o of [{}, { tile: undefined }, { tile: undefined, rows: 1 }]) {
      const t = await draw([image({ type: 'uint16', value, ...o })]);
      expect(pixel(t, 3, 2)).toEqual([111, 111, 111, 255]);
    }
  });

  it('draws bands stored together or apart as red, green and blue', async () => {
    for (const apart of [false, true]) {
      const im = image({ samples: 4, apart, value: (r, _, s) => (s + 1) * 10 + r });
      const t = await draw([im], { variables: ['4', '1', '2'] });
      expect(pixel(t, 0, 3)).toEqual([43, 13, 23, 255]);
    }
  });

  it('hides an RGB pixel only when no band has data', async () => {
    const im = image({
      samples: 3,
      photometric: 2,
      tags: { ...worldTags(4), 42113: '0' },
      value: (_, c, s) => (c === 0 || (c === 1 && s === 0) ? 0 : 50),
    });
    const t = await draw([im], { variables: ['1', '2', '3'] });
    expect(pixel(t, 0, 0)?.[3]).toBe(0);
    expect(pixel(t, 1, 0)).toEqual([0, 50, 50, 255]);
  });

  it('hides what the mask or the opacity band says', async () => {
    const mask = image({
      subfile: 4,
      photometric: 4,
      tags: {},
      value: (_, c) => (c ? 255 : 0),
    });
    const masked = await draw([image({ value: () => 9 }), mask]);
    expect(pixel(masked, 0, 0)?.[3]).toBe(0);
    expect(pixel(masked, 1, 0)).toEqual([9, 9, 9, 255]);
    for (const apart of [false, true]) {
      const im = image({
        samples: 2,
        apart,
        tags: { ...worldTags(4), 338: [2] },
        value: (_, c, s) => (s === 0 ? 9 : c ? 255 : 0),
      });
      const t = await draw([im]);
      expect([0, 1].map((x) => pixel(t, x, 0)?.[3])).toEqual([0, 255]);
    }
  });

  it('matches a "no data" value stored with less precision, and applies scale and offset', async () => {
    const xml =
      '<GDALMetadata><Item name="SCALE" sample="0" role="scale">2</Item><Item name="OFFSET" sample="0" role="offset">1</Item></GDALMetadata>';
    const im = image({
      type: 'float32',
      tags: { ...worldTags(4), 42113: '-3.4028234663852886e+38', 42112: xml },
      value: (_, c) => (c ? 10 : -3.4028234663852886e38),
    });
    const t = await draw([im]);
    expect(pixel(t, 0, 0)?.[3]).toBe(0);
    expect(pixel(t, 1, 0)).toEqual([21, 21, 21, 255]);
  });

  it("draws classes with the file's colours", async () => {
    // 256 reds, then greens, then blues, in 16 bits. Class 2 is orange.
    const map = Array.from({ length: 768 }, () => 0);
    map[2] = 0xffff;
    map[256 + 2] = 0x8080;
    const im = image({
      photometric: 3,
      tags: { ...worldTags(4), 320: map, 42113: '7' },
      value: (_, c) => (c ? 2 : 7),
    });
    const ds = await open([im]);
    expect(ds.natural).toEqual({ variables: ['1'], palette: true });
    const t = await renderTile(ds, spec({ palette: true }), WORLD, 4);
    expect(pixel(t, 1, 1)).toEqual([255, 128, 0, 255]);
    expect(pixel(t, 0, 1)?.[3]).toBe(0);
    await expect(draw([image()], { palette: true })).rejects.toThrow('no colours');
  });

  it('reads each block once for all its bands', async () => {
    const read = memoryRanges(makeTiff([image({ tile: 128, samples: 3, value: () => 1 })]));
    const ds = await openCog(URL_, read);
    const before = read.reads.length;
    const s = spec({ variables: ['1', '2', '3'] });
    await Promise.all([renderTile(ds, s, WORLD, 4), renderTile(ds, s, { z: 1, x: 0, y: 0 }, 4)]);
    expect(read.reads.length - before).toBe(1);
  });
});

describe('defaults', () => {
  it('suggests what to draw, with which values and zoom levels', async () => {
    const rgb = await open([
      image({ samples: 4, photometric: 2, tags: { ...worldTags(4), 338: [0] } }),
    ]);
    expect(rgb.natural).toEqual({ variables: ['1', '2', '3'] });
    expect(rgb.rgbRange).toEqual([0, 255]);
    const deep = await open([image({ type: 'uint16', value: (r) => 1000 + r })]);
    expect(deep.rgbRange).toBeUndefined();
    expect(await suggestRange(deep, ['1'])).toEqual([1000, 1003]);
    expect(zoomRange(deep.variables[0]!)).toEqual({ minzoom: 0, maxzoom: 0 });
  });
});

describe('crsOfGeoKeys', () => {
  const place = async (code: number, xy: [number, number], units = 9001) => {
    const keys = {
      GTModelTypeGeoKey: 1,
      ProjectedCSTypeGeoKey: code,
      ProjLinearUnitsGeoKey: units,
    };
    const { crs, approximate } = await crsOfGeoKeys(keys);
    const there = crs.inverse(xy)!;
    const back = crs.forward(there)!;
    expect(back[0]).toBeCloseTo(xy[0], 1);
    expect(back[1]).toBeCloseTo(xy[1], 1);
    return { lon: there[0], lat: there[1], approximate };
  };

  it('knows national systems, with the shift of their datum', async () => {
    // The worked example of the Ordnance Survey; the origin of the Dutch grid.
    const gb = await place(27700, [651409.903, 313177.27]);
    expect(gb.lon).toBeCloseTo(1.716052, 4);
    expect(gb.lat).toBeCloseTo(52.657979, 4);
    expect(gb.approximate).toBe(false);
    const nl = await place(28992, [155000, 463000]);
    expect(nl.lon).toBeCloseTo(5.387204, 4);
    expect(nl.lat).toBeCloseTo(52.155172, 4);
    // ED50: the shift is not known.
    expect((await place(23030, [500000, 4430000])).approximate).toBe(true);
  });

  it('reads feet once', async () => {
    const ny = await place(2263, [984250, 194305.34], 9003);
    expect(ny.lon).toBeCloseTo(-74, 5);
    expect(ny.lat).toBeCloseTo(40.7, 5);
  });

  it('reads a system written out in full, in metres or feet', async () => {
    const albers = {
      GTModelTypeGeoKey: 1,
      GeographicTypeGeoKey: 4326,
      ProjectedCSTypeGeoKey: 32767,
      ProjectionGeoKey: 32767,
      ProjCoordTransGeoKey: 11,
      ProjStdParallel1GeoKey: 29.5,
      ProjStdParallel2GeoKey: 45.5,
      ProjNatOriginLongGeoKey: -96,
      ProjNatOriginLatGeoKey: 23,
      ProjFalseEastingGeoKey: 0,
      ProjFalseNorthingGeoKey: 0,
    };
    const y = async (units: number) =>
      (await crsOfGeoKeys({ ...albers, ProjLinearUnitsGeoKey: units })).crs.forward([-96, 40])![1];
    expect(await y(9001)).toBeCloseTo(1886977.6, 0);
    expect((await y(9001)) / (await y(9003))).toBeCloseTo(0.3048006, 6);
  });
});

describe('reading ranges', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shares pages between small reads, also across their edge', async () => {
    const file = Uint8Array.from({ length: 200_000 }, (_, i) => i % 251);
    const read = memoryRanges(file);
    const source = new PagedSource(read);
    const [a, b] = await source.fetch([
      { offset: 65530, length: 20 },
      { offset: 10, length: 5 },
    ]);
    expect([...new Uint8Array(a!)]).toEqual([...file.slice(65530, 65550)]);
    expect([...new Uint8Array(b!)]).toEqual([...file.slice(10, 15)]);
    expect(read.reads).toHaveLength(2);
    const [long] = await source.fetch([{ offset: 1000, length: 100_000 }]);
    expect(long!.byteLength).toBe(100_000);
    expect(read.reads.at(-1)).toEqual([1000, 100_000]);
  });

  it('explains what the server answered', async () => {
    const answer = (status: number) =>
      vi.stubGlobal('fetch', async () => new Response('x', { status }));
    answer(200);
    await expect(httpRanges(URL_)(0, 10)).rejects.toThrow('does not support range requests');
    answer(404);
    await expect(httpRanges(URL_)(0, 10)).rejects.toThrow('answered 404');
    vi.stubGlobal('fetch', async () => new Response(null, { status: 416 }));
    expect((await httpRanges(URL_)(0, 10)).byteLength).toBe(0);
  });
});
