import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { DECK_LAYER_TYPES } from '@/deck/types';

import { compileStyle } from './compile';
import { SOURCE_KINDS } from './meta';
import { validateDocument } from './validate';

const root = resolve(__dirname, '../..');
const schema = JSON.parse(
  readFileSync(resolve(root, 'public/schemas/texugo-map-creator-v1.schema.json'), 'utf8'),
);

describe('published JSON Schema', () => {
  it('lists the same deck.gl layer types and source kinds as the app', () => {
    expect(schema.$defs.deckLayer.properties.type.enum).toEqual([...DECK_LAYER_TYPES]);
    expect(schema.$defs.sourceInfo.properties.kind.enum).toEqual([...SOURCE_KINDS]);
    expect(schema.$defs.mapMeta.properties.schema_version.const).toBe(1);
  });

  it.each(readdirSync(resolve(root, 'public/schemas')).filter((f) => f.endsWith('.schema.json')))(
    '%s has an absolute $id that names the file',
    (file) => {
      const s = JSON.parse(readFileSync(resolve(root, 'public/schemas', file), 'utf8'));
      expect(s.$id).toBe(
        `https://raw.githubusercontent.com/josemzsandoval/texugo-map-creator/main/public/schemas/${file}`,
      );
    },
  );
});

describe('examples', () => {
  const dir = resolve(root, 'examples');
  for (const name of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    it(`${name} validates and round-trips`, () => {
      const json = JSON.parse(readFileSync(resolve(dir, name), 'utf8'));
      const r = validateDocument(json);
      expect(r.errors).toEqual([]);
      expect(compileStyle(r.style!)).toEqual(json);
    });
  }
});
