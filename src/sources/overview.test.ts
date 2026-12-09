import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import type { StyleSpecification } from 'maplibre-gl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearGeoJsonCache, probeSize } from '@/data/features';
import { compileStyle, decompileStyle, EXTENT_SUFFIX, isDerivedLayer } from '@/document/compile';
import { useComposer } from '@/features/composer/composerSlice';
import { dataLayers } from '@/map/styleDoc';

import { newDeckLayer, withLargeDataZoom } from '@/deck/defaults';

import {
  geojsonFromFile,
  geojsonFromUrl,
  loadGeoJson,
  MAX_INLINE_BYTES,
  sizeInfo,
  TooManyFeaturesError,
} from './build';
import {
  extentCenter,
  extentPolygon,
  fitZoom,
  getOverviewThreshold,
  OVERVIEW_MAX_ZOOM,
  overviewZoom,
  setOverviewThreshold,
} from './overview';

const WORLD: [number, number, number, number] = [-180, -85, 180, 85];
const CITY: [number, number, number, number] = [-77.2, 38.8, -76.9, 39.0];

function points(n: number) {
  return {
    type: 'FeatureCollection',
    features: Array.from({ length: n }, (_, i) => ({
      type: 'Feature',
      properties: { i },
      geometry: { type: 'Point', coordinates: [-77 + i * 0.01, 38.9 + i * 0.01] },
    })),
  };
}

describe('overview zoom', () => {
  it('fits the world near zoom 1 and a city much closer', () => {
    expect(fitZoom(WORLD)).toBeLessThan(2);
    expect(fitZoom(CITY)).toBeGreaterThan(10);
  });

  it('grows with the feature count and stays above the fitted view', () => {
    const z1 = overviewZoom(500_000, WORLD);
    const z2 = overviewZoom(8_000_000, WORLD);
    expect(z2).toBeGreaterThan(z1);
    expect(z1).toBeGreaterThan(fitZoom(WORLD));
    // Fewer features than the budget still start above the fitted view.
    expect(overviewZoom(10, WORLD)).toBe(Math.floor(fitZoom(WORLD)) + 1);
  });

  it('is clamped', () => {
    expect(overviewZoom(1e15, WORLD)).toBe(OVERVIEW_MAX_ZOOM);
    expect(overviewZoom(1e6, [1, 1, 1, 1])).toBe(OVERVIEW_MAX_ZOOM); // a single spot
  });

  it('makes a closed extent ring', () => {
    const ring = extentPolygon(CITY).geometry.coordinates[0]!;
    expect(ring).toHaveLength(5);
    expect(ring[0]).toEqual(ring[4]);
  });

  it('finds the centre', () => {
    expect(extentCenter(CITY)[0]).toBeCloseTo(-77.05);
    expect(extentCenter(CITY)[1]).toBeCloseTo(38.9);
  });

  it('remembers the threshold', () => {
    setOverviewThreshold(1234);
    expect(getOverviewThreshold()).toBe(1234);
    setOverviewThreshold(-5); // ignored
    expect(getOverviewThreshold()).toBe(1234);
    localStorage.clear();
    expect(getOverviewThreshold()).toBe(500_000);
  });
});

describe('geojson builders', () => {
  beforeEach(() => clearGeoJsonCache());
  afterEach(() => vi.restoreAllMocks());

  it('refuses uploads over 5 MB', async () => {
    const big = new File(['{}'], 'big.geojson');
    Object.defineProperty(big, 'size', { value: MAX_INLINE_BYTES + 1 });
    await expect(geojsonFromFile(big)).rejects.toThrow(/larger than 5 MB/);
  });

  it('adds an overview at or above the threshold', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(points(3))));
    const add = await geojsonFromUrl('https://example.org/big.geojson', '', {
      overviewThreshold: 3,
    });
    expect(add.info.feature_count).toBe(3);
    const z = add.info.overview?.minzoom;
    expect(z).toBeGreaterThan(0);
    expect(add.layers).toEqual([{ type: 'circle', minzoom: z }]);
  });

  it('only counts features below the threshold', async () => {
    const json = JSON.stringify(points(3));
    const file = new File([json], 'small.geojson');
    Object.defineProperty(file, 'text', { value: () => Promise.resolve(json) }); // jsdom lacks it
    const add = await geojsonFromFile(file, { overviewThreshold: 4 });
    expect(add.info.feature_count).toBe(3);
    expect(add.info.overview).toBeUndefined();
    expect(add.layers).toEqual([{ type: 'circle' }]);
  });

  it('reads the size from Content-Length', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(null, { headers: { 'Content-Length': '123456' } }),
    );
    expect(await probeSize('https://example.org/a.geojson')).toBe(123456);
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('CORS'));
    expect(await probeSize('https://example.org/a.geojson')).toBeNull();
  });
});

