/**
 * Categorized symbology for deck.gl layers, like QGIS's "Categorized" renderer:
 * pick a column, classify its unique values, give each one a colour (from a ramp),
 * a legend label and a visibility tick; "all other values" gets its own colour.
 *
 * The categories live in `spec.style`. When the layer is drawn they become a
 * MapLibre `match` expression on the layer's main colour props and a filter
 * dropping the unticked values; the props stored in the document stay untouched.
 */
import { DEFAULT_CATEGORIZED_RAMP, rampColors } from '@/symbology/ramps';
import type { GeoFeature } from '@/map/types';

import { isExpression, toRGBA } from './accessors';
import { LAYER_TYPES } from './layerTypes';
import type {
  DeckCategorized,
  DeckCategory,
  DeckCategoryValue,
  DeckLayerSpec,
  DeckLayerType,
} from './types';

/** The colour props the categories drive, per layer type (none: not categorizable). */
export const CATEGORY_TARGETS: Partial<Record<DeckLayerType, readonly string[]>> = {
  GeoJsonLayer: ['getFillColor', 'getLineColor'],
  ScatterplotLayer: ['getFillColor'],
  PathLayer: ['getColor'],
  ArcLayer: ['getSourceColor', 'getTargetColor'],
};

/**
 * Aggregation and icon layers have no per-feature colour to categorize; text layers
 * label features rather than symbolize them.
 */
export function canCategorize(type: DeckLayerType): boolean {
  return !!CATEGORY_TARGETS[type];
}

/** At most this many categories from Classify (QGIS has no limit; the panel needs one). */
export const MAX_CATEGORIES = 100;
export const OTHER_COLOR = '#cccccc';

/** The value as matched: missing / null values count as the empty value. */
export function categoryKey(v: unknown): string {
  return v === null || v === undefined ? '' : String(v);
}

/** The expression giving a feature's category key. */
const keyExpr = (field: string) => ['to-string', ['coalesce', ['get', field], '']];

/** The column's distinct values in the features, sorted (numbers numerically, empty last). */
export function uniqueValues(
  features: readonly GeoFeature[],
  field: string,
  limit = MAX_CATEGORIES,
): { values: DeckCategoryValue[]; more: boolean } {
  const seen = new Map<string, DeckCategoryValue>();
  for (const f of features) {
    const v = f.properties?.[field];
    const value: DeckCategoryValue =
      typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string'
        ? v
        : v === null || v === undefined
          ? ''
          : JSON.stringify(v);
    const key = categoryKey(value);
    if (!seen.has(key)) seen.set(key, value);
  }
  const values = [...seen.values()].sort((a, b) => {
    if (a === '' || b === '') return a === '' ? (b === '' ? 0 : 1) : -1;
    if (typeof a === 'number' && typeof b === 'number') return a - b;
    return String(a).localeCompare(String(b), undefined, { numeric: true });
  });
  return { values: values.slice(0, limit), more: values.length > limit };
}

/**
 * Classify `field` (QGIS "Classify"): one category per distinct value, coloured from
 * `ramp`. Categories `keep` already has for this field keep their colour, label and
 * tick; new values are added after them.
 */
export function classify(
  features: readonly GeoFeature[],
  field: string,
  ramp = DEFAULT_CATEGORIZED_RAMP,
  keep?: DeckCategorized,
): { style: DeckCategorized; more: boolean } {
  const { values, more } = uniqueValues(features, field);
  const kept = keep?.field === field ? keep.categories : [];
  const known = new Set(kept.map((c) => categoryKey(c.value)));
  const added = values.filter((v) => !known.has(categoryKey(v)));
  const colors = rampColors(ramp, kept.length + added.length);
  const categories: DeckCategory[] = [
    ...kept,
    ...added.map((value, i) => ({ value, color: colors[kept.length + i] as string })),
  ];
  return {
    style: {
      type: 'categorized',
      field,
      ramp,
      categories,
      other: keep?.other ?? { color: OTHER_COLOR, visible: true },
    },
    more,
  };
}

/** Recolour every category from `ramp` (QGIS: changing the colour ramp). */
export function recolor(style: DeckCategorized, ramp: string): DeckCategorized {
  const colors = rampColors(ramp, style.categories.length);
  return {
    ...style,
    ramp,
    categories: style.categories.map((c, i) => ({ ...c, color: colors[i] as string })),
  };
}

/** Add a category by hand (QGIS "+"): ignored if the value already has one. */
export function addCategory(style: DeckCategorized, value: DeckCategoryValue): DeckCategorized {
  if (style.categories.some((c) => categoryKey(c.value) === categoryKey(value))) return style;
  const color = rampColors(style.ramp, style.categories.length + 1).at(-1) as string;
  return { ...style, categories: [...style.categories, { value, color }] };
}

/** The colour expression: each category's colour, else the "all other values" colour. */
export function categoryColor(style: DeckCategorized): unknown {
  const pairs: unknown[] = [];
  const seen = new Set<string>();
  for (const c of style.categories) {
    const key = categoryKey(c.value);
    if (seen.has(key)) continue;
    seen.add(key);
    pairs.push(key, c.color);
  }
  if (!pairs.length) return style.other.color;
  return ['match', keyExpr(style.field), ...pairs, style.other.color];
}

/** A filter keeping only ticked categories (and other values if ticked), or null for all. */
export function categoryFilter(style: DeckCategorized): unknown {
  const keys = (shown: boolean) => [
    ...new Set(
      style.categories
        .filter((c) => (c.visible !== false) === shown)
        .map((c) => categoryKey(c.value)),
    ),
  ];
  const hidden = keys(false);
  if (style.other.visible) {
    return hidden.length ? ['!', ['in', keyExpr(style.field), ['literal', hidden]]] : null;
  }
  return ['in', keyExpr(style.field), ['literal', keys(true)]];
}

/** A colour prop value usable inside an expression. */
function asColorExpr(v: unknown): unknown {
  if (isExpression(v)) return v;
  const c = toRGBA(v) ?? [0, 0, 0, 255];
  return ['rgba', c[0], c[1], c[2], c[3] / 255];
}

/**
 * The spec as drawn: the categories applied to its colour props and filter. A
 * GeoJsonLayer's line colour follows the categories for line features only, so
 * polygon outlines and point strokes keep their own colour.
 */
export function withCategories(spec: DeckLayerSpec): DeckLayerSpec {
  const style = spec.style;
  const targets = CATEGORY_TARGETS[spec.type];
  if (!style || style.type !== 'categorized' || !targets) return spec;
  const color = categoryColor(style);
  const props = { ...spec.props };
  for (const key of targets) {
    if (spec.type === 'GeoJsonLayer' && key === 'getLineColor') {
      const own = asColorExpr(spec.props[key] ?? LAYER_TYPES.GeoJsonLayer.defaults[key]);
      props[key] = ['match', ['geometry-type'], ['LineString', 'MultiLineString'], color, own];
    } else props[key] = color;
  }
  const only = categoryFilter(style);
  const filter =
    only === null ? spec.filter : spec.filter === undefined ? only : ['all', spec.filter, only];
  return { ...spec, props, ...(filter !== undefined ? { filter } : {}) };
}
