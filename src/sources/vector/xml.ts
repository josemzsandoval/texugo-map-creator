/** KML and GPX. */
import { gpx, kml } from '@tmcw/togeojson';
import type { Feature, Geometry } from 'geojson';

import i18n from '@/i18n';

import { SourceError } from '../error';
import type { Parsed } from './model';
import { columnReader, decodeText } from './text';

const NAMESPACES: Record<string, string> = {
  gx: 'http://www.google.com/kml/ext/2.2',
  atom: 'http://www.w3.org/2005/Atom',
  xsi: 'http://www.w3.org/2001/XMLSchema-instance',
};

function parseXml(bytes: Uint8Array): Document {
  // The first line names the encoding; in it only plain characters matter.
  const head = new TextDecoder('windows-1252').decode(bytes.subarray(0, 200));
  const encoding = /^[^<]*<\?xml[^>]*encoding=["']([\w.:-]+)["']/.exec(head)?.[1];
  const text = decodeText(bytes, encoding).replace(/^\ufeff?\s+(?=<)/, '');
  const parse = (s: string) => {
    const doc = new DOMParser().parseFromString(s, 'application/xml');
    return doc.getElementsByTagName('parsererror').length ? null : doc;
  };
  let doc = parse(text);
  if (!doc) {
    // Many programs use these prefixes without declaring them.
    const missing = Object.entries(NAMESPACES)
      .filter(([p]) => text.includes(`${p}:`) && !text.includes(`xmlns:${p}=`))
      .map(([p, uri]) => ` xmlns:${p}="${uri}"`)
      .join('');
    if (missing) doc = parse(text.replace(/<((?:\w+:)?(?:kml|gpx))(?=[\s>])/i, `<$1${missing}`));
  }
  if (!doc) throw new SourceError(i18n.t('The file is not valid XML.'));
  return doc;
}

/** What togeojson adds for drawing, or that says nothing in a table. */
const INTERNAL = new Set(['styleUrl', 'styleHash', 'styleMapHash', '_gpxType']);

/** Plain values only: a table has no use for a list with the time of every point. */
function plainProperties(p: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(p)) {
    if (INTERNAL.has(key)) continue;
    if (value === null || typeof value !== 'object') out[key] = value;
    // Descriptions with markup: { "@type": "html", value }
    else if ('value' in value && typeof value.value === 'string') out[key] = value.value;
  }
  return out;
}

/** KML writes most values as text: columns where all are numbers become numbers. */
function typed(features: Feature<Geometry | null>[]): Feature<Geometry | null>[] {
  const columns = new Map<string, unknown[]>();
  for (const f of features) {
    for (const [key, value] of Object.entries(f.properties ?? {})) {
      if (value === null || value === '') continue;
      const values = columns.get(key);
      if (values) values.push(value);
      else columns.set(key, [value]);
    }
  }
  const readers = new Map<string, (s: string) => string | number>();
  for (const [key, values] of columns) {
    if (key === 'name' || key === 'description') continue;
    if (values.every((v) => typeof v === 'string')) {
      readers.set(key, columnReader(values.map((v) => v.trim())));
    }
  }
  return features.map((f) => ({
    ...f,
    properties: Object.fromEntries(
      Object.entries(f.properties ?? {}).map(([key, value]) => {
        const read = readers.get(key);
        return [key, read && typeof value === 'string' && value ? read(value.trim()) : value];
      }),
    ),
  }));
}

export function readXml(format: 'kml' | 'gpx', bytes: Uint8Array): Parsed {
  const doc = parseXml(bytes);
  const { features } = format === 'kml' ? kml(doc) : gpx(doc);
  // Images laid on the ground and links to other files are marked: they are not vector data.
  const kept = features.filter((f) => !f.properties?.['@geometry-type']);
  if (!kept.some((f) => f.geometry) && doc.getElementsByTagNameNS('*', 'NetworkLink').length) {
    throw new SourceError(
      i18n.t(
        'This KML only links to data elsewhere (NetworkLink). Open it in Google Earth, save the places as KML and add that file.',
      ),
    );
  }
  return {
    format,
    features: typed(
      kept.map((f) => ({
        type: 'Feature',
        geometry: f.geometry,
        properties: plainProperties(f.properties ?? {}),
      })),
    ),
  };
}

/**
 * The places of a KMZ: those of its main document (`doc.kml`, or the first at the top). When
 * that one only links to others inside the file, those of all of them.
 */
export function readKmz(files: Map<string, Uint8Array>): Parsed {
  const depth = (n: string) => n.split('/').length;
  const names = [...files.keys()].sort((a, b) => depth(a) - depth(b));
  const main = names.find((n) => n.toLowerCase() === 'doc.kml') ?? (names[0] as string);
  const read = (n: string) => readXml('kml', files.get(n) as Uint8Array);
  if (names.length === 1) return read(main);
  try {
    const parsed = read(main);
    if (parsed.features.some((f) => f.geometry)) return parsed;
  } catch {
    /* only links */
  }
  return {
    format: 'kml',
    features: names.filter((n) => n !== main).flatMap((n) => read(n).features),
  };
}
