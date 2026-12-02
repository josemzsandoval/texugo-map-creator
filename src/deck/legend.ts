/**
 * The legend of one deck.gl layer, shown under its row in the layer list:
 * categories (QGIS-like categorized symbology), its single colour(s), the colour
 * ramp of an aggregation layer, or its icon. Text layers have no legend.
 */
import { isExpression, toRGBA } from './accessors';
import { canCategorize, categoryKey } from './categories';
import { LAYER_TYPES } from './layerTypes';
import type { DeckLayerSpec, DeckLayerType } from './types';

export type LegendShape = 'circle' | 'line' | 'fill';

export interface DeckLegendEntry {
  /** null: no text (a single symbol stands for every feature). */
  label: string | null;
  /** CSS colour (layer opacity folded in), or null when it varies per feature. */
  color: string | null;
  /** CSS outline colour, if the layer draws one. */
  stroke?: string | null;
  /** The "all other values" entry. */
  other?: boolean;
}

export type DeckLegendView =
  | {
      kind: 'entries';
      shape: LegendShape;
      entries: DeckLegendEntry[];
      /** Categorized: the column the categories read. */
      field?: string;
    }
  /** Aggregation layers: low → high. */
  | { kind: 'ramp'; colors: string[] }
  /** Icon layers: the image URL, or null when it varies per feature. */
  | { kind: 'icon'; url: string | null };

/** Texts the legend needs (translated by the caller). */
export interface LegendTexts {
  other: string;
  empty: string;
  from: string;
  to: string;
}

const SHAPES: Partial<Record<DeckLayerType, LegendShape>> = {
  ScatterplotLayer: 'circle',
  PathLayer: 'line',
  ArcLayer: 'line',
  GeoJsonLayer: 'fill',
};

/** deck.gl's default `colorRange` of its aggregation layers (low → high). */
const DECK_COLOR_RANGE = [
  [255, 255, 178],
  [254, 217, 118],
  [254, 178, 76],
  [253, 141, 60],
  [240, 59, 32],
  [189, 0, 38],
] as const;

/** A stored colour as CSS with the layer opacity folded in; null for an expression. */
export function cssColor(value: unknown, opacity = 1): string | null {
  if (isExpression(value)) return null;
  const c = toRGBA(value);
  if (!c) return null;
  const a = Math.round((c[3] / 255) * Math.min(1, Math.max(0, opacity)) * 100) / 100;
  return `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a})`;
}

/** The legend of `spec`, or null when it has none (text layers, an icon with no image). */
export function deckLegend(spec: DeckLayerSpec, texts: LegendTexts): DeckLegendView | null {
  const def = LAYER_TYPES[spec.type];
  if (!def || spec.type === 'TextLayer') return null;
  const values: Record<string, unknown> = { ...def.defaults, ...spec.props };
  const opacity = spec.opacity ?? 1;

  if (spec.type === 'HeatmapLayer' || spec.type === 'HexagonLayer' || spec.type === 'GridLayer') {
    return {
      kind: 'ramp',
      colors: DECK_COLOR_RANGE.map(([r, g, b]) => cssColor([r, g, b, 255], opacity) as string),
    };
  }
  if (spec.type === 'IconLayer') {
    const url = values.iconUrl;
    if (isExpression(url)) return { kind: 'icon', url: null };
    return typeof url === 'string' && url.trim() ? { kind: 'icon', url } : null;
  }

  const shape = SHAPES[spec.type] ?? 'fill';
  // Points and polygons draw an outline when stroked (GeoJSON lines use it as their colour).
  const stroke =
    (spec.type === 'ScatterplotLayer' || spec.type === 'GeoJsonLayer') && values.stroked !== false
      ? cssColor(values.getLineColor, opacity)
      : undefined;

  const style = spec.style;
  if (style?.type === 'categorized' && canCategorize(spec.type)) {
    const entries: DeckLegendEntry[] = style.categories
      .filter((c) => c.visible !== false)
      .map((c) => ({
        label: c.label || (categoryKey(c.value) === '' ? texts.empty : String(c.value)),
        color: cssColor(c.color, opacity),
        ...(stroke !== undefined ? { stroke } : {}),
      }));
    if (style.other.visible) {
      entries.push({
        label: texts.other,
        color: cssColor(style.other.color, opacity),
        ...(stroke !== undefined ? { stroke } : {}),
        other: true,
      });
    }
    return { kind: 'entries', shape, entries, field: style.field };
  }

  if (spec.type === 'ArcLayer') {
    const from = cssColor(values.getSourceColor, opacity);
    const to = cssColor(values.getTargetColor, opacity);
    return {
      kind: 'entries',
      shape,
      entries:
        from !== null && from === to
          ? [{ label: null, color: from }]
          : [
              { label: texts.from, color: from },
              { label: texts.to, color: to },
            ],
    };
  }
  const main = spec.type === 'PathLayer' ? values.getColor : values.getFillColor;
  const filled = spec.type !== 'GeoJsonLayer' || values.filled !== false;
  return {
    kind: 'entries',
    shape,
    entries: [
      {
        label: null,
        color: filled ? cssColor(main, opacity) : 'transparent',
        ...(stroke !== undefined ? { stroke } : {}),
      },
    ],
  };
}
