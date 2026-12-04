/** Datasets too large for MapLibre layers: draw them with a deck.gl layer instead. */
import { newDeckLayer, withLargeDataZoom } from '@/deck/defaults';
import { newId } from '@/document/meta';
import { useComposer } from '@/features/composer/composerSlice';
import type { TooManyFeaturesError } from '@/sources/build';

import { announceOverview } from './announceOverview';

/**
 * Add the refused dataset as a deck.gl layer: a scatterplot for points (deck.gl draws
 * millions of them), a GeoJSON layer otherwise (from the dataset's overview zoom).
 * The data is already downloaded: deck.gl reads it from the same cache.
 */
export function addAsDeckLayer(e: TooManyFeaturesError): void {
  const id = newId('src');
  const type = e.points ? 'ScatterplotLayer' : 'GeoJsonLayer';
  const spec = withLargeDataZoom(newDeckLayer(type, { source: id, title: e.info.title }), e.info);
  const store = useComposer.getState();
  store.addDeckLayer(spec, { id, spec: { type: 'geojson', data: e.href }, info: e.info });
  if (e.info.extent) store.fit(e.info.extent);
  if (spec.minzoom !== undefined) announceOverview(e.info, { zoom: spec.minzoom });
}
