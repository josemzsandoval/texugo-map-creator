import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';

import { mapTitle, useComposer } from '@/features/composer/composerSlice';
import { dataLayers } from '@/map/styleDoc';
import { currentRoute, routeOf } from '@/router';
import { addTestLayer } from '@/test/layers';

import { EXAMPLES, loadExample } from './examples';
import { HomePage } from './HomePage';

describe('router', () => {
  it('maps hashes to pages', () => {
    expect(routeOf('')).toBe('home');
    expect(routeOf('#/')).toBe('home');
    expect(routeOf('#/map')).toBe('map');
    expect(routeOf('#/map/')).toBe('map');
    expect(routeOf('#/docs')).toBe('docs');
    expect(routeOf('#/docs/')).toBe('docs');
    expect(routeOf('#/docs/schemas')).toBe('docs');
    expect(routeOf('#/docsx')).toBe('home');
    expect(routeOf('#/elsewhere')).toBe('home');
  });
});

describe('examples', () => {
  it('every listed example is a valid document', async () => {
    for (const ex of EXAMPLES) {
      const style = await loadExample(ex.file);
      expect(style.version).toBe(8);
    }
  });
});

describe('home page', () => {
  beforeEach(() => {
    window.location.hash = '#/';
    useComposer.getState().newMap();
  });

  it('shows the logo, the title and the examples', () => {
    render(<HomePage />);
    expect(screen.getByRole('heading', { level: 1, name: 'Texugo Map Creator' })).toBeVisible();
    expect(screen.getByRole('img', { name: /logo/i })).toHaveAttribute('src', './logo.png');
    for (const ex of EXAMPLES) expect(screen.getByText(ex.title)).toBeInTheDocument();
    // An empty map is no draft worth continuing.
    expect(screen.queryByTestId('home-draft')).toBeNull();
  });

  it('links to where the data of the examples comes from', () => {
    render(<HomePage />);
    for (const { label, url } of EXAMPLES.flatMap((ex) => ex.sources)) {
      const link = screen.getByRole('link', { name: label });
      expect(link).toHaveAttribute('href', url);
      expect(link.closest('button')).toBeNull();
    }
    expect(screen.getAllByText('Sample data written for this app')).toHaveLength(2);
  });

  it('starts a new map in the editor', async () => {
    render(<HomePage />);
    await userEvent.click(screen.getByTestId('home-new'));
    expect(currentRoute()).toBe('map');
  });

  it('offers the draft and asks before replacing it', async () => {
    addTestLayer({ id: 'parks', title: 'Parks', geom_type: 'Polygon' });
    useComposer.getState().setTitle('My parks');
    render(<HomePage />);

    expect(screen.getByTestId('home-draft')).toHaveTextContent('My parks, 1 layer');

    await userEvent.click(screen.getByTestId('home-new'));
    expect(await screen.findByText('Start a new map?')).toBeVisible();
    expect(dataLayers(useComposer.getState().style)).toHaveLength(1);
    expect(currentRoute()).toBe('home');

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Start a new map?')).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Continue editing' }));
    expect(currentRoute()).toBe('map');
  });

  it('links to the documentation', () => {
    render(<HomePage />);
    expect(screen.getByTestId('home-docs')).toHaveAttribute('href', '#/docs');
    expect(screen.getByTestId('home-author')).toHaveAttribute(
      'href',
      'https://github.com/josemzsandoval',
    );
  });

  it('shows the release version, linked to its notes', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const { version } = JSON.parse(
      readFileSync(resolve(__dirname, '../../../package.json'), 'utf8'),
    ) as { version: string };
    render(<HomePage />);
    const link = screen.getByTestId('app-version');
    expect(link).toHaveTextContent(`v${version}`);
    expect(link).toHaveAttribute(
      'href',
      `https://github.com/josemzsandoval/texugo-map-creator/releases/tag/v${version}`,
    );
  });

  it('opens an example in the editor', async () => {
    render(<HomePage />);
    await userEvent.click(screen.getByRole('button', { name: /World cities/ }));
    await waitFor(() => expect(currentRoute()).toBe('map'));
    expect(mapTitle(useComposer.getState().style)).toBe('World cities');
  });
});
