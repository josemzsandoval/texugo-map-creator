/**
 * Values the deck.gl editor puts in a prop when switching between a constant and an
 * expression (ƒ). They come from the layer's own fields and features, so the layer
 * keeps drawing something sensible: never an empty label or a field it lacks.
 */
import type { LayerField } from '@/data/fields';
import type { GeoFeature } from '@/map/types';

import { compileAccessor, isExpression } from './accessors';
import { labelField } from './defaults';
import type { PropDef } from './layerTypes';

const SAMPLE = 500;

/** The values `value` gives on the first features (expressions evaluated per feature). */
function evaluate(value: unknown, features: readonly GeoFeature[]): unknown[] {
  let fn: (f: GeoFeature) => unknown;
  try {
    const compiled = compileAccessor(value, 'any');
    if (typeof compiled.value !== 'function') return [compiled.value];
    fn = compiled.value as (f: GeoFeature) => unknown;
  } catch {
    return [];
  }
  return features.slice(0, SAMPLE).map((f) => {
    try {
      return fn(f);
    } catch {
      return null;
    }
  });
}

const present = (v: unknown) => v !== null && v !== undefined && v !== '';

/** Numbers of `field` in the first features. */
function numbersOf(field: string, features: readonly GeoFeature[]): number[] {
  return features
    .slice(0, SAMPLE)
    .map((f) => f.properties?.[field])
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
}

/** A first value of `field` in the features, if any. */
function firstValueOf(field: string, features: readonly GeoFeature[]): unknown {
  return features
    .slice(0, SAMPLE)
    .map((f) => f.properties?.[field])
    .find(present);
}

/** An expression for `def` reading a field the layer has (switching to ƒ). */
export function seedExpression(
  def: PropDef,
  fields: readonly LayerField[],
  features: readonly GeoFeature[] = [],
): unknown {
  const num = fields.find((f) => f.type === 'number')?.name;
  const text = labelField(fields);
  switch (def.kind) {
    case 'color': {
      if (num) {
        const values = numbersOf(num, features);
        const lo = values.length ? Math.min(...values) : 0;
        const hi = values.length ? Math.max(...values) : 100;
        return [
          'interpolate',
          ['linear'],
          ['get', num],
          lo,
          '#ffffcc',
          hi > lo ? hi : lo + 1,
          '#253494',
        ];
      }
      const field = text ?? 'name';
      const first = firstValueOf(field, features);
      return [
        'match',
        ['to-string', ['get', field]],
        present(first) ? String(first) : 'a',
        '#2f9e5b',
        '#289edb',
      ];
    }
    case 'number':
      return num ? ['get', num] : (def.min ?? 1);
    case 'position':
      return ['get', 'position'];
    default:
      return columnText(text ?? 'name');
  }
}

/**
 * A constant for `def` (leaving ƒ): the type's constant default, else the first value
 * the current expression gives on the layer's features, else a type default. A text
 * constant is never empty, so labels stay on the map.
 */
export function constantFor(
  def: PropDef,
  value: unknown,
  fallback: unknown,
  features: readonly GeoFeature[] = [],
  title = '',
): unknown {
  if (def.kind === 'position' || def.kind === 'path') return 'geometry';
  if (fallback !== undefined && !isExpression(fallback)) return fallback;
  const sample = evaluate(value, features).find(present);
  switch (def.kind) {
    case 'string':
      return present(sample) ? String(sample) : title.trim() || 'Label';
    case 'number': {
      const n = Number(sample);
      return Number.isFinite(n) && present(sample) ? n : (def.min ?? 1);
    }
    case 'boolean':
      return sample === true;
    case 'color':
      return typeof sample === 'string' ? sample : '#243044';
    default:
      return sample ?? '';
  }
}

/** Property names that hold a geometry, not an attribute (left out of column lists). */
const GEOMETRY_COLUMN = /^(geometry|geom|the_geom|wkb_geometry|wkt|shape)$/i;

/** The attribute columns a text can come from: every field except geometry ones. */
export function textColumns(fields: readonly LayerField[]): LayerField[] {
  return fields.filter((f) => !GEOMETRY_COLUMN.test(f.name));
}

/** The text of column `field` (empty when the feature has no value). */
export function columnText(field: string): unknown[] {
  return ['to-string', ['coalesce', ['get', field], '']];
}

/**
 * The column a text expression simply shows (`columnText`, `["get", f]` or
 * `["to-string", ["get", f]]`), or null for anything else.
 */
export function columnOf(value: unknown): string | null {
  if (!Array.isArray(value)) return null;
  const isGet = (v: unknown): v is ['get', string] =>
    Array.isArray(v) && v.length === 2 && v[0] === 'get' && typeof v[1] === 'string';
  if (isGet(value)) return value[1];
  if (value[0] !== 'to-string' || value.length !== 2) return null;
  const inner = value[1];
  if (isGet(inner)) return inner[1];
  if (
    Array.isArray(inner) &&
    inner.length === 3 &&
    inner[0] === 'coalesce' &&
    isGet(inner[1]) &&
    inner[2] === ''
  ) {
    return inner[1][1];
  }
  return null;
}
