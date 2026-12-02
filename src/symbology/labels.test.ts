import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';

import type { VectorStyleLayer as DataStyleLayer, LabelConfig } from '@/map/types';

import { DEFAULT_LABEL, GLYPHS_URL, labelLayerFor, withLabel } from './labels';

const layer = (type: 'circle' | 'line' | 'fill') =>
  ({
    id: 'lyr_a',
    type,
    source: 'lyr_a',
    paint: {},
    metadata: { texugo_map_creator: { layer_id: 'a' } },
  }) as unknown as DataStyleLayer;

const layoutOf = (type: 'circle' | 'line' | 'fill', extra: Partial<LabelConfig> = {}) => {
  const lbl = labelLayerFor(withLabel(layer(type), { ...DEFAULT_LABEL, field: 'name', ...extra }));
  const errors = validateStyleMin({
    version: 8,
    glyphs: GLYPHS_URL,
    sources: { lyr_a: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } } },
    layers: [lbl as never],
  });
  expect(errors).toEqual([]);
  const skip = new Set(['text-field', 'text-font', 'text-size']);
  return Object.fromEntries(
    Object.entries((lbl as unknown as { layout: Record<string, unknown> }).layout).filter(
      ([k]) => !skip.has(k),
    ),
  );
};

describe('label placement', () => {
  it('defaults keep the earlier look per geometry', () => {
    expect(layoutOf('circle')).toEqual({
      'text-anchor': 'top',
      'text-offset': [0, 0.6],
      'text-max-width': 10,
    });
    expect(layoutOf('line')).toEqual({ 'symbol-placement': 'line', 'text-max-width': 10 });
    expect(layoutOf('fill')).toEqual({ 'text-max-width': 10 });
  });

  it('a fixed position writes anchor, offset, orientation, text layout and overlap', () => {
    expect(
      layoutOf('circle', {
        anchor: 'bottom-left',
        offset: [0.5, -0.5],
        rotate: 30,
        rotation_alignment: 'map',
        pitch_alignment: 'viewport',
        justify: 'left',
        max_width: 6,
        line_height: 1.5,
        letter_spacing: 0.1,
        transform: 'uppercase',
        overlap: 'always',
        ignore_placement: true,
        padding: 4,
        avoid_edges: true,
      }),
    ).toEqual({
      'text-anchor': 'bottom-left',
      'text-offset': [0.5, -0.5],
      'text-rotate': 30,
      'text-rotation-alignment': 'map',
      'text-pitch-alignment': 'viewport',
      'text-justify': 'left',
      'text-max-width': 6,
      'text-line-height': 1.5,
      'text-letter-spacing': 0.1,
      'text-transform': 'uppercase',
      'text-overlap': 'always',
      'text-ignore-placement': true,
      'text-padding': 4,
      'symbol-avoid-edges': true,
    });
  });

  it('auto position uses variable anchors with a radial offset', () => {
    const l = layoutOf('circle', { anchor: 'auto', distance: 1 });
    expect(l['text-variable-anchor']).toContain('top');
    expect(l['text-radial-offset']).toBe(1);
    expect(l['text-justify']).toBe('auto');
    expect(l).not.toHaveProperty('text-anchor');
    expect(l).not.toHaveProperty('text-offset');
  });

  it('along a line: only the perpendicular offset, plus line options', () => {
    expect(
      layoutOf('line', {
        anchor: 'top-left',
        offset: [3, -1],
        spacing: 400,
        max_angle: 30,
        keep_upright: false,
        rotation_alignment: 'viewport-glyph',
      }),
    ).toEqual({
      'symbol-placement': 'line',
      'text-offset': [0, -1],
      'symbol-spacing': 400,
      'text-max-angle': 30,
      'text-keep-upright': false,
      'text-rotation-alignment': 'viewport-glyph',
      'text-max-width': 10,
    });
    // Once at the centre: no repeat spacing.
    expect(layoutOf('fill', { placement: 'line-center', spacing: 400 })).toEqual({
      'symbol-placement': 'line-center',
      'text-max-width': 10,
    });
  });
});

describe('label zoom range', () => {
  const build = (extra: Partial<LabelConfig>) =>
    labelLayerFor(
      withLabel(layer('circle'), { ...DEFAULT_LABEL, field: 'name', ...extra }),
    ) as unknown as { minzoom?: number; maxzoom?: number };

  it('sets minzoom/maxzoom on the label layer only', () => {
    const lbl = build({ min_zoom: 13, max_zoom: 18 });
    expect(lbl.minzoom).toBe(13);
    expect(lbl.maxzoom).toBe(18);
    expect(layoutOf('circle', { min_zoom: 13, max_zoom: 18 })).toEqual(layoutOf('circle'));
  });

  it('no range (missing, null, or the 0/24 ends) adds nothing', () => {
    for (const extra of [{}, { min_zoom: null, max_zoom: null }, { min_zoom: 0, max_zoom: 24 }]) {
      const lbl = build(extra);
      expect(lbl).not.toHaveProperty('minzoom');
      expect(lbl).not.toHaveProperty('maxzoom');
    }
  });
});
