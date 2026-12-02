import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LayerField } from '@/data/fields';
import { dataLayers } from '@/map/styleDoc';
import type { VectorStyleLayer as DataStyleLayer } from '@/map/types';
import { FONT_GIS_CDN, FONT_GIS_VERSION, type FontGisCatalogue } from '@/symbology/fontGis';
import { markerOf, withMarker } from '@/symbology/markers';
import { exportSymbology } from '@/symbology/symbologyFile';

import { checkMarker, type MarkerStatus } from './api';
import { useComposer } from './composerSlice';
import { MarkerUrlField, PointSymbolSection } from './MarkerControls';
import { addTestLayer, defaultStyleLayer } from '@/test/layers';
import { SymbologyFileActions } from './SymbologyFileActions';

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api')>()),
  checkMarker: vi.fn(),
}));
const check = vi.mocked(checkMarker);

const PIN = 'https://img.example.org/pin.svg';
const PRIVATE = 'https://img.example.org/private.png';

function status(url: string, over: Partial<MarkerStatus> = {}): MarkerStatus {
  return { url, state: 'ok', message: null, width: 32, height: 32, ...over };
}

function answer(url: string): MarkerStatus {
  return url === PRIVATE
    ? status(url, {
        state: 'failed',
        message: 'the server asks for a login: the image is not public (HTTP 403)',
      })
    : status(url);
}

function current(): DataStyleLayer {
  return dataLayers(useComposer.getState().style)[0] as DataStyleLayer;
}

beforeEach(() => {
  check.mockReset();
  check.mockImplementation(async (url) => answer(url));
  useComposer.getState().newMap();
  addTestLayer({ id: 'b', title: 'Trees', geom_type: 'Point' });
  useComposer.temporal.getState().clear();
});

describe('MarkerUrlField', () => {
  it('takes an address only once the browser could load it', async () => {
    const onValid = vi.fn();
    render(<MarkerUrlField value="" onValid={onValid} label="Image address" />);
    await userEvent.type(screen.getByLabelText('Image address'), PIN);
    expect(screen.getByText('Check the address to use it.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Check' }));

    expect(check).toHaveBeenCalledWith(PIN, expect.anything());
    expect(onValid).toHaveBeenCalledWith(PIN);
    expect(await screen.findByText(/Public image, ready to use/)).toHaveTextContent('32 × 32');
  });

  it('explains why an address is refused', async () => {
    const onValid = vi.fn();
    render(<MarkerUrlField value="" onValid={onValid} label="Image address" />);
    await userEvent.type(screen.getByLabelText('Image address'), `${PRIVATE}{Enter}`);
    expect(await screen.findByText(/not public \(HTTP 403\)/)).toBeInTheDocument();
    expect(onValid).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Image address')).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('PointSymbolSection', () => {
  /** Like the style panel: re-renders with the store's layer. */
  function Live() {
    const sl = useComposer((st) => dataLayers(st.style)[0] as DataStyleLayer);
    return <PointSymbolSection styleLayer={sl} />;
  }

  it('switches a point layer to a checked image and back to circles', async () => {
    render(<Live />);
    await userEvent.click(screen.getByRole('radio', { name: 'Image URL' }));
    // Nothing changes until an address passes the check.
    expect(markerOf(current())).toBeNull();
    await userEvent.type(screen.getByLabelText('Image address (URL)'), `${PIN}{Enter}`);
    await waitFor(() => expect(markerOf(current())).toEqual({ url: PIN, size: 24 }));

    const size = screen.getByLabelText('Image size');
    await userEvent.tripleClick(size);
    await userEvent.keyboard('40');
    expect(markerOf(current())?.size).toBe(40);

    await userEvent.click(screen.getByRole('switch', { name: 'Show overlapping symbols' }));
    expect(markerOf(current())?.allow_overlap).toBe(false);

    await userEvent.click(screen.getByRole('radio', { name: 'Circle' }));
    expect(markerOf(current())).toBeNull();
  });

  it('picks a font-gis icon from the library, tinted, with a halo option', async () => {
    const catalogue: FontGisCatalogue = {
      version: FONT_GIS_VERSION,
      icons: [
        { name: 'poi', theme: 'poi', search: ['pin'], path: 'svg/poi/uEA16-poi.svg' },
        { name: 'tree', theme: 'misc', search: [], path: 'svg/misc/uEB00-tree.svg' },
      ],
    };
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify(catalogue)));
    try {
      render(<Live />);
      await userEvent.click(screen.getByRole('radio', { name: 'Icon' }));
      const dialog = await screen.findByRole('dialog');
      const grid = await within(dialog).findByRole('list', { name: 'Icons' });
      expect(within(grid).getAllByRole('button')).toHaveLength(2);
      await userEvent.type(within(dialog).getByLabelText('Search icons'), 'pin');
      expect(within(grid).getAllByRole('button')).toHaveLength(1);
      await userEvent.click(within(grid).getByRole('button', { name: 'Poi' }));

      const url = FONT_GIS_CDN + 'svg/poi/uEA16-poi.svg';
      expect(markerOf(current())).toEqual({ url, size: 24 });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByTestId('icon-controls')).toHaveTextContent('Poi');

      // The default halo is on; switching it off stores null.
      await userEvent.click(screen.getByRole('switch', { name: 'Draw a halo around the icon' }));
      expect(markerOf(current())?.halo).toBeNull();
    } finally {
      fetchMock.mockRestore();
    }
  });
});

describe('importing a style with images', () => {
  const FIELDS: LayerField[] = [
    { name: 'species', label: null, type: 'string', data_type: 'text' },
  ];

  async function importStyle(images: string[]) {
    let src = withMarker(defaultStyleLayer({ id: 'a', title: 'A', geom_type: 'Point' }), {
      url: images[0] as string,
      size: 24,
    });
    if (images[1]) {
      src = {
        ...src,
        metadata: {
          texugo_map_creator: {
            ...src.metadata.texugo_map_creator,
            renderer: {
              type: 'categorized',
              field: 'species',
              ramp: 'Set1',
              categories: [{ value: 'oak', color: '#ff0000', image: images[1] }],
              other_color: '#cccccc',
            },
          },
        },
      } as DataStyleLayer;
    }
    const file = new File([JSON.stringify(exportSymbology(src, 'A'))], 'style.json');
    render(<SymbologyFileActions styleLayer={current()} title="Trees" fields={FIELDS} />);
    await userEvent.upload(screen.getByLabelText('Symbology file to import'), file);
    return screen.findByRole('dialog');
  }

  it('checks every image before the style can be applied', async () => {
    const dialog = await importStyle([PIN]);
    const apply = within(dialog).getByRole('button', { name: 'Apply style' });
    const checks = within(dialog).getByTestId('image-checks');
    await waitFor(() => expect(checks).toHaveTextContent('Public image'));
    expect(apply).toBeEnabled();
    await userEvent.click(apply);
    expect(markerOf(current())).toEqual({ url: PIN, size: 24 });
  });

  it('blocks the import while an image is not public', async () => {
    const dialog = await importStyle([PIN, PRIVATE]);
    await waitFor(() =>
      expect(within(dialog).getByTestId('image-checks')).toHaveTextContent('HTTP 403'),
    );
    expect(within(dialog).getByRole('button', { name: 'Apply style' })).toBeDisabled();
    expect(check.mock.calls.map((c) => c[0]).sort()).toEqual([PIN, PRIVATE].sort());
  });
});
