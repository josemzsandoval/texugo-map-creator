import { afterEach, describe, expect, it, vi } from 'vitest';

import { clearGeoJsonCache } from '@/data/features';
import { rasterLegendSource } from '@/symbology/rasterLegend';

import {
  arcgisAttribution,
  arcgisExtent,
  arcgisLayers,
  arcgisTileGrid,
  arcgisTitle,
  parseArcgisUrl,
} from './arcgis';
import { arcgisFeatureSource, arcgisMapSource, arcgisService, geojsonFromUrl } from './build';

const BASE = 'https://gis.example.org/arcgis/rest/services/Topo/MapServer';
const FEATURES = 'https://gis.example.org/arcgis/rest/services/Topo/FeatureServer';
const MERCATOR = { wkid: 102100, latestWkid: 3857 };

const LAYERS = [
  { id: 0, name: 'Borders', type: 'Group Layer', parentLayerId: -1, subLayerIds: [1, 2] },
  { id: 1, name: 'States', type: 'Feature Layer', parentLayerId: 0, subLayerIds: null },
  {
    id: 2,
    name: 'Counties',
    type: 'Feature Layer',
    parentLayerId: 0,
    subLayerIds: null,
    defaultVisibility: false,
  },
  { id: 3, name: 'Relief', type: 'Raster Layer', parentLayerId: -1, subLayerIds: null },
];
const MAP = { mapName: 'Layers', capabilities: 'Map,Query,Data', layers: LAYERS };

const lods = Array.from({ length: 24 }, (_, level) => ({
  level,
  resolution: 156543.03392800014 / 2 ** level,
  scale: 591657527.591555 / 2 ** level,
}));
const CACHED = {
  ...MAP,
  singleFusedMapCache: true,
  minScale: 591657527.591555,
  maxScale: 9027.977411,
  tileInfo: {
    rows: 256,
    cols: 256,
    origin: { x: -20037508.342787, y: 20037508.342787 },
    spatialReference: MERCATOR,
    lods,
  },
};

const point = (id: number) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [id, 1] },
  properties: { id },
});

/** Answers by path: the first key that the address (without its origin) contains. */
function serve(answers: [part: string, json: unknown][]) {
  const asked: URL[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(new URL(url));
    const hit = answers.find(([part]) => url.includes(part));
    return hit ? Response.json(hit[1]) : new Response(null, { status: 404 });
  });
  return asked;
}

afterEach(() => {
  vi.unstubAllGlobals();
  clearGeoJsonCache();
});

const tileOf = (s: { source: unknown }) => (s.source as { tiles: string[] }).tiles[0] as string;

describe('ArcGIS addresses', () => {
  it('finds the service, layer and token', () => {
    expect(parseArcgisUrl(`${BASE}/`)).toEqual({ root: BASE, type: 'MapServer' });
    expect(parseArcgisUrl(`${FEATURES}/3/query?where=1=1&Token=abc`)).toEqual({
      root: FEATURES,
      type: 'FeatureServer',
      layerId: '3',
      token: 'abc',
    });
    expect(parseArcgisUrl(`${BASE}/tile/{z}/{y}/{x}`)).toEqual({ root: BASE, type: 'MapServer' });
    expect(parseArcgisUrl(BASE.replace('MapServer', 'ImageServer'))).toBeNull();
    expect(parseArcgisUrl('nope')).toBeNull();
  });
});

