import type { StyleSpecification } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';

import type { GeoFeature } from '@/map/types';
import { rampColors } from '@/symbology/ramps';

import {
  addCategory,
  canCategorize,
  categoryColor,
  categoryFilter,
  classify,
  OTHER_COLOR,
  recolor,
  uniqueValues,
  withCategories,
} from './categories';
import { newDeckLayer } from './defaults';
import { buildDeckLayers } from './registry';
import type { DeckCategorized } from './types';

const pt = (properties: Record<string, unknown>, type = 'Point'): GeoFeature =>
  ({
    type: 'Feature',
    geometry:
      type === 'Point'
        ? { type: 'Point', coordinates: [0, 0] }
        : {
            type: 'LineString',
            coordinates: [
              [0, 0],
              [1, 1],
            ],
          },
    properties,
  }) as GeoFeature;

const FEATURES = [
  pt({ kind: 'b', n: 10 }),
  pt({ kind: 'a', n: 2 }),
  pt({ kind: 'b', n: 2 }),
  pt({ kind: null, n: 1 }),
  pt({ n: 3 }),
];

describe('classify', () => {
  it('lists distinct values sorted, empty last', () => {
    expect(uniqueValues(FEATURES, 'kind').values).toEqual(['a', 'b', '']);
    expect(uniqueValues(FEATURES, 'n').values).toEqual([1, 2, 3, 10]);
    expect(uniqueValues(FEATURES, 'n', 2)).toEqual({ values: [1, 2], more: true });
  });

  it('colours each value from the ramp, with an "all other values" class', () => {
    const { style } = classify(FEATURES, 'kind', 'Set2');
    const colors = rampColors('Set2', 3);
    expect(style).toEqual({
      type: 'categorized',
      field: 'kind',
      ramp: 'Set2',
      categories: [
        { value: 'a', color: colors[0] },
        { value: 'b', color: colors[1] },
        { value: '', color: colors[2] },
      ],
      other: { color: OTHER_COLOR, visible: true },
    });
  });

  it('keeps edited categories when classifying again and adds the new values', () => {
    const keep: DeckCategorized = {
      type: 'categorized',
      field: 'kind',
      ramp: 'Set2',
      categories: [{ value: 'b', color: '#123456', label: 'Bee', visible: false }],
      other: { color: '#000000', visible: false },
    };
    const { style } = classify(FEATURES, 'kind', 'Set2', keep);
    expect(style.categories.map((c) => c.value)).toEqual(['b', 'a', '']);
    expect(style.categories[0]).toEqual(keep.categories[0]);
    expect(style.other).toEqual(keep.other);
    // Another column starts over.
    expect(classify(FEATURES, 'n', 'Set2', keep).style.categories[0]!.value).toBe(1);
  });

  it('recolours from a ramp and adds values by hand once', () => {
    const { style } = classify(FEATURES, 'kind', 'Set2');
    expect(recolor(style, 'Dark2').categories.map((c) => c.color)).toEqual(rampColors('Dark2', 3));
    const added = addCategory(style, 'z');
    expect(added.categories.at(-1)!.value).toBe('z');
    expect(addCategory(added, 'z')).toBe(added);
  });
});

