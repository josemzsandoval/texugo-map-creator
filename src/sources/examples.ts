/**
 * Working open data for every format the app reads, to try them with: offered in the
 * add-layer dialog and listed on the documentation page. Each address allows cross-origin
 * requests (and range requests where the format needs them).
 */
import { tKey } from '@/i18n';

import { VECTOR_FORMATS, type VectorFormat } from './vector/formats';

/** What an example is added as: a mode of the add-layer dialog, or one of its file formats. */
export type ExampleFormat =
  | 'geojson'
  | VectorFormat
  | 'pmtiles'
  | 'tilejson'
  | 'vector-xyz'
  | 'raster-xyz'
  | 'wms'
  | 'geozarr'
  | 'cog'
  | 'ogcapi'
  | 'wfs'
  | 'arcgis-map'
  | 'arcgis-feature';

/** Format names, the same in every language. */
export const FORMAT_NAMES: Record<ExampleFormat, string> = {
  geojson: 'GeoJSON',
  ...VECTOR_FORMATS,
  pmtiles: 'PMTiles',
  tilejson: 'TileJSON',
  'vector-xyz': 'XYZ (vector)',
  'raster-xyz': 'XYZ (raster)',
  wms: 'WMS',
  geozarr: 'GeoZarr',
  cog: 'GeoTIFF / COG',
  ogcapi: 'OGC API Features',
  wfs: 'WFS',
  'arcgis-map': 'ArcGIS MapServer',
  'arcgis-feature': 'ArcGIS FeatureServer',
};

export interface DataExample {
  format: ExampleFormat;
  /** English key (translated where shown). */
  title: string;
  /** What goes in the address field. */
  url: string;
  provider: string;
  /** English key, or a license name. */
  licence: string;
  /** The page that describes the data. */
  sourceUrl: string;
  /** WMS, WFS and ArcGIS: the layer to pick. */
  layer?: string;
  /** Vector XYZ: the source layers to draw. */
  rows?: { id: string; type: 'circle' | 'line' | 'fill' }[];
  /** XYZ: the last zoom that has tiles. */
  maxzoom?: number;
}

/** A Sentinel-2 scene of Lisboa (EOPF Explorer). */
export const SENTINEL_ZARR =
  'https://s3.explorer.eopf.copernicus.eu/esa-zarr-sentinel-explorer-fra/tests-output/sentinel-2-l2a/S2A_MSIL2A_20260920T113331_N0512_R080_T29SMC_20260920T200215.zarr/measurements/reflectance';

/** A Sentinel-2 true-colour image of Lisboa (Earth Search, on AWS). */
export const SENTINEL_COG =
  'https://e84-earth-search-sentinel-data.s3.us-west-2.amazonaws.com/sentinel-2-c1-l2a/29/S/MC/2026/12/S2A_T29SMC_20261226T113019_L2A/TCI.tif';

const NATURAL_EARTH = {
  provider: 'Natural Earth',
  licence: tKey('Public domain'),
  sourceUrl:
    'https://www.naturalearthdata.com/downloads/110m-cultural-vectors/110m-admin-0-countries/',
};
const USGS = { provider: 'USGS', licence: tKey('Public domain') };

