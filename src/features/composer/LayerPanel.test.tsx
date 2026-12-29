import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';

import { newDeckLayer } from '@/deck/defaults';
import type { DeckCategorized } from '@/deck/types';
import { Toaster } from '@/components/ui/Toaster';
import { dataLayers } from '@/map/styleDoc';
import { geozarrTiles } from '@/sources/geozarr/url';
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

describe('map service legends', () => {
  beforeEach(() => useComposer.getState().newMap());

  it('shows the WMS legend images of a raster layer', async () => {
    const [id] = useComposer.getState().addSource({
      id: 'wms1',
      source: { type: 'raster', tiles: ['https://maps.example.org/wms?BBOX={bbox-epsg-3857}'] },
      info: {
        kind: 'wms',
        title: 'Roads',
        url: 'https://maps.example.org/wms',
        params: { layers: 'roads', version: '1.3.0' },
        legends: [{ layer: 'roads', title: 'Roads', url: 'https://maps.example.org/roads.png' }],
      },
      layers: [{ type: 'raster' }],
    });
    render(<LayerPanel onAdd={() => {}} />);
    const row = rowOf('data-style-layer', id as string);
    await userEvent.click(within(row).getByTestId('legend-toggle'));
    expect(within(row).getByTestId('service-legend-image')).toHaveAttribute(
      'src',
      'https://maps.example.org/roads.png',
    );
  });

  it('shows the colours and values of a GeoZarr variable, not of RGB', async () => {
    const add = (id: string, variables: string[]) =>
      useComposer.getState().addSource({
        id,
        source: {
          type: 'raster',
          tiles: [
            geozarrTiles({
              url: 'https://z.test/a.zarr',
              variables,
              range: [0, 0.4],
              colors: ['#440154', '#fde725'],
            }),
          ],
        },
        info: { kind: 'geozarr', title: id },
        layers: [{ type: 'raster' }],
      })[0] as string;
    const one = add('one', ['b04']);
    const rgb = add('rgb', ['b04', 'b03', 'b02']);
    render(<LayerPanel onAdd={() => {}} />);
    const row = rowOf('data-style-layer', one);
    await userEvent.click(within(row).getByTestId('legend-toggle'));
    expect(within(row).getByTestId('row-legend')).toHaveTextContent('b0400.4');
    expect(within(rowOf('data-style-layer', rgb)).queryByTestId('legend-toggle')).toBeNull();
  });

  it('gives plain XYZ rasters no legend', () => {
    const [id] = useComposer.getState().addSource({
      id: 'xyz1',
      source: { type: 'raster', tiles: ['https://t.example.org/{z}/{x}/{y}.png'] },
      info: { kind: 'raster-xyz', title: 'Tiles' },
      layers: [{ type: 'raster' }],
    });
    render(<LayerPanel onAdd={() => {}} />);
    expect(
      within(rowOf('data-style-layer', id as string)).queryByTestId('legend-toggle'),
    ).toBeNull();
  });
});

describe('removing a layer', () => {
  beforeEach(() => {
    useComposer.getState().newMap();
    addTestLayer({ id: 'parks', title: 'Parks', geom_type: 'Polygon' });
    useComposer.temporal.getState().clear();
  });

  const count = () => dataLayers(useComposer.getState().style).length;

  it('removes at once and offers Undo in a toast', async () => {
    render(
      <>
        <LayerPanel onAdd={() => {}} />
        <Toaster />
      </>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Remove Parks' }));
    expect(count()).toBe(0);
    expect(await screen.findByText('Removed Parks')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(count()).toBe(1);
    await waitFor(() => expect(screen.queryByText('Removed Parks')).toBeNull());
  });

  it('closes the toast once the map changes again', async () => {
    render(
      <>
        <LayerPanel onAdd={() => {}} />
        <Toaster />
      </>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Remove Parks' }));
    expect(await screen.findByText('Removed Parks')).toBeInTheDocument();
    act(() => useComposer.getState().setTitle('Another title'));
    await waitFor(() => expect(screen.queryByText('Removed Parks')).toBeNull());
  });
});
