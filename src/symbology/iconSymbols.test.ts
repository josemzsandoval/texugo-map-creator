import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import type { LayerSpecification } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';

import { defaultStyleLayer } from '@/test/layers';
import type { VectorStyleLayer as DataStyleLayer, PointMarker } from '@/map/types';

import {
  FONT_GIS_CDN,
  fontGisLocalPath,
  fontGisName,
  iconLabel,
  isFontGisUrl,
  searchIcons,
  type FontGisIcon,
} from './fontGis';
import { legendFor } from './legend';
import {
  iconImageExpression,
  iconLayerFor,
  iconSizeExpression,
  isTinted,
  markerImageId,
  markerSrc,
  withCompatibleCategoryImages,
  withMarker,
} from './markers';
import { applyRenderer, categorizedColor, type CategorizedRenderer } from './renderers';
import { coverage, sdfFromCoverage, toSdf } from './sdf';

const POI = FONT_GIS_CDN + 'svg/poi/uEA16-poi.svg';
const TREE = FONT_GIS_CDN + 'svg/misc/uEB00-tree.svg';
const PIN = 'https://img.example.org/pin.svg';

const CAT: CategorizedRenderer = {
  type: 'categorized',
  field: 'species',
  ramp: 'Set1',
  categories: [
    { value: 'oak', color: '#ff0000', image: TREE },
    { value: 'elm', color: '#00ff00', image: PIN },
    { value: 'ash', color: '#0000ff' },
  ],
  other_color: '#cccccc',
};

function points(marker: PointMarker, renderer?: CategorizedRenderer): DataStyleLayer {
  let sl = defaultStyleLayer({ id: 'p', title: 'P', geom_type: 'Point' });
  if (renderer) sl = applyRenderer(sl, renderer);
  return withMarker(sl, marker);
}

describe('font-gis catalogue helpers', () => {
  it('maps stored CDN addresses to the vendored copy', () => {
    expect(isFontGisUrl(POI)).toBe(true);
    expect(isFontGisUrl(PIN)).toBe(false);
    expect(fontGisLocalPath(POI)).toBe('/icons/font-gis/svg/poi/uEA16-poi.svg');
    expect(fontGisLocalPath(PIN)).toBe(PIN);
    expect(markerSrc(POI)).toBe('/icons/font-gis/svg/poi/uEA16-poi.svg');
    expect(fontGisName(POI)).toBe('poi');
    expect(iconLabel('north-arrow-n')).toBe('North arrow n');
  });

  it('searches names, themes and search words', () => {
    const icons: FontGisIcon[] = [
      { name: 'poi', theme: 'poi', search: ['pin', 'marker'], path: 'a' },
      { name: 'compass', theme: 'compass', search: ['north'], path: 'b' },
    ];
    expect(searchIcons(icons, 'MARK').map((i) => i.name)).toEqual(['poi']);
    expect(searchIcons(icons, 'north').map((i) => i.name)).toEqual(['compass']);
    expect(searchIcons(icons, '', 'compass').map((i) => i.name)).toEqual(['compass']);
    expect(searchIcons(icons, '')).toHaveLength(2);
  });
});

describe('tinted (font-gis) markers', () => {
  it('colours the icon with the renderer and draws a halo', () => {
    const sl = points({ url: POI, size: 24 }, CAT);
    expect(isTinted({ url: POI, size: 24 })).toBe(true);
    const layer = iconLayerFor(sl) as LayerSpecification & { paint: Record<string, unknown> };
    expect(layer.paint['icon-color']).toEqual(categorizedColor(CAT));
    expect(layer.paint['icon-halo-color']).toBe('#ffffff');
    expect(layer.paint['icon-halo-width']).toBe(1.5);

    const noHalo = iconLayerFor(points({ url: POI, size: 24, halo: null }, CAT)) as {
      paint: Record<string, unknown>;
    };
    expect(noHalo.paint['icon-halo-width']).toBeUndefined();

    const errors = validateStyleMin({
      version: 8,
      sources: {
        [sl.source]: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      },
      layers: [layer],
    } as never);
    expect(errors).toEqual([]);
  });

  it('keeps plain image markers untinted', () => {
    const layer = iconLayerFor(points({ url: PIN, size: 24 })) as {
      paint: Record<string, unknown>;
    };
    expect(layer.paint['icon-color']).toBeUndefined();
    expect(layer.paint['icon-halo-width']).toBeUndefined();
  });

  it('only mixes images of the same kind in one layer', () => {
    // POI layer: the font-gis category image is used, the plain one is not.
    const tinted = points({ url: POI, size: 24 }, CAT);
    expect(iconImageExpression(tinted)).toEqual([
      'match',
      ['to-string', ['get', 'species']],
      'oak',
      markerImageId(TREE),
      markerImageId(POI),
    ]);
    const cleaned = withCompatibleCategoryImages(tinted, true);
    const cats = (cleaned.metadata.texugo_map_creator.renderer as unknown as CategorizedRenderer)
      .categories;
    expect(cats.map((c) => c.image ?? null)).toEqual([TREE, null, null]);
  });

  it('scales tinted icons for their halo margin', () => {
    const plain = iconSizeExpression(points({ url: PIN, size: 32 })) as number;
    const tinted = iconSizeExpression(points({ url: POI, size: 32 })) as number;
    expect(plain).toBe(0.5);
    expect(tinted).toBeGreaterThan(plain);
  });

  it('legends keep the colours, with the icon', () => {
    const legend = legendFor(points({ url: POI, size: 24 }, CAT));
    expect(legend.kind).toBe('classes');
    if (legend.kind !== 'classes') return;
    expect(legend.items.map((i) => [i.color, i.tint])).toEqual([
      ['#ff0000', true],
      ['#00ff00', true],
      ['#0000ff', true],
      ['#cccccc', true],
    ]);
    expect(legend.items[0]?.image).toBe(markerSrc(TREE));
    // The plain image can't be drawn on a tinted layer: the layer icon is shown.
    expect(legend.items[1]?.image).toBe(markerSrc(POI));
  });
});

describe('sdf', () => {
  const W = 32;
  function square(rgba: number[]) {
    const img = new Uint8ClampedArray(W * W * 4);
    for (let y = 8; y < 24; y++) for (let x = 8; x < 24; x++) img.set(rgba, (y * W + x) * 4);
    const sdf = toSdf(img, W, W);
    return (x: number, y: number) => sdf[(y * W + x) * 4 + 3] as number;
  }

  it.each([
    ['black', [0, 0, 0, 255]],
    ['navy', [0, 0, 128, 255]],
    ['red', [255, 0, 0, 255]],
  ])('fills a %s shape solid, with its edge at alpha ≈ 191', (_name, rgba) => {
    const a = square(rgba);
    expect(a(16, 16)).toBe(255);
    expect(a(8, 16)).toBeGreaterThanOrEqual(191); // first pixel inside
    expect(a(7, 16)).toBeLessThan(191); // first pixel outside
    expect(a(0, 0)).toBe(0);
  });

  it('treats white details as holes', () => {
    const rgba = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 128, 255]);
    expect([...coverage(rgba, 2, 1)]).toEqual([0, 1]);
    expect(sdfFromCoverage(new Float64Array([1]), 1, 1)[0]).toBe(255); // white RGB
  });
});
