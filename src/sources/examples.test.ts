import { describe, expect, it } from 'vitest';

import { SOURCE_KINDS } from '@/document/meta';

import { DATA_EXAMPLES } from './examples';
import { formatOfUrl, VECTOR_FORMATS } from './vector/formats';

const FILES = ['geojson', ...Object.keys(VECTOR_FORMATS)];

describe('example data', () => {
  it('covers every kind of source and every file format', () => {
    // GeoJSON by URL is 'geojson'; a local file has no address.
    const kinds = SOURCE_KINDS.filter((k) => !k.startsWith('geojson-'));
    const formats = new Set<string>(DATA_EXAMPLES.map((e) => e.format));
    for (const f of [...kinds, ...FILES]) expect(formats).toContain(f);
  });

  it('links to the data and its source over https', () => {
    for (const { url, sourceUrl } of DATA_EXAMPLES) {
      expect(url).toMatch(/^https:/);
      expect(sourceUrl).toMatch(/^https:/);
    }
    expect(new Set(DATA_EXAMPLES.map((e) => e.url)).size).toBe(DATA_EXAMPLES.length);
  });

  it('names the format its address suggests', () => {
    for (const { format, url } of DATA_EXAMPLES.filter((e) => FILES.includes(e.format))) {
      expect(formatOfUrl(url)).toBe(format);
    }
  });
});
