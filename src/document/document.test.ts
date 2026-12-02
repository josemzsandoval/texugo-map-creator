import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import type { StyleSpecification } from 'maplibre-gl';
import { beforeEach, describe, expect, it } from 'vitest';

import { newDeckLayer } from '@/deck/defaults';
import { exportStyle, useComposer } from '@/features/composer/composerSlice';
import { dataLayers } from '@/map/styleDoc';
import type { VectorStyleLayer } from '@/map/types';
import { withLabel, DEFAULT_LABEL } from '@/symbology/labels';
import { withMarker } from '@/symbology/markers';
import { withPolygonStroke } from '@/symbology/stroke';

import { compileStyle, decompileStyle, isDerivedLayer } from './compile';
import { deckLayersOf, mapMetaOf } from './meta';
import { adoptStyle, parseDocument, validateDocument } from './validate';

const FC = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [1, 2] },
      properties: { name: 'a' },
    },
  ],
};

function build(): StyleSpecification {
  const s = useComposer.getState();
  s.newMap();
  s.setTitle('Test map');
  const [pts] = s.addSource({
    id: 'src_pts',
    source: { type: 'geojson', data: FC as never },
    info: { kind: 'geojson-file', title: 'Points' },
    layers: [{ type: 'circle' }],
  });
  const [polys] = s.addSource({
    id: 'src_polys',
    source: { type: 'geojson', data: 'https://example.org/polys.geojson' },
    info: { kind: 'geojson-url', title: 'Polygons', url: 'https://example.org/polys.geojson' },
    layers: [{ type: 'fill' }],
  });
  s.updateLayer(pts as string, (l: VectorStyleLayer) =>
    withLabel(withMarker(l, { url: 'https://example.org/pin.png', size: 24 }), {
      ...DEFAULT_LABEL,
      field: 'name',
    }),
  );
  s.updateLayer(polys as string, (l: VectorStyleLayer) =>
    withPolygonStroke(l, { color: '#243044', width: 2, opacity: 1 }),
  );
  s.setLayerOpacity(polys as string, 0.5);
  s.addDeckLayer(newDeckLayer('TextLayer', { source: 'src_pts' }));
  return exportStyle(useComposer.getState());
}

beforeEach(() => {
  useComposer.getState().newMap();
});

describe('compile / decompile', () => {
  it('exports a valid MapLibre style with derived layers', () => {
    const out = build();
    expect(validateStyleMin(out)).toEqual([]);
    const ids = out.layers.map((l) => l.id);
    const pts = dataLayers(out).find((l) => l.type === 'circle')!;
    const polys = dataLayers(out).find((l) => l.type === 'fill')!;
    expect(ids).toContain(`${pts.id}__icon`);
    expect(ids).toContain(`${pts.id}__label`);
    expect(ids).toContain(`${polys.id}__outline`);
    expect(out.glyphs).toBeTruthy();
    // Layer opacity is folded into the paint, an image marker hides the circle.
    expect((polys.paint as Record<string, unknown>)['fill-opacity']).toEqual(['*', 0.4, 0.5]);
    expect((pts.paint as Record<string, unknown>)['circle-opacity']).toEqual(['*', 1, 0]);
    expect(mapMetaOf(out).title).toBe('Test map');
    expect(deckLayersOf(out)).toHaveLength(1);
  });

  it('round-trips: import(export(doc)) exports the same JSON', () => {
    const out = build();
    const back = validateDocument(JSON.parse(JSON.stringify(out)));
    expect(back.errors).toEqual([]);
    expect(back.style!.layers.some(isDerivedLayer)).toBe(false);
    expect(compileStyle(back.style!)).toEqual(out);
    expect(decompileStyle(out).layers).toHaveLength(dataLayers(out).length + 1); // + basemap
  });
});

