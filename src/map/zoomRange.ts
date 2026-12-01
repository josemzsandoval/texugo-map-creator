/**
 * Scale dependency: a data layer is drawn only between its zoom levels. Stored as
 * the style layer's standard `minzoom` / `maxzoom` (MapLibre: shown when
 * minzoom <= zoom < maxzoom). The derived layers (outline, icon, labels) get the
 * same range (src/document/compile.ts).
 */
import type { DataStyleLayer } from './types';

import i18n from '@/i18n';

export const MIN_ZOOM = 0;
export const MAX_ZOOM = 24;

export interface ZoomRange {
  /** null = no lower limit */
  min: number | null;
  /** null = no upper limit */
  max: number | null;
}

const valid = (v: unknown, noLimit: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v !== noLimit ? v : null;

export function zoomRangeOf(sl: { minzoom?: number; maxzoom?: number }): ZoomRange {
  return { min: valid(sl.minzoom, MIN_ZOOM), max: valid(sl.maxzoom, MAX_ZOOM) };
}

export function hasZoomRange(r: ZoomRange): boolean {
  return r.min !== null || r.max !== null;
}

export function inZoomRange(r: ZoomRange, zoom: number): boolean {
  return (r.min === null || zoom >= r.min) && (r.max === null || zoom < r.max);
}

/** Set (or with nulls, clear) a layer's zoom range. */
export function withZoomRange<L extends DataStyleLayer>(sl: L, r: ZoomRange): L {
  const out = { ...sl } as L & { minzoom?: number; maxzoom?: number };
  delete out.minzoom;
  delete out.maxzoom;
  if (r.min !== null && r.min > MIN_ZOOM) out.minzoom = r.min;
  if (r.max !== null && r.max < MAX_ZOOM) out.maxzoom = r.max;
  return out;
}

/** "zoom 10–16", "from zoom 10", "below zoom 16", or null without a range. */
export function zoomRangeText(r: ZoomRange): string | null {
  if (r.min !== null && r.max !== null)
    return i18n.t('zoom {{min}}–{{max}}', { min: r.min, max: r.max });
  if (r.min !== null) return i18n.t('from zoom {{min}}', { min: r.min });
  if (r.max !== null) return i18n.t('below zoom {{max}}', { max: r.max });
  return null;
}
