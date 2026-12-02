import type { StyleSpecification } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';

import type { GeoFeature } from '@/map/types';

import { accessorError, anchorOf, compileAccessor, toRGBA } from './accessors';
import { useComposer } from '@/features/composer/composerSlice';
import { mapMetaOf } from '@/document/meta';

import { labelField, newDeckLayer, textLayerFrom } from './defaults';
import { LAYER_TYPES } from './layerTypes';
import { buildDeckLayers, deckProps } from './registry';
import { DECK_LAYER_TYPES } from './types';

const f = (props: Record<string, unknown>, coords: [number, number] = [10, 20]): GeoFeature => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: coords },
  properties: props,
});

describe('accessors', () => {
  it('converts colours to RGBA', () => {
    expect(toRGBA('#ff0000')).toEqual([255, 0, 0, 255]);
    expect(toRGBA('#00ff0080')).toEqual([0, 255, 0, 128]);
    expect(toRGBA([1, 2, 3])).toEqual([1, 2, 3, 255]);
    expect(toRGBA('rgba(0, 0, 255, 0.5)')).toEqual([0, 0, 255, 128]);
  });

  it('keeps constants constant', () => {
    const c = compileAccessor(5, 'number');
    expect(c).toMatchObject({ value: 5, dataDriven: false });
    expect(compileAccessor('#289edb', 'color').value).toEqual([40, 158, 219, 255]);
  });

  it('evaluates MapLibre expressions per feature', () => {
    const size = compileAccessor(['*', 2, ['get', 'n']], 'number').value as (
      x: GeoFeature,
    ) => number;
    expect(size(f({ n: 4 }))).toBe(8);
    const color = compileAccessor(['match', ['get', 'kind'], 'a', '#ff0000', '#0000ff'], 'color')
      .value as (x: GeoFeature) => number[];
    expect(color(f({ kind: 'a' }))).toEqual([255, 0, 0, 255]);
    expect(color(f({ kind: 'b' }))).toEqual([0, 0, 255, 255]);
    const text = compileAccessor(['get', 'name'], 'string').value as (x: GeoFeature) => string;
    expect(text(f({ name: 'Lisboa' }))).toBe('Lisboa');
    expect(text(f({}))).toBe('');
  });

  it('reads positions from the geometry by default', () => {
    const pos = compileAccessor('geometry', 'position').value as (x: GeoFeature) => number[];
    expect(pos(f({}, [3, 4]))).toEqual([3, 4]);
    expect(
      anchorOf({
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [2, 0],
            [2, 2],
            [0, 0],
          ],
        ],
      }),
    ).toEqual([1, 1]);
    const to = compileAccessor(['get', 'to'], 'position').value as (x: GeoFeature) => number[];
    expect(to(f({ to: [5, 6] }))).toEqual([5, 6]);
  });

  it('reports bad expressions', () => {
    expect(accessorError(['get'], 'number')).toBeTruthy();
    expect(accessorError(['get', 'x'], 'number')).toBeNull();
  });
});

describe('registry', () => {
  const style: StyleSpecification = {
    version: 8,
    sources: {
      pts: {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: [f({ name: 'a', n: 1 }), f({ name: 'b', n: 2 })],
        } as never,
      },
    },
    layers: [{ id: 'lyr_x', type: 'circle', source: 'pts' }],
  };

  it('builds every layer type with its defaults', () => {
    const specs = DECK_LAYER_TYPES.map((type) => newDeckLayer(type, { source: 'pts' }));
    const out = buildDeckLayers(specs, style, 3);
    expect(out.errors).toEqual({});
    expect(out.layers.map((l) => l.constructor.name.replace(/\d+$/, ''))).toHaveLength(
      DECK_LAYER_TYPES.length,
    );
    for (const t of DECK_LAYER_TYPES) expect(LAYER_TYPES[t].label).toBeTruthy();
  });

  it('passes beforeId only for existing layers, and filters features', () => {
    const spec = {
      ...newDeckLayer('ScatterplotLayer', { source: 'pts' }),
      beforeId: 'lyr_x',
      filter: ['==', ['get', 'name'], 'a'],
    };
    const [layer] = buildDeckLayers([spec], style, 3).layers;
    expect((layer!.props as { beforeId?: string }).beforeId).toBe('lyr_x');
    expect((layer!.props.data as unknown[]).length).toBe(1);
    const gone = buildDeckLayers([{ ...spec, beforeId: 'nope' }], style, 3).layers[0]!;
    expect((gone.props as { beforeId?: string }).beforeId).toBeUndefined();
  });

  it('reports missing sources and bad props instead of throwing', () => {
    const a = newDeckLayer('TextLayer', { source: 'missing' });
    const b = newDeckLayer('TextLayer', { source: 'pts' });
    b.props.getSize = ['get'];
    const out = buildDeckLayers([a, b], style, 3);
    expect(Object.keys(out.errors).sort()).toEqual([a.id, b.id].sort());
    expect(out.layers).toHaveLength(0);
  });

  it('flags zoom-dependent layers', () => {
    const spec = newDeckLayer('ScatterplotLayer', { source: 'pts' });
    spec.props.getRadius = ['interpolate', ['linear'], ['zoom'], 0, 1, 10, 10];
    expect(deckProps(spec, 5).zoomDependent).toBe(true);
    expect(buildDeckLayers([spec], style, 5).zoomDependent).toBe(true);
  });
});

