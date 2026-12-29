import type { Geometry, Position } from 'geojson';

function mapCoordinates(c: unknown, fn: (p: Position) => Position): unknown {
  const list = c as unknown[];
  return typeof list[0] === 'number'
    ? fn(list as Position)
    : list.map((inner) => mapCoordinates(inner, fn));
}

/** A copy of a geometry (its type and coordinates only) with every position changed. */
export function mapPositions(g: Geometry, fn: (p: Position) => Position): Geometry {
  if (g.type === 'GeometryCollection') {
    return { type: g.type, geometries: g.geometries.map((x) => mapPositions(x, fn)) };
  }
  // An empty geometry has no positions.
  return { type: g.type, coordinates: mapCoordinates(g.coordinates, fn) } as Geometry;
}

/** A collection of points, of lines or of polygons as one MultiPoint, MultiLineString… */
export function joined(g: Geometry): Geometry {
  if (g.type !== 'GeometryCollection') return g;
  const parts = g.geometries.map(joined);
  const base = parts[0]?.type.replace('Multi', '');
  if (
    !base ||
    base === 'GeometryCollection' ||
    parts.some((p) => p.type.replace('Multi', '') !== base)
  ) {
    return { type: 'GeometryCollection', geometries: parts };
  }
  if (parts.length === 1) return parts[0] as Geometry;
  const coordinates = parts.flatMap((p) => {
    const c = (p as { coordinates: unknown[] }).coordinates;
    return p.type.startsWith('Multi') ? c : [c];
  });
  return { type: `Multi${base}`, coordinates } as Geometry;
}
