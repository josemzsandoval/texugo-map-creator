/** Test fixtures: managed style layers and sources like the composer makes. */
import { useComposer } from '@/features/composer/composerSlice';
import { newStyleLayer } from '@/features/composer/styleModel';
import type { VectorStyleLayer } from '@/map/types';

function typeOf(geom: string): 'circle' | 'line' | 'fill' {
  const g = geom.toUpperCase();
  if (g.includes('POINT')) return 'circle';
  if (g.includes('LINE')) return 'line';
  return 'fill';
}

/** A simple layer `lyr_<id>` drawing source `lyr_<id>` (`layer_id` = `<id>`). */
export function defaultStyleLayer(l: {
  id: string;
  title?: string;
  geom_type: string;
}): VectorStyleLayer {
  const sl = newStyleLayer(`lyr_${l.id}`, `lyr_${l.id}`, {
    type: typeOf(l.geom_type),
    color: '#3cb44b',
  }) as VectorStyleLayer;
  return {
    ...sl,
    metadata: { texugo_map_creator: { ...sl.metadata.texugo_map_creator, layer_id: l.id } },
  };
}

/** Add an (empty) GeoJSON source with one layer to the store. Returns the style layer id. */
export function addTestLayer(l: { id: string; title?: string; geom_type: string }): string {
  const [id] = useComposer.getState().addSource({
    id: l.id,
    source: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    info: { kind: 'geojson-file', title: l.title ?? l.id },
    layers: [{ type: typeOf(l.geom_type) }],
  });
  return id as string;
}
