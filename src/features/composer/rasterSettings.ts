import type { DataStyleLayer, RasterSettings } from '@/map/types';

import { omitKey } from './styleModel';

/** MapLibre's defaults: a key at its default is dropped from the saved settings. */
export const RASTER_DEFAULTS: Required<RasterSettings> = {
  'raster-brightness-min': 0,
  'raster-brightness-max': 1,
  'raster-contrast': 0,
  'raster-saturation': 0,
  'raster-hue-rotate': 0,
  'raster-resampling': 'linear',
};

/** The settings with `key` set to `value` (dropped when it is MapLibre's default). */
export function withRasterSetting<K extends keyof RasterSettings>(
  settings: RasterSettings | null | undefined,
  key: K,
  value: RasterSettings[K],
): RasterSettings | null {
  const base = settings ?? {};
  const next = value === RASTER_DEFAULTS[key] ? omitKey(base, key) : { ...base, [key]: value };
  return Object.keys(next).length ? next : null;
}

const KEYS = Object.keys(RASTER_DEFAULTS) as (keyof RasterSettings)[];

/** The image settings of a raster layer (they live in its paint). */
export function rasterOf(sl: DataStyleLayer): RasterSettings | null {
  const paint = (sl.paint ?? {}) as Record<string, unknown>;
  const out: RasterSettings = {};
  for (const k of KEYS) if (paint[k] !== undefined) (out as Record<string, unknown>)[k] = paint[k];
  return Object.keys(out).length ? out : null;
}

/** Replace a raster layer's image settings (other paint, like opacity, stays). */
export function withRaster(sl: DataStyleLayer, raster: RasterSettings | null): DataStyleLayer {
  let paint = (sl.paint ?? {}) as Record<string, unknown>;
  for (const k of KEYS) paint = omitKey(paint, k);
  return { ...sl, paint: { ...paint, ...(raster ?? {}) } } as DataStyleLayer;
}
