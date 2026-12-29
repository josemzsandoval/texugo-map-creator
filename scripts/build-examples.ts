/**
 * Writes the example documents in examples/ through the composer's own store, so
 * they are exactly what the app exports. Run: npm run examples
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { newDeckLayer } from '@/deck/defaults';
import { validateDocument } from '@/document/validate';
import { exportStyle, useComposer } from '@/features/composer/composerSlice';
import { BASEMAPS, basemapSource, type Basemap } from '@/features/composer/basemaps';
import { cogTiles } from '@/sources/cog/url';
import { flatgeobufTiles, SOURCE_LAYER } from '@/sources/flatgeobuf/url';
import { geozarrTiles } from '@/sources/geozarr/url';
import { applyRenderer } from '@/symbology/renderers';
import { DEFAULT_LABEL, withLabel } from '@/symbology/labels';
import { withPolygonStroke } from '@/symbology/stroke';
import type { VectorStyleLayer } from '@/map/types';

const OUT = resolve(import.meta.dirname ?? '.', '../examples');

const CITIES: [string, number, number, number, string][] = [
  ['Lisboa', -9.139, 38.722, 545_000, 'Europe'],
  ['Madrid', -3.704, 40.417, 3_300_000, 'Europe'],
  ['Paris', 2.352, 48.857, 2_100_000, 'Europe'],
  ['London', -0.128, 51.507, 8_900_000, 'Europe'],
  ['Berlin', 13.405, 52.52, 3_600_000, 'Europe'],
  ['Roma', 12.496, 41.903, 2_800_000, 'Europe'],
  ['New York', -74.006, 40.713, 8_300_000, 'America'],
  ['México', -99.133, 19.433, 9_200_000, 'America'],
  ['Bogotá', -74.072, 4.711, 7_400_000, 'America'],
  ['Lima', -77.043, -12.046, 9_700_000, 'America'],
  ['São Paulo', -46.633, -23.55, 12_300_000, 'America'],
  ['Buenos Aires', -58.382, -34.604, 3_000_000, 'America'],
  ['Cairo', 31.236, 30.044, 9_500_000, 'Africa'],
  ['Lagos', 3.379, 6.524, 15_000_000, 'Africa'],
  ['Nairobi', 36.822, -1.292, 4_400_000, 'Africa'],
  ['Tokyo', 139.692, 35.69, 14_000_000, 'Asia'],
  ['Delhi', 77.209, 28.614, 16_800_000, 'Asia'],
  ['Sydney', 151.209, -33.868, 5_300_000, 'Oceania'],
];

const LISBOA: [number, number] = [-9.139, 38.722];

function cities() {
  return {
    type: 'FeatureCollection',
    features: CITIES.map(([name, lon, lat, population, continent]) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [lon, lat] },
      properties: { name, population, continent, to: LISBOA },
    })),
  };
}

/** Random points around a few centres (for the aggregation layers). */
function scatter(n: number) {
  let seed = 42;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const centres = [
    [-9.14, 38.72],
    [-8.61, 41.15],
    [-3.7, 40.42],
  ];
  return {
    type: 'FeatureCollection',
    features: Array.from({ length: n }, (_, i) => {
      const [cx, cy] = centres[i % centres.length] as [number, number];
      const r = Math.sqrt(rnd()) * 0.6;
      const a = rnd() * Math.PI * 2;
      return {
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [
            +(cx + r * Math.cos(a)).toFixed(4),
            +(cy + r * Math.sin(a) * 0.8).toFixed(4),
          ],
        },
        properties: { value: Math.round(rnd() * 100) },
      };
    }),
  };
}

function write(name: string): void {
  const doc = exportStyle(useComposer.getState());
  const check = validateDocument(JSON.parse(JSON.stringify(doc)));
  if (check.errors.length) throw new Error(`${name}: ${check.errors.join('; ')}`);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(resolve(OUT, name), JSON.stringify(doc, null, 2) + '\n');
  console.log(`wrote examples/${name}`);
}

const s = () => useComposer.getState();

// 1. Inline GeoJSON: graduated circles, labels, a deck.gl Text layer.
s().newMap();
s().setTitle('World cities');
s().setDescription(
  'Inline GeoJSON points: graduated circles by population, MapLibre labels and a deck.gl Text layer.',
);
const [cityLayer] = s().addSource({
  id: 'src_cities',
  source: { type: 'geojson', data: cities() as never },
  info: { kind: 'geojson-file', title: 'Cities', extent: [-100, -35, 152, 53] },
  layers: [{ type: 'circle' }],
});
s().updateLayer(cityLayer as string, (l: VectorStyleLayer) =>
  withLabel(
    applyRenderer(l, {
      type: 'graduated',
      field: 'population',
      method: 'quantile',
      classes: 4,
      breaks: [3_150_000, 8_600_000, 9_950_000],
      min: 545_000,
      max: 16_800_000,
      ramp: 'YlOrRd',
      colors: ['#ffffb2', '#fecc5c', '#fd8d3c', '#e31a1c'],
      mode: 'classed',
      size: { from: 4, to: 14 },
    }),
    { ...DEFAULT_LABEL, field: 'name', size: 12 },
  ),
);
const text = newDeckLayer('TextLayer', { source: 'src_cities', title: 'Continents (deck.gl)' });
text.props.getText = ['get', 'continent'];
text.props.getSize = 11;
text.props.getColor = '#289edb';
text.props.getAlignmentBaseline = 'top';
text.props.background = false;
text.minzoom = 2;
s().addDeckLayer(text);
s().setView({ center: [10, 25], zoom: 1.6 });
write('world-cities.json');

