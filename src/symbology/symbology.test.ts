import { expression, latest, validateStyleMin, type Color } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';

import type { VectorStyleLayer as DataStyleLayer } from '@/map/types';

import { formatNumber, legendFor } from './legend';
import { getRamp, rampColors, RAMPS } from './ramps';
import {
  applyRenderer,
  categorizedColor,
  cleanBreaks,
  graduatedColor,
  graduatedSize,
  innerBreaks,
  rendererOf,
  type CategorizedRenderer,
  type GraduatedRenderer,
} from './renderers';

function layer(type: 'circle' | 'line' | 'fill' = 'circle'): DataStyleLayer {
  return {
    id: 'lyr_9c170a8d',
    type,
    source: 'lyr_9c170a8d',
    paint: { [`${type}-color`]: '#e6194b', ...(type === 'circle' ? { 'circle-radius': 4 } : {}) },
    metadata: {
      texugo_map_creator: {
        layer_id: '9c170a8d',
        renderer: { type: 'simple' },
        needs_review: true,
      },
    },
  } as DataStyleLayer;
}

const GRAD: GraduatedRenderer = {
  type: 'graduated',
  field: 'dbh',
  method: 'quantile',
  classes: 5,
  breaks: [5, 12, 24, 36],
  min: 0,
  max: 80,
  ramp: 'YlGnBu',
  colors: rampColors('YlGnBu', 5),
  mode: 'classed',
};

const CAT: CategorizedRenderer = {
  type: 'categorized',
  field: 'genus_name',
  ramp: 'Set2',
  categories: [
    { value: 'Acer', color: '#66c2a5' },
    { value: 'Quercus', color: '#fc8d62' },
  ],
  other_color: '#cccccc',
};

