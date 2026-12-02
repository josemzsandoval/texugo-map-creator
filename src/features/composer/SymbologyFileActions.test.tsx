import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LayerField } from '@/data/fields';
import { useToastStore } from '@/components/ui/toastStore';
import { dataLayers } from '@/map/styleDoc';
import type { VectorStyleLayer as DataStyleLayer } from '@/map/types';
import { applyRenderer, type CategorizedRenderer } from '@/symbology/renderers';
import { exportSymbology } from '@/symbology/symbologyFile';

import { useComposer } from './composerSlice';
import { addTestLayer, defaultStyleLayer } from '@/test/layers';
import { SymbologyFileActions } from './SymbologyFileActions';

const FIELDS: LayerField[] = [{ name: 'species', label: null, type: 'string', data_type: 'text' }];

const CAT: CategorizedRenderer = {
  type: 'categorized',
  field: 'species',
  ramp: 'Set1',
  categories: [{ value: 'oak', color: '#e41a1c' }],
  other_color: '#cccccc',
};

function current(): DataStyleLayer {
  return dataLayers(useComposer.getState().style)[0] as DataStyleLayer;
}

function renderActions() {
  return render(<SymbologyFileActions styleLayer={current()} title="Trees" fields={FIELDS} />);
}

function jsonFile(data: unknown, name = 'style.json') {
  return new File([JSON.stringify(data)], name, { type: 'application/json' });
}

function editor(): HTMLTextAreaElement {
  return screen.getByRole('textbox', { name: 'Style JSON' }) as HTMLTextAreaElement;
}

/** Replace the editor's JSON. */
function edit(fn: (json: Record<string, unknown>) => unknown) {
  const json = JSON.parse(editor().value);
  fireEvent.change(editor(), { target: { value: JSON.stringify(fn(json), null, 2) } });
}

async function importFile(data: unknown) {
  renderActions();
  await userEvent.upload(screen.getByLabelText('Symbology file to import'), jsonFile(data));
  return screen.findByRole('dialog');
}

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.readAsText(blob);
  });
}

describe('SymbologyFileActions', () => {
  beforeEach(() => {
    useComposer.getState().newMap();
    addTestLayer({ id: 'b', title: 'Trees', geom_type: 'Point' });
    useComposer.temporal.getState().clear();
    useToastStore.setState({ toasts: [] });
  });
  afterEach(() => vi.restoreAllMocks());

  it('imports a file onto the layer as one undo step', async () => {
    const before = current();
    const src = applyRenderer(defaultStyleLayer({ id: 'a', title: 'A', geom_type: 'Point' }), CAT);
    const dialog = await importFile(exportSymbology(src, 'A'));

    // Nothing changes until the import is confirmed.
    expect(current()).toBe(before);
    expect(within(dialog).getByTestId('symbology-summary')).toHaveTextContent(
      'Categorized by species',
    );
    expect(editor().value).toContain('"other_color": "#cccccc"');
    // The current legend next to the imported one.
    expect(within(dialog).getByTestId('preview-before')).toHaveTextContent('All features');
    expect(within(dialog).getByTestId('preview-after')).toHaveTextContent('oak');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Apply style' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(current().metadata.texugo_map_creator.renderer).toMatchObject({ type: 'categorized' });
    expect(useToastStore.getState().toasts[0]).toMatchObject({ tone: 'success' });

    useComposer.temporal.getState().undo();
    expect(current()).toEqual(before);
  });

  it('applies the edited JSON, with the previews following the edits', async () => {
    const src = applyRenderer(defaultStyleLayer({ id: 'a', title: 'A', geom_type: 'Point' }), CAT);
    const dialog = await importFile(exportSymbology(src, 'A'));

    edit((j) => {
      const r = (j.symbology as { renderer: CategorizedRenderer }).renderer;
      r.categories = [{ value: 'maple', color: '#00ff00' }];
      return j;
    });
    expect(dialog).toHaveTextContent('Edited');
    await waitFor(() =>
      expect(within(dialog).getByTestId('preview-after')).toHaveTextContent('maple'),
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Apply style' }));

    expect(current().metadata.texugo_map_creator.renderer).toMatchObject({
      categories: [{ value: 'maple', color: '#00ff00' }],
    });
  });

  it('blocks Apply while the edited JSON is invalid, and can discard the edits', async () => {
    const src = defaultStyleLayer({ id: 'a', title: 'A', geom_type: 'Point' });
    const dialog = await importFile(exportSymbology(src, 'A'));
    const apply = within(dialog).getByRole('button', { name: 'Apply style' });
    expect(apply).toBeEnabled();

    fireEvent.change(editor(), {
      target: { value: editor().value.replace('"version": 1', '"version": "x"') },
    });
    expect(apply).toBeDisabled();
    expect(editor()).toHaveAttribute('aria-invalid', 'true');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('version');

    fireEvent.change(editor(), { target: { value: '{ not json' } });
    expect(apply).toBeDisabled();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Discard edits' }));
    expect(apply).toBeEnabled();
    expect(dialog).not.toHaveTextContent('Edited');
  });

  it('can fix the geometry of a file in the editor', async () => {
    const src = defaultStyleLayer({ id: 'a', title: 'A', geom_type: 'Polygon' });
    const dialog = await importFile(exportSymbology(src, 'A'));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/polygons.*points/);
    const apply = within(dialog).getByRole('button', { name: 'Apply style' });
    expect(apply).toBeDisabled();

    edit((j) => {
      (j.source as { geometry: string }).geometry = 'point';
      (j.symbology as { stroke: unknown; paint: unknown }).stroke = null;
      (j.symbology as { paint: unknown }).paint = {};
      return j;
    });
    expect(apply).toBeEnabled();
  });

  it('shows why an invalid file is refused', async () => {
    await importFile({ format: 'texugo-map-creator/symbology', version: 1, source: {} });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("This file can't be imported.");
    expect(alert).toHaveTextContent('source.geometry');
    expect(editor().value).toContain('"source": {}');
    expect(screen.getByRole('button', { name: 'Apply style' })).toBeDisabled();
  });

  it('downloads the edited JSON on export', async () => {
    let blob: Blob | null = null;
    Object.assign(URL, {
      createObjectURL: vi.fn((b: Blob) => {
        blob = b;
        return 'blob:x';
      }),
      revokeObjectURL: vi.fn(),
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderActions();
    await userEvent.click(screen.getByRole('button', { name: 'Export style' }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('trees.symbology.json');
    expect(editor().value).toContain('"format": "texugo-map-creator/symbology"');
    expect(within(dialog).getByTestId('preview-before')).toBeInTheDocument();

    edit((j) => {
      (j.symbology as { renderer: unknown }).renderer = { type: 'simple', color: '#123456' };
      return j;
    });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Download' }));

    expect(click).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const saved = JSON.parse(await readBlob(blob as unknown as Blob));
    expect(saved.symbology.renderer).toEqual({ type: 'simple', color: '#123456' });
  });

  it('does not export invalid JSON', async () => {
    renderActions();
    await userEvent.click(screen.getByRole('button', { name: 'Export style' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(editor(), { target: { value: '{' } });
    expect(within(dialog).getByRole('button', { name: 'Download' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Copy' })).toBeDisabled();
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'This JSON is not a valid style.',
    );
  });
});
