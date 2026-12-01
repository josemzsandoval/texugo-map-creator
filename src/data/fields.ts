/** A source's attribute fields, read from its features (or the vector tile metadata). */
import { useQuery } from '@tanstack/react-query';

import { sourceInfoOf } from '@/document/meta';
import { useComposer } from '@/features/composer/composerSlice';

import { sourceFeatures } from './features';
import type { GeoFeature } from '@/map/types';

export interface LayerField {
  name: string;
  label: string | null;
  type: 'number' | 'string' | 'boolean' | 'date' | 'other';
  data_type: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}([T ][\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;

function typeOfValue(v: unknown): LayerField['type'] | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return 'number';
  if (typeof v === 'boolean') return 'boolean';
  if (typeof v === 'string') return DATE_RE.test(v) ? 'date' : 'string';
  return 'other';
}

/** Field names and types from up to `limit` features (mixed types become 'string'). */
export function inferFields(features: GeoFeature[], limit = 1000): LayerField[] {
  const types = new Map<string, LayerField['type'] | null>();
  for (const f of features.slice(0, limit)) {
    for (const [k, v] of Object.entries(f.properties ?? {})) {
      const t = typeOfValue(v);
      const cur = types.get(k);
      if (cur === undefined || cur === null) types.set(k, t);
      else if (t && t !== cur) types.set(k, cur === 'other' || t === 'other' ? 'other' : 'string');
    }
  }
  return [...types].map(([name, t]) => ({
    name,
    label: null,
    type: t ?? 'string',
    data_type: t ?? 'unknown',
  }));
}

const TILE_TYPES: Record<string, LayerField['type']> = {
  number: 'number',
  string: 'string',
  boolean: 'boolean',
};

/** Fields of a source (and inner layer, for vector tiles). */
export async function fetchFields(
  sourceId: string,
  sourceLayer: string | null = null,
): Promise<LayerField[]> {
  const style = useComposer.getState().style;
  const { features } = await sourceFeatures(style, sourceId, sourceLayer);
  const fields = inferFields(features);
  // Vector tiles: the TileJSON / PMTiles metadata lists fields the sample may lack.
  const inner = sourceInfoOf(style, sourceId)?.inner_layers?.find((l) => l.id === sourceLayer);
  for (const [name, t] of Object.entries(inner?.fields ?? {})) {
    if (fields.some((f) => f.name === name)) continue;
    const type = TILE_TYPES[t.toLowerCase()] ?? 'string';
    fields.push({ name, label: null, type, data_type: t });
  }
  return fields;
}

/** Fields of a layer's source (`layerId` = the source id). */
export function useLayerFields(layerId: string | null, sourceLayer?: string | null) {
  return useQuery({
    queryKey: ['fields', layerId, sourceLayer ?? null],
    enabled: !!layerId,
    staleTime: 30_000,
    queryFn: () => fetchFields(layerId as string, sourceLayer ?? null),
  });
}
