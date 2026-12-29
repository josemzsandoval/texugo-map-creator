import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { FieldInfo, TexugoMapCreatorFilter } from '@/cql/ast';
import { applyFilter } from '@/cql/layerFilter';
import { defaultStyleLayer } from '@/test/layers';
import type { VectorStyleLayer as DataStyleLayer } from '@/map/types';
import { withZoomRange } from '@/map/zoomRange';

import { withLabel } from './labels';
import { markerOf, withMarker } from './markers';
import {
  applyRenderer,
  withPaint,
  type CategorizedRenderer,
  type GraduatedRenderer,
} from './renderers';
import { withPolygonStroke } from './stroke';
import {
  applySymbology,
  exportSymbology,
  fileMarkerUrls,
  parseSymbologyFile,
  SYMBOLOGY_FORMAT,
  SYMBOLOGY_VERSION,
  type SymbologyFile,
} from './symbologyFile';

const FIELDS: FieldInfo[] = [
  { name: 'dbh', type: 'number' },
  { name: 'species', type: 'string' },
  { name: 'name', type: 'string' },
];

const GRAD: GraduatedRenderer = {
  type: 'graduated',
  field: 'dbh',
  method: 'quantile',
  classes: 3,
  breaks: [10, 20],
  min: 0,
  max: 80,
  ramp: 'YlGnBu',
  colors: ['#ffffd9', '#41b6c4', '#081d58'],
  mode: 'classed',
  size: { from: 2, to: 8 },
};

const CAT: CategorizedRenderer = {
  type: 'categorized',
  field: 'species',
  ramp: 'Set1',
  categories: [
    { value: 'oak', color: '#e41a1c' },
    { value: 'elm', color: '#377eb8' },
  ],
  other_color: '#cccccc',
};

const FILTER: TexugoMapCreatorFilter = {
  mode: 'builder',
  ast: { op: '>', args: [{ property: 'dbh' }, 20] },
  cql2_text: '"dbh" > 20',
};

function base(id: string, geom: string): DataStyleLayer {
  return defaultStyleLayer({ id, title: id, geom_type: geom });
}

/** Export → JSON text → parse → apply onto a fresh layer of the same geometry. */
function roundTrip(src: DataStyleLayer, target: DataStyleLayer, fields = FIELDS) {
  const text = JSON.stringify(exportSymbology(src, 'Source'));
  const parsed = parseSymbologyFile(text);
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  const out = applySymbology(target, parsed.file, fields);
  if (!out.ok) throw new Error(out.error.code);
  return out;
}

function fileFor(over: Partial<SymbologyFile['symbology']> & { geometry?: string } = {}) {
  const { geometry = 'point', ...symbology } = over;
  return {
    format: SYMBOLOGY_FORMAT,
    version: SYMBOLOGY_VERSION,
    source: { geometry },
    symbology: { renderer: { type: 'simple', color: '#ff0000' }, ...symbology },
  };
}

