/** "Text layer from this layer": label a deck.gl layer's features with a TextLayer. */
import { fetchFields } from '@/data/fields';
import { labelField } from '@/deck/defaults';
import { textColumns } from '@/deck/seeds';
import type { DeckLayerSpec } from '@/deck/types';
import { useComposer } from '@/features/composer/composerSlice';

/** Whether a deck layer can be labelled (a TextLayer already is text). */
export function canLabel(spec: DeckLayerSpec): boolean {
  return spec.type !== 'TextLayer';
}

/** Add the TextLayer above `spec`, reading a name-like field of its source if it has one. */
export async function addTextLayerFrom(spec: DeckLayerSpec): Promise<void> {
  let field: string | undefined;
  if (spec.source) {
    try {
      field = labelField(textColumns(await fetchFields(spec.source)));
    } catch {
      // Fields unknown (source not loaded yet): fall back to "name".
    }
  }
  useComposer.getState().addDeckTextLayer(spec.id, field);
}
