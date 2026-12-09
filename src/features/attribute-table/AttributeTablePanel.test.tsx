import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { useComposer } from '@/features/composer/composerSlice';
import { LayerPanel } from '@/features/composer/LayerPanel';
import type { GeoFeature } from '@/map/types';

import { AttributeTablePanel } from './AttributeTablePanel';
import { useTable } from './tableSlice';

const pt = (x: number, y: number, name: string, pop: number): GeoFeature => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [x, y] },
  properties: { name, pop },
});

function addCities(): string {
  const [id] = useComposer.getState().addSource({
    id: 'cities',
    source: {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: [pt(10, 20, 'Lisbon', 500), pt(30, 40, 'Porto', 200), pt(50, 60, 'Braga', 100)],
      },
    },
    info: { kind: 'geojson-file', title: 'Cities' },
    layers: [{ type: 'circle' }],
  });
  return id as string;
}

// The virtualized grid only draws rows that fit its (measured) box; jsdom has no layout.
const size = { configurable: true, get: () => 400 };
let restore: Array<() => void> = [];
beforeAll(() => {
  for (const prop of ['offsetHeight', 'offsetWidth', 'clientHeight', 'clientWidth'] as const) {
    const orig = Object.getOwnPropertyDescriptor(HTMLElement.prototype, prop);
    Object.defineProperty(HTMLElement.prototype, prop, size);
    restore.push(() => orig && Object.defineProperty(HTMLElement.prototype, prop, orig));
  }
  const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 400,
    bottom: 400,
    width: 400,
    height: 400,
    toJSON: () => ({}),
  });
  restore.push(() => rect.mockRestore());
});
afterAll(() => {
  restore.forEach((r) => r());
  restore = [];
});

function grid() {
  return screen.getByTestId('attribute-grid');
}

/** Pick an item of the toolbar's Selection menu. */
async function selectionAction(testId: string) {
  await userEvent.click(screen.getByTestId('selection-menu'));
  await userEvent.click(await screen.findByTestId(testId));
}

/** Wait for the records to load, then find a cell. */
async function cell(text: string) {
  return within(await screen.findByTestId('attribute-grid')).findByText(text);
}

