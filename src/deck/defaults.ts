/** New deck.gl layer specs. */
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