describe('validateDocument', () => {
  it('rejects non-styles and bad JSON', () => {
    expect(parseDocument('{').errors[0]).toMatch(/Not valid JSON/);
    expect(validateDocument({ version: 7 }).errors[0]).toMatch(/version/);
  });

  it('reports style spec errors', () => {
    const r = validateDocument({
      version: 8,
      sources: {},
      layers: [{ id: 'x', type: 'fill', source: 'nope' }],
    });
    expect(r.style).toBeNull();
    expect(r.errors.join(' ')).toMatch(/nope/);
  });

  it('checks deck.gl layers', () => {
    const out = build();
    const meta = mapMetaOf(out);
    const bad = {
      ...out,
      metadata: {
        texugo_map_creator: {
          ...meta,
          deck: [{ id: 'dk_x', type: 'NoSuchLayer', source: 'src_pts', props: {} }],
        },
      },
    };
    expect(validateDocument(bad).errors.join(' ')).toMatch(/deck\.0\.type/);
    const missing = {
      ...out,
      metadata: {
        texugo_map_creator: {
          ...meta,
          deck: [{ id: 'dk_x', type: 'TextLayer', source: 'gone', props: {} }],
        },
      },
    };
    expect(validateDocument(missing).errors.join(' ')).toMatch(/source "gone" does not exist/);
  });

  it('adopts plain MapLibre styles', () => {
    const plain: StyleSpecification = {
      version: 8,
      name: 'Plain',
      sources: {
        pts: { type: 'geojson', data: 'https://example.org/p.geojson' },
        tiles: { type: 'vector', url: 'pmtiles://https://example.org/x.pmtiles' },
      },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': '#fff' } },
        { id: 'p', type: 'circle', source: 'pts' },
        { id: 'roads', type: 'line', source: 'tiles', 'source-layer': 'roads' },
      ],
    };
    const r = validateDocument(plain);
    expect(r.errors).toEqual([]);
    expect(r.warnings.length).toBeGreaterThan(0);
    const layers = dataLayers(r.style!);
    expect(layers.map((l) => l.id)).toEqual(['p', 'roads']);
    expect(layers[1]!.metadata.texugo_map_creator.source_layer).toBe('roads');
    const meta = mapMetaOf(r.style!);
    expect(meta.title).toBe('Plain');
    expect(meta.sources?.tiles?.kind).toBe('pmtiles');
    expect(meta.sources?.pts?.kind).toBe('geojson-url');
    // Adopting twice changes nothing.
    expect(adoptStyle(r.style!).adopted).toBe(0);
  });
});

describe('store', () => {
  it('removes a source with its last layer, unless deck.gl still reads it', () => {
    build();
    const s = useComposer.getState();
    const pts = dataLayers(s.style).find((l) => l.type === 'circle')!;
    s.removeLayer(pts.id);
    expect(useComposer.getState().style.sources.src_pts).toBeDefined(); // the TextLayer uses it
    const dk = deckLayersOf(useComposer.getState().style)[0]!;
    useComposer.getState().removeDeckLayer(dk.id);
    expect(useComposer.getState().style.sources.src_pts).toBeUndefined();
    expect(mapMetaOf(useComposer.getState().style).sources?.src_pts).toBeUndefined();
  });

  it('undoes and redoes document edits', () => {
    useComposer.temporal.getState().clear();
    useComposer.getState().setTitle('One');
    useComposer.getState().setTitle('Two');
    useComposer.temporal.getState().undo();
    expect(mapMetaOf(useComposer.getState().style).title).toBe('One');
    useComposer.temporal.getState().redo();
    expect(mapMetaOf(useComposer.getState().style).title).toBe('Two');
  });

  it('moves deck layers drawn below a removed layer up', () => {
    build();
    const s = useComposer.getState();
    const [polys] = dataLayers(s.style).filter((l) => l.type === 'fill');
    const dk = deckLayersOf(s.style)[0]!;
    s.updateDeckLayer(dk.id, (d) => ({ ...d, beforeId: polys!.id }));
    s.removeLayer(polys!.id);
    const after = deckLayersOf(useComposer.getState().style)[0]!;
    expect(after.beforeId).not.toBe(polys!.id);
  });
});
