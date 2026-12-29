/**
 * CSV, shapefiles, KML, GPX and local FlatGeobuf files: read in the browser and converted to GeoJSON that is kept
 * inside the map, so exported maps need nothing else to draw them. Unlike a GeoJSON URL,
 * data from an address is a copy: later changes there don't reach the map.
 */
import type { Position } from 'geojson';

import type { AddableSource } from '@/features/composer/styleModel';
import i18n from '@/i18n';
import type { GeoCollection } from '@/map/types';

import { geojsonFromFile, inlineSource, MAX_INLINE_BYTES } from '../build';
import { SourceError } from '../error';
import { sniff, type VectorFormat } from './formats';
import { joined, mapPositions } from './geometry';
import type { Answers, Parsed } from './model';

/** Larger files are not even opened: what they hold would not fit in a map. */
const MAX_FILE_BYTES = 50 * 1024 * 1024;

export interface VectorResult {
  added: AddableSource;
  /** Records left out because they have no valid position. */
  skipped: number;
  /** The position can be some 100 m off (an older datum). */
  approximate: boolean;
}

/** Read a file by what it holds, not by its name. Null for JSON, which needs no conversion. */
async function parse(bytes: Uint8Array, answers: Answers): Promise<Parsed | null> {
  const kind = sniff(bytes);
  if (kind === 'json') return null;
  if (kind === 'zip') {
    const [{ openZip }, shapefile, xml] = await Promise.all([
      import('./zip'),
      import('./shapefile'),
      import('./xml'),
    ]);
    const files = openZip(bytes, [...shapefile.SHAPEFILE_PARTS, 'kml']);
    if ([...files.keys()].some((n) => /\.shp$/i.test(n))) {
      return shapefile.readShapefile(files, answers);
    }
    const kmls = [...files].filter(([n]) => /\.kml$/i.test(n));
    if (kmls.length) return xml.readKmz(new Map(kmls));
    throw new SourceError(i18n.t('The zip file has no shapefile (.shp) or KML inside.'));
  }
  if (kind === 'shp') {
    throw new SourceError(
      i18n.t(
        'A shapefile is a set of files: put the .shp, .dbf, .prj and .cpg together in a .zip and add that.',
      ),
    );
  }
  if (kind === 'flatgeobuf') return (await import('./flatgeobuf')).readFlatgeobuf(bytes);
  if (kind === 'text') {
    if (/^\s*</.test(new TextDecoder().decode(bytes.subarray(0, 200)))) {
      throw new SourceError(i18n.t('This is a web page or another kind of XML, not a data file.'));
    }
    const [first = 0, second = 0] = bytes;
    const utf16 = first >= 0xfe && second >= 0xfe;
    if (bytes.subarray(0, 1024).includes(0) && !utf16) {
      throw new SourceError(
        i18n.t(
          'This file format is not supported. Use GeoJSON, CSV, zipped shapefile, KML, GPX or FlatGeobuf.',
        ),
      );
    }
    return (await import('./csv')).readCsv(bytes, answers);
  }
  return (await import('./xml')).readXml(kind, bytes);
}

/** About a centimetre: more digits only make the map larger. */
const round = (n: number) => Math.round(n * 1e7) / 1e7;

