/**
 * Declarative deck.gl accessors: a prop value in the document is either a constant
 * or a MapLibre expression (["get", "pop"], ["match", …], ["interpolate", …]),
 * evaluated per feature with MapLibre's own expression engine.
 *
 * Positions and paths default to the feature geometry ("geometry").
 */
import {
  Color,
  createExpression,
  type StylePropertySpecification,
} from '@maplibre/maplibre-gl-style-spec';
import type { Geometry, Position } from 'geojson';

import type { GeoFeature } from '@/map/types';

export type RGBA = [number, number, number, number];
export type AccessorKind = 'color' | 'number' | 'string' | 'boolean' | 'position' | 'path' | 'any';
export type Accessor<T> = T | ((f: GeoFeature) => T);

export class AccessorError extends Error {}

/** An expression: a non-empty array whose first item is an operator name. */
export function isExpression(v: unknown): v is unknown[] {
  return Array.isArray(v) && v.length > 0 && typeof v[0] === 'string';
}

const SPECS: Partial<Record<AccessorKind, StylePropertySpecification>> = {
  color: {
    type: 'color',
    'property-type': 'data-driven',
    expression: { interpolated: true, parameters: ['zoom', 'feature'] },
  } as StylePropertySpecification,
  number: {
    type: 'number',
    'property-type': 'data-driven',
    expression: { interpolated: true, parameters: ['zoom', 'feature'] },
  } as StylePropertySpecification,
  string: {
    type: 'string',
    'property-type': 'data-driven',
    expression: { interpolated: false, parameters: ['zoom', 'feature'] },
  } as StylePropertySpecification,
  boolean: {
    type: 'boolean',
    'property-type': 'data-driven',
    expression: { interpolated: false, parameters: ['zoom', 'feature'] },
  } as StylePropertySpecification,
};

/** A colour as deck.gl wants it: [r, g, b, a] 0–255. */
export function toRGBA(v: unknown): RGBA | null {
  if (v instanceof Color) {
    // `rgb`: non-premultiplied components, each 0–1.
    const [r, g, b, a] = v.rgb;
    return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255), Math.round(a * 255)];
  }
  if (typeof v === 'string') {
    const c = Color.parse(v);
    return c ? toRGBA(c) : null;
  }
  if (
    Array.isArray(v) &&
    (v.length === 3 || v.length === 4) &&
    v.every((n) => typeof n === 'number')
  ) {
    return [v[0], v[1], v[2], v[3] ?? 255] as RGBA;
  }
  return null;
}

/** A representative point of a geometry: the point, a line's middle vertex, a polygon's box centre. */
export function anchorOf(g: Geometry | null | undefined): Position | null {
  if (!g) return null;
  switch (g.type) {
    case 'Point':
      return g.coordinates;
    case 'MultiPoint':
      return g.coordinates[0] ?? null;
    case 'LineString':
      return g.coordinates[Math.floor(g.coordinates.length / 2)] ?? null;
    case 'MultiLineString': {
      const line = g.coordinates[0] ?? [];
      return line[Math.floor(line.length / 2)] ?? null;
    }
    case 'Polygon':
    case 'MultiPolygon': {
      const ring = g.type === 'Polygon' ? g.coordinates[0] : g.coordinates[0]?.[0];
      if (!ring?.length) return null;
      let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [x, y] of ring as [number, number][]) {
        w = Math.min(w, x);
        e = Math.max(e, x);
        s = Math.min(s, y);
        n = Math.max(n, y);
      }
      return [(w + e) / 2, (s + n) / 2];
    }
    case 'GeometryCollection':
      return anchorOf(g.geometries[0]);
  }
}

/** The line of a feature (the first one of multi-lines; a polygon's outer ring). */
export function pathOf(g: Geometry | null | undefined): Position[] | null {
  if (!g) return null;
  if (g.type === 'LineString') return g.coordinates;
  if (g.type === 'MultiLineString') return g.coordinates[0] ?? null;
  if (g.type === 'Polygon') return g.coordinates[0] ?? null;
  if (g.type === 'MultiPolygon') return g.coordinates[0]?.[0] ?? null;
  return null;
}

function evalFeature(f: GeoFeature) {
  return {
    type: (f.geometry?.type ?? 'Unknown') as 'Unknown',
    properties: f.properties ?? {},
    ...(f.id !== undefined ? { id: f.id } : {}),
  };
}

function convert(kind: AccessorKind, v: unknown): unknown {
  if (kind === 'color') return toRGBA(v) ?? [0, 0, 0, 0];
  if (kind === 'string') return v === null || v === undefined ? '' : String(v);
  if (kind === 'position' && Array.isArray(v)) return v.map(Number);
  return v;
}

export interface CompiledAccessor {
  value: Accessor<unknown>;
  /** The value reads feature properties (or geometry). */
  dataDriven: boolean;
  /** The value reads ["zoom"]: rebuild on zoom changes. */
  zoomDependent: boolean;
}

function usesZoom(v: unknown): boolean {
  if (!Array.isArray(v)) return false;
  if (v[0] === 'zoom' && v.length === 1) return true;
  return v.some(usesZoom);
}

/** Compile one document prop into a deck.gl value or accessor. Throws AccessorError. */
export function compileAccessor(value: unknown, kind: AccessorKind, zoom = 0): CompiledAccessor {
  if ((kind === 'position' || kind === 'path') && (value === undefined || value === 'geometry')) {
    const fn =
      kind === 'position'
        ? (f: GeoFeature) => anchorOf(f.geometry) ?? [0, 0]
        : (f: GeoFeature) => pathOf(f.geometry) ?? [];
    return { value: fn, dataDriven: true, zoomDependent: false };
  }
  if (!isExpression(value)) {
    return { value: convert(kind, value), dataDriven: false, zoomDependent: false };
  }
  const parsed = createExpression(value, SPECS[kind] ?? null);
  if (parsed.result === 'error') {
    throw new AccessorError(parsed.value.map((e) => e.message).join('; '));
  }
  const expr = parsed.value;
  const zoomDependent = usesZoom(value);
  const globals = { zoom };
  const fn = (f: GeoFeature) => {
    try {
      return convert(kind, expr.evaluate(globals, evalFeature(f) as never));
    } catch {
      return convert(kind, null);
    }
  };
  return { value: fn, dataDriven: true, zoomDependent };
}

/** Check a prop value without throwing: null when fine, else the error message. */
export function accessorError(value: unknown, kind: AccessorKind): string | null {
  try {
    compileAccessor(value, kind);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
