/**
 * The deck.gl layer types the composer offers: each one's editable props (with how
 * the value is read) and the defaults a new layer starts with.
 */
import { tKey } from '@/i18n';

import type { AccessorKind } from './accessors';
import { POLYGON_PLACEMENTS } from './labelPoint';
import type { DeckLayerType } from './types';

export interface PropDef {
  key: string;
  label: string;
  /** How a value is read; accessor props may also hold an expression. */
  kind: AccessorKind;
  /** True for per-feature accessors (`get…`), which may be expressions. */
  accessor?: boolean;
  min?: number;
  max?: number;
  step?: number;
  options?: readonly string[];
  /** A text picked from the layer's columns by default (ƒ to edit the expression). */
  columnList?: boolean;
  /** Display names of `options` (else the value is shown). */
  optionLabels?: Readonly<Record<string, string>>;
  /** Shown in the editor's "more" section. */
  advanced?: boolean;
}

export interface LayerTypeDef {
  label: string;
  description: string;
  /** Which geometries make sense as input. */
  geometry: 'any' | 'point' | 'line';
  props: PropDef[];
  defaults: Record<string, unknown>;
  /** Props always passed (units etc.), not editable. */
  fixed?: Record<string, unknown>;
}

/** Fonts every browser can draw for TextLayer (canvas fonts: system font stacks). */
export const FONTS: Readonly<Record<string, string>> = {
  'Helvetica, Arial, sans-serif': 'Helvetica / Arial',
  'system-ui, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif': 'System UI',
  'Verdana, Geneva, sans-serif': 'Verdana',
  'Tahoma, Geneva, sans-serif': 'Tahoma',
  '"Trebuchet MS", Helvetica, sans-serif': 'Trebuchet MS',
  'Impact, "Arial Black", sans-serif': 'Impact',
  'Georgia, serif': 'Georgia',
  '"Times New Roman", Times, serif': 'Times New Roman',
  '"Palatino Linotype", Palatino, "Book Antiqua", serif': 'Palatino',
  '"Courier New", Courier, monospace': 'Courier New',
  'Consolas, Menlo, Monaco, monospace': 'Consolas / Menlo',
};

const color = (key: string, label: string, advanced = false): PropDef => ({
  key,
  label,
  kind: 'color',
  accessor: true,
  advanced,
});
const num = (key: string, label: string, opts: Partial<PropDef> = {}): PropDef => ({
  key,
  label,
  kind: 'number',
  ...opts,
});
const bool = (key: string, label: string, advanced = false): PropDef => ({
  key,
  label,
  kind: 'boolean',
  advanced,
});
const position = (key = 'getPosition', label: string = tKey('Position')): PropDef => ({
  key,
  label,
  kind: 'position',
  accessor: true,
  advanced: key === 'getPosition',
});

const AGGREGATIONS = ['SUM', 'MEAN', 'MIN', 'MAX', 'COUNT'] as const;