// 2. deck.gl overlays: arcs, hexagons and a heatmap.
s().newMap();
s().setTitle('deck.gl overlays');
s().setDescription('Arcs to Lisboa, hexagon bins and a heatmap from inline GeoJSON.');
s().setBasemap(basemapSource(BASEMAPS['esri-dark-gray'] as Basemap));
const [pts] = s().addSource({
  id: 'src_samples',
  source: { type: 'geojson', data: scatter(600) as never },
  info: { kind: 'geojson-file', title: 'Samples', extent: [-9.8, 38.2, -3.1, 41.7] },
  layers: [{ type: 'circle' }],
});
s().setLayerVisible(pts as string, false);
s().addSource({
  id: 'src_cities',
  source: { type: 'geojson', data: cities() as never },
  info: { kind: 'geojson-file', title: 'Cities' },
  layers: [{ type: 'circle' }],
});
const hex = newDeckLayer('HexagonLayer', { source: 'src_samples', title: 'Samples (hexagons)' });
hex.props.radius = 15000;
hex.props.extruded = false;
hex.opacity = 0.8;
s().addDeckLayer(hex);
const heat = newDeckLayer('HeatmapLayer', { source: 'src_samples', title: 'Samples (heatmap)' });
heat.props.getWeight = ['get', 'value'];
heat.visible = false;
s().addDeckLayer(heat);
const arcs = newDeckLayer('ArcLayer', { source: 'src_cities', title: 'Flows to Lisboa' });
arcs.props.getWidth = ['interpolate', ['linear'], ['get', 'population'], 500000, 1, 17000000, 6];
s().addDeckLayer(arcs);
s().setView({ center: [-12, 36], zoom: 3.4 });
write('deck-overlays.json');

// 3. Vector tiles (TileJSON) with a categorized renderer, plus a WMS image.
s().newMap();
s().setTitle('Vector tiles and WMS');
s().setDescription('MapLibre demo vector tiles (countries) under a WMS layer.');
s().setBasemap(null);
const [countries] = s().addSource({
  id: 'src_countries',
  source: { type: 'vector', url: 'https://demotiles.maplibre.org/tiles/tiles.json' },
  info: {
    kind: 'tilejson',
    title: 'Countries (MapLibre demo tiles)',
    url: 'https://demotiles.maplibre.org/tiles/tiles.json',
    inner_layers: [{ id: 'countries' }],
  },
  layers: [{ type: 'fill', source_layer: 'countries', color: '#2f9e5b' }],
});
s().updateLayer(countries as string, (l: VectorStyleLayer) =>
  withPolygonStroke(l, { color: '#243044', width: 0.8, opacity: 0.8 }),
);
const wms =
  'https://ows.terrestris.de/osm/service?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=OSM-Overlay-WMS&STYLES=&FORMAT=image%2Fpng&TRANSPARENT=TRUE&CRS=EPSG%3A3857&WIDTH=256&HEIGHT=256&BBOX={bbox-epsg-3857}';
s().addSource({
  id: 'src_wms',
  source: {
    type: 'raster',
    tiles: [wms],
    tileSize: 256,
    attribution: '© terrestris, © OpenStreetMap contributors',
  },
  info: {
    kind: 'wms',
    title: 'OSM overlay (terrestris WMS)',
    url: 'https://ows.terrestris.de/osm/service',
    params: { layers: 'OSM-Overlay-WMS', version: '1.3.0' },
  },
  layers: [{ type: 'raster' }],
});
s().setView({ center: [0, 30], zoom: 1.5 });
write('vector-tiles-wms.json');

// 4. OGC API Features (pygeoapi demo) by URL.
s().newMap();
s().setTitle('OGC API Features');
s().setDescription('Observations from the pygeoapi demo server, loaded as GeoJSON.');
const items = 'https://demo.pygeoapi.io/master/collections/obs/items?f=json&limit=1000';
const [obs] = s().addSource({
  id: 'src_obs',
  source: { type: 'geojson', data: items },
  info: {
    kind: 'ogcapi',
    title: 'Observations (pygeoapi demo)',
    url: 'https://demo.pygeoapi.io/master',
    params: { collection: 'obs', limit: 1000 },
  },
  layers: [{ type: 'circle', color: '#289edb' }],
});
void obs;
const scatterLayer = newDeckLayer('ScatterplotLayer', {
  source: 'src_obs',
  title: 'Values (deck.gl)',
});
scatterLayer.props.getRadius = ['interpolate', ['linear'], ['get', 'value'], 0, 4, 100, 20];
scatterLayer.props.getFillColor = '#2f9e5b88';
s().addDeckLayer(scatterLayer);
s().setView({ center: [-60, 0], zoom: 2 });
write('ogc-api-features.json');

