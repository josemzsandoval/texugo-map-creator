import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, onTestFinished } from 'vitest';

import { SCHEMA_URL } from '@/document/meta';
import { validateDocument } from '@/document/validate';
import { currentRoute } from '@/router';
import { DATA_EXAMPLES } from '@/sources/examples';
import { parseSymbologyFile } from '@/symbology/symbologyFile';

import { DocsPage } from './DocsPage';
import {
  DECK_DOCUMENT,
  MAP_SCHEMA_ID,
  MINIMAL_DOCUMENT,
  SYMBOLOGY_EXAMPLE,
  SYMBOLOGY_SCHEMA_ID,
} from './docsExamples';

describe('documentation examples', () => {
  it('the example maps open without errors', () => {
    for (const doc of [MINIMAL_DOCUMENT, DECK_DOCUMENT]) {
      const r = validateDocument(structuredClone(doc));
      expect(r.errors).toEqual([]);
      expect(r.warnings).toEqual([]);
      expect(r.style).not.toBeNull();
    }
  });

  it('accepts "$schema" at the top of a map document', () => {
    const r = validateDocument({ $schema: MAP_SCHEMA_ID, version: 8, sources: {}, layers: [] });
    expect(r.errors).toEqual([]);
  });

  it('the example symbology file parses', () => {
    const r = parseSymbologyFile(JSON.stringify(SYMBOLOGY_EXAMPLE));
    expect(r).toMatchObject({ ok: true });
  });

  it('names the schemas by the $id they declare', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    for (const id of [MAP_SCHEMA_ID, SYMBOLOGY_SCHEMA_ID]) {
      const file = resolve(__dirname, '../../../public/schemas', id.split('/').pop() as string);
      expect(JSON.parse(readFileSync(file, 'utf8')).$id).toBe(id);
    }
  });
});

describe('documentation page', () => {
  beforeEach(() => {
    window.location.hash = '#/docs';
  });

  it('shows every section and links to the schemas', () => {
    render(<DocsPage />);
    expect(screen.getByRole('heading', { level: 1, name: 'Documentation' })).toBeVisible();
    for (const name of [
      'What Texugo Map Creator is',
      'Example data',
      'The map document',
      'The JSON Schemas',
      'Opening a map',
      'Using the map in another MapLibre viewer',
      'Symbology files',
    ]) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
    }
    const links = screen.getAllByRole('link', { name: /Open the schema/ });
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      SCHEMA_URL,
      './schemas/texugo-map-creator-symbology-v1.schema.json',
    ]);
    expect(screen.getByTestId('docs-author')).toHaveAttribute(
      'href',
      'https://github.com/josemzsandoval',
    );
    // Identifiers are rendered as code, not left as {{slots}}.
    const text = document.body.textContent ?? '';
    expect(text).not.toContain('{{');
    expect(text).not.toContain('\u0000');
  });

  it('shows the release version, linked to its notes', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const { version } = JSON.parse(
      readFileSync(resolve(__dirname, '../../../package.json'), 'utf8'),
    ) as { version: string };
    render(<DocsPage />);
    const link = screen.getByTestId('app-version');
    expect(link).toHaveTextContent(`v${version}`);
    expect(link).toHaveAttribute(
      'href',
      `https://github.com/josemzsandoval/texugo-map-creator/releases/tag/v${version}`,
    );
  });

  it('lists the example data with its source', () => {
    render(<DocsPage />);
    expect(
      screen.getAllByRole('link', { name: 'Data source' }).map((a) => a.getAttribute('href')),
    ).toEqual(DATA_EXAMPLES.map((e) => e.sourceUrl));
    for (const { url } of DATA_EXAMPLES) expect(screen.getByText(url)).toBeInTheDocument();
  });

  it('scrolls to a section without leaving the page', async () => {
    const calls: string[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      calls.push(this.id);
    };
    onTestFinished(() => {
      Element.prototype.scrollIntoView = original;
    });
    render(<DocsPage />);
    const toc = screen.getByRole('navigation', { name: 'On this page' });
    await userEvent.click(
      Array.from(toc.querySelectorAll('button')).find((b) => b.textContent === 'Opening a map')!,
    );
    expect(calls).toEqual(['docs-open']);
    expect(currentRoute()).toBe('docs');
  });
});
