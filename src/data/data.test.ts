import { describe, expect, it } from 'vitest';

import type { GeoCollection, GeoFeature } from '@/map/types';
import { extentOf, geometryKinds, layersFor } from '@/sources/geojson';

import { inferFields } from './fields';
import { categories, classify } from './stats';

const feat = (
  props: Record<string, unknown>,
  geometry: GeoFeature['geometry'] = { type: 'Point', coordinates: [0, 0] },
): GeoFeature => ({
  type: 'Feature',
  geometry,
  properties: props,
});

describe('stats', () => {
  const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  it('classifies with equal intervals, quantiles and natural breaks', () => {
    expect(classify(values, 'equal', 3).breaks).toEqual([1, 4, 7, 10]);
    expect(classify(values, 'quantile', 2).breaks).toEqual([1, 5.5, 10]);
    const jenks = classify([1, 1, 2, 2, 10, 11, 12, 50, 51], 'jenks', 3).breaks;
    expect(jenks[0]).toBe(1);
    expect(jenks[jenks.length - 1]).toBe(51);
    expect(jenks).toHaveLength(4);
  });

  it('ignores non-numbers and handles a single value', () => {
    expect(classify(['x', null, 5, '7'], 'equal', 2)).toEqual({
      min: 5,
      max: 7,
      breaks: [5, 6, 7],
    });
    expect(classify([3, 3], 'equal', 4).breaks).toEqual([3, 3]);
    expect(classify([], 'equal', 4).breaks).toEqual([]);
  });

  it('counts categories, most frequent first', () => {
    expect(categories(['a', 'b', 'a', null, ''], 10)).toEqual([
      { value: 'a', count: 2 },
      { value: null, count: 2 },
      { value: 'b', count: 1 },
    ]);
  });
});

describe('fields', () => {
  it('infers field types from values', () => {
    const fields = inferFields([
      feat({ n: 1, s: 'x', b: true, d: '2024-01-02', mixed: 1 }),
      feat({ n: 2, s: null, mixed: 'two' }),
    ]);
    const byName = Object.fromEntries(fields.map((f) => [f.name, f.type]));
    expect(byName).toEqual({ n: 'number', s: 'string', b: 'boolean', d: 'date', mixed: 'string' });
  });
});

describe('geojson helpers', () => {
  const fc: GeoCollection = {
    type: 'FeatureCollection',
    features: [
      feat({}, { type: 'Point', coordinates: [-1, 5] }),
      feat(
        {},
        {
          type: 'LineString',
          coordinates: [
            [0, 0],
            [3, 2],
          ],
        },
      ),
    ],
  };

  it('finds geometry kinds and makes a layer per kind', () => {
    expect(geometryKinds(fc)).toEqual(['line', 'point']);
    expect(layersFor(fc)).toEqual([
      { type: 'line', geometry: 'line' },
      { type: 'circle', geometry: 'point' },
    ]);
    expect(layersFor({ ...fc, features: [fc.features[0]!] })).toEqual([{ type: 'circle' }]);
  });

  it('computes the extent', () => {
    expect(extentOf(fc)).toEqual([-1, 0, 3, 5]);
    expect(extentOf({ type: 'FeatureCollection', features: [] })).toBeUndefined();
  });
});
