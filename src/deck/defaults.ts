/** New deck.gl layer specs. */
import type { LayerField } from '@/data/fields';
import { newId } from '@/document/meta';

import { LAYER_TYPES } from './layerTypes';
import type { DeckLayerSpec, DeckLayerType } from './types';

export function newDeckLayer(
  type: DeckLayerType,
  data: { source?: string; data?: string; title?: string },
): DeckLayerSpec {
  return {
    id: newId('dk'),
    type,
    title: data.title ?? LAYER_TYPES[type].label,
    ...(data.source ? { source: data.source } : {}),
    ...(data.data ? { data: data.data } : {}),
    visible: true,
    opacity: 1,
    props: structuredClone(LAYER_TYPES[type].defaults),
  };
}

/** The field to label with: a name-like text field, else any text field, else any field. */
export function labelField(fields: readonly LayerField[]): string | undefined {
  const text = fields.filter((f) => f.type === 'string');
  const named = text.find((f) => /^(name|label|title|nome|nombre)/i.test(f.name));
  return (named ?? text[0] ?? fields[0])?.name;
}

/**
 * A TextLayer labelling another deck.gl layer: same data, filter, zoom range and
 * place in the stack; the text read from `field` (default "name").
 */
export function textLayerFrom(spec: DeckLayerSpec, field = 'name'): DeckLayerSpec {
  const base = newDeckLayer('TextLayer', {
    source: spec.source,
    data: spec.data,
    title: `${spec.title || LAYER_TYPES[spec.type].label} · ${LAYER_TYPES.TextLayer.label}`,
  });
  return {
    ...base,
    ...(spec.filter !== undefined ? { filter: structuredClone(spec.filter) } : {}),
    ...(spec.minzoom !== undefined ? { minzoom: spec.minzoom } : {}),
    ...(spec.maxzoom !== undefined ? { maxzoom: spec.maxzoom } : {}),
    ...(spec.beforeId ? { beforeId: spec.beforeId } : {}),
    props: { ...base.props, getText: ['to-string', ['coalesce', ['get', field], '']] },
  };
}