export const LAYER_TYPES: Record<DeckLayerType, LayerTypeDef> = {
  GeoJsonLayer: {
    label: 'GeoJSON',
    description: tKey('Points, lines and polygons; polygons can be extruded in 3D.'),
    geometry: 'any',
    props: [
      color('getFillColor', tKey('Fill colour')),
      color('getLineColor', tKey('Line colour')),
      num('getLineWidth', tKey('Line width (px)'), { accessor: true, min: 0, max: 50, step: 0.5 }),
      num('getPointRadius', tKey('Point radius (px)'), {
        accessor: true,
        min: 0,
        max: 100,
        step: 0.5,
      }),
      bool('filled', tKey('Filled')),
      bool('stroked', tKey('Stroked')),
      bool('extruded', tKey('Extruded (3D)'), true),
      num('getElevation', tKey('Elevation (m)'), { accessor: true, min: 0, advanced: true }),
      num('elevationScale', tKey('Elevation scale'), { min: 0, step: 0.1, advanced: true }),
    ],
    defaults: {
      getFillColor: '#289edb99',
      getLineColor: '#243044',
      getLineWidth: 1,
      getPointRadius: 5,
      filled: true,
      stroked: true,
      extruded: false,
      getElevation: 0,
      elevationScale: 1,
    },
    fixed: { lineWidthUnits: 'pixels', pointRadiusUnits: 'pixels' },
  },
  ScatterplotLayer: {
    label: 'Scatterplot',
    description: tKey('A circle per feature, sized and coloured by its attributes.'),
    geometry: 'point',
    props: [
      position(),
      num('getRadius', tKey('Radius (px)'), { accessor: true, min: 0, max: 200, step: 0.5 }),
      color('getFillColor', tKey('Fill colour')),
      color('getLineColor', tKey('Line colour')),
      num('getLineWidth', tKey('Line width (px)'), { accessor: true, min: 0, max: 20, step: 0.5 }),
      bool('stroked', tKey('Stroked')),
      num('radiusMinPixels', tKey('Min radius (px)'), { min: 0, max: 50, advanced: true }),
      num('radiusMaxPixels', tKey('Max radius (px)'), { min: 0, max: 500, advanced: true }),
    ],
    defaults: {
      getRadius: 6,
      getFillColor: '#2f9e5bcc',
      getLineColor: '#ffffff',
      getLineWidth: 1,
      stroked: true,
      radiusMinPixels: 1,
      radiusMaxPixels: 100,
    },
    fixed: { radiusUnits: 'pixels', lineWidthUnits: 'pixels' },
  },
  TextLayer: {
    label: 'Text',
    description: tKey('Labels drawn by deck.gl, with any font and an outline or background.'),
    geometry: 'any',
    props: [
      { key: 'getText', label: tKey('Text'), kind: 'string', accessor: true, columnList: true },
      {
        key: 'polygonPlacement',
        label: tKey('Polygon labels'),
        kind: 'string',
        options: POLYGON_PLACEMENTS,
        optionLabels: {
          inside: tKey('Inside (visual centre)'),
          centroid: tKey('Centroid'),
          bbox: tKey('Bounding box centre'),
        },
      },
      bool('fitInside', tKey('Only labels that fit inside the polygon')),
      position(),
      num('getSize', tKey('Size (px)'), { accessor: true, min: 4, max: 96 }),
      color('getColor', tKey('Colour')),
      num('getAngle', tKey('Angle (°)'), { accessor: true, min: -180, max: 180, advanced: true }),
      {
        key: 'getTextAnchor',
        label: tKey('Horizontal anchor'),
        kind: 'string',
        accessor: true,
        options: ['start', 'middle', 'end'],
      },
      {
        key: 'getAlignmentBaseline',
        label: tKey('Vertical anchor'),
        kind: 'string',
        accessor: true,
        options: ['top', 'center', 'bottom'],
      },
      {
        key: 'fontFamily',
        label: tKey('Font'),
        kind: 'string',
        options: Object.keys(FONTS),
        optionLabels: FONTS,
        advanced: true,
      },
      {
        key: 'fontWeight',
        label: tKey('Font weight'),
        kind: 'string',
        options: ['normal', 'bold'],
        advanced: true,
      },
      num('outlineWidth', tKey('Outline width'), { min: 0, max: 10, step: 0.5 }),
      { key: 'outlineColor', label: tKey('Outline colour'), kind: 'color' },
      bool('background', tKey('Background'), true),
      color('getBackgroundColor', tKey('Background colour'), true),
      bool('billboard', tKey('Face the camera'), true),
    ],
    defaults: {
      getText: ['to-string', ['coalesce', ['get', 'name'], '']],
      polygonPlacement: 'inside',
      fitInside: false,
      getSize: 14,
      getColor: '#243044',
      getAngle: 0,
      getTextAnchor: 'middle',
      getAlignmentBaseline: 'center',
      fontFamily: 'Helvetica, Arial, sans-serif',
      fontWeight: 'bold',
      outlineWidth: 2,
      outlineColor: '#ffffff',
      background: false,
      getBackgroundColor: '#ffffff',
      billboard: true,
    },
    fixed: { sizeUnits: 'pixels', characterSet: 'auto' },
  },
  IconLayer: {
    label: 'Icon',
    description: tKey('An image per feature, from a public image URL.'),
    geometry: 'point',
    props: [
      { key: 'iconUrl', label: tKey('Image URL'), kind: 'string', accessor: true },
      position(),
      num('getSize', tKey('Size (px)'), { accessor: true, min: 1, max: 256 }),
      num('getAngle', tKey('Angle (°)'), { accessor: true, min: -180, max: 180, advanced: true }),
      bool('billboard', tKey('Face the camera'), true),
    ],
    defaults: {
      iconUrl: '',
      getSize: 24,
      getAngle: 0,
      billboard: true,
    },
    fixed: { sizeUnits: 'pixels' },
  },
  PathLayer: {
    label: 'Path',
    description: tKey('Lines with pixel widths, rounded caps and joins.'),
    geometry: 'line',
    props: [
      { key: 'getPath', label: tKey('Path'), kind: 'path', accessor: true, advanced: true },
      color('getColor', tKey('Colour')),
      num('getWidth', tKey('Width (px)'), { accessor: true, min: 0, max: 50, step: 0.5 }),
      bool('capRounded', tKey('Rounded caps')),
      bool('jointRounded', tKey('Rounded joins')),
    ],
    defaults: { getColor: '#289edb', getWidth: 3, capRounded: true, jointRounded: true },
    fixed: { widthUnits: 'pixels' },
  },
  ArcLayer: {
    label: 'Arc',
    description: tKey('Flows: an arc from a source to a target position per feature.'),
    geometry: 'any',
    props: [
      position('getSourcePosition', tKey('From')),
      position('getTargetPosition', tKey('To')),
      color('getSourceColor', tKey('Source colour')),
      color('getTargetColor', tKey('Target colour')),
      num('getWidth', tKey('Width (px)'), { accessor: true, min: 0, max: 50, step: 0.5 }),
      num('getHeight', tKey('Height'), {
        accessor: true,
        min: 0,
        max: 5,
        step: 0.1,
        advanced: true,
      }),
      bool('greatCircle', tKey('Great circle'), true),
    ],
    defaults: {
      getSourcePosition: 'geometry',
      getTargetPosition: ['get', 'to'],
      getSourceColor: '#2f9e5b',
      getTargetColor: '#289edb',
      getWidth: 2,
      getHeight: 1,
      greatCircle: false,
    },
    fixed: { widthUnits: 'pixels' },
  },
  HeatmapLayer: {
    label: 'Heatmap',
    description: tKey('Point density as a smooth colour surface.'),
    geometry: 'point',
    props: [
      position(),
      num('getWeight', tKey('Weight'), { accessor: true, min: 0 }),
      num('radiusPixels', tKey('Radius (px)'), { min: 1, max: 200 }),
      num('intensity', tKey('Intensity'), { min: 0, max: 10, step: 0.1 }),
      num('threshold', tKey('Threshold'), { min: 0, max: 1, step: 0.01, advanced: true }),
      {
        key: 'aggregation',
        label: tKey('Aggregation'),
        kind: 'string',
        options: ['SUM', 'MEAN'],
        advanced: true,
      },
    ],
    defaults: { getWeight: 1, radiusPixels: 30, intensity: 1, threshold: 0.05, aggregation: 'SUM' },
  },
  HexagonLayer: {
    label: 'Hexagon',
    description: tKey('Points binned into hexagons, coloured (and raised) by count or a value.'),
    geometry: 'point',
    props: [
      position(),
      num('radius', tKey('Hexagon radius (m)'), { min: 10, step: 10 }),
      bool('extruded', tKey('Extruded (3D)')),
      num('elevationScale', tKey('Elevation scale'), { min: 0, step: 1 }),
      num('coverage', tKey('Coverage'), { min: 0, max: 1, step: 0.05, advanced: true }),
      num('getColorWeight', tKey('Colour weight'), { accessor: true, min: 0, advanced: true }),
      {
        key: 'colorAggregation',
        label: tKey('Colour aggregation'),
        kind: 'string',
        options: AGGREGATIONS,
        advanced: true,
      },
      num('getElevationWeight', tKey('Elevation weight'), {
        accessor: true,
        min: 0,
        advanced: true,
      }),
      {
        key: 'elevationAggregation',
        label: tKey('Elevation aggregation'),
        kind: 'string',
        options: AGGREGATIONS,
        advanced: true,
      },
      num('upperPercentile', tKey('Upper percentile'), { min: 0, max: 100, advanced: true }),
    ],
    defaults: {
      radius: 1000,
      extruded: false,
      elevationScale: 20,
      coverage: 0.9,
      getColorWeight: 1,
      colorAggregation: 'SUM',
      getElevationWeight: 1,
      elevationAggregation: 'SUM',
      upperPercentile: 100,
    },
  },
  GridLayer: {
    label: 'Grid',
    description: tKey(
      'Points binned into square cells, coloured (and raised) by count or a value.',
    ),
    geometry: 'point',
    props: [
      position(),
      num('cellSize', tKey('Cell size (m)'), { min: 10, step: 10 }),
      bool('extruded', tKey('Extruded (3D)')),
      num('elevationScale', tKey('Elevation scale'), { min: 0, step: 1 }),
      num('coverage', tKey('Coverage'), { min: 0, max: 1, step: 0.05, advanced: true }),
      num('getColorWeight', tKey('Colour weight'), { accessor: true, min: 0, advanced: true }),
      {
        key: 'colorAggregation',
        label: tKey('Colour aggregation'),
        kind: 'string',
        options: AGGREGATIONS,
        advanced: true,
      },
    ],
    defaults: {
      cellSize: 1000,
      extruded: false,
      elevationScale: 20,
      coverage: 0.9,
      getColorWeight: 1,
      colorAggregation: 'SUM',
    },
  },
};

/** The kind of a prop (unknown props pass through as-is). */
export function propKind(type: DeckLayerType, key: string): AccessorKind | null {
  return LAYER_TYPES[type].props.find((p) => p.key === key)?.kind ?? null;
}
