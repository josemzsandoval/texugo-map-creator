import { useMemo } from 'react';

import { isGeoJsonKind, mapMetaOf } from '@/document/meta';
import { useComposer } from '@/features/composer/composerSlice';

/** GeoJSON sources of the map that deck.gl layers can read: id → title. */
export function useGeoJsonSources(): [string, string][] {
  const style = useComposer((s) => s.style);
  return useMemo(() => {
    const infos = mapMetaOf(style).sources ?? {};
    return Object.entries(style.sources)
      .filter(
        ([id, src]) =>
          src.type === 'geojson' && (infos[id] ? isGeoJsonKind(infos[id]?.kind) : true),
      )
      .map(([id]) => [id, infos[id]?.title ?? id] as [string, string]);
  }, [style]);
}