describe('attribute table panel', () => {
  let id = '';
  beforeEach(() => {
    useComposer.getState().newMap();
    useTable.setState({ expanded: false, tabs: [], active: null, selection: {}, highlight: [] });
    id = addCities();
  });

  it('is collapsed by default', () => {
    render(<AttributeTablePanel />);
    expect(screen.getByTestId('attribute-table')).toHaveAttribute('data-expanded', 'false');
    expect(screen.queryByTestId('attribute-grid')).toBeNull();
  });

  it('opens from the layer list table icon', async () => {
    render(
      <>
        <LayerPanel onAdd={() => {}} />
        <AttributeTablePanel />
      </>,
    );
    const row = document.querySelector(`[data-style-layer="${id}"]`) as HTMLElement;
    const button = within(row).getByTestId('open-table');
    expect(button).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('attribute-table')).toHaveAttribute('data-expanded', 'true');
    expect(await cell('Lisbon')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Cities' })).toHaveAttribute('aria-selected', 'true');
  });

  it('has no table icon on raster layers', () => {
    const [rid] = useComposer.getState().addSource({
      id: 'img',
      source: { type: 'raster', tiles: ['https://t/{z}/{x}/{y}.png'], tileSize: 256 },
      info: { kind: 'raster-xyz', title: 'Imagery' },
      layers: [{ type: 'raster' }],
    } as never);
    render(<LayerPanel onAdd={() => {}} />);
    const row = document.querySelector(`[data-style-layer="${rid}"]`) as HTMLElement;
    expect(within(row).queryByTestId('open-table')).toBeNull();
  });

  it('selects, zooms to and clears the selection', async () => {
    act(() => useTable.getState().open({ kind: 'layer', id }));
    render(<AttributeTablePanel />);
    await userEvent.click(await cell('Porto'));
    expect(screen.getByTestId('table-count')).toHaveTextContent('1 of 3 selected');
    expect(useTable.getState().highlight).toHaveLength(1);

    await userEvent.click(within(grid()).getByRole('checkbox', { name: /record 3/ }));
    expect(screen.getByTestId('table-count')).toHaveTextContent('2 of 3 selected');

    await userEvent.click(screen.getByTestId('zoom-selected'));
    expect(useComposer.getState().fitTo).toEqual([30, 40, 50, 60]);

    await selectionAction('clear-selection');
    expect(screen.getByTestId('table-count')).toHaveTextContent('0 of 3 selected');
    expect(useTable.getState().highlight).toHaveLength(0);
  });

  it('selects all, inverts and shows only selected', async () => {
    act(() => useTable.getState().open({ kind: 'layer', id }));
    render(<AttributeTablePanel />);
    await cell('Lisbon');
    await userEvent.click(within(grid()).getByText('Lisbon'));
    await selectionAction('invert-selection');
    expect(screen.getByTestId('table-count')).toHaveTextContent('2 of 3 selected');
    await userEvent.click(screen.getByTestId('selected-only'));
    expect(within(grid()).queryByText('Lisbon')).toBeNull();
    expect(screen.getByTestId('table-count')).toHaveTextContent('2 shown');
    await userEvent.click(screen.getByTestId('selected-only'));
    await selectionAction('select-all');
    expect(screen.getByTestId('table-count')).toHaveTextContent('3 of 3 selected');
  });

  it('searches and sorts', async () => {
    act(() => useTable.getState().open({ kind: 'layer', id }));
    render(<AttributeTablePanel />);
    await cell('Lisbon');
    await userEvent.type(screen.getByTestId('table-search'), 'por');
    await waitFor(() => expect(within(grid()).queryByText('Lisbon')).toBeNull());
    expect(within(grid()).getByText('Porto')).toBeInTheDocument();
    await userEvent.clear(screen.getByTestId('table-search'));
    await waitFor(() => expect(within(grid()).getByText('Lisbon')).toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: 'name' }));
    const names = () =>
      within(grid())
        .getAllByRole('row')
        .slice(1)
        .map((r) => r.querySelectorAll('[role="gridcell"]')[3]?.textContent);
    expect(names()).toEqual(['Braga', 'Lisbon', 'Porto']);
  });

  it('selects and deselects all shown records from the header checkbox', async () => {
    act(() => useTable.getState().open({ kind: 'layer', id }));
    render(<AttributeTablePanel />);
    await userEvent.click(await cell('Porto'));
    const box = screen.getByTestId('select-all-shown') as HTMLInputElement;
    expect(box.indeterminate).toBe(true);
    expect(box.checked).toBe(false);
    await userEvent.click(box);
    expect(screen.getByTestId('table-count')).toHaveTextContent('3 of 3 selected');
    expect(box.checked).toBe(true);
    expect(box.indeterminate).toBe(false);
    await userEvent.click(box);
    expect(screen.getByTestId('table-count')).toHaveTextContent('0 of 3 selected');
  });

  it('moves between rows and selects with the keyboard', async () => {
    act(() => useTable.getState().open({ kind: 'layer', id }));
    render(<AttributeTablePanel />);
    await cell('Lisbon');
    const rowAt = (pos: number) => grid().querySelector(`[data-pos="${pos}"]`) as HTMLElement;
    // One row in the tab order; its checkbox and zoom button are not.
    expect(rowAt(0)).toHaveAttribute('tabindex', '0');
    expect(rowAt(1)).toHaveAttribute('tabindex', '-1');
    expect(within(rowAt(0)).getByRole('checkbox')).toHaveAttribute('tabindex', '-1');

    act(() => rowAt(0).focus());
    await userEvent.keyboard('{ArrowDown}');
    await waitFor(() => expect(rowAt(1)).toHaveFocus());
    await userEvent.keyboard(' ');
    expect(rowAt(1)).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('table-count')).toHaveTextContent('1 of 3 selected');
    await userEvent.keyboard('{End}');
    await waitFor(() => expect(rowAt(2)).toHaveFocus());
    await userEvent.keyboard('{Enter}');
    expect(useComposer.getState().fitTo).toEqual([50, 60, 50, 60]);
    await userEvent.keyboard('{Home}');
    await waitFor(() => expect(rowAt(0)).toHaveFocus());
  });

  it('selects with Ctrl-click and Shift-click on rows', async () => {
    const user = userEvent.setup();
    act(() => useTable.getState().open({ kind: 'layer', id }));
    render(<AttributeTablePanel />);
    const count = () => screen.getByTestId('table-count');
    await user.click(await cell('Lisbon'));
    await user.keyboard('{Control>}');
    await user.click(within(grid()).getByText('Braga'));
    await user.keyboard('{/Control}');
    expect(count()).toHaveTextContent('2 of 3 selected');
    expect(within(grid()).getByText('Porto').closest('[role="row"]')).toHaveAttribute(
      'aria-selected',
      'false',
    );
    // Ctrl-click again removes it.
    await user.keyboard('{Control>}');
    await user.click(within(grid()).getByText('Braga'));
    await user.keyboard('{/Control}');
    expect(count()).toHaveTextContent('1 of 3 selected');
    // Shift-click: the range from the last clicked row (Lisbon).
    await user.click(within(grid()).getByText('Lisbon'));
    await user.keyboard('{Shift>}');
    await user.click(within(grid()).getByText('Braga'));
    await user.keyboard('{/Shift}');
    expect(count()).toHaveTextContent('3 of 3 selected');
    // A plain click selects only that row.
    await user.click(within(grid()).getByText('Porto'));
    expect(count()).toHaveTextContent('1 of 3 selected');
  });

  it('adds a range with Shift-click on checkboxes', async () => {
    const user = userEvent.setup();
    act(() => useTable.getState().open({ kind: 'layer', id }));
    render(<AttributeTablePanel />);
    await cell('Lisbon');
    const box = (n: number) => within(grid()).getByRole('checkbox', { name: `Select record ${n}` });
    await user.click(box(1));
    await user.keyboard('{Shift>}');
    await user.click(box(3));
    await user.keyboard('{/Shift}');
    expect(screen.getByTestId('table-count')).toHaveTextContent('3 of 3 selected');
    expect(box(2)).toBeChecked();
    expect(box(3)).toBeChecked(); // the Shift-clicked box itself stays ticked
  });

  it('selects ranges with Shift+arrows and everything with Ctrl+A', async () => {
    act(() => useTable.getState().open({ kind: 'layer', id }));
    render(<AttributeTablePanel />);
    await cell('Lisbon');
    const rowAt = (pos: number) => grid().querySelector(`[data-pos="${pos}"]`) as HTMLElement;
    const count = () => screen.getByTestId('table-count');
    act(() => rowAt(0).focus());
    await userEvent.keyboard('{Shift>}{ArrowDown}{/Shift}');
    expect(count()).toHaveTextContent('2 of 3 selected');
    await userEvent.keyboard('{Shift>}{ArrowDown}{/Shift}');
    expect(count()).toHaveTextContent('3 of 3 selected');
    // Back up: the range shrinks to the anchor's side.
    await userEvent.keyboard('{Shift>}{ArrowUp}{/Shift}');
    expect(count()).toHaveTextContent('2 of 3 selected');
    expect(rowAt(2)).toHaveAttribute('aria-selected', 'false');
    // Clear, then Ctrl+A.
    act(() => useTable.getState().clear(`layer:${id}`));
    await waitFor(() => expect(rowAt(1)).toHaveFocus());
    await userEvent.keyboard('{Control>}a{/Control}');
    expect(count()).toHaveTextContent('3 of 3 selected');
  });

  it('aligns number columns right and announces the count', async () => {
    act(() => useTable.getState().open({ kind: 'layer', id }));
    render(<AttributeTablePanel />);
    await cell('Lisbon');
    expect(screen.getByRole('button', { name: 'pop' })).toHaveClass('justify-end');
    expect(screen.getByRole('button', { name: 'name' })).not.toHaveClass('justify-end');
    expect(screen.getByTestId('table-count')).toHaveAttribute('role', 'status');
    expect(screen.getByRole('grid')).toHaveAccessibleName('Cities');
  });

  it('closes the tab when its layer is removed', async () => {
    act(() => useTable.getState().open({ kind: 'layer', id }));
    render(<AttributeTablePanel />);
    await cell('Lisbon');
    act(() => useComposer.getState().removeLayer(id));
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getByText(/Click the table icon/)).toBeInTheDocument();
  });
});
