import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';

import { META_KEY } from '@/document/meta';

import type { DataStyleLayer, VectorStyleLayer } from './types';

const DATA_TYPES = new Set(['circle', 'line', 'fill', 'raster']);
const VECTOR_TYPES = new Set(['circle', 'line', 'fill']);

/** A style layer the composer manages (it carries `metadata.texugo_map_creator.layer_id`). */
export function isDataLayer(l: LayerSpecification): l is DataStyleLayer {
  const meta = (l as { metadata?: Record<string, { layer_id?: unknown } | undefined> }).metadata;
  return DATA_TYPES.has(l.type) && typeof meta?.[META_KEY]?.layer_id === 'string';
}

export function isVectorLayer(l: LayerSpecification): l is VectorStyleLayer {
  return isDataLayer(l) && VECTOR_TYPES.has(l.type);
}

export function dataLayers(style: StyleSpecification): DataStyleLayer[] {
  return style.layers.filter(isDataLayer);
}

export function layerIds(style: StyleSpecification): string[] {
  return [...new Set(dataLayers(style).map((l) => l.metadata.texugo_map_creator.layer_id))];
}

/** A legend swatch colour: the constant paint colour, or null if data-driven. */
export function swatchColor(l: DataStyleLayer): string | null {
  const paint = (l.paint ?? {}) as Record<string, unknown>;
  const c = paint[`${l.type}-color`];
  return typeof c === 'string' ? c : null;
}
