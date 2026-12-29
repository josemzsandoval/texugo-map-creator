/** A whole FlatGeobuf file, with or without a spatial index. By URL it is read by parts instead. */
import type { CrsMeta } from 'flatgeobuf/lib/mjs/crs-meta.js';
import type { Position } from 'geojson';

import i18n from '@/i18n';

import { SourceError } from '../error';
import { crsOfHeader } from '../flatgeobuf/crs';
import { indexSize, readFeature, readHeader } from '../flatgeobuf/dataset';
import type { Extent } from '../raster/crs';
import { mapPositions } from './geometry';
import type { Parsed } from './model';

export async function readFlatgeobuf(bytes: Uint8Array): Promise<Parsed> {
  const damaged = () => new SourceError(i18n.t('The FlatGeobuf file is damaged.'));
  const found = readHeader(bytes);
  if (typeof found === 'number') throw damaged();
  const { header, end } = found;
  const extent = [...(header.envelope ?? [])] as Extent;
  const { crs, approximate, lonLat } = await crsOfHeader(
    header.crs as CrsMeta | null,
    // Without its limits, `finish` finds out whether they are degrees.
    extent.length === 4 ? extent : [0, 0, 0, 0],
  );
  const toLonLat = (p: Position): Position => [
    ...(crs.inverse([p[0] as number, p[1] as number]) ?? [NaN, NaN]),
    ...p.slice(2, 3),
  ];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const features: Parsed['features'] = [];
  for (let at = end + indexSize(header); at < bytes.length;) {
    const next = at + 4 + (at + 4 <= bytes.length ? view.getUint32(at, true) : Infinity);
    if (next > bytes.length) throw damaged();
    const f = readFeature(bytes.subarray(at, next), features.length, header);
    const { geometry } = f;
    features.push(geometry && !lonLat ? { ...f, geometry: mapPositions(geometry, toLonLat) } : f);
    at = next;
  }
  return { format: 'flatgeobuf', approximate, features };
}