describe('positions', () => {
  it('reads positions from the geometry when the spec leaves them out', () => {
    const spec = newDeckLayer('ScatterplotLayer', { source: 'pts' });
    delete spec.props.getPosition;
    const { props } = deckProps(spec, 3);
    const getPosition = props.getPosition as (x: GeoFeature) => number[];
    expect(getPosition(f({}, [7, 8]))).toEqual([7, 8]);
    const path = deckProps(newDeckLayer('PathLayer', { source: 'pts' }), 3).props.getPath;
    expect(typeof path).toBe('function');
  });
});

describe('text layer from a deck layer', () => {
  const field = (name: string, type: 'string' | 'number' = 'string') => ({
    name,
    label: null,
    type,
    data_type: type,
  });

  it('labels with a name-like text field, else any text field', () => {
    expect(labelField([field('pop', 'number'), field('kind'), field('Nombre')])).toBe('Nombre');
    expect(labelField([field('pop', 'number'), field('kind')])).toBe('kind');
    expect(labelField([field('pop', 'number')])).toBe('pop');
    expect(labelField([])).toBeUndefined();
  });

  it('copies data, filter, zoom range and stack place', () => {
    const from = {
      ...newDeckLayer('ScatterplotLayer', { source: 'pts', title: 'Cities' }),
      filter: ['>', ['get', 'pop'], 10],
      minzoom: 4,
      beforeId: 'lyr_x',
    };
    const text = textLayerFrom(from, 'city');
    expect(text).toMatchObject({
      type: 'TextLayer',
      source: 'pts',
      title: 'Cities · Text',
      filter: ['>', ['get', 'pop'], 10],
      minzoom: 4,
      beforeId: 'lyr_x',
    });
    expect(text.id).not.toBe(from.id);
    expect(text.props.getText).toEqual(['to-string', ['coalesce', ['get', 'city'], '']]);
    expect(text.props.getSize).toBe(LAYER_TYPES.TextLayer.defaults.getSize);
    // The deck layer is not changed.
    expect(textLayerFrom(newDeckLayer('ArcLayer', { data: 'a.geojson' })).data).toBe('a.geojson');
  });

  it('adds it just above its layer, selected, in one undo step', () => {
    const s = useComposer.getState();
    s.newMap();
    const low = newDeckLayer('ScatterplotLayer', { data: 'a.geojson' });
    const high = newDeckLayer('HeatmapLayer', { data: 'b.geojson' });
    s.addDeckLayer(low);
    s.addDeckLayer(high);
    useComposer.temporal.getState().clear();
    const id = useComposer.getState().addDeckTextLayer(low.id, 'name');
    const deck = mapMetaOf(useComposer.getState().style).deck ?? [];
    expect(deck.map((d) => d.id)).toEqual([low.id, id, high.id]);
    expect(useComposer.getState().selection).toEqual({ kind: 'deck', id });
    expect(useComposer.temporal.getState().pastStates).toHaveLength(1);
    expect(useComposer.getState().addDeckTextLayer('missing')).toBeNull();
  });
});

describe('TextLayer fonts', () => {
  it('offers the default font in the list, each with a name', () => {
    const font = LAYER_TYPES.TextLayer.props.find((p) => p.key === 'fontFamily')!;
    expect(font.options).toContain(LAYER_TYPES.TextLayer.defaults.fontFamily);
    for (const o of font.options ?? []) expect(font.optionLabels?.[o]).toBeTruthy();
  });
});
