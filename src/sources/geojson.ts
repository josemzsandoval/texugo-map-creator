/** GeoJSON helpers: geometry kinds, extents, and the style layers a collection needs. */
import type { Geometry, Position } from 'geojson';

import type { GeoCollection } from '@/map/types';
import type { NewLayer } from '@/features/composer/styleModel';

export type GeometryKind = 'point' | 'line' | 'polygon';

const KIND: Record<string, GeometryKind> = {
  Point: 'point',
  MultiPoint: 'point',
  LineString: 'line',
  MultiLineString: 'line',
  Polygon: 'polygon',
  MultiPolygon: 'polygon',
};

export const LAYER_TYPE: Record<GeometryKind, 'circle' | 'line' | 'fill'> = {
  point: 'circle',
  line: 'line',
  polygon: 'fill',
};

function kindsOf(g: Geometry | null | undefined, out: Set<GeometryKind>): void {
  if (!g) return;
  if (g.type === 'GeometryCollection') {
    for (const c of g.geometries) kindsOf(c, out);
    return;
  }
  const k = KIND[g.type];
  if (k) out.add(k);
}

/** The geometry kinds in a collection, in drawing order (polygons, lines, points). */
export function geometryKinds(fc: GeoCollection): GeometryKind[] {
  const out = new Set<GeometryKind>();
  for (const f of fc.features) kindsOf(f.geometry, out);
  return (['polygon', 'line', 'point'] as const).filter((k) => out.has(k));
}

/**
 * The style layers for a collection: one per geometry kind (bottom → top). With
 * several kinds, each layer keeps only its own geometries (`metadata.geometry`).
 */
export function layersFor(fc: GeoCollection): NewLayer[] {
  const kinds = geometryKinds(fc);
  if (!kinds.length) return [{ type: 'circle' }];
  if (kinds.length === 1) return [{ type: LAYER_TYPE[kinds[0] as GeometryKind] }];
  return kinds.map((k) => ({ type: LAYER_TYPE[k], geometry: k }));
}

function walk(coords: unknown, box: number[]): void {
  if (!Array.isArray(coords)) return;
  if (typeof coords[0] === 'number') {
    const [x, y] = coords as Position;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    box[0] = Math.min(box[0] as number, x as number);
    box[1] = Math.min(box[1] as number, y as number);
    box[2] = Math.max(box[2] as number, x as number);
    box[3] = Math.max(box[3] as number, y as number);
    return;
  }
  for (const c of coords) walk(c, box);
}

function geometryCoords(g: Geometry | null | undefined): unknown {
  if (!g) return null;
  if (g.type === 'GeometryCollection') return g.geometries.map(geometryCoords);
  return g.coordinates;
}

/** Lon/lat bounding box of a collection, or undefined when it has no coordinates. */
export function extentOf(fc: GeoCollection): [number, number, number, number] | undefined {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const f of fc.features) walk(geometryCoords(f.geometry), box);
  return box.every(Number.isFinite) ? (box as [number, number, number, number]) : undefined;
}

/** A filter that keeps one geometry kind. */
export function geometryFilter(kind: GeometryKind): unknown[] {
  const types = {
    point: ['Point', 'MultiPoint'],
    line: ['LineString', 'MultiLineString'],
    polygon: ['Polygon', 'MultiPolygon'],
  }[kind];
  return ['match', ['geometry-type'], types, true, false];
}
