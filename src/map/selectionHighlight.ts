/**
 * The attribute table's selected records, drawn on top of the map. These layers
 * live only on the live map: they are never part of the document or its export.
 */
import type { GeoJSONSource, LayerSpecification, Map as MlMap } from 'maplibre-gl';

import type { GeoCollection, GeoFeature } from '@/map/types';
import { geometryFilter } from '@/sources/geojson';

export const SELECTION_SOURCE = '__texugo_selection';

const HALO = '#0f172a';
const COLOR = '#facc15';

const LAYERS: LayerSpecification[] = [
  {
    id: `${SELECTION_SOURCE}_fill`,
    type: 'fill',
    source: SELECTION_SOURCE,
    filter: geometryFilter('polygon') as never,
    paint: { 'fill-color': COLOR, 'fill-opacity': 0.35 },
  },
  {
    id: `${SELECTION_SOURCE}_casing`,
    type: 'line',
    source: SELECTION_SOURCE,
    filter: ['!', geometryFilter('point')] as never,
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': HALO, 'line-width': 6, 'line-opacity': 0.55 },
  },
  {
    id: `${SELECTION_SOURCE}_line`,
    type: 'line',
    source: SELECTION_SOURCE,
    filter: ['!', geometryFilter('point')] as never,
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': COLOR, 'line-width': 3 },
  },
  {
    id: `${SELECTION_SOURCE}_circle`,
    type: 'circle',
    source: SELECTION_SOURCE,
    filter: geometryFilter('point') as never,
    paint: {
      'circle-radius': 7,
      'circle-color': COLOR,
      'circle-opacity': 0.85,
      'circle-stroke-color': HALO,
      'circle-stroke-width': 2,
    },
  },
];

let current: GeoCollection = { type: 'FeatureCollection', features: [] };

/**
 * Add the highlight source and layers if missing (a new map, or a style reloaded
 * from scratch), and keep them above every other layer.
 */
export function ensureSelectionLayers(map: MlMap): void {
  try {
    if (!map.getSource(SELECTION_SOURCE)) {
      map.addSource(SELECTION_SOURCE, { type: 'geojson', data: current });
    }
    for (const l of LAYERS) {
      if (map.getLayer(l.id)) map.moveLayer(l.id);
      else map.addLayer(l);
    }
  } catch {
    // The style is being replaced: try again once it is in place.
    map.once('styledata', () => ensureSelectionLayers(map));
  }
}

/** Draw these features as the selection. */
export function setSelectionFeatures(map: MlMap, features: GeoFeature[]): void {
  current = { type: 'FeatureCollection', features };
  (map.getSource(SELECTION_SOURCE) as GeoJSONSource | undefined)?.setData(current);
}
