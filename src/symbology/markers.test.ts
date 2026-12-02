import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import type { LayerSpecification } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';

import { defaultStyleLayer } from '@/test/layers';
import type { VectorStyleLayer as DataStyleLayer, PointMarker } from '@/map/types';

import { legendFor } from './legend';
import {
  iconImageExpression,
  iconLayerFor,
  iconSizeExpression,
  markerImageId,
  markerOf,
  markerSrc,
  markerUrlFor,
  markerUrls,
  withMarker,
} from './markers';
import { applyRenderer, type CategorizedRenderer, type GraduatedRenderer } from './renderers';

const PIN = 'https://img.example.org/pin.svg';
const OAK = 'https://img.example.org/oak.png';
const MARKER: PointMarker = { url: PIN, size: 32, rotate: 45, opacity: 0.5 };

const CAT: CategorizedRenderer = {
  type: 'categorized',
  field: 'species',
  ramp: 'Set1',
  categories: [
    { value: 'oak', color: '#ff0000', image: OAK },
    { value: 'elm', color: '#00ff00' },
  ],
  other_color: '#cccccc',
};

const GRAD: GraduatedRenderer = {
  type: 'graduated',
  field: 'dbh',
  method: 'quantile',
  classes: 3,
  breaks: [10, 20],
  min: 0,
  max: 80,
  ramp: 'YlGnBu',
  colors: ['#ffffd9', '#41b6c4', '#081d58'],
  mode: 'classed',
  size: { from: 4, to: 12 },
};

function points(): DataStyleLayer {
  return withMarker(defaultStyleLayer({ id: 'a', title: 'A', geom_type: 'Point' }), MARKER);
}

/** The style-spec validator's errors for a style holding `layer`. */
function specErrors(layer: LayerSpecification): string[] {
  return validateStyleMin({
    version: 8,
    sources: { lyr_a: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } } },
    layers: [layer],
  }).map((e) => e.message);
}

describe('image point symbols', () => {
  it('only belong to point layers', () => {
    expect(markerOf(points())).toEqual(MARKER);
    const line = withMarker(
      defaultStyleLayer({ id: 'b', title: 'B', geom_type: 'LineString' }),
      MARKER,
    );
    expect(markerOf(line)).toBeNull();
    expect(markerOf(withMarker(points(), null))).toBeNull();
    expect(withMarker(points(), null).metadata.texugo_map_creator).not.toHaveProperty('marker');
  });

  it('draws one image at the marker size', () => {
    const sl = points();
    expect(iconImageExpression(sl)).toBe(markerImageId(PIN));
    expect(iconSizeExpression(sl)).toBe(0.5); // 32 px of the 64 px square
    expect(markerUrls(sl)).toEqual([PIN]);
    const layer = iconLayerFor(sl, null, 0.8) as LayerSpecification & {
      layout: Record<string, unknown>;
      paint: Record<string, unknown>;
    };
    expect(layer.id).toBe('lyr_a__icon');
    expect(layer.layout).toMatchObject({ 'icon-rotate': 45, 'icon-allow-overlap': true });
    expect(layer.paint['icon-opacity']).toBeCloseTo(0.4);
    expect(specErrors(layer)).toEqual([]);
  });

  it('gives categories their own image, others the marker image', () => {
    const sl = applyRenderer(points(), CAT);
    expect(markerUrls(sl)).toEqual([PIN, OAK]);
    expect(iconImageExpression(sl)).toEqual([
      'match',
      ['to-string', ['get', 'species']],
      'oak',
      markerImageId(OAK),
      markerImageId(PIN),
    ]);
    const urlFor = markerUrlFor(sl);
    expect([urlFor({ species: 'oak' }), urlFor({ species: 'elm' }), urlFor({})]).toEqual([
      OAK,
      PIN,
      PIN,
    ]);
    expect(specErrors(iconLayerFor(sl) as LayerSpecification)).toEqual([]);

    const legend = legendFor(sl);
    expect(legend.kind === 'classes' && legend.items.map((i) => i.image)).toEqual([
      markerSrc(OAK),
      markerSrc(PIN),
      markerSrc(PIN),
    ]);
  });

  it('sizes images by class with a graduated renderer', () => {
    const sl = applyRenderer(points(), GRAD);
    const size = iconSizeExpression(sl) as unknown[];
    expect(size[0]).toBe('/');
    expect(specErrors(iconLayerFor(sl) as LayerSpecification)).toEqual([]);
    const legend = legendFor(sl);
    expect(legend.kind === 'classes' && legend.items.map((i) => [i.size, i.image])).toEqual([
      [4, markerSrc(PIN)],
      [8, markerSrc(PIN)],
      [12, markerSrc(PIN)],
    ]);
  });

  it('loads images from their own URL', () => {
    expect(markerSrc(PIN)).toBe(PIN);
  });
});
