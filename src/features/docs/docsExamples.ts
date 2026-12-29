/**
 * The JSON and code shown on the documentation page. Kept apart from the page so tests can
 * check that every example document opens in the app (DocsPage.test.tsx).
 */
import { SCHEMA_URL } from '@/document/meta';
import { SYMBOLOGY_SCHEMA_PATH } from '@/symbology/symbologyFile';

const RAW_SCHEMAS =
  'https://raw.githubusercontent.com/josemzsandoval/texugo-map-creator/main/public/schemas/';

/** The schemas' `$id`: an absolute address that works from any file or tool. */
export const MAP_SCHEMA_ID = `${RAW_SCHEMAS}texugo-map-creator-v1.schema.json`;
export const SYMBOLOGY_SCHEMA_ID = `${RAW_SCHEMAS}texugo-map-creator-symbology-v1.schema.json`;

/** The same schemas, as this app serves them. */
export const MAP_SCHEMA_HREF = SCHEMA_URL;
export const SYMBOLOGY_SCHEMA_HREF = `./${SYMBOLOGY_SCHEMA_PATH}`;

/** A map with one GeoJSON point layer: the smallest document worth opening. */
export const MINIMAL_DOCUMENT = {
  $schema: MAP_SCHEMA_ID,
  version: 8,
  name: 'My first map',
  center: [-47.9, -15.8],
  zoom: 3,
  glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
  sources: {
    basemap: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© OpenStreetMap contributors',
      maxzoom: 19,
    },
    src_places: {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [-47.93, -15.78] },
            properties: { name: 'Brasília', population: 2817000 },
          },
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [-58.38, -34.6] },
            properties: { name: 'Buenos Aires', population: 3121000 },
          },
        ],
      },
    },
  },
  layers: [
    { id: 'basemap', type: 'raster', source: 'basemap' },
    {
      id: 'lyr_places',
      type: 'circle',
      source: 'src_places',
      paint: {
        'circle-color': '#e4572e',
        'circle-radius': 6,
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1,
      },
      metadata: {
        texugo_map_creator: {
          layer_id: 'src_places',
          renderer: { type: 'simple', color: '#e4572e' },
          filter: null,
        },
      },
    },
  ],
  metadata: {
    texugo_map_creator: {
      schema_version: 1,
      title: 'My first map',
      sources: { src_places: { kind: 'geojson-file', title: 'Places' } },
      deck: [],
    },
  },
};

/** The same map with a deck.gl text layer drawn below the circles. */
export const DECK_DOCUMENT = {
  ...MINIMAL_DOCUMENT,
  metadata: {
    texugo_map_creator: {
      ...MINIMAL_DOCUMENT.metadata.texugo_map_creator,
      deck: [
        {
          id: 'dk_names',
          type: 'TextLayer',
          title: 'Names',
          source: 'src_places',
          beforeId: 'lyr_places',
          props: {
            getText: ['get', 'name'],
            getSize: 12,
            getColor: '#1f2937',
            getPixelOffset: [0, -14],
          },
        },
      ],
    },
  },
};

/** The deck part of DECK_DOCUMENT, shown on its own. */
export const DECK_EXCERPT = {
  metadata: { texugo_map_creator: { deck: DECK_DOCUMENT.metadata.texugo_map_creator.deck } },
};

/** A symbology file: one point layer's style. */
export const SYMBOLOGY_EXAMPLE = {
  $schema: SYMBOLOGY_SCHEMA_ID,
  format: 'texugo-map-creator/symbology',
  version: 1,
  source: { layer_id: 'src_places', title: 'Places', geometry: 'point' },
  symbology: {
    renderer: {
      type: 'categorized',
      field: 'kind',
      ramp: 'Set2',
      categories: [
        { value: 'capital', color: '#66c2a5', label: 'Capitals' },
        { value: 'port', color: '#fc8d62', label: 'Ports' },
      ],
      other_color: '#b3b3b3',
    },
    paint: { 'circle-radius': 6, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1 },
    label: { field: 'name', size: 12, color: '#1f2937', halo: '#ffffff', min_zoom: 4 },
    zoom_range: { min: 2, max: null },
    filter: null,
    marker: null,
  },
};

/** Opening an exported map in a page of your own with MapLibre GL JS. */
export const VIEWER_SNIPPET = `import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Protocol } from 'pmtiles';
import { flatgeobufProtocol } from 'https://josemzsandoval.github.io/texugo-map-creator/flatgeobuf-protocol.js';
import { geozarrProtocol } from 'https://josemzsandoval.github.io/texugo-map-creator/geozarr-protocol.js';
import { cogProtocol } from 'https://josemzsandoval.github.io/texugo-map-creator/cog-protocol.js';

// Only needed when the map has PMTiles sources (pmtiles://…).
maplibregl.addProtocol('pmtiles', new Protocol().tile);

// Only needed when the map has FlatGeobuf sources (flatgeobuf://…).
maplibregl.addProtocol('flatgeobuf', flatgeobufProtocol);

// Only needed when the map has GeoZarr sources (geozarr://…).
maplibregl.addProtocol('geozarr', geozarrProtocol);

// Only needed when the map has COG sources (cog://…).
maplibregl.addProtocol('cog', cogProtocol);

const map = new maplibregl.Map({
  container: 'map',
  style: './my-map.json', // the file exported from Texugo Map Creator
});

// Point layers drawn with an image use the image id "marker:<url>". Their icon-size
// assumes the image fits a 64 px square, drawn at pixel ratio 2.
const SIDE = 128;
map.on('styleimagemissing', ({ id }) => {
  if (!id.startsWith('marker:')) return;
  map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) }); // placeholder
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = id.slice('marker:'.length);
  img.decode().then(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: SIDE, height: SIDE });
    const scale = SIDE / Math.max(img.naturalWidth || SIDE, img.naturalHeight || SIDE);
    const w = (img.naturalWidth || SIDE) * scale;
    const h = (img.naturalHeight || SIDE) * scale;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, (SIDE - w) / 2, (SIDE - h) / 2, w, h);
    map.removeImage(id);
    map.addImage(id, ctx.getImageData(0, 0, SIDE, SIDE), { pixelRatio: 2 });
  });
});`;

export function pretty(value: unknown): string {
  return JSON.stringify(value, null, 2);
}
