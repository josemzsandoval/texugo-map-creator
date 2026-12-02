import { describe, expect, it } from 'vitest';

import type { GeoFeature } from '@/map/types';

import { LAYER_TYPES, type PropDef } from './layerTypes';
import { columnOf, columnText, constantFor, seedExpression, textColumns } from './seeds';

const prop = (key: string): PropDef =>
  LAYER_TYPES.TextLayer.props.find((p) => p.key === key) as PropDef;
const getText = prop('getText');
const getColor = prop('getColor');
const getSize = prop('getSize');
const textDefault = LAYER_TYPES.TextLayer.defaults.getText;

const feat = (properties: Record<string, unknown>): GeoFeature => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [0, 0] },
  properties,
});
const FEATURES = [
  feat({ city: '', pop: 5 }),
  feat({ city: 'Lisbon', pop: 545 }),
  feat({ pop: 50 }),
];
const FIELDS = [
  { name: 'pop', label: null, type: 'number' as const, data_type: 'number' },
  { name: 'city', label: null, type: 'string' as const, data_type: 'string' },
];

describe('constantFor (leaving ƒ)', () => {
  it('keeps labels visible: the first label the expression gives', () => {
    expect(constantFor(getText, ['get', 'city'], textDefault, FEATURES, 'Cities')).toBe('Lisbon');
  });

  it('falls back to the layer title, then a fixed text — never empty', () => {
    expect(constantFor(getText, ['get', 'nope'], textDefault, FEATURES, 'Cities')).toBe('Cities');
    expect(constantFor(getText, ['get', 'city'], textDefault, [], '')).toBe('Label');
  });

  it('uses the type default when that is a constant', () => {
    expect(constantFor(getColor, ['get', 'x'], '#243044', FEATURES)).toBe('#243044');
    expect(constantFor(getSize, ['get', 'pop'], 14, FEATURES)).toBe(14);
  });
});

describe('seedExpression (switching to ƒ)', () => {
  it('labels with a text field the layer has', () => {
    expect(seedExpression(getText, FIELDS, FEATURES)).toEqual([
      'to-string',
      ['coalesce', ['get', 'city'], ''],
    ]);
  });

  it('ramps colours over the real range of a numeric field', () => {
    expect(seedExpression(getColor, FIELDS, FEATURES)).toEqual([
      'interpolate',
      ['linear'],
      ['get', 'pop'],
      5,
      '#ffffcc',
      545,
      '#253494',
    ]);
  });

  it('matches a real value when there is no numeric field', () => {
    const seed = seedExpression(getColor, [FIELDS[1]!], FEATURES) as unknown[];
    expect(seed[2]).toBe('Lisbon');
  });
});

describe('text columns', () => {
  const f = (name: string) => ({ name, label: null, type: 'string' as const, data_type: 'string' });

  it('lists every column except geometry ones', () => {
    const cols = textColumns([f('name'), f('geometry'), f('GEOM'), f('the_geom'), f('pop')]);
    expect(cols.map((c) => c.name)).toEqual(['name', 'pop']);
  });

  it('reads back the column of a plain column text, and nothing else', () => {
    expect(columnOf(columnText('city'))).toBe('city');
    expect(columnOf(['get', 'city'])).toBe('city');
    expect(columnOf(['to-string', ['get', 'city']])).toBe('city');
    expect(columnOf(LAYER_TYPES.TextLayer.defaults.getText)).toBe('name');
    expect(columnOf(['concat', ['get', 'a'], ['get', 'b']])).toBeNull();
    expect(columnOf(['to-string', ['coalesce', ['get', 'a'], '-']])).toBeNull();
    expect(columnOf('Lisbon')).toBeNull();
  });
});
