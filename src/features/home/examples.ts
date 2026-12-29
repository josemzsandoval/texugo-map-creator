/**
 * The sample documents in examples/ (npm run examples), offered on the home page.
 * Each file becomes its own chunk, fetched only when it is opened.
 */
import type { StyleSpecification } from 'maplibre-gl';

import { validateDocument } from '@/document/validate';
import { tKey } from '@/i18n';

export interface Example {
  file: string;
  title: string;
  /** What the document shows (translated where shown). */
  description: string;
  /** Reads a public demo service, so it needs that service to be online. */
  online: boolean;
  /** Where its data comes from; none when it was written for this app. */
  sources: { label: string; url: string }[];
}

export const EXAMPLES: Example[] = [
  {
    file: 'world-cities.json',
    title: tKey('World cities'),
    description: tKey(
      'Inline GeoJSON points: circles graduated by population, labels and a deck.gl text layer.',
    ),
    online: false,
    sources: [],
  },
  {
    file: 'deck-overlays.json',
    title: tKey('deck.gl overlays'),
    description: tKey('Arcs, hexagon bins and a heatmap on a dark basemap.'),
    online: false,
    sources: [],
  },
  {
    file: 'vector-tiles-wms.json',
    title: tKey('Vector tiles and WMS'),
    description: tKey('Countries from TileJSON vector tiles, categorized, under a WMS image.'),
    online: true,
    sources: [
      { label: 'MapLibre demo tiles', url: 'https://github.com/maplibre/demotiles' },
      { label: 'terrestris OSM WMS', url: 'https://www.terrestris.de/en/openstreetmap-wms/' },
    ],
  },
  {
    file: 'ogc-api-features.json',
    title: tKey('OGC API Features'),
    description: tKey('Observations from the pygeoapi demo server, drawn with deck.gl.'),
    online: true,
    sources: [{ label: 'pygeoapi demo', url: 'https://demo.pygeoapi.io/master/collections/obs' }],
  },
  {
    file: 'geozarr-sentinel-2.json',
    title: tKey('GeoZarr (Sentinel-2)'),
    description: tKey('A satellite scene of Lisboa, read directly from a GeoZarr store.'),
    online: true,
    sources: [{ label: 'EOPF Explorer', url: 'https://explorer.eopf.copernicus.eu/' }],
  },
  {
    file: 'cog-sentinel-2.json',
    title: tKey('COG (Sentinel-2)'),
    description: tKey(
      'A true-colour satellite image of Lisboa, read directly from a GeoTIFF file.',
    ),
    online: true,
    sources: [{ label: 'Earth Search', url: 'https://earth-search.aws.element84.com/v1' }],
  },
  {
    file: 'flatgeobuf-census.json',
    title: tKey('FlatGeobuf (US census)'),
    description: tKey(
      'Population of 11 million census blocks: only the parts in view of a 12 GB file are read.',
    ),
    online: true,
    sources: [
      { label: 'FlatGeobuf', url: 'https://flatgeobuf.org/' },
      { label: 'IPUMS NHGIS', url: 'https://www.nhgis.org/' },
    ],
  },
];

const FILES = import.meta.glob<unknown>('/examples/*.json', { import: 'default' });

/** The example as a checked document, ready for `loadDocument`. */
export async function loadExample(file: string): Promise<StyleSpecification> {
  const load = FILES[`/examples/${file}`];
  if (!load) throw new Error(`examples/${file} is missing`);
  const result = validateDocument(await load());
  if (!result.style) throw new Error(result.errors.join('\n'));
  return result.style;
}
