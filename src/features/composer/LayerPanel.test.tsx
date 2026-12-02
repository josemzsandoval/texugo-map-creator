import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';

import { newDeckLayer } from '@/deck/defaults';
import type { DeckCategorized } from '@/deck/types';
import { addTestLayer } from '@/test/layers';

import { useComposer } from './composerSlice';
import { LayerPanel } from './LayerPanel';

const STYLE: DeckCategorized = {
  type: 'categorized',
  field: 'kind',
  ramp: 'Set2',
  categories: [
    { value: 'a', color: '#ff0000', label: 'Alpha' },
    { value: 'b', color: '#00ff00', visible: false },
  ],
  other: { color: '#888888', visible: true },
};

function rowOf(attr: string, id: string): HTMLElement {
  return document.querySelector(`[${attr}="${id}"]`) as HTMLElement;
}

describe('layer list legends', () => {
  let mlId = '';
  const cats = {
    ...newDeckLayer('ScatterplotLayer', { data: 'a.geojson', title: 'Cats' }),
    style: STYLE,
  };
  const text = newDeckLayer('TextLayer', { data: 'a.geojson', title: 'Labels' });

  beforeEach(() => {
    useComposer.getState().newMap();
    mlId = addTestLayer({ id: 'parks', title: 'Parks', geom_type: 'Polygon' });
    useComposer.getState().addDeckLayer(cats);
    useComposer.getState().addDeckLayer(text);
    render(<LayerPanel onAdd={() => {}} />);
  });

  it('starts collapsed and opens per layer', async () => {
    expect(screen.queryByTestId('row-legend')).toBeNull();

    const deckRow = rowOf('data-deck-layer', cats.id);
    await userEvent.click(within(deckRow).getByTestId('legend-toggle'));
    const legend = within(deckRow).getByTestId('row-legend');
    expect(legend).toHaveTextContent('kind');
    expect(legend).toHaveTextContent('Alpha');
    // The unticked "b" is left out.
    expect(
      within(legend)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Alpha', 'All other values']);

    const mlRow = rowOf('data-style-layer', mlId);
    expect(within(mlRow).queryByTestId('row-legend')).toBeNull();
    await userEvent.click(within(mlRow).getByTestId('legend-toggle'));
    expect(within(mlRow).getByTestId('row-legend')).toHaveTextContent('All features');
  });

  it('gives text layers no legend', () => {
    expect(within(rowOf('data-deck-layer', text.id)).queryByTestId('legend-toggle')).toBeNull();
  });
});
