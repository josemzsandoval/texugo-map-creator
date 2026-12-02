import { describe, expect, it } from 'vitest';

import type { DeckLayerSpec } from '@/deck/types';
import { dataLayers } from '@/map/styleDoc';
import type { DataStyleLayer } from '@/map/types';

import { useComposer } from './composerSlice';
import {
  entryId,
  reorderedStack,
  stackEntries,
  stackOrder,
  type PanelEntry,
} from './tilesetGroups';

/** A data style layer; `member` makes it an inner layer of PMTiles source `tiles`. */
function sl(id: string, member = false): DataStyleLayer {
  return {
    id,
    type: 'fill',
    source: member ? 'tiles' : id,
    metadata: {
      texugo_map_creator: member ? { layer_id: 'tiles', source_layer: id } : { layer_id: id },
    },
  } as unknown as DataStyleLayer;
}

function deck(id: string, beforeId?: string): DeckLayerSpec {
  return {
    id,
    type: 'ScatterplotLayer',
    source: 'x',
    props: {},
    ...(beforeId ? { beforeId } : {}),
  };
}

const ids = (entries: PanelEntry[]) => entries.map(entryId);

// Top first: A, the "tiles" group (t1 above t2), B.
const TOP_FIRST = [sl('A'), sl('t1', true), sl('t2', true), sl('B')];

describe('stackEntries', () => {
  it('places deck layers where deck.gl draws them', () => {
    const entries = stackEntries(
      TOP_FIRST,
      // deck[] is bottom → top.
      [
        deck('d_top1'),
        deck('d_top2'),
        deck('d_underA', 'A'),
        deck('d_inGroup', 't1'),
        deck('d_gone', 'nope'),
        deck('d_base', 'basemap'),
      ],
      new Set(['basemap']),
    );
    expect(ids(entries)).toEqual([
      'deck:d_gone',
      'deck:d_top2',
      'deck:d_top1',
      'A',
      'deck:d_underA',
      'group:tiles',
      'deck:d_inGroup',
      'B',
      'deck:d_base',
    ]);
  });

  it('keeps deck[] order among layers sharing a spot', () => {
    const entries = stackEntries([sl('A')], [deck('low', 'A'), deck('high', 'A')]);
    expect(ids(entries)).toEqual(['A', 'deck:high', 'deck:low']);
  });
});

describe('reorderedStack', () => {
  const base = () => stackEntries(TOP_FIRST, [deck('d1')]);

  it('puts a deck layer between data layers via beforeId', () => {
    // d1 (top) dragged down onto the group lands just below it: between the group and B.
    const next = reorderedStack(base(), 'deck:d1', 'group:tiles')!;
    expect(next.dataIds).toEqual(['A', 't1', 't2', 'B']);
    // Below the group's bottom layer, so below the whole group.
    expect(next.deck).toEqual([deck('d1', 't2')]);
    // Dragged down onto B it lands below B.
    expect(reorderedStack(base(), 'deck:d1', 'B')!.deck[0]!.beforeId).toBe('B');
  });

  it('removes beforeId when a deck layer goes back on top', () => {
    const entries = stackEntries(TOP_FIRST, [deck('d1', 'B')]);
    const next = reorderedStack(entries, 'deck:d1', 'A')!;
    expect(next.deck[0]!.beforeId).toBeUndefined();
  });

  it('re-anchors a deck layer when a data layer moves under it', () => {
    // A, d1, group, B → drag A below d1: d1, A, group, B (d1 on top).
    const entries = stackEntries(TOP_FIRST, [deck('d1', 'A')]);
    expect(ids(entries).slice(0, 2)).toEqual(['A', 'deck:d1']);
    const next = reorderedStack(entries, 'A', 'deck:d1')!;
    expect(next.dataIds).toEqual(['A', 't1', 't2', 'B']);
    expect(next.deck[0]!.beforeId).toBeUndefined();
    // B dragged to the top: B, A, d1 … → d1 still under A.
    const next2 = reorderedStack(entries, 'B', 'A')!;
    expect(next2.dataIds).toEqual(['B', 'A', 't1', 't2']);
    expect(next2.deck[0]!.beforeId).toBe('A');
  });

  it('moves a group as one block past a deck layer', () => {
    const entries = stackEntries(TOP_FIRST, [deck('d1', 'B')]); // A, group, B, d1
    const next = reorderedStack(entries, 'group:tiles', 'deck:d1')!;
    expect(next.dataIds).toEqual(['A', 'B', 't1', 't2']);
    expect(next.deck[0]!.beforeId).toBe('B');
  });

  it('keeps inner layers inside their group, and deck layers out of it', () => {
    const entries = base();
    expect(reorderedStack(entries, 't1', 'deck:d1')).toBeNull();
    // Dropping a deck layer on an inner layer = dropping it on the group.
    const next = reorderedStack(entries, 'deck:d1', 't2')!;
    expect(next.deck[0]!.beforeId).toBe('t2');
    // Reordering inside the group re-anchors deck layers to the new bottom.
    const under = stackEntries(TOP_FIRST, [deck('d1', 't2')]);
    const swapped = reorderedStack(under, 't2', 't1')!;
    expect(swapped.dataIds).toEqual(['A', 't2', 't1', 'B']);
    expect(swapped.deck[0]!.beforeId).toBe('t1');
  });

  it('keeps a below-the-basemap anchor while the layer stays under all data', () => {
    const entries = stackEntries(
      TOP_FIRST,
      [deck('d0', 'basemap'), deck('d1')],
      new Set(['basemap']),
    );
    const next = reorderedStack(entries, 'A', 'B')!;
    expect(next.deck.find((d) => d.id === 'd0')!.beforeId).toBe('basemap');
  });

  it('round-trips: deriving the stack from its own order gives it back', () => {
    const specs = [deck('a', 'B'), deck('b', 't2'), deck('c'), deck('d', 'A')];
    const entries = stackEntries(TOP_FIRST, specs);
    const order = stackOrder(entries);
    const again = stackEntries(
      order.dataIds.map((id) => TOP_FIRST.find((l) => l.id === id)!),
      order.deck,
    );
    expect(ids(again)).toEqual(ids(entries));
    // Nothing moved, so nothing changed.
    expect(order.deck.every((d) => specs.includes(d))).toBe(true);
  });
});

describe('reorderStack (store)', () => {
  it('restacks data and deck layers as one undo step', () => {
    const s = useComposer.getState();
    s.newMap();
    s.addSource({
      id: 'p',
      source: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      info: { kind: 'geojson-file', title: 'P' },
      layers: [{ type: 'circle' }, { type: 'fill' }],
    });
    const [lo, hi] = dataLayers(useComposer.getState().style).map((l) => l.id);
    s.addDeckLayer(deck('dk'));
    useComposer.temporal.getState().clear();
    const before = useComposer.getState().style;
    useComposer.getState().reorderStack([hi!, lo!], [deck('dk', lo)]);
    const after = useComposer.getState().style;
    expect(after.layers.map((l) => l.id).filter((id) => id === lo || id === hi)).toEqual([hi, lo]);
    expect(
      (after.metadata as { texugo_map_creator: { deck: DeckLayerSpec[] } }).texugo_map_creator
        .deck[0]!.beforeId,
    ).toBe(lo);
    expect(useComposer.temporal.getState().pastStates).toHaveLength(1);
    useComposer.temporal.getState().undo();
    expect(useComposer.getState().style).toEqual(before);
  });
});
