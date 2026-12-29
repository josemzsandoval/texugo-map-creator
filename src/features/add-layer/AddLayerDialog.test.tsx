import { readFileSync } from 'node:fs';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useToastStore } from '@/components/ui/toastStore';
import { mapMetaOf } from '@/document/meta';
import { useComposer } from '@/features/composer/composerSlice';
import { SourceKindBadge } from '@/features/composer/SourceKindBadge';
import { DATA_EXAMPLES } from '@/sources/examples';
import { makeTiff, worldTags } from '@/test/tiff';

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

describe('examples', () => {
  const urlOf = (format: string) => DATA_EXAMPLES.find((e) => e.format === format)!.url;
  const use = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
  const openTab = (name: string) => userEvent.click(screen.getByRole('tab', { name }));

  it('fills in the form, links to the source, and adds the data', async () => {
    const fetched: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      fetched.push(url);
      return new Response('latitude,longitude,mag\n1,2,3\n');
    });
    expect(screen.getByRole('link', { name: /^Data source of CSV/ })).toHaveAttribute(
      'href',
      'https://earthquake.usgs.gov/earthquakes/feed/v1.0/csv.php',
    );
    await use(/^Use CSV/);
    expect(screen.getByLabelText('File address')).toHaveValue(urlOf('csv'));
    expect(screen.getByLabelText('File address')).toHaveFocus();
    expect(fetched).toEqual([]);
    await userEvent.click(addButton());
    await waitFor(() =>
      expect(infos()).toMatchObject([
        { title: 'Earthquakes of the past 30 days', url: urlOf('csv'), params: { format: 'csv' } },
      ]),
    );
    expect(fetched).toEqual([urlOf('csv')]);
  });

  it('drops the title of the example when another address is typed, not one the user wrote', async () => {
    const title = screen.getByLabelText('Title (optional)');
    const url = screen.getByLabelText('File address');
    await use(/^Use KML/);
    expect(title).toHaveValue('Earthquakes of the past week');
    await userEvent.type(url, 'x');
    expect(title).toHaveValue('');
    await use(/^Use KML/);
    await userEvent.type(title, '!');
    await userEvent.type(url, 'x');
    expect(title).toHaveValue('Earthquakes of the past week!');
  });

  it('reads a raster example', async () => {
    const tiff = makeTiff([
      { width: 4, height: 4, tile: 16, value: (r, c) => r * 4 + c, tags: worldTags(4) },
    ]);
    const bytes = new Uint8Array(tiff);
    vi.stubGlobal('fetch', async (_: string, init?: RequestInit) => {
      const range = new Headers(init?.headers).get('Range') ?? 'bytes=0-';
      const [from = 0, to = bytes.length - 1] = (range.match(/\d+/g) ?? []).map(Number);
      const part = bytes.slice(from, to + 1);
      return new Response(part, {
        status: 206,
        headers: {
          'Content-Range': `bytes ${from}-${from + part.length - 1}/${bytes.length}`,
        },
      });
    });
    await openTab('Raster / WMS');
    await use('GeoTIFF / COG');
    await use(/^Use Satellite image/);
    await userEvent.click(screen.getByRole('button', { name: 'Read the file' }));
    expect(await screen.findByRole('button', { name: 'Add layer' })).toBeEnabled();
    expect(screen.getByLabelText('Title (optional)')).toHaveValue(
      'Satellite image of Lisboa (Sentinel-2)',
    );
  });

  it('stops raster tiles at their last zoom', async () => {
    await openTab('Raster / WMS');
    await use('XYZ tiles');
    await use(/^Use Blue Marble/);
    await userEvent.click(addButton());
    await waitFor(() => expect(infos()).toMatchObject([{ kind: 'raster-xyz' }]));
    const sources = Object.values(useComposer.getState().style.sources);
    expect(sources).toContainEqual(
      expect.objectContaining({ tiles: [urlOf('raster-xyz')], maxzoom: 8 }),
    );
  });

  it('forgets the zoom and layers of an example with its address, not what the user set', async () => {
    const zoom = () => screen.getByLabelText('Max zoom of the tiles');
    await openTab('Raster / WMS');
    await use('XYZ tiles');
    await use(/^Use Blue Marble/);
    expect(zoom()).toHaveValue(8);
    await userEvent.type(screen.getByLabelText('Tile URL template'), 'x');
    expect(zoom()).toHaveValue(22);
    await use(/^Use Blue Marble/);
    await userEvent.clear(zoom());
    await userEvent.type(zoom(), '7');
    await userEvent.type(screen.getByLabelText('Tile URL template'), 'x');
    expect(zoom()).toHaveValue(7);

    await openTab('Vector tiles');
    await use('XYZ template');
    await use(/^Use Countries/);
    expect(screen.getAllByLabelText('Source layer name')).toHaveLength(3);
    await userEvent.type(screen.getByLabelText('Tile URL template'), 'x');
    expect(screen.getByLabelText('Source layer name')).toHaveValue('');
    expect(zoom()).toHaveValue(14);
  });

  it('picks the layer the example is about, and the first of another service', async () => {
    const wanted = 'gebiedsindelingen:provincie_gegeneraliseerd';
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(
          `<WFS_Capabilities version="2.0.0">${['first', wanted]
            .map((n) => `<FeatureType><Name>${n}</Name></FeatureType>`)
            .join('')}</WFS_Capabilities>`,
        ),
    );
    await openTab('Feature services');
    await use('WFS');
    await use(/^Use Provinces/);
    await userEvent.click(screen.getByRole('button', { name: 'List layers' }));
    expect(await screen.findByRole('radio', { name: wanted })).toBeChecked();
    await userEvent.type(screen.getByLabelText('Service address'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'List layers' }));
    expect(await screen.findByRole('radio', { name: 'first' })).toBeChecked();
  });
});

