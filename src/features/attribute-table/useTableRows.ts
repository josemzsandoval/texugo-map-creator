/** The records of a table tab: its layer's features, with the layer's filter applied. */
import { useEffect, useMemo, useState } from 'react';

import { fetchGeoJson, sourceFeatures } from '@/data/features';
import { deckLayersOf, mapMetaOf } from '@/document/meta';
import { LAYER_TYPES } from '@/deck/layerTypes';
import { useComposer } from '@/features/composer/composerSlice';
import { kindLabel } from '@/features/composer/tilesetGroups';
import { dataLayers } from '@/map/styleDoc';
import type { GeoFeature } from '@/map/types';

import { columnsOf, rowsOf, type TableRow } from './rows';
import { registerFeatures, tabKey, tabSource, type TableTarget } from './tableSlice';

export interface TableData {
  rows: TableRow[] | null;
  columns: string[];
  loading: boolean;
  error: string | null;
}

/** A tab's display name, like the layer list's ("Roads · lines"). */
export function useTabTitle(t: TableTarget): string {
  return useComposer((s) => {
    if (t.kind === 'deck') {
      const spec = deckLayersOf(s.style).find((d) => d.id === t.id);
      return spec?.title || (spec ? (LAYER_TYPES[spec.type]?.label ?? spec.type) : t.id);
    }
    const sl = dataLayers(s.style).find((l) => l.id === t.id);
    if (!sl) return t.id;
    const lid = sl.metadata.texugo_map_creator.layer_id;
    const title = mapMetaOf(s.style).sources?.[lid]?.title ?? lid;
    return sl.metadata.texugo_map_creator.geometry ? `${title} · ${kindLabel(sl.type)}` : title;
  });
}

/** The layer's MapLibre filter (style layer) or its spec filter (deck.gl). */
function useTabFilter(t: TableTarget | null): string {
  return useComposer((s) => {
    if (!t) return 'null';
    if (t.kind === 'layer') {
      const sl = dataLayers(s.style).find((l) => l.id === t.id);
      return JSON.stringify((sl as { filter?: unknown } | undefined)?.filter ?? null);
    }
    return JSON.stringify(deckLayersOf(s.style).find((d) => d.id === t.id)?.filter ?? null);
  });
}

async function loadFeatures(t: TableTarget): Promise<GeoFeature[]> {
  const style = useComposer.getState().style;
  if (t.kind === 'layer') {
    const sl = dataLayers(style).find((l) => l.id === t.id);
    if (!sl) return [];
    return (await sourceFeatures(style, sl.source)).features;
  }
  const spec = deckLayersOf(style).find((d) => d.id === t.id);
  if (spec?.source) return (await sourceFeatures(style, spec.source)).features;
  if (spec?.data) return (await fetchGeoJson(new URL(spec.data, location.href).href)).features;
  return [];
}

export function useTableRows(t: TableTarget | null): TableData {
  const source = useComposer((s) => (t ? tabSource(s.style, t) : undefined));
  const filter = useTabFilter(t);
  const key = t ? tabKey(t) : null;
  const [state, setState] = useState<{
    key: string | null;
    features: GeoFeature[] | null;
    error: string | null;
  }>({ key: null, features: null, error: null });

  useEffect(() => {
    if (!t || source === undefined) return;
    let live = true;
    setState((s) => (s.key === key ? s : { key, features: null, error: null }));
    loadFeatures(t).then(
      (features) => {
        if (!live) return;
        registerFeatures(key as string, features);
        setState({ key, features, error: null });
      },
      (e: unknown) => {
        if (live)
          setState({ key, features: null, error: e instanceof Error ? e.message : String(e) });
      },
    );
    return () => {
      live = false;
    };
    // `t` is identified by `key`; `source` changes when the data does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, source]);

  const features = state.key === key ? state.features : null;
  const rows = useMemo(
    () => (features ? rowsOf(features, JSON.parse(filter)) : null),
    [features, filter],
  );
  const columns = useMemo(() => (rows ? columnsOf(rows) : []), [rows]);
  return {
    rows,
    columns,
    loading: !!t && !rows && !(state.key === key && state.error),
    error: state.key === key ? state.error : null,
  };
}
