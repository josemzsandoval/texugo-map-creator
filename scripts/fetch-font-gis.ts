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
  FONT_GIS_HOME,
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
  writeFileSync(
    resolve(OUT, 'NOTICE.md'),
    `# font-gis\n\n${FONT_GIS_ATTRIBUTION}.\n\nSource: ${FONT_GIS_HOME} (npm font-gis@${FONT_GIS_VERSION}).\n` +
      `The icons are licensed under CC BY 4.0 (LICENSE-CC-BY.md); see LICENSE.md for the other parts.\n` +
      `Vendored by scripts/fetch-font-gis.ts; maps store ${FONT_GIS_CDN}svg/… addresses.\n`,
  );

  icons.sort((a, b) => a.theme.localeCompare(b.theme) || a.name.localeCompare(b.name));
  const catalogue: FontGisCatalogue = { version: FONT_GIS_VERSION, icons };
  writeFileSync(resolve(OUT, FONT_GIS_CATALOGUE), JSON.stringify(catalogue) + '\n');
  console.log(`font-gis ${FONT_GIS_VERSION}: ${icons.length} icons → ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
