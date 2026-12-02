import type { Feature, FeatureCollection, Geometry } from 'geojson';
import type { LayerSpecification } from 'maplibre-gl';

export type GeoFeature = Feature<Geometry, Record<string, unknown>>;
export type GeoCollection = FeatureCollection<Geometry, Record<string, unknown>>;

/** `metadata.texugo_map_creator` on a style layer. */
export interface TexugoMapCreatorLayerMeta {
  layer_id: string;
  renderer?: { type: string; field?: string; [k: string]: unknown } | null;
  /** See src/cql/ast.ts TexugoMapCreatorFilter: `{mode: 'builder'|'text', ast, cql2_text}`. */
  filter?: { mode?: string; cql2_text?: string; ast?: unknown; [k: string]: unknown } | null;
  needs_review?: boolean;
  /** Optional labels, drawn by a derived `<id>__label` symbol layer. */
  label?: LabelConfig | null;
  /**
   * Polygon outline (fill layers): MapLibre's fill outline is always 1 px, so the
   * engines draw it as a separate line. Older maps use paint `fill-outline-color`.
   */
  stroke?: PolygonStroke | null;
  /**
   * Opacity of the whole layer 0–1 (default 1), on top of the symbology's own
   * fill/stroke/label opacities. Set from the composer's layer list.
   */
  opacity?: number;
  /** Points only: draw an image instead of the circle (src/symbology/markers.ts). */
  marker?: PointMarker | null;
  /** Mixed GeoJSON sources: the geometry kind this layer draws (added to its filter). */
  geometry?: 'point' | 'line' | 'polygon';
  /** Vector tiles: the inner layer this style layer draws (`source-layer`). */
  source_layer?: string;
}

/** MapLibre raster paint for PMTiles raster layers (all optional). */
export interface RasterSettings {
  'raster-brightness-min'?: number;
  'raster-brightness-max'?: number;
  'raster-contrast'?: number;
  'raster-saturation'?: number;
  'raster-hue-rotate'?: number;
  'raster-resampling'?: 'linear' | 'nearest';
}

/** An image point symbol. Categorized renderers can give categories their own image. */
export interface PointMarker {
  /** Public http(s) URL of the image (PNG, JPEG, GIF, WebP, AVIF, BMP, ICO or SVG). */
  url: string;
  /** Size of the image's longest side, px. */
  size: number;
  /** 0–1 (default 1). */
  opacity?: number;
  /** Degrees clockwise (default 0). */
  rotate?: number;
  /** Draw every symbol, even where they overlap (default true). */
  allow_overlap?: boolean;
  /**
   * Tinted (font-gis) icons only: outline around the icon. Missing = the default
   * white halo; null = none.
   */
  halo?: { color: string; width: number } | null;
}

export interface PolygonStroke {
  /** A colour, or (older maps) a colour expression. */
  color: unknown;
  /** 0–1 */
  opacity: number;
  /** px; 0 = no outline */
  width: number;
}

export interface LabelConfig {
  field: string;
  size: number;
  color: string;
  halo: string;
  /** Text opacity 0–1 (default 1). */
  opacity?: number;
  /** Halo opacity 0–1 (default 1). */
  halo_opacity?: number;
  /** Halo width in px (default 1.2). */
  halo_width?: number;
  /**
   * Zoom range of the labels alone (label layer minzoom/maxzoom), inside the
   * layer's own visible range. null/missing = no limit.
   */
  min_zoom?: number | null;
  max_zoom?: number | null;
  /**
   * Placement and layout (MapLibre symbol layout). All optional: a missing value
   * uses the default for the layer's geometry (see src/symbology/labels.ts).
   */
  /** symbol-placement */
  placement?: 'point' | 'line' | 'line-center';
  /** text-anchor (the part of the text that sits on the feature); 'auto' = text-variable-anchor. */
  anchor?: LabelAnchor | 'auto';
  /** text-offset in ems [x, y] (fixed anchor). */
  offset?: [number, number];
  /** text-radial-offset in ems (auto anchor). */
  distance?: number;
  /** text-rotate, degrees clockwise */
  rotate?: number;
  /** text-rotation-alignment */
  rotation_alignment?: 'auto' | 'map' | 'viewport' | 'viewport-glyph';
  /** text-pitch-alignment */
  pitch_alignment?: 'auto' | 'map' | 'viewport';
  /** text-keep-upright (line placement) */
  keep_upright?: boolean;
  /** symbol-spacing in px (line placement) */
  spacing?: number;
  /** text-max-angle in degrees (line placement) */
  max_angle?: number;
  /** text-justify */
  justify?: 'auto' | 'left' | 'center' | 'right';
  /** text-max-width in ems (wrap width) */
  max_width?: number;
  /** text-line-height in ems */
  line_height?: number;
  /** text-letter-spacing in ems */
  letter_spacing?: number;
  /** text-transform */
  transform?: 'none' | 'uppercase' | 'lowercase';
  /** text-overlap */
  overlap?: 'never' | 'always' | 'cooperative';
  /** text-ignore-placement: other symbols may overlap these labels */
  ignore_placement?: boolean;
  /** text-padding in px */
  padding?: number;
  /** symbol-avoid-edges */
  avoid_edges?: boolean;
}

export type LabelAnchor =
  | 'center'
  | 'left'
  | 'right'
  | 'top'
  | 'bottom'
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right';

/** The style layer types the composer manages (vector symbology, or raster images). */
export type DataLayerType = 'circle' | 'line' | 'fill' | 'raster';

/**
 * A style layer the composer manages: it carries `metadata.texugo_map_creator` whose
 * `layer_id` is the id of the source (and of `metadata.texugo_map_creator.sources[id]`).
 */
export type DataStyleLayer = Extract<LayerSpecification, { type: DataLayerType }> & {
  source: string;
  'source-layer'?: string;
  metadata: { texugo_map_creator: TexugoMapCreatorLayerMeta };
};

/** A vector data layer (points, lines or polygons). */
export type VectorStyleLayer = DataStyleLayer & { type: 'circle' | 'line' | 'fill' };

export interface ScreenPoint {
  x: number;
  y: number;
}
