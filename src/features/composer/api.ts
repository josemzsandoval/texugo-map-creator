/**
 * Layer data for the symbology editor and the filter builder, computed from the
 * source's features in the browser.
 */
import { featureFilter } from '@maplibre/maplibre-gl-style-spec';
import { useQuery } from '@tanstack/react-query';
import type { FilterSpecification } from 'maplibre-gl';

import { sourceFeatures } from '@/data/features';
import { categories, classify, type CategoryCount, type LayerStats } from '@/data/stats';
import { useComposer } from '@/features/composer/composerSlice';

export type { CategoryCount, LayerStats } from '@/data/stats';

export interface CountResult {
  count: number;
  /** False when the count is over a sample (the vector tiles loaded on the map). */
  exact: boolean;
}

async function fieldValues(layerId: string, field: string, sourceLayer?: string | null) {
  const style = useComposer.getState().style;
  const { features, sampled } = await sourceFeatures(style, layerId, sourceLayer ?? null);
  return { values: features.map((f) => f.properties?.[field]), sampled };
}

/** Class breaks of a numeric field. `sourceLayer`: an inner layer of vector tiles. */
export async function fetchStats(
  layerId: string,
  field: string,
  method: string,
  classes: number,
  sourceLayer?: string | null,
): Promise<LayerStats> {
  const { values } = await fieldValues(layerId, field, sourceLayer);
  return classify(values, method, classes);
}

export async function fetchCategories(
  layerId: string,
  field: string,
  limit = 50,
  sourceLayer?: string | null,
): Promise<CategoryCount[]> {
  const { values } = await fieldValues(layerId, field, sourceLayer);
  return categories(values, limit);
}

export function useLayerCategories(
  layerId: string | null,
  field: string | null,
  limit = 50,
  sourceLayer?: string | null,
) {
  return useQuery({
    queryKey: ['categories', layerId, sourceLayer ?? null, field, limit],
    enabled: !!layerId && !!field,
    staleTime: 30_000,
    queryFn: () => fetchCategories(layerId as string, field as string, limit, sourceLayer),
  });
}

/** How many features match a MapLibre filter (all features without one). */
export function useLayerCount(
  layerId: string | null,
  filter: FilterSpecification | null | undefined,
  sourceLayer?: string | null,
) {
  return useQuery({
    queryKey: ['count', layerId, sourceLayer ?? null, JSON.stringify(filter ?? null)],
    enabled: !!layerId,
    staleTime: 30_000,
    queryFn: async (): Promise<CountResult> => {
      const style = useComposer.getState().style;
      const { features, sampled } = await sourceFeatures(
        style,
        layerId as string,
        sourceLayer ?? null,
      );
      if (!filter) return { count: features.length, exact: !sampled };
      const test = featureFilter(filter);
      let n = 0;
      for (const f of features) {
        const ev = { type: f.geometry?.type ?? 'Unknown', properties: f.properties ?? {} };
        if (test.filter({ zoom: 14 }, ev as never)) n++;
      }
      return { count: n, exact: !sampled };
    },
  });
}

/** Can the browser load and decode this image? */
export interface MarkerStatus {
  url: string;
  state: 'ok' | 'failed';
  message: string | null;
  width: number | null;
  height: number | null;
}

export async function checkMarker(
  url: string,
  opts: { signal?: AbortSignal } = {},
): Promise<MarkerStatus> {
  try {
    const res = await fetch(url, { signal: opts.signal, mode: 'cors' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    if (!blob.type.startsWith('image/') && !/\.svg(\?|$)/i.test(url)) {
      throw new Error(`Not an image (${blob.type || 'unknown type'})`);
    }
    let width: number | null = null;
    let height: number | null = null;
    if (typeof createImageBitmap === 'function' && !blob.type.includes('svg')) {
      const bmp = await createImageBitmap(blob);
      width = bmp.width;
      height = bmp.height;
      bmp.close();
    }
    return { url, state: 'ok', message: null, width, height };
  } catch (e) {
    if (opts.signal?.aborted) throw e;
    const message =
      e instanceof TypeError
        ? 'The image could not be loaded (the server may not allow cross-origin use).'
        : e instanceof Error
          ? e.message
          : String(e);
    return { url, state: 'failed', message, width: null, height: null };
  }
}
