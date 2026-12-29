/** Points from a table: CSV, TSV and the semicolon variant with decimal commas. */
import Papa from 'papaparse';

import i18n from '@/i18n';

import { SourceError } from '../error';
import { QuestionError, type Answers, type Parsed } from './model';
import { columnReader, decodeText } from './text';

// In order of preference: the clearest names first.
const LON = ['longitude', 'longitud', 'lon', 'lng', 'long', 'decimallongitude', 'xlongitude'];
const LAT = ['latitude', 'latitud', 'lat', 'decimallatitude', 'ylatitude'];
const X = ['x', 'xcoord', 'coordx', 'coordenadax', 'pointx'];
const Y = ['y', 'ycoord', 'coordy', 'coordenaday', 'pointy'];

const plainName = (s: string) =>
  s
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** The columns that hold longitude and latitude, by their names; null when not clear. */
export function positionColumns(columns: string[]): { lon: string; lat: string } | null {
  const plain = columns.map(plainName);
  const find = (names: string[]) => {
    for (const n of names) {
      const i = plain.indexOf(n);
      if (i >= 0) return columns[i];
    }
    return undefined;
  };
  for (const [a, b] of [
    [LON, LAT],
    [X, Y],
  ] as const) {
    const lon = find(a);
    const lat = find(b);
    if (lon !== undefined && lat !== undefined) return { lon, lat };
  }
  return null;
}

/** Column names, without blanks or repeats. */
function namesOf(header: string[]): string[] {
  const used = new Set<string>();
  return header.map((h, i) => {
    const base = h.trim() || `column_${i + 1}`;
    let name = base;
    for (let n = 2; used.has(name); n++) name = `${base}_${n}`;
    used.add(name);
    return name;
  });
}

/** Degrees with a decimal point or comma; NaN for anything else. */
function degrees(text: string): number {
  const s = text.trim().replace(/°$/, '').replace(',', '.');
  return s ? Number(s) : NaN;
}

export function readCsv(bytes: Uint8Array, answers: Answers): Parsed {
  // Excel can name the separator on a line of its own.
  let text = decodeText(bytes).replace(/^\ufeff/, '');
  const named = /^"?sep=(.)"?\r?\n/i.exec(text);
  if (named) text = text.slice(named[0].length);
  const { data, meta } = Papa.parse<string[]>(text, {
    skipEmptyLines: 'greedy',
    delimitersToGuess: [',', ';', '\t', '|'],
    ...(named ? { delimiter: named[1] } : {}),
  });
  const [header, ...rows] = data;
  if (!header || header.length < 2 || !rows.length) {
    throw new SourceError(
      i18n.t('This is not a table with a header row and at least two columns.'),
    );
  }
  const columns = namesOf(header);
  const { lon, lat } = answers;
  const position = lon !== undefined && lat !== undefined ? { lon, lat } : positionColumns(columns);
  const x = position ? columns.indexOf(position.lon) : -1;
  const y = position ? columns.indexOf(position.lat) : -1;
  if (x < 0 || y < 0) throw new QuestionError({ kind: 'columns', columns });

  const readers = columns.map((_, i) =>
    columnReader(
      rows.map((r) => (r[i] ?? '').trim()),
      meta.delimiter !== ',',
    ),
  );
  return {
    format: 'csv',
    features: rows.map((row) => {
      const properties: Record<string, unknown> = {};
      columns.forEach((c, i) => {
        if (i === x || i === y) return;
        const value = (row[i] ?? '').trim();
        properties[c] = value ? readers[i]?.(value) : null;
      });
      return {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [degrees(row[x] ?? ''), degrees(row[y] ?? '')] },
        properties,
      };
    }),
  };
}
