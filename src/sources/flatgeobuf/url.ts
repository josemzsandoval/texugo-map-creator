/**
 * The tile URL of a FlatGeobuf layer: `flatgeobuf://tile/{z}/{x}/{y}?url=<file>`. The
 * layers of a style draw its tiles like any vector tiles, from one `source-layer`.
 */
const PREFIX = 'flatgeobuf://tile/';

/** The `source-layer` of every FlatGeobuf source: a file has a single layer. */
export const SOURCE_LAYER = 'features';

/** The `tiles` template of a MapLibre vector source. */
export function flatgeobufTiles(url: string): string {
  return `${PREFIX}{z}/{x}/{y}?${new URLSearchParams({ url })}`;
}

/** The file that a tile URL (or template) reads; null when it is not one of these. */
export function parseFlatgeobufUrl(url: unknown): string | null {
  if (typeof url !== 'string' || !url.startsWith(PREFIX)) return null;
  const query = url.slice(url.indexOf('?') + 1);
  return url.includes('?') ? new URLSearchParams(query).get('url') || null : null;
}