export const DATA_EXAMPLES: DataExample[] = [
  {
    format: 'geojson',
    title: tKey('Countries of the world'),
    url: 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson',
    ...NATURAL_EARTH,
  },
  {
    format: 'csv',
    title: tKey('Earthquakes of the past 30 days'),
    url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_month.csv',
    ...USGS,
    sourceUrl: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/csv.php',
  },
  {
    format: 'shapefile',
    title: tKey('Countries of the world'),
    url: 'https://naturalearth.s3.amazonaws.com/110m_cultural/ne_110m_admin_0_countries.zip',
    ...NATURAL_EARTH,
  },
  {
    format: 'kml',
    title: tKey('Earthquakes of the past week'),
    url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week_age.kml',
    ...USGS,
    sourceUrl: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/kml.php',
  },
  {
    format: 'gpx',
    title: tKey('Free-flow toll motorways in France'),
    url: 'https://static.data.gouv.fr/resources/autoroutes-et-peages-en-flux-libre/20251025-160338/autoroutes-free-flow-fr.gpx',
    provider: 'data.gouv.fr',
    licence: 'Licence Ouverte 2.0',
    sourceUrl: 'https://www.data.gouv.fr/datasets/autoroutes-et-peages-en-flux-libre',
  },
  {
    format: 'flatgeobuf',
    title: tKey('US counties'),
    url: 'https://flatgeobuf.org/test/data/UScounties.fgb',
    provider: 'FlatGeobuf',
    licence: tKey('test data of a BSD-2-Clause repository'),
    sourceUrl: 'https://github.com/flatgeobuf/flatgeobuf/tree/master/test/data',
  },
  {
    format: 'pmtiles',
    title: tKey('Firenze (vector)'),
    url: 'https://pmtiles.io/protomaps(vector)ODbL_firenze.pmtiles',
    provider: 'Protomaps, © OpenStreetMap contributors',
    licence: 'ODbL',
    sourceUrl: 'https://docs.protomaps.com/basemaps/downloads',
  },
  {
    format: 'pmtiles',
    title: tKey('Black and white world map (raster)'),
    url: 'https://pmtiles.io/stamen_toner(raster)CC-BY%2BODbL_z3.pmtiles',
    provider: 'Stamen Design, © OpenStreetMap contributors',
    licence: 'CC BY, ODbL',
    sourceUrl: 'https://maps.stamen.com/',
  },
  {
    format: 'tilejson',
    title: tKey('OpenStreetMap of the world'),
    url: 'https://tiles.openfreemap.org/planet',
    provider: 'OpenFreeMap, © OpenStreetMap contributors',
    licence: 'ODbL',
    sourceUrl: 'https://openfreemap.org/',
  },
  {
    format: 'vector-xyz',
    title: tKey('Countries of the world'),
    url: 'https://demotiles.maplibre.org/tiles/{z}/{x}/{y}.pbf',
    provider: 'MapLibre, Natural Earth',
    licence: tKey('Public domain'),
    sourceUrl: 'https://github.com/maplibre/demotiles',
    rows: [
      { id: 'countries', type: 'fill' },
      { id: 'geolines', type: 'line' },
      { id: 'centroids', type: 'circle' },
    ],
    maxzoom: 6,
  },
  {
    format: 'raster-xyz',
    title: tKey('Blue Marble satellite image'),
    url: 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg',
    provider: 'NASA GIBS',
    licence: tKey('NASA open data'),
    sourceUrl: 'https://nasa-gibs.github.io/gibs-api-docs/',
    maxzoom: 8,
  },
  {
    format: 'wms',
    title: tKey('OpenStreetMap of the world'),
    url: 'https://ows.terrestris.de/osm/service',
    provider: 'terrestris, © OpenStreetMap contributors',
    licence: 'ODbL',
    sourceUrl: 'https://www.terrestris.de/en/openstreetmap-wms/',
    layer: 'OSM-WMS',
  },
  {
    format: 'geozarr',
    title: tKey('Satellite scene of Lisboa (Sentinel-2)'),
    url: SENTINEL_ZARR,
    provider: 'Copernicus, EOPF Explorer',
    licence: tKey('Copernicus open data'),
    sourceUrl: 'https://explorer.eopf.copernicus.eu/',
  },
  {
    format: 'cog',
    title: tKey('Satellite image of Lisboa (Sentinel-2)'),
    url: SENTINEL_COG,
    provider: 'Copernicus, Earth Search',
    licence: tKey('Copernicus open data'),
    sourceUrl: 'https://earth-search.aws.element84.com/v1',
  },
  {
    format: 'ogcapi',
    title: tKey('Large lakes'),
    url: 'https://demo.pygeoapi.io/master/collections/lakes',
    provider: 'pygeoapi, Natural Earth',
    licence: tKey('Public domain'),
    sourceUrl: 'https://demo.pygeoapi.io/master/collections/lakes',
  },
  {
    format: 'wfs',
    title: tKey('Provinces of the Netherlands'),
    url: 'https://service.pdok.nl/cbs/gebiedsindelingen/2024/wfs/v1_0',
    provider: 'CBS, PDOK',
    licence: 'CC BY 4.0',
    sourceUrl: 'https://www.pdok.nl/introductie/-/article/cbs-gebiedsindelingen',
    layer: 'gebiedsindelingen:provincie_gegeneraliseerd',
  },
  {
    format: 'arcgis-map',
    title: tKey('Watersheds of the United States'),
    url: 'https://hydro.nationalmap.gov/arcgis/rest/services/wbd/MapServer',
    ...USGS,
    sourceUrl: 'https://www.usgs.gov/national-hydrography/watershed-boundary-dataset',
    layer: '1',
  },
  {
    format: 'arcgis-feature',
    title: tKey('Amtrak stations in the United States'),
    url: 'https://services.arcgis.com/xOi1kZaI0eWDREZv/arcgis/rest/services/NTAD_Amtrak_Stations/FeatureServer',
    provider: 'US Department of Transportation',
    licence: tKey('Public domain'),
    sourceUrl: 'https://www.arcgis.com/home/item.html?id=1ed62a9f46304679aaa396bed4c8565a',
    layer: '0',
  },
];