/** Evaluate a colour expression the way MapLibre does. */
function colorAt(expr: unknown, props: Record<string, unknown>): string {
  const spec = (latest as never)['paint_circle']['circle-color'];
  const e = expression.normalizePropertyExpression(expr as never, spec);
  const c = e.evaluate({ zoom: 14 }, { type: 'Point', properties: props } as never) as Color;
  const hex = (v: number) =>
    Math.round(v * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${hex(c.r)}${hex(c.g)}${hex(c.b)}`;
}

function numberAt(expr: unknown, props: Record<string, unknown>): number {
  const spec = (latest as never)['paint_circle']['circle-radius'];
  return expression
    .normalizePropertyExpression(expr as never, spec)
    .evaluate({ zoom: 14 }, { type: 'Point', properties: props } as never) as number;
}

describe('ramps', () => {
  it('has sequential, diverging and qualitative ramps with valid colours', () => {
    expect(new Set(RAMPS.map((r) => r.kind))).toEqual(
      new Set(['sequential', 'diverging', 'qualitative']),
    );
    for (const r of RAMPS) for (const c of r.colors) expect(c).toMatch(/^#[0-9a-f]{6}$/);
    expect(RAMPS.map((r) => r.name)).toEqual(
      expect.arrayContaining(['YlGnBu', 'Viridis', 'Reds', 'RdYlBu', 'Set2', 'Paired']),
    );
  });

  it('samples ordered ramps end to end and cycles qualitative ones', () => {
    const c = getRamp('YlGnBu').colors;
    expect(rampColors('YlGnBu', 5)).toEqual([c[0], c[2], c[4], c[6], c[8]]);
    expect(rampColors('YlGnBu', 9)).toEqual([...c]);
    expect(new Set(rampColors('Viridis', 7)).size).toBe(7);
    expect(rampColors('YlGnBu', 2, true)).toEqual([c[8], c[0]]);
    const q = rampColors('Set2', 10);
    expect(q[8]).toBe(q[0]);
  });
});

describe('breaks', () => {
  it('keeps the inner /stats boundaries', () => {
    expect(innerBreaks([0, 5, 12, 24, 36, 80])).toEqual({
      min: 0,
      max: 80,
      breaks: [5, 12, 24, 36],
    });
    expect(innerBreaks([3, 3, 3, 9])).toEqual({ min: 3, max: 9, breaks: [] });
  });
  it('sorts, de-duplicates and clips', () => {
    expect(cleanBreaks([12, 5, 5, NaN, 90, -1], 0, 80)).toEqual([5, 12]);
  });
});

describe('graduated', () => {
  it('builds a null-safe step expression', () => {
    const expr = graduatedColor(GRAD);
    expect(expr).toEqual([
      'case',
      ['==', ['get', 'dbh'], null],
      '#bdbdbd',
      [
        'step',
        ['to-number', ['get', 'dbh']],
        GRAD.colors[0],
        5,
        GRAD.colors[1],
        12,
        GRAD.colors[2],
        24,
        GRAD.colors[3],
        36,
        GRAD.colors[4],
      ],
    ]);
    expect(colorAt(expr, { dbh: 4.9 })).toBe(GRAD.colors[0]);
    expect(colorAt(expr, { dbh: 5 })).toBe(GRAD.colors[1]);
    expect(colorAt(expr, { dbh: 50 })).toBe(GRAD.colors[4]);
    expect(colorAt(expr, { dbh: null })).toBe('#bdbdbd');
    expect(colorAt(expr, {})).toBe('#bdbdbd');
    expect(colorAt(expr, { dbh: '30' })).toBe(GRAD.colors[3]); // to-number
  });

  it('builds an interpolate expression in continuous mode', () => {
    const expr = graduatedColor({ ...GRAD, mode: 'continuous', colors: ['#000000', '#ffffff'] });
    expect((expr as unknown[])[3]).toEqual([
      'interpolate',
      ['linear'],
      ['to-number', ['get', 'dbh']],
      0,
      '#000000',
      80,
      '#ffffff',
    ]);
    expect(colorAt(expr, { dbh: 40 })).toBe('#808080');
  });

  it('falls back to one colour when there are no breaks', () => {
    expect((graduatedColor({ ...GRAD, breaks: [] }) as unknown[])[3]).toBe(GRAD.colors[0]);
  });

  it('can grow point size by class', () => {
    const size = graduatedSize({ ...GRAD, size: { from: 2, to: 10 } }, 4);
    expect(numberAt(size, { dbh: 1 })).toBe(2);
    expect(numberAt(size, { dbh: 13 })).toBe(6);
    expect(numberAt(size, { dbh: 99 })).toBe(10);
    expect(graduatedSize(GRAD, 4)).toBe(4);
  });
});

describe('categorized', () => {
  it('builds a match expression with an Other colour', () => {
    const expr = categorizedColor(CAT);
    expect(expr).toEqual([
      'match',
      ['to-string', ['get', 'genus_name']],
      'Acer',
      '#66c2a5',
      'Quercus',
      '#fc8d62',
      '#cccccc',
    ]);
    expect(colorAt(expr, { genus_name: 'Quercus' })).toBe('#fc8d62');
    expect(colorAt(expr, { genus_name: 'Ulmus' })).toBe('#cccccc');
    expect(colorAt(expr, { genus_name: null })).toBe('#cccccc');
  });

  it('matches numbers and booleans as text and drops duplicates', () => {
    const expr = categorizedColor({
      ...CAT,
      field: 'ward',
      categories: [
        { value: 2, color: '#111111' },
        { value: '2', color: '#222222' },
        { value: true, color: '#333333' },
      ],
    });
    expect(expr).toEqual([
      'match',
      ['to-string', ['get', 'ward']],
      '2',
      '#111111',
      'true',
      '#333333',
      '#cccccc',
    ]);
    expect(colorAt(expr, { ward: 2 })).toBe('#111111');
  });

  it('is the Other colour when there are no categories', () => {
    expect(categorizedColor({ ...CAT, categories: [] })).toBe('#cccccc');
  });
});

describe('applyRenderer', () => {
  it('writes paint + metadata, clears needs_review, and validates', () => {
    for (const type of ['circle', 'line', 'fill'] as const) {
      for (const r of [
        GRAD,
        { ...GRAD, mode: 'continuous' as const },
        CAT,
        { type: 'simple' as const, color: '#123456' },
      ]) {
        const out = applyRenderer(layer(type), r);
        expect(rendererOf(out).type).toBe(r.type);
        expect(out.metadata.texugo_map_creator.needs_review).toBeUndefined();
        const style = {
          version: 8 as const,
          sources: {
            lyr_9c170a8d: {
              type: 'geojson' as const,
              data: { type: 'FeatureCollection', features: [] },
            },
          },
          layers: [out],
        };
        expect(validateStyleMin(style as never)).toEqual([]);
      }
    }
  });

  it('switching back to simple keeps a constant colour and size', () => {
    const grad = applyRenderer(layer(), { ...GRAD, size: { from: 2, to: 9 } });
    expect(Array.isArray(grad.paint?.['circle-radius' as never])).toBe(true);
    const simple = applyRenderer(grad, { type: 'simple', color: '#00ff00' }, { baseSize: 5 });
    expect(simple.paint).toMatchObject({ 'circle-color': '#00ff00', 'circle-radius': 5 });
  });
});

describe('legend', () => {
  it('lists classes with ranges, and a No value entry', () => {
    const l = legendFor(applyRenderer(layer(), GRAD));
    expect(l.kind).toBe('classes');
    if (l.kind !== 'classes') return;
    expect(l.items.map((i) => i.label)).toEqual([
      '0 – 5',
      '5 – 12',
      '12 – 24',
      '24 – 36',
      '36 – 80',
      'No value',
    ]);
    expect(l.items[0]?.color).toBe(GRAD.colors[0]);
  });

  it('lists categories and Other', () => {
    const l = legendFor(applyRenderer(layer(), CAT));
    expect(l.kind === 'classes' && l.items.map((i) => i.label)).toEqual([
      'Acer',
      'Quercus',
      'Other',
    ]);
  });

  it('shows a gradient for continuous and a single swatch for simple', () => {
    expect(legendFor(applyRenderer(layer(), { ...GRAD, mode: 'continuous' })).kind).toBe(
      'gradient',
    );
    expect(legendFor(layer())).toEqual({ kind: 'single', shape: 'circle', color: '#e6194b' });
  });

  it('formats numbers compactly', () => {
    expect(formatNumber(1234567)).toBe('1,234,567');
    expect(formatNumber(12.345)).toBe('12.3');
    expect(formatNumber(0.12345)).toBe('0.123');
  });
});