describe('extent preview in the compiled style', () => {
  async function largeMap(): Promise<StyleSpecification> {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(points(3))));
    const add = await geojsonFromUrl('https://example.org/big.geojson', 'Big', {
      overviewThreshold: 3,
    });
    vi.restoreAllMocks();
    const s = useComposer.getState();
    s.newMap();
    s.addSource(add);
    return useComposer.getState().style;
  }
  beforeEach(() => clearGeoJsonCache());

  it('draws the extent below the layer, and round-trips', async () => {
    const doc = await largeMap();
    const [layer] = dataLayers(doc);
    const src = layer!.source as string;
    const out = compileStyle(doc);
    const preview = out.layers.find((l) => l.id === src + EXTENT_SUFFIX)!;
    expect(isDerivedLayer(preview)).toBe(true);
    expect(preview.type).toBe('fill');
    expect(preview.maxzoom).toBe((layer as { minzoom?: number }).minzoom);
    expect(out.sources[src + EXTENT_SUFFIX]).toMatchObject({ type: 'geojson' });
    expect(out.layers.indexOf(preview)).toBeGreaterThan(
      out.layers.indexOf(out.layers.find((l) => l.id === layer!.id)!),
    );
    expect(validateStyleMin(out)).toEqual([]);

    const back = decompileStyle(out);
    expect(back.sources[src + EXTENT_SUFFIX]).toBeUndefined();
    expect(back.layers.some(isDerivedLayer)).toBe(false);
    expect(compileStyle(back)).toEqual(out);
  });

  it('follows the layer zoom range and visibility', async () => {
    const doc = await largeMap();
    const [layer] = dataLayers(doc);
    const src = layer!.source as string;
    const withRange = {
      ...doc,
      layers: doc.layers.map((l) => (l.id === layer!.id ? { ...l, minzoom: 9 } : l)),
    };
    expect(compileStyle(withRange).layers.find((l) => l.id === src + EXTENT_SUFFIX)?.maxzoom).toBe(
      9,
    );

    const fromZero = {
      ...doc,
      layers: doc.layers.map((l) => (l.id === layer!.id ? { ...l, minzoom: undefined } : l)),
    };
    expect(compileStyle(fromZero).sources[src + EXTENT_SUFFIX]).toBeUndefined();

    const hidden = {
      ...doc,
      layers: doc.layers.map((l) =>
        l.id === layer!.id ? { ...l, layout: { visibility: 'none' as const } } : l,
      ),
    };
    const preview = compileStyle(hidden).layers.find((l) => l.id === src + EXTENT_SUFFIX);
    expect(preview?.layout).toEqual({ visibility: 'none' });
  });
});

describe('deck.gl layers on large data', () => {
  afterEach(() => vi.restoreAllMocks());

  it('starts per-feature types at the dataset zoom, keeps points and aggregates', () => {
    const info = { overview: { minzoom: 11 } };
    expect(withLargeDataZoom(newDeckLayer('TextLayer', { source: 's' }), info).minzoom).toBe(11);
    expect(withLargeDataZoom(newDeckLayer('GeoJsonLayer', { source: 's' }), info).minzoom).toBe(11);
    for (const type of ['ScatterplotLayer', 'HeatmapLayer', 'HexagonLayer', 'GridLayer'] as const) {
      expect(withLargeDataZoom(newDeckLayer(type, { source: 's' }), info).minzoom).toBeUndefined();
    }
    expect(
      withLargeDataZoom(newDeckLayer('TextLayer', { source: 's' }), {}).minzoom,
    ).toBeUndefined();
    expect(
      withLargeDataZoom(newDeckLayer('TextLayer', { source: 's' }), null).minzoom,
    ).toBeUndefined();
  });

  it('records the size of a collection', () => {
    const fc = points(3) as never;
    expect(sizeInfo(fc, 3)).toMatchObject({
      feature_count: 3,
      overview: { minzoom: expect.any(Number) },
    });
    expect(sizeInfo(fc, 4)).toEqual({ extent: expect.any(Array), feature_count: 3 });
  });

  it('explains a file too large for the browser', async () => {
    clearGeoJsonCache();
    const res = new Response('{}');
    vi.spyOn(res, 'json').mockRejectedValue(new RangeError('Invalid string length'));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(res);
    await expect(loadGeoJson('https://example.org/huge.geojson')).rejects.toThrow(/PMTiles/);
  });
});

describe('live map style', () => {
  it('leaves out GeoJSON sources only deck.gl layers read', async () => {
    const { mapStyle } = await import('@/features/composer/liveMap');
    const style = {
      version: 8,
      sources: {
        used: { type: 'geojson', data: 'a.geojson' },
        deckOnly: { type: 'geojson', data: 'b.geojson' },
        tiles: { type: 'raster', tiles: ['https://t/{z}/{x}/{y}.png'] },
      },
      layers: [{ id: 'l', type: 'circle', source: 'used' }],
    } as unknown as StyleSpecification;
    expect(Object.keys(mapStyle(style).sources)).toEqual(['used', 'tiles']);
    // GeoJSON sources get `generateId` (map clicks find attribute table records).
    expect(mapStyle(style).sources.used).toMatchObject({ generateId: true });
    const all = { ...style, sources: { used: { ...style.sources.used!, generateId: true } } };
    expect(mapStyle(all)).toBe(all);
  });
});

describe('feature ceiling for map layers', () => {
  beforeEach(() => clearGeoJsonCache());
  afterEach(() => vi.restoreAllMocks());

  it('refuses more features than map layers can draw, with what deck.gl needs', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(points(3))));
    const err = await geojsonFromUrl('https://example.org/huge.geojson', 'Huge', {
      overviewThreshold: 2,
      maxFeatures: 2,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TooManyFeaturesError);
    const e = err as TooManyFeaturesError;
    expect(e.href).toBe('https://example.org/huge.geojson');
    expect(e.points).toBe(true);
    expect(e.info).toMatchObject({ kind: 'geojson-url', title: 'Huge', feature_count: 3 });
    expect(e.info.overview?.minzoom).toBeGreaterThan(0);
    expect(e.message).toMatch(/deck\.gl/);
  });

  it('accepts up to the ceiling', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(points(3))));
    const add = await geojsonFromUrl('https://example.org/ok.geojson', '', { maxFeatures: 3 });
    expect(add.info.feature_count).toBe(3);
  });
});