describe('drawing categories', () => {
  const style: DeckCategorized = {
    type: 'categorized',
    field: 'kind',
    ramp: 'Set2',
    categories: [
      { value: 'a', color: '#ff0000' },
      { value: 'b', color: '#00ff00', visible: false },
      { value: 1, color: '#0000ff' },
    ],
    other: { color: '#888888', visible: true },
  };

  it('matches values as text, other values last', () => {
    expect(categoryColor(style)).toEqual([
      'match',
      ['to-string', ['coalesce', ['get', 'kind'], '']],
      'a',
      '#ff0000',
      'b',
      '#00ff00',
      '1',
      '#0000ff',
      '#888888',
    ]);
    expect(categoryColor({ ...style, categories: [] })).toBe('#888888');
  });

  it('drops unticked categories, and other values when those are unticked', () => {
    const key = ['to-string', ['coalesce', ['get', 'kind'], '']];
    expect(categoryFilter(style)).toEqual(['!', ['in', key, ['literal', ['b']]]]);
    expect(categoryFilter({ ...style, other: { ...style.other, visible: false } })).toEqual([
      'in',
      key,
      ['literal', ['a', '1']],
    ]);
    expect(categoryFilter({ ...style, categories: [] })).toBeNull();
  });

  it('sets the colour props of each type and keeps the stored props', () => {
    const spec = { ...newDeckLayer('ScatterplotLayer', { source: 'pts' }), style };
    const drawn = withCategories(spec);
    expect(drawn.props.getFillColor).toEqual(categoryColor(style));
    expect(drawn.props.getLineColor).toBe(spec.props.getLineColor);
    expect(spec.props.getFillColor).not.toEqual(drawn.props.getFillColor);
    const geo = withCategories({ ...newDeckLayer('GeoJsonLayer', { source: 'pts' }), style });
    expect((geo.props.getLineColor as unknown[])[1]).toEqual(['geometry-type']);
    expect(canCategorize('HeatmapLayer')).toBe(false);
    expect(withCategories({ ...newDeckLayer('HeatmapLayer', { source: 'pts' }), style })).toEqual({
      ...newDeckLayer('HeatmapLayer', { source: 'pts' }),
      style,
      id: expect.any(String),
    });
  });

  it('draws category colours and hides unticked values on the map', () => {
    const map: StyleSpecification = {
      version: 8,
      sources: {
        pts: {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: [
              pt({ kind: 'a' }),
              pt({ kind: 'b' }),
              pt({ kind: 1 }),
              pt({ kind: 'zzz' }),
              pt({ kind: 'a' }, 'LineString'),
            ],
          } as never,
        },
      },
      layers: [],
    };
    const spec = { ...newDeckLayer('ScatterplotLayer', { source: 'pts' }), style };
    const out = buildDeckLayers([spec], map, 3);
    expect(out.errors).toEqual({});
    const layer = out.layers[0]!;
    const data = layer.props.data as GeoFeature[];
    // "b" is unticked.
    expect(data.map((f) => f.properties?.kind)).toEqual(['a', 1, 'zzz', 'a']);
    const fill = (layer.props as unknown as { getFillColor: (f: GeoFeature) => number[] })
      .getFillColor;
    expect(data.map((f) => fill(f))).toEqual([
      [255, 0, 0, 255],
      [0, 0, 255, 255],
      [136, 136, 136, 255],
      [255, 0, 0, 255],
    ]);

    const geo = { ...newDeckLayer('GeoJsonLayer', { source: 'pts' }), style };
    const g = buildDeckLayers([geo], map, 3);
    expect(g.errors).toEqual({});
    const line = (g.layers[0]!.props as unknown as { getLineColor: (f: GeoFeature) => number[] })
      .getLineColor;
    // Lines take the category colour; points keep their own line colour.
    expect(line(pt({ kind: 'a' }, 'LineString'))).toEqual([255, 0, 0, 255]);
    expect(line(pt({ kind: 'a' }))).not.toEqual([255, 0, 0, 255]);
  });
});

describe('document schema', () => {
  it('accepts a categorized deck layer and rejects a broken one', async () => {
    const { deckLayerSchema } = await import('@/document/schema');
    const { style } = classify(FEATURES, 'kind', 'Set2');
    const spec = { ...newDeckLayer('ScatterplotLayer', { source: 'pts' }), style };
    expect(deckLayerSchema.safeParse(spec).success).toBe(true);
    const broken = { ...spec, style: { ...style, categories: [{ color: '#fff' }] } };
    expect(deckLayerSchema.safeParse(broken).success).toBe(false);
  });
});

describe('back to single symbol', () => {
  it('changes the colour update trigger, so deck.gl redraws with one colour', () => {
    const map: StyleSpecification = {
      version: 8,
      sources: {
        pts: {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [pt({ kind: 'a' })] } as never,
        },
      },
      layers: [],
    };
    const single = newDeckLayer('ScatterplotLayer', { source: 'pts' });
    const { style } = classify([pt({ kind: 'a' })], 'kind', 'Set2');
    const triggers = (spec: typeof single) =>
      (
        buildDeckLayers([spec], map, 3).layers[0]!.props as {
          updateTriggers: Record<string, string>;
        }
      ).updateTriggers;
    const categorized = triggers({ ...single, style });
    const after = triggers({ ...single, style: undefined });
    // deck.gl skips comparing a function with a constant: only the trigger tells it.
    expect(after.getFillColor).toBeDefined();
    expect(after.getFillColor).not.toBe(categorized.getFillColor);
    expect(after).toEqual(triggers(single));
  });
});
