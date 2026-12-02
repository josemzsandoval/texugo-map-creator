/**
 * Document deck.gl specs → deck.gl layer instances for the MapboxOverlay
 * (interleaved with the MapLibre layers through `beforeId`).
 */
import { HeatmapLayer, HexagonLayer, GridLayer } from '@deck.gl/aggregation-layers';
import type { Layer } from '@deck.gl/core';
import {
  ArcLayer,
  GeoJsonLayer,
  IconLayer,
  PathLayer,
  ScatterplotLayer,
  TextLayer,
} from '@deck.gl/layers';
import { featureFilter } from '@maplibre/maplibre-gl-style-spec';
import type { FilterSpecification, StyleSpecification } from 'maplibre-gl';

import { fetchGeoJson, geoJsonOf } from '@/data/features';
import type { GeoCollection, GeoFeature } from '@/map/types';

import { AccessorError, compileAccessor, isExpression } from './accessors';
import { withCategories } from './categories';
import { labelFits, labelPoint, POLYGON_PLACEMENTS, type PolygonPlacement } from './labelPoint';
import { textWidth } from './textMeasure';
import { LAYER_TYPES, propKind } from './layerTypes';
import type { DeckLayerSpec, DeckLayerType } from './types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyLayerClass = new (props: any) => Layer;

const CLASSES: Record<DeckLayerType, AnyLayerClass> = {
  GeoJsonLayer: GeoJsonLayer as AnyLayerClass,
  ScatterplotLayer: ScatterplotLayer as AnyLayerClass,
  TextLayer: TextLayer as AnyLayerClass,
  IconLayer: IconLayer as AnyLayerClass,
  PathLayer: PathLayer as AnyLayerClass,
  ArcLayer: ArcLayer as AnyLayerClass,
  HeatmapLayer: HeatmapLayer as AnyLayerClass,
  HexagonLayer: HexagonLayer as AnyLayerClass,
  GridLayer: GridLayer as AnyLayerClass,
};

/** Positions the aggregation layers read (they take getPosition, not geometry). */
const NEEDS_FEATURE_ARRAY = new Set<DeckLayerType>([
  'ScatterplotLayer',
  'TextLayer',
  'IconLayer',
  'PathLayer',
  'ArcLayer',
  'HeatmapLayer',
  'HexagonLayer',
  'GridLayer',
]);

export interface BuildResult {
  layers: Layer[];
  /** Spec id → error message (bad expression, missing source…). */
  errors: Record<string, string>;
  /** Some value reads ["zoom"] or a spec has a zoom range: rebuild on zoom changes. */
  zoomDependent: boolean;
}

/** The input data of a spec: a FeatureCollection or a promise of one. */
function rawData(
  spec: DeckLayerSpec,
  style: StyleSpecification,
): GeoCollection | Promise<GeoCollection> | null {
  if (spec.data) return fetchGeoJson(new URL(spec.data, location.href).href);
  if (spec.source) return geoJsonOf(style, spec.source);
  return null;
}

/** Derived data is cached per input + filter, so unchanged layers keep their data identity. */
const derived = new WeakMap<object, Map<string, unknown>>();

function featuresFor(
  data: GeoCollection | Promise<GeoCollection>,
  filter: unknown,
  asArray: boolean,
): unknown {
  const key = JSON.stringify([filter ?? null, asArray]);
  let byKey = derived.get(data);
  if (!byKey) {
    byKey = new Map();
    derived.set(data, byKey);
  }
  if (byKey.has(key)) return byKey.get(key);
  const test = filter ? featureFilter(filter as FilterSpecification) : null;
  const apply = (fc: GeoCollection) => {
    const features = test
      ? fc.features.filter((f) =>
          test.filter({ zoom: 14 }, {
            type: f.geometry?.type ?? 'Unknown',
            properties: f.properties ?? {},
          } as never),
        )
      : fc.features;
    return asArray ? features : { ...fc, features };
  };
  const out = !test && !asArray ? data : data instanceof Promise ? data.then(apply) : apply(data);
  byKey.set(key, out);
  return out;
}

function inZoom(spec: DeckLayerSpec, zoom: number): boolean {
  return (
    (spec.minzoom === undefined || zoom >= spec.minzoom) &&
    (spec.maxzoom === undefined || zoom < spec.maxzoom)
  );
}

