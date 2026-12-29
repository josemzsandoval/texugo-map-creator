import { readFileSync } from 'node:fs';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useToastStore } from '@/components/ui/toastStore';
import { mapMetaOf } from '@/document/meta';
import { useComposer } from '@/features/composer/composerSlice';
import { SourceKindBadge } from '@/features/composer/SourceKindBadge';

import { AddLayerDialog } from './AddLayerDialog';

const infos = () => Object.values(mapMetaOf(useComposer.getState().style).sources ?? {});
const onOpenChange = vi.fn();

beforeEach(() => {
  useComposer.getState().newMap();
  useToastStore.setState({ toasts: [] });
  onOpenChange.mockClear();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AddLayerDialog open onOpenChange={onOpenChange} />
    </QueryClientProvider>,
  );
});
afterEach(() => vi.unstubAllGlobals());

const addButton = () => screen.getByRole('button', { name: 'Add layer' });

describe('vector files', () => {
  it('adds a CSV file, and says what it left out', async () => {
    await userEvent.click(screen.getByRole('button', { name: 'From a file' }));
    await userEvent.upload(
      screen.getByLabelText('File'),
      new File(['lat,lon\n1,2\nx,y\n'], 'places.csv'),
    );
    await userEvent.click(addButton());
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(infos()).toMatchObject([{ title: 'places', params: { format: 'csv' } }]);
    expect(useToastStore.getState().toasts[0]).toMatchObject({
      title: 'places was added',
      description: expect.stringContaining('1 of 2') as string,
    });
    render(<SourceKindBadge info={infos()[0]!} />);
    expect(screen.getByText('CSV')).toBeInTheDocument();
  });

  it('asks for the position columns, and forgets them with another file', async () => {
    await userEvent.click(screen.getByRole('button', { name: 'From a file' }));
    const file = screen.getByLabelText('File');
    await userEvent.upload(file, new File(['a,b\n2,1\n'], 'a.csv'));
    await userEvent.click(addButton());
    await userEvent.selectOptions(await screen.findByLabelText('Longitude (x)'), 'a');
    expect(addButton()).toBeDisabled();
    await userEvent.selectOptions(screen.getByLabelText('Latitude (y)'), 'b');
    expect(addButton()).toBeEnabled();
    await userEvent.upload(file, new File(['c,d\n2,1\n'], 'b.csv'));
    expect(screen.queryByLabelText('Longitude (x)')).not.toBeInTheDocument();
    await userEvent.click(addButton());
    await userEvent.selectOptions(await screen.findByLabelText('Longitude (x)'), 'c');
    await userEvent.selectOptions(screen.getByLabelText('Latitude (y)'), 'd');
    await userEvent.click(addButton());
    await waitFor(() => expect(infos()).toMatchObject([{ title: 'b', extent: [2, 1, 2, 1] }]));
  });

  it('copies other formats from a URL, but links to GeoJSON', async () => {
    vi.stubGlobal('fetch', async (_: string, init?: RequestInit) =>
      init?.method === 'HEAD'
        ? new Response(null)
        : init
          ? new Response('{"type":"Point","coordinates":[1,2]}')
          : new Response('lat,lon\n1,2\n'),
    );
    const url = screen.getByLabelText('File address');
    const threshold = 'Large dataset threshold (features)';
    await userEvent.type(url, 'https://a.test/x.csv');
    expect(screen.queryByLabelText(threshold)).not.toBeInTheDocument();
    await userEvent.click(addButton());
    await waitFor(() => expect(infos()).toMatchObject([{ kind: 'geojson-file', title: 'x' }]));

    await userEvent.clear(url);
    await userEvent.type(url, 'https://a.test/data');
    expect(screen.getByLabelText(threshold)).toBeInTheDocument();
    await userEvent.click(addButton());
    await waitFor(() => expect(infos()[1]).toMatchObject({ kind: 'geojson-url', title: 'data' }));

    await userEvent.selectOptions(screen.getByLabelText('Format'), 'convert');
    await userEvent.click(addButton());
    await waitFor(() => expect(infos()[2]).toMatchObject({ kind: 'geojson-file', title: 'data' }));
  });

  it('reads FlatGeobuf by parts from a URL', async () => {
    const bytes = new Uint8Array(readFileSync('src/test/fgb/grid.fgb'));
    vi.stubGlobal('fetch', async (_: string, init: { headers: { Range: string } }) => {
      const [from = 0, to = 0] = init.headers.Range.match(/\d+/g)?.map(Number) ?? [];
      return new Response(bytes.slice(from, to + 1), { status: 206 });
    });
    await userEvent.type(screen.getByLabelText('File address'), 'https://a.test/dialog.fgb');
    expect(screen.getByText(/Only the parts in view are read/)).toBeInTheDocument();
    await userEvent.click(addButton());
    await waitFor(() =>
      expect(infos()).toMatchObject([{ kind: 'flatgeobuf', title: 'dialog', feature_count: 64 }]),
    );
  });
});