describe('ArcGIS service details', () => {
  it('lists the layers of groups, and what is drawn by default', () => {
    expect(arcgisLayers(MAP)).toEqual([
      { name: '1', title: 'Borders / States', visible: true, features: true, groups: ['0'] },
      { name: '2', title: 'Borders / Counties', visible: false, features: true, groups: ['0'] },
      { name: '3', title: 'Relief', visible: true, features: false, groups: [] },
    ]);
    const hidden = LAYERS.map((l) => (l.id === 0 ? { ...l, defaultVisibility: false } : l));
    expect(arcgisLayers({ layers: hidden })[0]?.visible).toBe(false);
  });

  it('uses cached tiles only on the web map grid, up to the last cached level', () => {
    expect(arcgisTileGrid(CACHED)).toEqual({ tileSize: 256, minzoom: 0, maxzoom: 16 });
    expect(arcgisTileGrid({ ...CACHED, minScale: 0, maxScale: 0 })?.maxzoom).toBe(23);
    expect(arcgisTileGrid({ ...CACHED, singleFusedMapCache: false })).toBeNull();
    const info = CACHED.tileInfo;
    for (const tileInfo of [
      { ...info, spatialReference: { wkid: 2263 } },
      { ...info, origin: { x: 0, y: 0 } },
      { ...info, lods: lods.map((l) => ({ ...l, resolution: l.resolution * 1.3 })) },
    ]) {
      expect(arcgisTileGrid({ ...CACHED, tileInfo })).toBeNull();
    }
  });

  it('reads extents in degrees, Web Mercator and projected systems', async () => {
    const box = (xmin: number, ymin: number, xmax: number, ymax: number, sr: object) => ({
      xmin,
      ymin,
      xmax,
      ymax,
      spatialReference: sr,
    });
    expect(await arcgisExtent(box(-10, 1, 20, 2, { wkid: 4269 }))).toEqual([-10, 1, 20, 2]);
    const world = await arcgisExtent(box(-22037299, -30240983, 39577146, 30240971, MERCATOR));
    expect(world?.map((n) => Math.round(n))).toEqual([-180, -85, 180, 85]);
    const utm = await arcgisExtent(box(500000, 0, 500001, 1, { wkid: 32629 }));
    expect(utm?.[0]).toBeCloseTo(-9, 3);
    expect(utm?.[1]).toBeCloseTo(0, 3);
    expect(await arcgisExtent(box(0, 0, 1, 1, { wkid: 999999 }))).toBeUndefined();
    expect(await arcgisExtent({ xmin: 'NaN' })).toBeUndefined();
  });

  it('keeps only the text of the credits', () => {
    expect(arcgisAttribution({ copyrightText: '<b>USGS</b>  &amp; &lt;img src=x&gt;' })).toBe(
      'USGS &amp; &lt;img src=x&gt;',
    );
    expect(arcgisAttribution({ copyrightText: ' ' })).toBeUndefined();
  });

  it('names a service without a title after its address', () => {
    expect(arcgisTitle(BASE, MAP)).toBe('Topo');
    expect(arcgisTitle(BASE, { documentInfo: { Title: 'Relief map' } })).toBe('Relief map');
  });
});

describe('ArcGIS map services', () => {
  it('draws the cached tiles', async () => {
    serve([['f=json', { ...CACHED, copyrightText: 'USGS' }]]);
    const service = await arcgisService(`${BASE}?token=abc`, 'map');
    const { source, info } = arcgisMapSource(service, service.initial);
    expect(source).toMatchObject({
      tiles: [`${BASE}/tile/{z}/{y}/{x}?token=abc`],
      maxzoom: 16,
      attribution: 'USGS',
    });
    expect(info).toMatchObject({ kind: 'arcgis-map', title: 'Topo', url: `${BASE}?token=abc` });
    expect(info.params).toBeUndefined();
  });

  it('draws chosen layers as images, with their legend', async () => {
    serve([['f=json', MAP]]);
    const service = await arcgisService(BASE, 'map');
    expect(service.initial).toEqual(['1', '3']);
    const all = arcgisMapSource(service, service.initial);
    expect(tileOf(all)).not.toContain('layers=');
    const one = arcgisMapSource(service, ['2']);
    expect(tileOf(one)).toMatch(/&bbox=\{bbox-epsg-3857\}$/);
    expect(new URL(tileOf(one)).searchParams.get('layers')).toBe('show:2');
    expect(one.info.title).toBe('Borders / Counties');
    expect(rasterLegendSource(one.info, one.source)).toEqual({
      kind: 'arcgis',
      root: BASE,
      layers: ['2'],
    });
    expect(() => arcgisMapSource(service, [])).toThrow('Pick at least one layer');
  });

  it('starts with the layer or group in the address, even in a cached service', async () => {
    serve([['f=json', CACHED]]);
    const layer = await arcgisService(`${BASE}/3`, 'map');
    expect(layer.initial).toEqual(['3']);
    expect(layer.tiles).toBeUndefined();
    expect((await arcgisService(`${BASE}/0`, 'map')).initial).toEqual(['1', '2']);
  });

  it('explains what cannot be added', async () => {
    serve([['f=json', { error: { code: 499, message: 'Token Required', details: [] } }]]);
    await expect(arcgisService(BASE, 'map')).rejects.toThrow('Token Required');
    await expect(arcgisService(FEATURES, 'map')).rejects.toThrow('Feature services');
    await expect(arcgisService('https://a.test/x', 'map')).rejects.toThrow('not the address');
    serve([['f=json', { ...MAP, capabilities: 'TilesOnly,Tilemap' }]]);
    await expect(arcgisService(BASE, 'map')).rejects.toThrow('only has tiles');
  });
});