/** The deck.gl props of one spec (throws AccessorError on a bad value). */
export function deckProps(
  spec: DeckLayerSpec,
  zoom: number,
): { props: Record<string, unknown>; zoomDependent: boolean } {
  const def = LAYER_TYPES[spec.type];
  const values: Record<string, unknown> = { ...def.defaults, ...spec.props };
  // Positions and paths not given come from the feature geometry.
  for (const p of def.props) {
    if ((p.kind === 'position' || p.kind === 'path') && values[p.key] === undefined) {
      values[p.key] = 'geometry';
    }
  }
  const props: Record<string, unknown> = { ...(def.fixed ?? {}) };
  const updateTriggers: Record<string, string> = {};
  let zoomDependent = false;
  for (const [key, value] of Object.entries(values)) {
    if (key === 'iconUrl' || key === 'polygonPlacement' || key === 'fitInside') continue;
    const kind = propKind(spec.type, key) ?? (isExpression(value) ? 'any' : null);
    if (!kind) {
      props[key] = value;
      continue;
    }
    let compiled;
    try {
      compiled = compileAccessor(value, kind, zoom);
    } catch (e) {
      throw new AccessorError(`${key}: ${e instanceof Error ? e.message : String(e)}`);
    }
    props[key] = compiled.value;
    if (compiled.zoomDependent) zoomDependent = true;
    // Every accessor gets a trigger, constants too: deck.gl treats a function → constant
    // change as "equal" (it skips comparing when the old value is a function) and only
    // checks triggers that are present, so without one a layer going back from
    // per-feature values (ƒ, categories) to one colour keeps drawing the old values.
    updateTriggers[key] = JSON.stringify(value) + (compiled.zoomDependent ? `@${zoom}` : '');
  }
  if (spec.type === 'IconLayer') {
    const url = compileAccessor(values.iconUrl ?? '', 'string', zoom);
    const urlOf = url.value as string | ((f: GeoFeature) => string);
    props.getIcon = (f: GeoFeature) => ({
      url: typeof urlOf === 'function' ? urlOf(f) : urlOf,
      width: 128,
      height: 128,
      mask: false,
    });
    updateTriggers.getIcon = JSON.stringify(values.iconUrl ?? '');
  }
  if (spec.type === 'TextLayer' && values.getPosition === 'geometry') {
    // Polygon labels go where `polygonPlacement` says (inside by default).
    const placement = POLYGON_PLACEMENTS.includes(values.polygonPlacement as PolygonPlacement)
      ? (values.polygonPlacement as PolygonPlacement)
      : 'inside';
    props.getPosition = (f: GeoFeature) => labelPoint(f.geometry, placement) ?? [0, 0];
    updateTriggers.getPosition = `geometry@${placement}`;
    if (values.fitInside === true) {
      // Only labels that fit inside their polygon at this zoom: the others get no text.
      const text = props.getText as string | ((f: GeoFeature) => string);
      const size = props.getSize as number | ((f: GeoFeature) => number);
      const anchor = props.getTextAnchor;
      const baseline = props.getAlignmentBaseline;
      const at = <T>(v: unknown, f: GeoFeature, d: T): T =>
        (typeof v === 'function' ? v(f) : (v ?? d)) as T;
      const family = String(values.fontFamily ?? '');
      const weight = String(values.fontWeight ?? 'normal');
      // Outline and a little air around the glyphs.
      const pad = 2 * Math.max(0, Number(values.outlineWidth) || 0) + 2;
      props.getText = (f: GeoFeature) => {
        const t = at(text, f, '');
        if (!t) return t;
        const px = Number(at(size, f, 14)) || 14;
        const fits = labelFits(
          f.geometry,
          placement,
          {
            width: textWidth(t, px, family || undefined, weight) + pad,
            height: px * 1.2 + pad,
            anchor: at(anchor, f, 'middle'),
            baseline: at(baseline, f, 'center'),
          },
          zoom,
        );
        return fits ? t : '';
      };
      // Whether a label fits changes with the zoom.
      updateTriggers.getText = `${updateTriggers.getText ?? ''}@fit${zoom}`;
      zoomDependent = true;
    }
  }
  if (spec.type === 'TextLayer' && Number(values.outlineWidth) > 0) {
    // Outlines need signed-distance-field glyphs.
    props.fontSettings = { sdf: true, fontSize: 64, buffer: 6 };
  }
  props.updateTriggers = updateTriggers;
  return { props, zoomDependent };
}

/** Build the overlay's layers. Specs that fail are skipped and reported in `errors`. */
export function buildDeckLayers(
  specs: DeckLayerSpec[],
  style: StyleSpecification,
  zoom: number,
): BuildResult {
  const layers: Layer[] = [];
  const errors: Record<string, string> = {};
  let zoomDependent = false;
  const layerIds = new Set(style.layers.map((l) => l.id));
  for (const stored of specs) {
    // Categorized symbology: drawn through the colour props and the filter.
    const spec = withCategories(stored);
    if (spec.minzoom !== undefined || spec.maxzoom !== undefined) zoomDependent = true;
    const Cls = CLASSES[spec.type];
    if (!Cls) {
      errors[spec.id] = `Unknown deck.gl layer type: ${String(spec.type)}`;
      continue;
    }
    const raw = rawData(spec, style);
    if (!raw) {
      errors[spec.id] = spec.source
        ? `Source "${spec.source}" is not a GeoJSON source of this map.`
        : 'No data: pick a source or give a GeoJSON URL.';
      continue;
    }
    try {
      const built = deckProps(spec, zoom);
      if (built.zoomDependent) zoomDependent = true;
      layers.push(
        new Cls({
          ...built.props,
          id: spec.id,
          data: featuresFor(raw, spec.filter, NEEDS_FEATURE_ARRAY.has(spec.type)),
          visible: spec.visible !== false && inZoom(spec, zoom),
          opacity: spec.opacity ?? 1,
          pickable: true,
          ...(spec.beforeId && layerIds.has(spec.beforeId) ? { beforeId: spec.beforeId } : {}),
        }),
      );
    } catch (e) {
      errors[spec.id] = e instanceof Error ? e.message : String(e);
    }
  }
  return { layers, errors, zoomDependent };
}
