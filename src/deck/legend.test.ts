import { describe, expect, it } from 'vitest';

import { newDeckLayer } from './defaults';
import { cssColor, deckLegend } from './legend';
import type { DeckCategorized, DeckLayerSpec } from './types';

const TEXTS = { other: 'Other', empty: '(empty)', from: 'From', to: 'To' };
const layer = (type: DeckLayerSpec['type'], props: Record<string, unknown> = {}) => {
  const spec = newDeckLayer(type, { source: 'pts' });
  return { ...spec, props: { ...spec.props, ...props } };
};

describe('deckLegend', () => {
  it('has none for text layers, or an icon layer without an image', () => {
    expect(deckLegend(layer('TextLayer'), TEXTS)).toBeNull();
    expect(deckLegend(layer('IconLayer'), TEXTS)).toBeNull();
    expect(deckLegend(layer('IconLayer', { iconUrl: 'https://x/pin.png' }), TEXTS)).toEqual({
      kind: 'icon',
      url: 'https://x/pin.png',
    });
    expect(deckLegend(layer('IconLayer', { iconUrl: ['get', 'icon'] }), TEXTS)).toEqual({
      kind: 'icon',
      url: null,
    });
  });

  it('shows a single symbol with its outline and the layer opacity', () => {
    const spec = {
      ...layer('ScatterplotLayer', { getFillColor: '#ff0000', getLineColor: '#000000' }),
      opacity: 0.5,
    };
    expect(deckLegend(spec, TEXTS)).toEqual({
      kind: 'entries',
      shape: 'circle',
      entries: [{ label: null, color: 'rgba(255, 0, 0, 0.5)', stroke: 'rgba(0, 0, 0, 0.5)' }],
    });
    const varies = deckLegend(layer('PathLayer', { getColor: ['get', 'c'] }), TEXTS);
    expect(varies).toEqual({
      kind: 'entries',
      shape: 'line',
      entries: [{ label: null, color: null }],
    });
  });

  it('shows the ticked categories and "all other values"', () => {
    const style: DeckCategorized = {
      type: 'categorized',
      field: 'kind',
      ramp: 'Set2',
      categories: [
        { value: 'a', color: '#ff0000', label: 'Alpha' },
        { value: 'b', color: '#00ff00', visible: false },
        { value: '', color: '#0000ff' },
      ],
      other: { color: '#888888', visible: true },
    };
    const view = deckLegend({ ...layer('PathLayer'), style }, TEXTS);
    expect(view).toEqual({
      kind: 'entries',
      shape: 'line',
      field: 'kind',
      entries: [
        { label: 'Alpha', color: 'rgba(255, 0, 0, 1)' },
        { label: '(empty)', color: 'rgba(0, 0, 255, 1)' },
        { label: 'Other', color: 'rgba(136, 136, 136, 1)', other: true },
      ],
    });
  });

  it('shows arcs from → to and the ramp of aggregation layers', () => {
    const arc = deckLegend(
      layer('ArcLayer', { getSourceColor: '#ff0000', getTargetColor: '#0000ff' }),
      TEXTS,
    );
    expect(arc).toMatchObject({ entries: [{ label: 'From' }, { label: 'To' }] });
    const heat = deckLegend(layer('HeatmapLayer'), TEXTS);
    expect(heat?.kind).toBe('ramp');
    expect(heat?.kind === 'ramp' && heat.colors).toHaveLength(6);
  });

  it('turns stored colours into CSS', () => {
    expect(cssColor('#ff000080')).toBe('rgba(255, 0, 0, 0.5)');
    expect(cssColor([0, 255, 0, 255], 0.5)).toBe('rgba(0, 255, 0, 0.5)');
    expect(cssColor(['get', 'c'])).toBeNull();
  });
});