describe('symbology files', () => {
  it('round-trips a graduated point style with size, label, zoom range and filter', () => {
    let src = base('a', 'Point');
    src = withPaint(src, { 'circle-opacity': 0.7, 'circle-stroke-width': 2 });
    src = applyRenderer(src, GRAD);
    src = withLabel(src, { field: 'name', size: 12, color: '#111111', halo: '#ffffff' });
    src = withZoomRange(src, { min: 10, max: 18 });
    src = applyFilter(src, FILTER, FIELDS);

    const out = roundTrip(src, base('b', 'Point'));
    const b = out.layer;
    expect(b.id).toBe('lyr_b');
    expect(b.metadata.texugo_map_creator.layer_id).toBe('b');
    expect(b.paint).toEqual(src.paint);
    expect(b.metadata.texugo_map_creator.renderer).toEqual(GRAD);
    expect(b.metadata.texugo_map_creator.label).toEqual(src.metadata.texugo_map_creator.label);
    expect(b.metadata.texugo_map_creator.filter).toEqual(FILTER);
    expect(b.filter).toEqual(src.filter);
    expect(b.filter).toBeTruthy();
    expect([b.minzoom, b.maxzoom]).toEqual([10, 18]);
    expect(out.missingFields).toEqual([]);
    expect(b.metadata.texugo_map_creator.needs_review).toBeUndefined();
  });

  it('round-trips a categorized line style', () => {
    const src = applyRenderer(withPaint(base('a', 'LineString'), { 'line-width': 5 }), CAT);
    const { layer } = roundTrip(src, base('b', 'LineString'));
    expect(layer.paint).toEqual(src.paint);
    expect(layer.metadata.texugo_map_creator.renderer).toEqual(CAT);
  });

  it('round-trips a simple polygon style with its stroke, and clears the target filter', () => {
    let src = applyRenderer(base('a', 'Polygon'), { type: 'simple', color: '#00aa00' });
    src = withPolygonStroke(src, { color: '#003300', width: 2.5, opacity: 0.8 });
    const target = applyFilter(base('b', 'Polygon'), FILTER, FIELDS);
    const { layer } = roundTrip(src, target);
    expect(layer.paint).toEqual(src.paint);
    expect(layer.metadata.texugo_map_creator.stroke).toEqual({
      color: '#003300',
      width: 2.5,
      opacity: 0.8,
    });
    expect(layer.metadata.texugo_map_creator.filter).toBeNull();
    expect(layer.filter).toBeUndefined();
  });

  it('exports a simple renderer with its painted colour', () => {
    const sl = base('a', 'Point');
    const file = exportSymbology(sl, 'A');
    expect(file.symbology.renderer).toEqual({
      type: 'simple',
      color: (sl.paint as Record<string, unknown>)['circle-color'],
    });
    expect(file.source).toEqual({ layer_id: 'a', title: 'A', geometry: 'point' });
  });

  it('round-trips an image point symbol with per-category images', () => {
    const marker = { url: 'https://img.example.org/pin.svg', size: 30, rotate: 90 };
    let src = withMarker(base('a', 'Point'), marker);
    src = applyRenderer(src, {
      ...CAT,
      categories: [{ value: 'oak', color: '#e41a1c', image: 'https://img.example.org/oak.png' }],
    });
    const file = exportSymbology(src, 'A');
    expect(file.symbology.marker).toEqual(marker);
    expect(fileMarkerUrls(file)).toEqual([
      'https://img.example.org/pin.svg',
      'https://img.example.org/oak.png',
    ]);
    const { layer } = roundTrip(src, base('b', 'Point'));
    expect(markerOf(layer)).toEqual(marker);
    expect(layer.metadata.texugo_map_creator.renderer).toMatchObject({
      categories: [{ image: 'https://img.example.org/oak.png' }],
    });

    // A file without an image turns the target's image off.
    const plain = roundTrip(base('c', 'Point'), withMarker(base('d', 'Point'), marker)).layer;
    expect(markerOf(plain)).toBeNull();
  });

  it('refuses image addresses that are not http(s)', () => {
    const bad = fileFor({
      renderer: { type: 'simple', color: '#ff0000' },
      marker: { url: 'file:///etc/passwd', size: 24 },
    } as never);
    const parsed = parseSymbologyFile(JSON.stringify(bad));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.errors.join(' ')).toContain('symbology.marker.url');
  });

  it('rejects a file made for another geometry', () => {
    const file = exportSymbology(base('a', 'Point'), 'A');
    const out = applySymbology(base('b', 'Polygon'), file, FIELDS);
    expect(out).toEqual({
      ok: false,
      error: { code: 'geometry', file: 'point', layer: 'polygon' },
    });
  });

  it('flags missing fields and skips a filter it cannot build', () => {
    let src = applyRenderer(base('a', 'Point'), GRAD);
    src = applyFilter(src, FILTER, FIELDS);
    const parsed = parseSymbologyFile(JSON.stringify(exportSymbology(src, 'A')));
    if (!parsed.ok) throw new Error('parse');
    const target = applyFilter(base('b', 'Point'), null, FIELDS);
    const out = applySymbology(target, parsed.file, [{ name: 'species', type: 'string' }]);
    if (!out.ok) throw new Error('apply');
    expect(out.missingFields).toEqual(['dbh']);
    expect(out.filterSkipped).toBe(true);
    expect(out.layer.metadata.texugo_map_creator.needs_review).toBe(true);
    expect(out.layer.filter).toBeUndefined();
  });

  it('applies defaults for optional sections', () => {
    const parsed = parseSymbologyFile(JSON.stringify(fileFor()));
    if (!parsed.ok) throw new Error(parsed.errors.join());
    expect(parsed.file.symbology).toMatchObject({
      paint: {},
      stroke: null,
      label: null,
      filter: null,
      zoom_range: { min: null, max: null },
    });
  });

  it('ignores the 3D settings of an older file', () => {
    const old = fileFor();
    const text = JSON.stringify({
      ...old,
      symbology: { ...old.symbology, extrusion: { field: 'h', height: 10 } },
    });
    const parsed = parseSymbologyFile(text);
    if (!parsed.ok) throw new Error(parsed.errors.join());
    expect(parsed.file.symbology).not.toHaveProperty('extrusion');
  });

  it.each([
    ['not json', '{', 'not valid JSON'],
    ['another document', JSON.stringify({ hello: 1 }), 'not a symbology file'],
    ['a newer version', JSON.stringify({ ...fileFor(), version: 2 }), 'version 2'],
    [
      'a bad colour',
      JSON.stringify(fileFor({ renderer: { type: 'simple', color: 'url(x)' } })),
      'symbology.renderer.color',
    ],
    [
      'too many classes',
      JSON.stringify(fileFor({ renderer: { ...GRAD, classes: 12 } })),
      'symbology.renderer.classes',
    ],
    ['an unknown geometry', JSON.stringify(fileFor({ geometry: 'raster' })), 'source.geometry'],
  ])('refuses %s', (_name, text, message) => {
    const parsed = parseSymbologyFile(text);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.errors.join(' ')).toContain(message);
  });

  it('matches the published JSON Schema', () => {
    const schema = JSON.parse(
      readFileSync(
        resolve(__dirname, '../../public/schemas/texugo-map-creator-symbology-v1.schema.json'),
        'utf8',
      ),
    );
    expect(schema.properties.format.const).toBe(SYMBOLOGY_FORMAT);
    expect(schema.properties.version.const).toBe(SYMBOLOGY_VERSION);
    expect(schema.properties.source.properties.geometry.enum).toEqual(['point', 'line', 'polygon']);
    const types = ['simpleRenderer', 'graduatedRenderer', 'categorizedRenderer'].map(
      (d) => schema.$defs[d].properties.type.const,
    );
    expect(types).toEqual(['simple', 'graduated', 'categorized']);
    expect(Object.keys(schema.properties.symbology.properties).sort()).toEqual(
      Object.keys(exportSymbology(base('a', 'Point'), 'A').symbology).sort(),
    );
  });
});
