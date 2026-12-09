import { beforeEach, describe, expect, it } from 'vitest';

import { useComposer } from '@/features/composer/composerSlice';
import type { GeoFeature } from '@/map/types';
import { addTestLayer } from '@/test/layers';

import { indexOfObject, registerFeatures, selectionOf, useTable } from './tableSlice';

function reset() {
  useTable.setState({
    expanded: false,
    tabs: [],
    active: null,
    selection: {},
    scrollTo: null,
    highlight: [],
  });
}

describe('attribute table state', () => {
  beforeEach(() => {
    useComposer.getState().newMap();
    reset();
  });

  it('is collapsed with no tabs at first', () => {
    expect(useTable.getState().expanded).toBe(false);
    expect(useTable.getState().tabs).toEqual([]);
  });

  it('opens a tab once, activates it and expands', () => {
    const { open } = useTable.getState();
    open({ kind: 'layer', id: 'a' });
    open({ kind: 'deck', id: 'b' });
    open({ kind: 'layer', id: 'a' });
    const s = useTable.getState();
    expect(s.tabs).toHaveLength(2);
    expect(s.active).toBe('layer:a');
    expect(s.expanded).toBe(true);
  });

  it('closing the active tab activates a neighbour and drops its selection', () => {
    const s = useTable.getState();
    s.open({ kind: 'layer', id: 'a' });
    s.open({ kind: 'layer', id: 'b' });
    s.setSelection('layer:b', new Set([1]));
    useTable.getState().closeTab('layer:b');
    expect(useTable.getState().active).toBe('layer:a');
    expect(useTable.getState().selection['layer:b']).toBeUndefined();
  });

  it('selects from the map: replace, or toggle when additive', () => {
    const s = useTable.getState();
    s.selectFromMap('layer:a', 3, false);
    s.selectFromMap('layer:a', 5, true);
    expect([...selectionOf(useTable.getState(), 'layer:a')]).toEqual([3, 5]);
    useTable.getState().selectFromMap('layer:a', 3, true);
    expect([...selectionOf(useTable.getState(), 'layer:a')]).toEqual([5]);
    useTable.getState().selectFromMap('layer:a', 7, false);
    expect([...selectionOf(useTable.getState(), 'layer:a')]).toEqual([7]);
    expect(useTable.getState().scrollTo).toMatchObject({ tab: 'layer:a', index: 7 });
  });

  it('closes the tab of a removed layer', () => {
    const id = addTestLayer({ id: 'pts', geom_type: 'Point' });
    useTable.getState().open({ kind: 'layer', id });
    useTable.getState().setSelection(`layer:${id}`, new Set([0]));
    useComposer.getState().removeLayer(id);
    expect(useTable.getState().tabs).toEqual([]);
    expect(useTable.getState().selection[`layer:${id}`]).toBeUndefined();
  });

  it('forgets the selection when the layer data changes', () => {
    const id = addTestLayer({ id: 'pts', geom_type: 'Point' });
    const key = `layer:${id}`;
    useTable.getState().open({ kind: 'layer', id });
    useTable.getState().setSelection(key, new Set([0]));
    useComposer.getState().setLayerOpacity(id, 0.5); // style only: selection kept
    expect(selectionOf(useTable.getState(), key).size).toBe(1);
    const sl = useComposer.getState().style.layers.find((l) => l.id === id) as { source: string };
    useComposer.setState((s) => ({
      style: {
        ...s.style,
        sources: {
          ...s.style.sources,
          [sl.source]: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
        },
      },
    }));
    expect(selectionOf(useTable.getState(), key).size).toBe(0);
  });

  it('finds picked feature objects in a registered source', () => {
    const a = { type: 'Feature' } as GeoFeature;
    const b = { type: 'Feature' } as GeoFeature;
    registerFeatures('deck:x', [a, b]);
    expect(indexOfObject('deck:x', b)).toBe(1);
    expect(indexOfObject('deck:x', {})).toBeNull();
    expect(indexOfObject('deck:none', a)).toBeNull();
  });
});