/** Leave out what can't be on a map, and give the rest the form it has once saved. */
export function finish(parsed: Parsed): { fc: GeoCollection; skipped: number } {
  const features: GeoCollection['features'] = [];
  let elsewhere = 0;
  for (const f of parsed.features) {
    if (!f.geometry) continue;
    let positions = 0;
    let valid = true;
    let inRange = true;
    const geometry = mapPositions(joined(f.geometry), (p): Position => {
      const [x, y, z] = p as [number, number, number?];
      positions++;
      if (!Number.isFinite(x) || !Number.isFinite(y)) valid = false;
      // Beyond 180 is still a place: data that crosses the date line.
      else if (Math.abs(x) > 360 || Math.abs(y) > 90) inRange = false;
      return Number.isFinite(z) && z
        ? [round(x), round(y), Math.round(z * 100) / 100]
        : [round(x), round(y)];
    });
    if (!inRange) elsewhere++;
    else if (valid && positions) {
      features.push({ type: 'Feature', geometry, properties: f.properties ?? {} } as never);
    }
  }
  if (!features.length) {
    throw new SourceError(
      elsewhere
        ? i18n.t(
            'The coordinates are not longitude and latitude in degrees. Save the data in WGS 84 (EPSG:4326) and try again.',
          )
        : parsed.features.length
          ? i18n.t('No record has a valid position.')
          : i18n.t('The file has no features.'),
    );
  }
  const text = JSON.stringify({ type: 'FeatureCollection', features });
  const size = new TextEncoder().encode(text).length;
  if (size > MAX_INLINE_BYTES) {
    const megabytes = { size: (size / 1024 / 1024).toFixed(1) };
    throw new SourceError(
      parsed.format === 'flatgeobuf'
        ? i18n.t(
            'As GeoJSON this data takes {{size}} MB, and a map can hold up to 5 MB of it. Host the file and add it by URL: then only the parts in view are read.',
            megabytes,
          )
        : i18n.t(
            'As GeoJSON this data takes {{size}} MB, and a map can hold up to 5 MB of it. Convert it to FlatGeobuf, PMTiles or GeoJSON, host that file and add it by URL.',
            megabytes,
          ),
    );
  }
  return {
    fc: JSON.parse(text) as GeoCollection,
    skipped: parsed.features.length - features.length,
  };
}

const tooLarge = () =>
  new SourceError(
    i18n.t(
      'The file is larger than {{max}} MB. Convert it to FlatGeobuf or PMTiles, host that file and add it by URL.',
      { max: MAX_FILE_BYTES / 1024 / 1024 },
    ),
  );

const withoutExtension = (name: string) =>
  name.replace(/\.(csv|tsv|txt|zip|kml|kmz|gpx|fgb|(geo)?json)$/i, '');

function result(parsed: Parsed, title: string, url?: string): VectorResult {
  const { fc, skipped } = finish(parsed);
  const params: { format: VectorFormat } = { format: parsed.format };
  return {
    added: inlineSource(fc, {
      kind: 'geojson-file',
      title,
      ...(url ? { url } : {}),
      params,
    }),
    skipped,
    approximate: !!parsed.approximate,
  };
}

function bytesOf(file: File): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(new SourceError(i18n.t('The file could not be read.')));
    reader.readAsArrayBuffer(file);
  });
}

/** Add a file: GeoJSON as it is, other formats converted. Throws QuestionError when unsure. */
export async function vectorFromFile(file: File, answers: Answers = {}): Promise<VectorResult> {
  if (file.size > MAX_FILE_BYTES) throw tooLarge();
  const parsed = await parse(await bytesOf(file), answers);
  if (!parsed) {
    return { added: await geojsonFromFile(file), skipped: 0, approximate: false };
  }
  return result(parsed, parsed.layer ?? withoutExtension(file.name));
}

async function download(href: string): Promise<Uint8Array> {
  let res: Response;
  try {
    res = await fetch(href);
  } catch {
    throw new SourceError(
      `Could not reach ${href} (the server may be down or not allow cross-origin requests).`,
    );
  }
  if (!res.ok) throw new SourceError(`${href} answered ${res.status} ${res.statusText}`.trim());
  if (Number(res.headers.get('Content-Length')) > MAX_FILE_BYTES) {
    void res.body?.cancel();
    throw tooLarge();
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > MAX_FILE_BYTES) throw tooLarge();
  return bytes;
}

/** Download a file and add it, converted. */
export async function vectorFromUrl(
  url: string,
  title = '',
  answers: Answers = {},
): Promise<VectorResult> {
  let u: URL;
  try {
    u = new URL(url.trim(), location.href);
  } catch {
    throw new SourceError(`Not a valid URL: ${url}`);
  }
  const parsed = await parse(await download(u.href), answers);
  if (!parsed) {
    throw new SourceError(i18n.t('This address gives GeoJSON: choose GeoJSON as the format.'));
  }
  const last = u.pathname.split('/').filter(Boolean).pop() ?? '';
  let name = last;
  try {
    name = decodeURIComponent(last);
  } catch {
    /* a stray % sign */
  }
  return result(
    parsed,
    title.trim() || parsed.layer || withoutExtension(name) || u.hostname,
    u.href,
  );
}