// 5. GeoZarr: a Sentinel-2 scene as red, green and blue (EOPF Explorer).
s().newMap();
s().setTitle('GeoZarr (Sentinel-2)');
s().setDescription(
  'A Sentinel-2 scene of Lisboa read directly from a GeoZarr store and drawn in natural colours.',
);
const scene =
  'https://s3.explorer.eopf.copernicus.eu/esa-zarr-sentinel-explorer-fra/tests-output/sentinel-2-l2a/S2A_MSIL2A_20260920T113331_N0512_R080_T29SMC_20260920T200215.zarr/measurements/reflectance';
s().addSource({
  id: 'src_sentinel2',
  source: {
    type: 'raster',
    tiles: [geozarrTiles({ url: scene, variables: ['b04', 'b03', 'b02'], range: [0, 0.25] })],
    tileSize: 256,
    bounds: [-10.1527, 37.8539, -8.8875, 38.849],
    maxzoom: 14,
    attribution: 'Contains modified Copernicus Sentinel data 2026',
  },
  info: {
    kind: 'geozarr',
    title: 'Sentinel-2, 20 September 2026',
    url: scene,
    extent: [-10.1527, 37.8539, -8.8875, 38.849],
  },
  layers: [{ type: 'raster' }],
});
s().setView({ center: [-9.2, 38.65], zoom: 9.5 });
write('geozarr-sentinel-2.json');

// 6. COG: a Sentinel-2 true-colour image (Earth Search, on AWS).
s().newMap();
s().setTitle('COG (Sentinel-2)');
s().setDescription(
  'A Sentinel-2 true-colour image of Lisboa read directly from a Cloud Optimized GeoTIFF.',
);
const image =
  'https://e84-earth-search-sentinel-data.s3.us-west-2.amazonaws.com/sentinel-2-c1-l2a/29/S/MC/2026/12/S2A_T29SMC_20261226T113019_L2A/TCI.tif';
s().addSource({
  id: 'src_truecolour',
  source: {
    type: 'raster',
    tiles: [cogTiles({ url: image, variables: ['1', '2', '3'], range: [0, 255] })],
    tileSize: 256,
    bounds: [-10.1528, 37.8539, -8.8875, 38.849],
    maxzoom: 14,
    attribution: 'Contains modified Copernicus Sentinel data 2026',
  },
  info: {
    kind: 'cog',
    title: 'Sentinel-2, 26 December 2026',
    url: image,
    extent: [-10.1528, 37.8539, -8.8875, 38.849],
  },
  layers: [{ type: 'raster' }],
});
s().setView({ center: [-9.2, 38.65], zoom: 9.5 });
write('cog-sentinel-2.json');

// 7. FlatGeobuf: US census blocks, read by parts from a 12 GB file.
s().newMap();
s().setTitle('FlatGeobuf (US census)');
s().setDescription(
  'Population of 11 million US census blocks, read by parts from a 12 GB FlatGeobuf file.',
);
const blocks = 'https://flatgeobuf.septima.dk/population_areas.fgb';
const [blockLayer] = s().addSource({
  id: 'src_blocks',
  source: {
    type: 'vector',
    tiles: [flatgeobufTiles(blocks)],
    bounds: [-179.1473, 17.8812, 179.7785, 71.3904],
    minzoom: 11,
    maxzoom: 16,
    attribution: 'US Census Bureau, IPUMS NHGIS',
  },
  info: {
    kind: 'flatgeobuf',
    title: 'Census blocks',
    url: blocks,
    extent: [-179.1473, 17.8812, 179.7785, 71.3904],
    feature_count: 11_100_579,
    inner_layers: [{ id: SOURCE_LAYER, fields: { population: 'String', GISJOIN: 'String' } }],
    overview: { minzoom: 11 },
  },
  layers: [{ type: 'fill', source_layer: SOURCE_LAYER, minzoom: 11 }],
});
s().updateLayer(blockLayer as string, (l: VectorStyleLayer) =>
  applyRenderer(withPolygonStroke(l, { color: '#243044', width: 0.3, opacity: 0.6 }), {
    type: 'graduated',
    field: 'population',
    method: 'quantile',
    classes: 5,
    breaks: [1, 100, 400, 1000],
    min: 0,
    max: 5000,
    ramp: 'YlGnBu',
    colors: ['#ffffcc', '#a1dab4', '#41b6c4', '#2c7fb8', '#253494'],
    mode: 'classed',
  }),
);
s().setView({ center: [-73.97, 40.75], zoom: 12 });
write('flatgeobuf-census.json');
