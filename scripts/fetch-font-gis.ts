/**
 * Vendors the font-gis icons (pinned release, src/symbology/fontGis.ts) into
 * public/icons/font-gis/: the SVG files, a trimmed catalogue and the licences.
 * Run: npm run icons:font-gis
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import {
  FONT_GIS_ATTRIBUTION,
  FONT_GIS_CATALOGUE,
  FONT_GIS_CDN,
  FONT_GIS_COPYRIGHT,
  FONT_GIS_HOME,
  FONT_GIS_LICENSE_URL,
  FONT_GIS_VERSION,
  type FontGisCatalogue,
  type FontGisIcon,
} from '@/symbology/fontGis';

const OUT = resolve(import.meta.dirname ?? '.', '../public/icons/font-gis');
const LISTING = `https://data.jsdelivr.com/v1/packages/npm/font-gis@${FONT_GIS_VERSION}?structure=flat`;
const LICENSES = ['LICENSE.md', 'LICENSE-CC-BY.md'];

interface Glyph {
  name: string;
  code: number;
  theme: string;
  search?: string;
}

async function text(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

/** The CC BY 4.0 §3(a) attribution notice: creator, copyright, source, licence, changes. */
function notice(): string {
  return [
    '# font-gis: attribution notice',
    '',
    `${FONT_GIS_ATTRIBUTION}.`,
    '',
    `- Title: font-gis ${FONT_GIS_VERSION} (icons and SVG files)`,
    '- Author: Jean-Marc Viglino',
    `- ${FONT_GIS_COPYRIGHT}`,
    `- Source: ${FONT_GIS_HOME} (npm font-gis@${FONT_GIS_VERSION})`,
    `- Licence: Creative Commons Attribution 4.0 International (CC BY 4.0), ${FONT_GIS_LICENSE_URL}`,
    '  The full text is in LICENSE-CC-BY.md; LICENSE.md covers the other parts of font-gis.',
    '- No warranties are given (CC BY 4.0, section 5).',
    '',
    '## Changes',
    '',
    'The SVG files in svg/ are copied unmodified. font-gis.json is a catalogue derived',
    "from the package's metadata (name, theme, search words, path). Texugo Map Creator",
    "draws the icons as single-colour SDF images, tinted with the layer's colour and an",
    'optional halo; that rendering is a change made by Texugo Map Creator, not by the',
    'author, who does not endorse this project.',
    '',
    `Vendored by scripts/fetch-font-gis.ts. Maps store ${FONT_GIS_CDN}svg/… addresses,`,
    'so a published map that uses these icons should credit font-gis as above.',
    '',
  ].join('\n');
}

async function main() {
  const listing = JSON.parse(await text(LISTING)) as { files: { name: string }[] };
  const files = new Set(listing.files.map((f) => f.name.replace(/^\//, '')));
  const meta = JSON.parse(await text(FONT_GIS_CDN + 'font-gis.json')) as {
    glyphs: Record<string, Glyph>;
  };

  const icons: FontGisIcon[] = [];
  for (const g of Object.values(meta.glyphs)) {
    const path = `svg/${g.theme}/u${g.code.toString(16).toUpperCase()}-${g.name}.svg`;
    if (!files.has(path)) {
      console.warn(`skipped ${g.name}: ${path} is not in the package`);
      continue;
    }
    const search = (g.search ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    icons.push({ name: g.name, theme: g.theme, search, path });
  }

  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });

  // A few at a time: the CDN is fast, but be polite.
  const queue = [...icons];
  const worker = async () => {
    for (let icon = queue.shift(); icon; icon = queue.shift()) {
      const svg = await text(FONT_GIS_CDN + icon.path);
      const file = resolve(OUT, icon.path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, svg);
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));

  for (const name of LICENSES) writeFileSync(resolve(OUT, name), await text(FONT_GIS_CDN + name));
  writeFileSync(resolve(OUT, 'NOTICE.md'), notice());

  icons.sort((a, b) => a.theme.localeCompare(b.theme) || a.name.localeCompare(b.name));
  const catalogue: FontGisCatalogue = { version: FONT_GIS_VERSION, icons };
  writeFileSync(resolve(OUT, FONT_GIS_CATALOGUE), JSON.stringify(catalogue) + '\n');
  console.log(`font-gis ${FONT_GIS_VERSION}: ${icons.length} icons → ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
