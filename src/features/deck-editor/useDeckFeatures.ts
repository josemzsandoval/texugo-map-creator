/** The features a deck.gl layer reads: its map source's, or its own GeoJSON URL's. */
import { useQuery } from '@tanstack/react-query';

import { fetchGeoJson, sourceFeatures } from '@/data/features';
import type { DeckLayerSpec } from '@/deck/types';
import { useComposer } from '@/features/composer/composerSlice';
import type { GeoFeature } from '@/map/types';

export function useDeckFeatures(spec: Pick<DeckLayerSpec, 'source' | 'data'>) {
  return useQuery({
    queryKey: ['deck-features', spec.source ?? null, spec.data ?? null],
    enabled: !!(spec.source || spec.data),
    staleTime: 30_000,
    queryFn: async (): Promise<GeoFeature[]> => {
      if (spec.source) {
        return (await sourceFeatures(useComposer.getState().style, spec.source)).features;
      }
      return (await fetchGeoJson(new URL(spec.data as string, location.href).href)).features;
    },
  });
}
