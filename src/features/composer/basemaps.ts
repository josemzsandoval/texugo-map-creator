/** Raster basemaps the picker offers. Each becomes the `basemap` source of the style. */
import type { RasterSourceSpecification } from 'maplibre-gl';

export interface Basemap {
  label: string;
  tiles: string[];
  attribution: string;
  maxzoom: number;
  tileSize?: number;
}

export const BASEMAPS: Record<string, Basemap> = {
  osm: {
    label: 'OpenStreetMap',
    tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
    attribution: '© OpenStreetMap contributors',
    maxzoom: 19,
  },
  'esri-light-gray': {
    label: 'Esri Light Gray Canvas',
    tiles: [
      'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    ],
    attribution: 'Tiles © Esri',
    maxzoom: 16,
  },
  'esri-dark-gray': {
    label: 'Esri Dark Gray Canvas',
    tiles: [
      'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    ],
    attribution: 'Tiles © Esri',
    maxzoom: 16,
  },
  opentopomap: {
    label: 'OpenTopoMap',
    tiles: ['https://tile.opentopomap.org/{z}/{x}/{y}.png'],
    attribution: '© OpenStreetMap contributors, SRTM | © OpenTopoMap (CC-BY-SA)',
    maxzoom: 17,
  },
  'esri-imagery': {
    label: 'Esri World Imagery',
    tiles: [
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    ],
    attribution: 'Tiles © Esri',
    maxzoom: 19,
  },
};

export const DEFAULT_BASEMAP = 'osm';

export function basemapSource(b: Basemap): RasterSourceSpecification {
  return {
    type: 'raster',
    tiles: [...b.tiles],
    tileSize: b.tileSize ?? 256,
    attribution: b.attribution,
    maxzoom: b.maxzoom,
  };
}

/** The BASEMAPS key whose tiles a source uses, 'custom' for other tiles, or 'none'. */
export function basemapKey(source: unknown): string {
  const tiles = (source as { tiles?: string[] } | undefined)?.tiles;
  if (!tiles?.length) return 'none';
  const hit = Object.entries(BASEMAPS).find(([, b]) => b.tiles[0] === tiles[0]);
  return hit ? hit[0] : 'custom';
}
