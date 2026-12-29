import { useTranslation } from 'react-i18next';

import { Badge } from '@/components/ui/Badge';
import type { SourceInfo, SourceKind } from '@/document/meta';
import { tKey } from '@/i18n';
import { isVectorFormat, VECTOR_FORMATS } from '@/sources/vector/formats';

const LABELS: Record<SourceKind, string> = {
  'geojson-url': 'GeoJSON',
  'geojson-file': tKey('GeoJSON file'),
  'vector-xyz': tKey('Vector tiles'),
  tilejson: 'TileJSON',
  pmtiles: 'PMTiles',
  flatgeobuf: 'FlatGeobuf',
  geozarr: 'GeoZarr',
  cog: 'GeoTIFF / COG',
  'raster-xyz': tKey('Raster tiles'),
  wms: 'WMS',
  ogcapi: 'OGC API',
  wfs: 'WFS',
  'arcgis-map': 'ArcGIS MapServer',
  'arcgis-feature': 'ArcGIS FeatureServer',
};

const TONES: Record<SourceKind, 'neutral' | 'green' | 'blue' | 'amber'> = {
  'geojson-url': 'green',
  'geojson-file': 'green',
  'vector-xyz': 'blue',
  tilejson: 'blue',
  pmtiles: 'blue',
  flatgeobuf: 'blue',
  geozarr: 'amber',
  cog: 'amber',
  'raster-xyz': 'amber',
  wms: 'amber',
  ogcapi: 'green',
  wfs: 'green',
  'arcgis-map': 'amber',
  'arcgis-feature': 'green',
};

/** How a source was added (GeoJSON, PMTiles, WMS…). */
export function SourceKindBadge({ info }: { info: SourceInfo }) {
  const { t } = useTranslation();
  const { kind, params } = info;
  // Converted files: the format they had.
  const format = kind === 'geojson-file' && params?.format;
  const label = isVectorFormat(format) ? VECTOR_FORMATS[format] : t(LABELS[kind] ?? kind);
  return <Badge tone={TONES[kind] ?? 'neutral'}>{label}</Badge>;
}
