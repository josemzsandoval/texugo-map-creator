import { describe, expect, it } from 'vitest';

import type { GeoFeature } from '@/map/types';
import { geometryFilter } from '@/sources/geojson';

import {
  columnsOf,
  featureBBox,
  intersects,
  matchesSearch,
  numericColumnsOf,
  rowsOf,
  selectionExtent,
  sortRows,
  toCsv,
  toGeoJson,
  toTsv,
} from './rows';

const pt = (x: number, y: number, properties: Record<string, unknown> = {}): GeoFeature => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [x, y] },
  properties,
});

const square: GeoFeature = {
  type: 'Feature',
  geometry: {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [0, 0],
          [2, 0],
          [2, 3],
          [0, 3],
          [0, 0],
        ],
      ],
    ],
  },
  properties: { name: 'square' },
};
const road: GeoFeature = {
  type: 'Feature',
  geometry: {
    type: 'MultiLineString',
    coordinates: [
      [
        [5, 5],
        [6, 7],
      ],
    ],
  },
  properties: { name: 'road' },
};

describe('rowsOf', () => {
  it('keeps every feature and its source position without a filter', () => {
    const rows = rowsOf([pt(0, 0), pt(1, 1)], null);
    expect(rows.map((r) => r.index)).toEqual([0, 1]);
  });

  it('applies geometry filters to Multi* geometries', () => {
    const features = [pt(0, 0), square, road];
    expect(rowsOf(features, geometryFilter('polygon')).map((r) => r.index)).toEqual([1]);
    expect(rowsOf(features, geometryFilter('line')).map((r) => r.index)).toEqual([2]);
    expect(rowsOf(features, geometryFilter('point')).map((r) => r.index)).toEqual([0]);
  });

  it('applies attribute filters', () => {
    const features = [pt(0, 0, { pop: 5 }), pt(0, 0, { pop: 50 })];
    expect(rowsOf(features, ['>', ['get', 'pop'], 10]).map((r) => r.index)).toEqual([1]);
  });
});

describe('columns, search and sort', () => {
  const rows = rowsOf(
    [
      pt(0, 0, { name: 'Beta', pop: 10 }),
      pt(0, 0, { name: 'alpha', pop: 2, extra: true }),
      pt(0, 0, { name: null, pop: 'n/a' }),
      pt(0, 0, { name: 'Gamma', pop: 100 }),
    ],
    null,
  );

  it('finds number columns, ignoring empty values', () => {
    const nums = rowsOf(
      [pt(0, 0, { a: 1, b: 'x', c: null }), pt(0, 0, { a: 2.5, b: 3, c: 4 })],
      null,
    );
    expect([...numericColumnsOf(nums, ['a', 'b', 'c', 'missing'])]).toEqual(['a', 'c']);
  });

  it('lists columns in first-seen order', () => {
    expect(columnsOf(rows)).toEqual(['name', 'pop', 'extra']);
  });

  it('searches every value, ignoring case', () => {
    expect(matchesSearch(rows[1]!.feature, 'ALP')).toBe(true);
    expect(matchesSearch(rows[1]!.feature, 'zzz')).toBe(false);
    expect(matchesSearch(rows[3]!.feature, '100')).toBe(true);
    expect(matchesSearch(rows[0]!.feature, '  ')).toBe(true);
  });

  it('sorts text naturally with empty values last', () => {
    const asc = sortRows(rows, { column: 'name', dir: 'asc' }).map((r) => r.index);
    expect(asc).toEqual([1, 0, 3, 2]);
    const desc = sortRows(rows, { column: 'name', dir: 'desc' }).map((r) => r.index);
    expect(desc).toEqual([3, 0, 1, 2]);
  });

  it('sorts numbers numerically, before text', () => {
    expect(sortRows(rows, { column: 'pop', dir: 'asc' }).map((r) => r.index)).toEqual([1, 0, 3, 2]);
  });

  it('leaves rows alone without a sort', () => {
    expect(sortRows(rows, null)).toBe(rows);
  });
});

describe('extents', () => {
  it('boxes a feature and tests overlap', () => {
    expect(featureBBox(square)).toEqual([0, 0, 2, 3]);
    expect(featureBBox({ ...square, geometry: null as never })).toBeNull();
    expect(intersects([0, 0, 2, 3], [1, 1, 5, 5])).toBe(true);
    expect(intersects([0, 0, 2, 3], [3, 3, 5, 5])).toBe(false);
  });

  it('boxes a selection', () => {
    expect(selectionExtent([square, road])).toEqual([0, 0, 6, 7]);
    expect(selectionExtent([])).toBeNull();
  });
});

describe('export', () => {
  const rows = rowsOf([pt(1, 2, { a: 'x,y', b: 'say "hi"', c: 3 }), pt(0, 0, { a: 'p\tq' })], null);

  it('writes CSV with quoting', () => {
    expect(toCsv(rows, ['a', 'b', 'c'])).toBe('a,b,c\r\n"x,y","say ""hi""",3\r\np\tq,,\r\n');
  });

  it('writes TSV without tabs in values', () => {
    expect(toTsv(rows, ['a', 'c'])).toBe('a\tc\nx,y\t3\np q\t\n');
  });

  it('writes a FeatureCollection', () => {
    const fc = JSON.parse(toGeoJson(rows));
    expect(fc.type).toBe('FeatureCollection');
    expect(fc.features).toHaveLength(2);
    expect(fc.features[0].geometry.coordinates).toEqual([1, 2]);
  });
});
