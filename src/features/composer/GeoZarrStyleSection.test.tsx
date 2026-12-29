import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { RasterSourceSpecification } from 'maplibre-gl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AddLayerDialog } from '@/features/add-layer/AddLayerDialog';
import { validateDocument } from '@/document/validate';
import { dataLayers } from '@/map/styleDoc';
import { geozarrDataset, geozarrSource } from '@/sources/build';
import { parseGeoZarrUrl } from '@/sources/geozarr/url';
import { MemoryZarr, worldAttrs } from '@/test/zarr';

import { exportStyle, useComposer } from './composerSlice';
import { GeoZarrStyleSection } from './GeoZarrStyleSection';
import { defaultVariables } from './geozarrChoice';

let n = 0;
let url = '';

/** Serve a store with bands b02–b04 and a `temp` cube over fetch. */
beforeEach(() => {
  url = `https://data.test/s${n++}.zarr`; // datasets are kept per page: use a new one
  const attributes = {
    'proj:code': 'EPSG:3857',
    'spatial:dimensions': ['y', 'x'],
    ...worldAttrs(4),
  };
  const z = new MemoryZarr(url).group('', attributes);
  for (const [i, b] of ['b02', 'b03', 'b04'].entries()) {
    z.array(b, { shape: [4, 4], names: ['y', 'x'], value: (r) => r * (i + 1) });
  }
  z.array('temp', { shape: [3, 4, 4], names: ['time', 'y', 'x'], value: (t, r) => 100 + t + r });
  z.consolidate();
  vi.stubGlobal('fetch', async (req: Request) => {
    const inside = req.url.startsWith(`${url}/`);
    const body = inside ? z.files.get(req.url.slice(url.length)) : undefined;
    return new Response(body ? new Uint8Array(body) : null, { status: body ? 200 : 404 });
  });
  useComposer.getState().newMap();
});
afterEach(() => vi.unstubAllGlobals());

const show = (ui: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

const specOf = (id: string) =>
  parseGeoZarrUrl(
    (useComposer.getState().style.sources[id] as RasterSourceSpecification).tiles![0],
  );

async function addLayer(variables: string[]): Promise<string> {
  const added = await geozarrSource(await geozarrDataset(url), variables);
  useComposer.getState().addSource(added);
  useComposer.temporal.getState().clear();
  return added.id;
}

describe('adding a GeoZarr layer', () => {
  it('lists the variables and adds an RGB layer', async () => {
    const onOpenChange = vi.fn();
    show(<AddLayerDialog open onOpenChange={onOpenChange} />);
    await userEvent.click(screen.getByRole('tab', { name: /GeoZarr/ }));
    await userEvent.click(screen.getByRole('button', { name: 'GeoZarr' }));
    await userEvent.type(screen.getByLabelText('GeoZarr address'), url);
    await userEvent.click(screen.getByRole('button', { name: 'List variables' }));
    await userEvent.click(await screen.findByRole('button', { name: 'RGB' }));
    expect(screen.getByLabelText('Red')).toHaveValue('b04');
    expect(screen.getByLabelText('Blue')).toHaveValue('b02');
    await userEvent.click(screen.getByRole('button', { name: 'Add layer' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    const [layer] = dataLayers(useComposer.getState().style);
    expect(layer!.type).toBe('raster');
    expect(specOf(layer!.source as string)?.variables).toEqual(['b04', 'b03', 'b02']);
  });

  it('exports a valid style that opens again unchanged', async () => {
    const id = await addLayer(['b04']);
    const doc = JSON.parse(JSON.stringify(exportStyle(useComposer.getState())));
    const r = validateDocument(doc);
    expect(r.errors).toEqual([]);
    expect(r.style!.sources[id]).toEqual(useComposer.getState().style.sources[id]);
    // A plain style (no metadata) with such tiles is recognised too.
    delete doc.metadata;
    for (const l of doc.layers) delete l.metadata;
    const plain = validateDocument(doc).style!.metadata as {
      texugo_map_creator: { sources: Record<string, { kind: string; url: string }> };
    };
    expect(plain.texugo_map_creator.sources[id]).toMatchObject({ kind: 'geozarr', url });
  });

  it('reports data that cannot be read', async () => {
    await expect(geozarrDataset('https://data.test/nothing')).rejects.toThrow('no zarr.json');
  });
});

describe('GeoZarr style section', () => {
  it('changes the variable (with its range) and the position in time, one undo each', async () => {
    const id = await addLayer(['b04']);
    show(<GeoZarrStyleSection sourceId={id} />);
    await userEvent.selectOptions(await screen.findByLabelText('Variable'), 'temp');
    await waitFor(() => expect(specOf(id)?.variables).toEqual(['temp']));
    expect(specOf(id)?.range).toEqual([100, 103]);

    const time = await screen.findByLabelText('Position along time');
    await userEvent.clear(time);
    await userEvent.type(time, '2{Enter}');
    await waitFor(() => expect(specOf(id)?.select).toEqual({ time: 2 }));

    useComposer.temporal.getState().undo();
    expect(specOf(id)?.select).toBeUndefined();
    useComposer.temporal.getState().undo();
    expect(specOf(id)?.variables).toEqual(['b04']);
  });

  it('applies the range when the field is left, and ignores what is not a number', async () => {
    const id = await addLayer(['b04']);
    show(<GeoZarrStyleSection sourceId={id} />);
    const high = await screen.findByLabelText('Highest value');
    await userEvent.clear(high);
    await userEvent.type(high, '7');
    expect(specOf(id)?.range).toEqual([0, 9]);
    await userEvent.tab();
    await waitFor(() => expect(specOf(id)?.range).toEqual([0, 7]));
    const again = screen.getByLabelText('Highest value');
    await userEvent.clear(again);
    await userEvent.tab();
    expect(screen.getByLabelText('Highest value')).toHaveValue(7);
  });
});

describe('defaultVariables', () => {
  it('finds red, green and blue in the same group', () => {
    const names = ['q/b01', 'm/b01', 'm/b02', 'm/b03', 'm/b04'];
    expect(defaultVariables('rgb', names, 'm/b01')).toEqual(['m/b04', 'm/b03', 'm/b02']);
    expect(defaultVariables('rgb', ['a', 'b'], 'a')).toEqual(['a', 'b', 'a']);
    expect(defaultVariables('ramp', names)).toEqual(['q/b01']);
  });
});
