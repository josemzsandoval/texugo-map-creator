import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';

import type { VectorStyleLayer as DataStyleLayer } from '@/map/types';

import { DEFAULT_LABEL, labelLayerFor, withLabel } from './labels';
import { swatchLook } from './legend';
import { polygonStroke, withAlpha, withPolygonStroke } from './stroke';

const layer = (type: 'circle' | 'line' | 'fill', paint: Record<string, unknown>) =>
  ({
    id: 'lyr_a',
    type,
    source: 'lyr_a',
    paint,
    metadata: { texugo_map_creator: { layer_id: 'a' } },
  }) as unknown as DataStyleLayer;

describe('withAlpha', () => {
  it('turns #rrggbb + opacity into rgba, and leaves solid colours alone', () => {
    expect(withAlpha('#ff8000', 0.25)).toBe('rgba(255, 128, 0, 0.25)');
    expect(withAlpha('#ff8000', 1)).toBe('#ff8000');
    expect(withAlpha('red', 0.5)).toBe('red');
  });
});

describe('polygon stroke', () => {
  it('older maps: fill-outline-color, 1 px, at the fill opacity', () => {
    const sl = layer('fill', {
      'fill-color': '#00ff00',
      'fill-opacity': 0.4,
      'fill-outline-color': '#123456',
    });
    expect(polygonStroke(sl)).toEqual({ color: '#123456', opacity: 0.4, width: 1 });
    expect(polygonStroke(layer('fill', { 'fill-color': '#00ff00' })).color).toBe('#00ff00');
  });

  it('withPolygonStroke stores colour, transparency and width, and drops fill-outline-color', () => {
    const sl = layer('fill', { 'fill-color': '#00ff00', 'fill-outline-color': '#123456' });
    const next = withPolygonStroke(sl, { width: 3, opacity: 0.5 });
    expect(next.metadata.texugo_map_creator.stroke).toEqual({
      color: '#123456',
      opacity: 0.5,
      width: 3,
    });
    expect(next.paint).toEqual({ 'fill-color': '#00ff00' });
    expect(polygonStroke(withPolygonStroke(next, { color: '#ff0000' }))).toEqual({
      color: '#ff0000',
      opacity: 0.5,
      width: 3,
    });
    // The original is not changed.
    expect(sl.metadata.texugo_map_creator.stroke).toBeUndefined();
  });

  it('legend swatches show the fill transparency and the stroke', () => {
    const fill = withPolygonStroke(
      layer('fill', { 'fill-color': '#00ff00', 'fill-opacity': 0.3 }),
      {
        color: '#ff0000',
        opacity: 0.5,
        width: 2,
      },
    );
    expect(swatchLook(fill)).toEqual({
      fillOpacity: 0.3,
      stroke: { color: '#ff0000', opacity: 0.5, width: 2 },
    });
    const circle = layer('circle', {
      'circle-color': '#000000',
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': 1,
      'circle-stroke-opacity': 0.8,
    });
    expect(swatchLook(circle).stroke).toEqual({ color: '#ffffff', opacity: 0.8, width: 1 });
    expect(swatchLook(layer('circle', {})).stroke).toBeNull();
  });
});

describe('label colours', () => {
  it('text and halo get their own transparency, and the halo width is set', () => {
    const sl = withLabel(layer('circle', { 'circle-color': '#000000' }), {
      ...DEFAULT_LABEL,
      field: 'name',
      color: '#112233',
      opacity: 0.5,
      halo: '#ffffff',
      halo_opacity: 0.8,
      halo_width: 2,
    });
    const lbl = labelLayerFor(sl) as unknown as { paint: Record<string, unknown> };
    expect(lbl.paint).toEqual({
      'text-color': 'rgba(17, 34, 51, 0.5)',
      'text-halo-color': 'rgba(255, 255, 255, 0.8)',
      'text-halo-width': 2,
    });
    const errors = validateStyleMin({
      version: 8,
      glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
      sources: { lyr_a: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } } },
      layers: [lbl as never],
    });
    expect(errors).toEqual([]);
  });

  it('older labels (no transparency or halo width) keep their look', () => {
    const sl = withLabel(layer('circle', {}), {
      field: 'name',
      size: 12,
      color: '#1f2937',
      halo: '#ffffff',
    });
    const lbl = labelLayerFor(sl) as unknown as { paint: Record<string, unknown> };
    expect(lbl.paint).toEqual({
      'text-color': '#1f2937',
      'text-halo-color': '#ffffff',
      'text-halo-width': 1.2,
    });
  });
});
