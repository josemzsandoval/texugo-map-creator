import type { Polygon, Position } from 'geojson';
import { describe, expect, it } from 'vitest';

import type { GeoFeature } from '@/map/types';

import { newDeckLayer } from './defaults';
import { boxInPolygon, centroidOf, labelFits, labelPoint, polylabel } from './labelPoint';
import { deckProps } from './registry';

/** A "U": two 1-wide arms joined at the bottom; its box centre (2, 2) is in the gap. */
const U: Polygon = {
  type: 'Polygon',
  coordinates: [
    [
      [0, 0],
      [4, 0],
      [4, 4],
      [3, 4],
      [3, 1],
      [1, 1],
      [1, 4],
      [0, 4],
      [0, 0],
    ],
  ],
};

/** Ray-casting point-in-ring test. */
function inside([x, y]: Position, ring: Position[]): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i] as [number, number];
    const [bx, by] = ring[j] as [number, number];
    if (ay > y! !== by > y! && x! < ((bx - ax) * (y! - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
}

const square = (x: number, y: number, s: number): Position[][] => [
  [
    [x, y],
    [x + s, y],
    [x + s, y + s],
    [x, y + s],
    [x, y],
  ],
];

describe('polygon label placement', () => {
  it('puts "inside" labels inside a concave polygon, where the box centre is not', () => {
    const ring = U.coordinates[0]!;
    expect(inside(labelPoint(U, 'bbox')!, ring)).toBe(false);
    const p = labelPoint(U, 'inside')!;
    expect(inside(p, ring)).toBe(true);
    // The widest part of a U is the bottom bar's corners: about 0.5 from every edge.
    expect(p[1]!).toBeLessThan(1.5);
  });

  it('finds the centre of a square and the centroid of a polygon with a hole', () => {
    const [x, y] = polylabel(square(0, 0, 10));
    expect(x).toBeCloseTo(5, 1);
    expect(y).toBeCloseTo(5, 1);
    expect(centroidOf(square(0, 0, 2))).toEqual([1, 1]);
    // A 4×4 square with a 2×2 hole in its right half: the centroid moves left.
    const holed = [square(0, 0, 4)[0]!, square(2, 1, 2)[0]!.slice().reverse()];
    const [cx, cy] = centroidOf(holed);
    expect(cx).toBeCloseTo((16 * 2 - 4 * 3) / 12, 6);
    expect(cy).toBeCloseTo(2, 6);
  });

  it('labels the largest part of a multipolygon', () => {
    const p = labelPoint(
      { type: 'MultiPolygon', coordinates: [square(0, 0, 1), square(10, 10, 4)] },
      'centroid',
    );
    expect(p).toEqual([12, 12]);
  });

  it('leaves points and lines at their usual anchor', () => {
    expect(labelPoint({ type: 'Point', coordinates: [3, 4] })).toEqual([3, 4]);
    expect(
      labelPoint({
        type: 'LineString',
        coordinates: [
          [0, 0],
          [1, 1],
          [2, 2],
        ],
      }),
    ).toEqual([1, 1]);
  });

  it('is what TextLayer draws, per the chosen placement', () => {
    const f: GeoFeature = { type: 'Feature', geometry: U, properties: {} } as GeoFeature;
    const pos = (placement?: string) => {
      const spec = newDeckLayer('TextLayer', { source: 'x' });
      if (placement) spec.props.polygonPlacement = placement;
      const props = deckProps(spec, 3).props as {
        getPosition: (f: GeoFeature) => Position;
        updateTriggers: Record<string, string>;
        polygonPlacement?: unknown;
      };
      return props;
    };
    expect(inside(pos().getPosition(f), U.coordinates[0]!)).toBe(true); // default: inside
    expect(pos('bbox').getPosition(f)).toEqual([2, 2]);
    expect(pos('bbox').updateTriggers.getPosition).not.toBe(pos().updateTriggers.getPosition);
    expect(pos().polygonPlacement).toBeUndefined(); // not a deck.gl prop
    // A position read from the data is left alone.
    const spec = newDeckLayer('TextLayer', { source: 'x' });
    spec.props.getPosition = ['get', 'xy'];
    const fixed = deckProps(spec, 3).props.getPosition as (f: GeoFeature) => Position;
    expect(fixed({ ...f, properties: { xy: [7, 8] } } as GeoFeature)).toEqual([7, 8]);
  });
});

describe('labels that fit inside the polygon', () => {
  // A 1° square on the equator: about 11 px wide at zoom 3, about 364 px at zoom 8.
  const sq: Polygon = { type: 'Polygon', coordinates: square(0, 0, 1) };
  const label = { width: 100, height: 16 };

  it('tests a box against the polygon, its edges and its holes', () => {
    const ring = square(0, 0, 10);
    expect(boxInPolygon([1, 1, 3, 3], ring)).toBe(true);
    expect(boxInPolygon([8, 8, 12, 12], ring)).toBe(false); // sticks out
    const holed = [ring[0]!, square(4, 4, 2)[0]!];
    expect(boxInPolygon([1, 1, 3, 3], holed)).toBe(true);
    expect(boxInPolygon([3, 3, 7, 7], holed)).toBe(false); // the hole is inside the box
    // A U: a box across the gap between the arms has its corners inside, edges across it.
    expect(boxInPolygon([0.2, 3, 3.8, 3.5], U.coordinates)).toBe(false);
  });

  it('fits once zoomed in far enough', () => {
    expect(labelFits(sq, 'inside', label, 3)).toBe(false);
    expect(labelFits(sq, 'inside', label, 8)).toBe(true);
    // A point label always fits.
    expect(labelFits({ type: 'Point', coordinates: [0, 0] }, 'inside', label, 0)).toBe(true);
  });

  it('accounts for the text anchor', () => {
    // At zoom 8 a 300 px label is ~0.82° wide: centred it fits, starting at the
    // centre it overflows the right edge.
    const wide = { width: 300, height: 16 };
    expect(labelFits(sq, 'inside', wide, 8)).toBe(true);
    expect(labelFits(sq, 'inside', { ...wide, anchor: 'start' }, 8)).toBe(false);
  });

  it('blanks the labels that do not fit in the TextLayer, per zoom', () => {
    const f = { type: 'Feature', geometry: sq, properties: { name: 'Square' } } as GeoFeature;
    const build = (zoom: number, fitInside: boolean) => {
      const spec = newDeckLayer('TextLayer', { source: 'x' });
      spec.props.getText = ['get', 'name'];
      spec.props.fitInside = fitInside;
      return deckProps(spec, zoom);
    };
    const text = (zoom: number, fit = true) =>
      (build(zoom, fit).props.getText as (f: GeoFeature) => string)(f);
    expect(text(2)).toBe('');
    expect(text(9)).toBe('Square');
    expect(text(2, false)).toBe('Square');
    expect(build(2, true).zoomDependent).toBe(true);
    expect(build(2, false).zoomDependent).toBe(false);
    const trig = (z: number) =>
      (build(z, true).props.updateTriggers as Record<string, string>).getText;
    expect(trig(2)).not.toBe(trig(9));
    expect((build(2, true).props as { fitInside?: unknown }).fitInside).toBeUndefined();
  });
});
