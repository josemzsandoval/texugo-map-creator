import type { FilterSpecification } from 'maplibre-gl';

import type { VectorStyleLayer as DataStyleLayer } from '@/map/types';
import { geometryFilter } from '@/sources/geojson';

import { astToMapLibre, type FieldInfo, type TexugoMapCreatorFilter } from './ast';

/** The saved filter of a style layer, if any. */
export function filterOf(sl: DataStyleLayer): TexugoMapCreatorFilter | null {
  const f = sl.metadata.texugo_map_creator.filter as
    Partial<TexugoMapCreatorFilter> | null | undefined;
  if (!f || typeof f.cql2_text !== 'string' || !f.cql2_text.trim()) return null;
  return {
    mode: f.mode === 'text' ? 'text' : 'builder',
    ast: (f.ast as TexugoMapCreatorFilter['ast']) ?? null,
    cql2_text: f.cql2_text,
  };
}

/**
 * Set (or clear) a style layer's filter: `metadata.texugo_map_creator.filter` keeps the rules
 * (for the builder); the layer's MapLibre `filter` is derived from the AST, together
 * with the layer's geometry kind (mixed GeoJSON sources).
 */
export function applyFilter(
  sl: DataStyleLayer,
  filter: TexugoMapCreatorFilter | null,
  fields: FieldInfo[],
): DataStyleLayer {
  const next = {
    ...sl,
    metadata: { ...sl.metadata, texugo_map_creator: { ...sl.metadata.texugo_map_creator, filter } },
  };
  const user: FilterSpecification | null = filter ? astToMapLibre(filter.ast, fields) : null;
  const kind = sl.metadata.texugo_map_creator.geometry;
  const geom = kind ? (geometryFilter(kind) as FilterSpecification) : null;
  const expr = geom && user ? (['all', geom, user] as FilterSpecification) : (geom ?? user);
  if (expr) next.filter = expr;
  else delete (next as { filter?: unknown }).filter;
  return next as DataStyleLayer;
}
