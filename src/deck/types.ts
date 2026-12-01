/**
 * deck.gl layers stored in the map document (`metadata.map_creator.deck`). They are
 * declarative: accessors are constants or MapLibre expressions evaluated per feature,
 * so the JSON never holds code.
 */

export const DECK_LAYER_TYPES = [
  'GeoJsonLayer',
  'ScatterplotLayer',
  'TextLayer',
  'IconLayer',
  'PathLayer',
  'ArcLayer',
  'HeatmapLayer',
  'HexagonLayer',
  'GridLayer',
] as const;

export type DeckLayerType = (typeof DECK_LAYER_TYPES)[number];

/** A constant, or a MapLibre expression (an array whose first item is an operator name). */
export type DeckValue = unknown;

export interface DeckLayerSpec {
  id: string;
  type: DeckLayerType;
  /** Display name in the layer list. */
  title?: string;
  /** A GeoJSON source of the style (shares its data with the MapLibre layers)… */
  source?: string;
  /** …or a GeoJSON URL of its own. */
  data?: string;
  /** Draw below this style layer (interleaved with MapLibre); none = on top. */
  beforeId?: string;
  visible?: boolean;
  /** 0–1 */
  opacity?: number;
  /** Shown only from / below these zooms. */
  minzoom?: number;
  maxzoom?: number;
  /** Optional MapLibre filter expression on the features. */
  filter?: unknown;
  /** deck.gl props: constants, colours ('#rrggbb' or [r,g,b,a]) or expressions. */
  props: Record<string, DeckValue>;
}
