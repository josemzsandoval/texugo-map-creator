/** The vector file formats that are converted to GeoJSON, and how to recognise them. */
export type VectorFormat = 'csv' | 'shapefile' | 'kml' | 'gpx' | 'flatgeobuf';

/** Format names, the same in every language. */
export const VECTOR_FORMATS: Record<VectorFormat, string> = {
  csv: 'CSV',
  shapefile: 'Shapefile',
  kml: 'KML',
  gpx: 'GPX',
  flatgeobuf: 'FlatGeobuf',
};

export const isVectorFormat = (v: unknown): v is VectorFormat =>
  typeof v === 'string' && Object.hasOwn(VECTOR_FORMATS, v);

const BY_EXTENSION: Record<string, VectorFormat | 'geojson'> = {
  json: 'geojson',
  geojson: 'geojson',
  csv: 'csv',
  tsv: 'csv',
  txt: 'csv',
  zip: 'shapefile',
  shp: 'shapefile',
  kml: 'kml',
  kmz: 'kml',
  gpx: 'gpx',
  fgb: 'flatgeobuf',
};

/** The format an address suggests: its file extension, or an output parameter of a service. */
export function formatOfUrl(url: string): VectorFormat | 'geojson' | null {
  let u: URL;
  try {
    u = new URL(url.trim(), 'https://localhost/');
  } catch {
    return null;
  }
  for (const [key, value] of u.searchParams) {
    if (!/^(f|format|output|outputformat)$/i.test(key)) continue;
    if (/geo\+?json/i.test(value)) return 'geojson';
    if (/flatgeobuf|fgb/i.test(value)) return 'flatgeobuf';
    if (/shape|shp/i.test(value)) return 'shapefile';
    const named = /\b(csv|tsv|kml|kmz|gpx|json)\b/i.exec(value)?.[1];
    if (named) return BY_EXTENSION[named.toLowerCase()] ?? null;
  }
  const extension = /\.([a-z]+)$/i.exec(u.pathname)?.[1]?.toLowerCase() ?? '';
  return Object.hasOwn(BY_EXTENSION, extension) ? (BY_EXTENSION[extension] ?? null) : null;
}

/** What a file holds, from its first bytes. A zip holds a shapefile or a KML (`openZip` tells). */
export function sniff(
  bytes: Uint8Array,
): 'zip' | 'shp' | 'flatgeobuf' | 'json' | 'kml' | 'gpx' | 'text' {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return 'zip';
  if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 0x27 && bytes[3] === 0x0a) return 'shp';
  // "fgb" and the version; a text could start with these letters.
  if (bytes[0] === 0x66 && bytes[1] === 0x67 && bytes[2] === 0x62 && (bytes[3] ?? 32) < 9) {
    return 'flatgeobuf';
  }
  // UTF-16 text has a zero in every other byte.
  const head = new TextDecoder()
    .decode(bytes.subarray(0, 8192))
    .replace(/\0/g, '')
    .replace(/^[\ufffd\ufeff\s]+/, '');
  if (/^[{[]/.test(head)) return 'json';
  if (head.startsWith('<')) {
    if (/<(\w+:)?gpx[\s>/]/i.test(head)) return 'gpx';
    if (/<(\w+:)?kml[\s>/]/i.test(head)) return 'kml';
  }
  return 'text';
}
