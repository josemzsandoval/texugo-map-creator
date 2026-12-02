/** Legend entries from a style layer's renderer (editor preview + viewer legend). */
import i18n from '@/i18n';
import type { VectorStyleLayer as DataStyleLayer } from '@/map/types';

import { isFontGisUrl } from './fontGis';
import { isTinted, markerOf, markerSrc } from './markers';
import {
  cleanBreaks,
  constantColor,
  NULL_COLOR,
  rendererOf,
  type GraduatedRenderer,
} from './renderers';
import { polygonStroke } from './stroke';

export type LegendShape = 'circle' | 'line' | 'fill';

/**
 * `image`: the URL of an image point symbol (src/symbology/markers.ts); `tint`: the
 * image is a single-colour shape drawn in `color` (font-gis icons).
 */
export type Legend =
  | { kind: 'single'; shape: LegendShape; color: string; image?: string; tint?: boolean }
  | {
      kind: 'classes';
      shape: LegendShape;
      field: string;
      items: { label: string; color: string; size?: number; image?: string; tint?: boolean }[];
    }
  | {
      kind: 'gradient';
      shape: LegendShape;
      field: string;
      colors: string[];
      min: string;
      max: string;
      nullColor: string;
    };

/** Short, readable numbers: 1234567 → 1,234,567; 0.12345 → 0.123. */
export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  const abs = Math.abs(n);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : abs >= 1 ? 2 : 3;
  return n.toLocaleString('en-US', { maximumFractionDigits: digits });
}

function classItems(r: GraduatedRenderer) {
  const breaks = cleanBreaks(r.breaks).slice(0, Math.max(0, r.colors.length - 1));
  const bounds = [r.min, ...breaks, r.max];
  const n = breaks.length + 1;
  const items = Array.from({ length: n }, (_, i) => {
    const lo = bounds[i] as number;
    const hi = bounds[i + 1] as number;
    const size = r.size
      ? Math.round(
          (n === 1 ? r.size.from : r.size.from + ((r.size.to - r.size.from) * i) / (n - 1)) * 10,
        ) / 10
      : undefined;
    return {
      label: `${formatNumber(lo)} – ${formatNumber(hi)}`,
      color: r.colors[i] ?? (r.colors[r.colors.length - 1] as string),
      ...(size !== undefined ? { size } : {}),
    };
  });
  items.push({ label: i18n.t('No value'), color: r.null_color ?? NULL_COLOR });
  return items;
}

export function legendFor(sl: DataStyleLayer): Legend {
  const shape = sl.type;
  const r = rendererOf(sl);
  const marker = markerOf(sl);
  if (marker && isTinted(marker)) {
    // Tinted icons: the renderer's colours apply to the icon.
    const image = markerSrc(marker.url);
    if (r.type === 'categorized') {
      return {
        kind: 'classes',
        shape,
        field: r.field,
        items: [
          ...r.categories.map((c) => ({
            label: c.label || (c.value === '' ? '(empty)' : String(c.value)),
            color: c.color,
            image: isFontGisUrl(c.image) ? markerSrc(c.image as string) : image,
            tint: true,
          })),
          { label: i18n.t('Other'), color: r.other_color, image, tint: true },
        ],
      };
    }
    if (r.type === 'graduated') {
      if (r.mode === 'classed') {
        return {
          kind: 'classes',
          shape,
          field: r.field,
          items: classItems(r).map((it) => ({ ...it, image, tint: true })),
        };
      }
    } else {
      const color = constantColor(sl) ?? r.color ?? '#3388ff';
      return { kind: 'single', shape, color, image, tint: true };
    }
  }
  if (marker && !isTinted(marker)) {
    // Image points: colours don't apply; categories may have their own image and
    // graduated "size by class" sizes the image.
    const image = markerSrc(marker.url);
    if (r.type === 'categorized') {
      return {
        kind: 'classes',
        shape,
        field: r.field,
        items: [
          ...r.categories.map((c) => ({
            label: c.label || (c.value === '' ? '(empty)' : String(c.value)),
            color: c.color,
            image: markerSrc(c.image || marker.url),
          })),
          { label: i18n.t('Other'), color: r.other_color, image },
        ],
      };
    }
    if (r.type === 'graduated' && r.size && r.mode === 'classed') {
      const items = classItems(r).slice(0, -1);
      return {
        kind: 'classes',
        shape,
        field: r.field,
        items: items.map((it) => ({ ...it, image })),
      };
    }
    return { kind: 'single', shape, color: r.type === 'simple' ? (r.color ?? '') : '', image };
  }
  if (r.type === 'graduated') {
    if (r.mode === 'continuous') {
      return {
        kind: 'gradient',
        shape,
        field: r.field,
        colors: r.colors,
        min: formatNumber(r.min),
        max: formatNumber(r.max),
        nullColor: r.null_color ?? NULL_COLOR,
      };
    }
    return { kind: 'classes', shape, field: r.field, items: classItems(r) };
  }
  if (r.type === 'categorized') {
    return {
      kind: 'classes',
      shape,
      field: r.field,
      items: [
        ...r.categories.map((c) => ({
          label: c.label || (c.value === '' ? '(empty)' : String(c.value)),
          color: c.color,
        })),
        { label: i18n.t('Other'), color: r.other_color },
      ],
    };
  }
  return { kind: 'single', shape, color: constantColor(sl) ?? r.color ?? '#94a3b8' };
}

/** Fill transparency and stroke of a layer, so swatches look like the map. */
export interface SwatchLook {
  fillOpacity?: number;
  stroke?: { color: string; opacity: number; width: number } | null;
}

export function swatchLook(sl: DataStyleLayer): SwatchLook {
  const paint = (sl.paint ?? {}) as Record<string, unknown>;
  const n = (v: unknown, d: number) => (typeof v === 'number' ? v : d);
  const fillOpacity = n(paint[`${sl.type}-opacity`], 1);
  if (sl.type === 'circle') {
    const width = n(paint['circle-stroke-width'], 0);
    const color = paint['circle-stroke-color'];
    return {
      fillOpacity,
      stroke:
        width > 0
          ? {
              color: typeof color === 'string' ? color : '#000000',
              opacity: n(paint['circle-stroke-opacity'], 1),
              width,
            }
          : null,
    };
  }
  if (sl.type === 'fill') {
    const s = polygonStroke(sl);
    return {
      fillOpacity,
      stroke:
        s.width > 0 && typeof s.color === 'string'
          ? { color: s.color, opacity: s.opacity, width: s.width }
          : null,
    };
  }
  return { fillOpacity };
}
