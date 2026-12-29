/**
 * What a raster format (GeoZarr, COG) must tell for its data to be drawn as map tiles:
 * variables, their resolution levels and where they lie, and how to read their cells.
 */
import type { Crs, Extent, XY } from './crs';
import { RasterError } from './error';

/** `[a, b, c, d, e, f]`: x = a·col + b·row + c, y = d·col + e·row + f (cell corners). */
export type Affine = [number, number, number, number, number, number];

export interface Level {
  width: number;
  height: number;
  transform: Affine;
  /** Cell size in CRS units. */
  resolution: number;
}

export interface Dimension {
  name: string;
  size: number;
}

/** What is drawn on its own or as one of red, green and blue: a variable, or a band. */
export interface Variable<L extends Level = Level> {
  name: string;
  title: string;
  units?: string;
  crs: Crs;
  /** Finest first. */
  levels: L[];
  /** The dimensions that are not x or y (time, band…). */
  dimensions: Dimension[];
  /** Lon/lat. */
  extent: Extent;
  /** The colours the file gives its values: RGB triples, by value. */
  palette?: Uint8Array;
}

/** A block of cells that is read at once. */
export interface ChunkValues {
  /** Value at a row and column of the chunk; NaN where there is no data. */
  at: (row: number, col: number) => number;
}

/** One level of a variable, cut at a position of its other dimensions. */
export interface LevelReader {
  chunkWidth: number;
  chunkHeight: number;
  chunk: (row: number, col: number) => Promise<ChunkValues>;
}

export interface RasterDataset<L extends Level = Level> {
  url: string;
  /** Empty when the data does not list its variables; ask `variable()` by name. */
  variables: Variable<L>[];
  /** A variable by name (also one that is not listed). */
  variable: (name: string) => Promise<Variable<L>>;
  /** `select`: positions along the other dimensions. */
  reader: (v: Variable, level: Level, select?: Record<string, number>) => Promise<LevelReader>;
  /**
   * RGB: a pixel is hidden only when none of the three has data. For images whose "no
   * data" value (often 0) is also a normal dark value of a single band.
   */
  rgbNeedsOne?: boolean;
  /** How the data says it is to be seen, when it does. */
  natural?: Pick<RasterSpec, 'variables' | 'palette'>;
  /** RGB: the values of dark and bright, when the data's type gives them (8 bits). */
  rgbRange?: [number, number];
  /** Its position can be some 100 m off (an older datum without a known shift). */
  approximate?: boolean;
}

/** What a layer draws. Each format writes it in its tile URLs. */
export interface RasterSpec {
  /** The address of the data. */
  url: string;
  /** One variable (colour ramp) or three (red, green, blue). */
  variables: string[];
  /** The values drawn with the first and the last colour (RGB: dark and bright). */
  range: [number, number];
  /** The ramp's name, for the editor; the colours are what is drawn. */
  ramp?: string;
  /** `#rrggbb`, low to high. */
  colors?: string[];
  /** Position along the dimensions that are not x or y. */
  select?: Record<string, number>;
  /** Draw one variable with the colours its file gives, not with a ramp. */
  palette?: boolean;
}

export interface TileCoords {
  z: number;
  x: number;
  y: number;
}

export const resolutionOf = (t: Affine) => Math.sqrt(Math.abs(t[0] * t[4] - t[1] * t[3]));

export function applyAffine(t: Affine, col: number, row: number): XY {
  return [t[0] * col + t[1] * row + t[2], t[3] * col + t[4] * row + t[5]];
}

/** The lon/lat box of a level: inside points too, for areas around a pole. */
export function extentOf(level: Level, crs: Crs): Extent {
  const N = 20;
  const e: Extent = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i <= N; i++) {
    for (let j = 0; j <= N; j++) {
      const xy = applyAffine(level.transform, (level.width * i) / N, (level.height * j) / N);
      const p = crs.geographic ? xy : crs.inverse(xy);
      if (!p) continue;
      e[0] = Math.min(e[0], p[0]);
      e[1] = Math.min(e[1], p[1]);
      e[2] = Math.max(e[2], p[0]);
      e[3] = Math.max(e[3], p[1]);
    }
  }
  if (e[0] > e[2]) throw new RasterError('The position of the data could not be worked out.');
  if (e[0] >= 180) {
    e[0] -= 360;
    e[2] -= 360;
  } else if (e[2] > 180 + 1e-6 || e[0] < -180 - 1e-6) {
    // Longitudes 0–360, or across the antimeridian.
    e[0] = -180;
    e[2] = 180;
  }
  return [Math.max(e[0], -180), Math.max(e[1], -90), Math.min(e[2], 180), Math.min(e[3], 90)];
}