describe('ArcGIS feature services', () => {
  const ABOUT = {
    supportedQueryFormats: 'JSON, geoJSON, PBF',
    maxRecordCount: 2,
    advancedQueryCapabilities: { supportsPagination: true },
  };
  const SERVICE = { layers: [{ id: 0, name: 'Stations' }], supportedQueryFormats: 'JSON' };
  const load = async (answers: [string, unknown][], limit?: number) => {
    const asked = serve([...answers, ['FeatureServer?', SERVICE]]);
    const service = await arcgisService(FEATURES, 'features');
    return { asked, ...(await arcgisFeatureSource(service, service.layers[0]!, limit)) };
  };
  const collection = (more: object = {}) => ({
    type: 'FeatureCollection',
    features: [point(1), point(2)],
    ...more,
  });

  it('asks for no more than the server sends, and reports what is left out', async () => {
    for (const flag of [
      { exceededTransferLimit: true },
      { properties: { exceededTransferLimit: true } },
    ]) {
      clearGeoJsonCache();
      const { added, limited } = await load([
        ['returnCountOnly', { count: 9 }],
        ['/query', collection(flag)],
        ['/0?', ABOUT],
      ]);
      expect(limited).toEqual({ shown: 2, total: 9 });
      const query = new URL((added.source as { data: string }).data).searchParams;
      expect(query.get('resultRecordCount')).toBe('2');
      expect(query.get('f')).toBe('geojson');
      expect(added.info).toMatchObject({
        kind: 'arcgis-feature',
        title: 'Stations',
        params: { layer: '0', limit: 1000 },
        extent: [1, 1, 2, 1],
      });
      expect(added.layers).toMatchObject([{ type: 'circle' }]);
    }
  });

  it('says nothing about a complete layer, and leaves paging out where it is missing', async () => {
    const { asked, limited } = await load([
      ['/query', collection()],
      ['/0?', { ...ABOUT, advancedQueryCapabilities: {} }],
    ]);
    expect(limited).toBeUndefined();
    expect(asked.some((u) => u.searchParams.has('resultRecordCount'))).toBe(false);
  });

  it('refuses layers without GeoJSON, without features, and failed queries', async () => {
    await expect(load([['/0?', { ...ABOUT, supportedQueryFormats: 'JSON' }]])).rejects.toThrow(
      'cannot be read as GeoJSON',
    );
    await expect(
      load([
        ['/query', { type: 'FeatureCollection', features: [] }],
        ['/0?', ABOUT],
      ]),
    ).rejects.toThrow('no features');
    clearGeoJsonCache();
    const failed = { error: { code: 400, message: 'Failed to execute query.' } };
    await expect(
      load([
        ['/query', failed],
        ['/0?', ABOUT],
      ]),
    ).rejects.toThrow(
      'Failed to execute query. If the layer is large or detailed, try fewer features.',
    );
    serve([['a.test', failed]]);
    await expect(geojsonFromUrl('https://a.test/q')).rejects.toThrow('Failed to execute query.');
  });
});
