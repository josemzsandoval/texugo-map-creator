/**
 * Legends of raster map services, shown in the layer list: WMS (one image per layer,
 * from `SourceInfo.legends` or GetLegendGraphic) and ArcGIS map services (the REST
 * legend, src/sources/arcgis.ts). GeoZarr layers drawn with a colour ramp show it.
 */
import type { SourceInfo, SourceLegend } from '@/document/meta';
import { arcgisServiceOf } from '@/sources/arcgis';
import { wmsLegendUrl } from '@/sources/build';
import { parseGeoZarrUrl } from '@/sources/geozarr/url';

export type RasterLegendSource =
  | { kind: 'images'; items: SourceLegend[] }
  | { kind: 'arcgis'; root: string }
  | { kind: 'ramp'; field: string; colors: string[]; range: [number, number] };

function tilesOf(source: unknown): string[] {
  const s = source as { tiles?: unknown; url?: unknown } | null | undefined;
  if (Array.isArray(s?.tiles)) return s.tiles.filter((t): t is string => typeof t === 'string');
  return typeof s?.url === 'string' ? [s.url] : [];
}

/** WMS layers → GetLegendGraphic images (maps saved before legends were stored). */
function wmsFallback(info: SourceInfo): SourceLegend[] {
  const layers = String(info.params?.layers ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!info.url || !layers.length) return [];
  const styles = String(info.params?.styles ?? '').split(',');
  const version = String(info.params?.version ?? '1.3.0');
  try {
    return layers.map((layer, i) => ({
      layer,
      title: layer,
      url: wmsLegendUrl(info.url as string, version, layer, styles[i]?.trim() ?? ''),
    }));
  } catch {
    return [];
  }
}

/** Where a raster layer's legend comes from, or null (no legend known). */
export function rasterLegendSource(
  info: SourceInfo | undefined,
  source: unknown,
): RasterLegendSource | null {
  if (info?.kind === 'wms') {
    const items = info.legends?.length ? info.legends : wmsFallback(info);
    return items.length ? { kind: 'images', items } : null;
  }
  if (info?.kind === 'geozarr') {
    const spec = parseGeoZarrUrl(tilesOf(source)[0]);
    const field = spec?.variables.length === 1 ? spec.variables[0] : undefined;
    if (!spec?.colors || field === undefined) return null; // red, green and blue
    return { kind: 'ramp', field, colors: spec.colors, range: spec.range };
  }
  const candidates = [...tilesOf(source), ...(info?.url ? [info.url] : [])];
  for (const url of candidates) {
    const root = arcgisServiceOf(url);
    if (root) return { kind: 'arcgis', root };
  }
  return null;
}