describe('ArcGIS services', () => {
  const list = () => userEvent.click(screen.getByRole('button', { name: 'List layers' }));
  const layer = (id: number, name: string) => ({ id, name, type: 'Feature Layer' });

  it('adds the chosen layers of a map service', async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json({ capabilities: 'Map', layers: [layer(0, 'Roads'), layer(1, 'Rivers')] }),
    );
    await userEvent.click(screen.getByRole('tab', { name: 'Raster / WMS' }));
    await userEvent.click(screen.getByRole('button', { name: 'ArcGIS MapServer' }));
    await userEvent.type(
      screen.getByLabelText('Service address'),
      'https://a.test/rest/services/Base/MapServer',
    );
    await list();
    await userEvent.click(await screen.findByRole('checkbox', { name: /Roads/ }));
    await userEvent.click(addButton());
    await waitFor(() =>
      expect(infos()).toMatchObject([
        { kind: 'arcgis-map', title: 'Rivers', params: { layers: '1' } },
      ]),
    );
  });

  it('adds a feature layer, and says that it is not complete', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('returnCountOnly')) return Response.json({ count: 5000 });
      if (!url.includes('/query')) return Response.json({ layers: [layer(0, 'Stops')] });
      return Response.json({
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', geometry: { type: 'Point', coordinates: [1, 2] }, properties: {} },
        ],
        exceededTransferLimit: true,
      });
    });
    await userEvent.click(screen.getByRole('tab', { name: 'Feature services' }));
    await userEvent.click(screen.getByRole('button', { name: 'ArcGIS FeatureServer' }));
    await userEvent.type(
      screen.getByLabelText('Service address'),
      'https://a.test/rest/services/Bus/FeatureServer',
    );
    await list();
    expect(await screen.findByRole('radio', { name: /Stops/ })).toBeChecked();
    await userEvent.click(addButton());
    await waitFor(() =>
      expect(infos()).toMatchObject([{ kind: 'arcgis-feature', title: 'Stops' }]),
    );
    expect(useToastStore.getState().toasts[0]).toMatchObject({
      title: 'Stops was added',
      description: expect.stringContaining('1 of its 5,000') as string,
    });
  });
});
