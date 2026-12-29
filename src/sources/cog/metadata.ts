/**
 * Reads the structure of a Cloud Optimized GeoTIFF: its bands, resolution levels
 * (overviews), where it lies and in which coordinate system.
 */
import { GeoTIFF, type GeoTIFFImage } from 'geotiff';

import { newCacheId } from '../raster/cache';
import { RasterError } from '../raster/error';
import {
  extentOf,
  resolutionOf,
  type Affine,
  type Level as BaseLevel,
  type LevelReader,
  type RasterDataset,
  type Variable as BaseVariable,
} from '../raster/model';
import { BlockReader, checkReadable, tagOf, YCBCR } from './blocks';
import { crsOfGeoKeys, type GeoKeys } from './crs';
import { httpRanges, type ReadRange } from '../ranges';
import { PagedSource } from './source';

export interface Level extends BaseLevel {
  cells: BlockReader;
  /** The internal mask of this level (0: no data). */
  mask?: BlockReader;
}

export type Variable = BaseVariable<Level>;

export type Dataset = RasterDataset<Level>;

const REDUCED = 1;
const MASK = 4;
const PALETTE = 3;
const RGB = 2;
/** Without tiles the whole image may be read: fine only for small ones. */
const MAX_UNTILED = 4096 * 4096;

async function numbers(image: GeoTIFFImage, tag: string): Promise<number[] | null> {
  const dir = image.fileDirectory as unknown as {
    hasTag: (n: string) => boolean;
    loadValue: (n: string) => Promise<unknown>;
  };
  if (!dir.hasTag(tag)) return null;
  const v = await dir.loadValue(tag);
  return typeof v === 'number' ? [v] : Array.from(v as ArrayLike<number>, Number);
}

/** The position of the cells' corners, from the tags of the full-size image. */
async function transformOf(image: GeoTIFFImage, keys: GeoKeys): Promise<Affine | null> {
  const matrix = await numbers(image, 'ModelTransformation');
  const scale = await numbers(image, 'ModelPixelScale');
  const tie = await numbers(image, 'ModelTiepoint');
  let t: Affine | null = null;
  if (matrix && matrix.length >= 8) {
    t = [0, 1, 3, 4, 5, 7].map((i) => matrix[i]) as Affine;
  } else if (scale && tie && tie.length >= 6) {
    const [sx, sy] = scale as [number, number];
    const [i, j, , x, y] = tie as [number, number, number, number, number];
    t = [sx, 0, x - i * sx, 0, -sy, y + j * sy];
  }
  if (!t || !t.every(Number.isFinite) || t[0] * t[4] - t[1] * t[3] === 0) return null;
  // "Pixel is point": the position is that of the cells' centres.
  if (keys.GTRasterTypeGeoKey === 2) {
    t = [t[0], t[1], t[2] - (t[0] + t[1]) / 2, t[3], t[4], t[5] - (t[3] + t[4]) / 2];
  }
  return t;
}

/** The file's colours as RGB triples (stored as all the reds, then greens, then blues). */
function paletteOf(map: number[]): Uint8Array {
  const n = Math.floor(map.length / 3);
  // 16-bit numbers; some programs write 0–255.
  const shift = map.some((v) => v > 255) ? 8 : 0;
  const out = new Uint8Array(n * 3);
  for (let i = 0; i < n; i++) {
    for (let ch = 0; ch < 3; ch++) out[i * 3 + ch] = (map[ch * n + i] as number) >> shift;
  }
  return out;
}

async function openImages(read: ReadRange): Promise<GeoTIFFImage[]> {
  const source = new PagedSource(read) as unknown as Parameters<typeof GeoTIFF.fromSource>[0];
  try {
    const tiff = await GeoTIFF.fromSource(source);
    const count = await tiff.getImageCount();
    return await Promise.all(Array.from({ length: count }, (_, i) => tiff.getImage(i)));
  } catch (e) {
    // geotiff.js: a header that is not TIFF.
    if (e instanceof Error && /^Invalid (byte order|magic number)/.test(e.message)) {
      throw new RasterError('This is not a TIFF file.');
    }
    throw e;
  }
}

/** Open a COG by URL. */
export async function openCog(url: string, read: ReadRange = httpRanges(url)): Promise<Dataset> {
  const images = await openImages(read);
  const main = images[0];
  if (!main) throw new RasterError('The file has no images.');
  checkReadable(main);
  const width = main.getWidth();
  const height = main.getHeight();
  if (!main.isTiled && width * height > MAX_UNTILED) {
    throw new RasterError(
      'This GeoTIFF is not cloud-optimized (it has no tiles), and it is too large to read whole.',
    );
  }

  const keys = (main.getGeoKeys() ?? {}) as GeoKeys;
  const base = await transformOf(main, keys);
  if (!base) {
    throw new RasterError('The file does not say where it lies: it is not a GeoTIFF with a grid.');
  }
  if (!keys.ProjectedCSTypeGeoKey && !keys.GeographicTypeGeoKey) {
    throw new RasterError('The file has no coordinate system.');
  }
  const { crs, approximate } = await crsOfGeoKeys(keys);

  const id = newCacheId();
  const kindOf = (image: GeoTIFFImage) => tagOf(image, 'NewSubfileType', 0);
  const samples = main.getSamplesPerPixel();
  const readers = new Map(images.map((image, i) => [image, new BlockReader(image, `${id}|${i}`)]));
  const masks = images.filter((i) => kindOf(i) & MASK);
  const levels = images
    .filter(
      (image) =>
        image === main ||
        (kindOf(image) & REDUCED &&
          !(kindOf(image) & MASK) &&
          image.getSamplesPerPixel() === samples),
    )
    .map((image): Level => {
      const w = image.getWidth();
      const h = image.getHeight();
      // Overviews say nothing about their position; their sizes are rounded, not exact halves.
      const [a, b, c, d, e, f] = base;
      const sx = width / w;
      const sy = height / h;
      const transform: Affine = [a * sx, b * sy, c, d * sx, e * sy, f];
      const cells = readers.get(image) as BlockReader;
      // A mask has the size and the blocks of its image.
      const mask = masks
        .filter((m) => m.getWidth() === w && m.getHeight() === h)
        .map((m) => readers.get(m) as BlockReader)
        .find((m) => m.width === cells.width && m.height === cells.height);
      return {
        width: w,
        height: h,
        transform,
        resolution: resolutionOf(transform),
        cells,
        ...(mask ? { mask } : {}),
      };
    })
    .sort((x, y) => x.resolution - y.resolution);

  const photometric = tagOf(main, 'PhotometricInterpretation', 1);
  const colours = photometric === RGB || photometric === YCBCR ? 3 : 1;
  // The samples beyond the colours: 1 and 2 mean opacity.
  const extra = (await numbers(main, 'ExtraSamples')) ?? [];
  const opacityAt = extra.findIndex((v) => v === 1 || v === 2);
  const alpha = opacityAt < 0 ? -1 : samples - extra.length + opacityAt;

  const map = photometric === PALETTE ? await numbers(main, 'ColorMap') : null;
  const palette = map ? paletteOf(map) : null;
  const extent = extentOf(levels[0] as Level, crs);
  const single = main.getSampleFormat(0) === 3 && main.getBitsPerSample(0) === 32;
  const stored = main.getGDALNoData();
  const noData = stored !== null && single ? Math.fround(stored) : stored;

  const scales = new Map<string, { sample: number; scale: number; offset: number }>();
  const variables: Variable[] = [];
  for (let sample = 0; sample < samples; sample++) {
    if (sample === alpha) continue;
    const name = String(sample + 1);
    const about = (await main.getGDALMetadata(sample)) ?? {};
    const number = (v: unknown, fallback: number) =>
      typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : fallback;
    scales.set(name, { sample, scale: number(about.SCALE, 1), offset: number(about.OFFSET, 0) });
    const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    const units = text(about.UNITTYPE);
    variables.push({
      name,
      title: text(about.DESCRIPTION) || name,
      ...(units ? { units } : {}),
      crs,
      levels,
      dimensions: [],
      extent,
      ...(palette && sample === 0 ? { palette } : {}),
    });
  }

  const reader = async (v: BaseVariable, l: BaseLevel): Promise<LevelReader> => {
    const { cells, mask } = l as Level;
    const { sample, scale, offset } = scales.get(v.name) as {
      sample: number;
      scale: number;
      offset: number;
    };
    return {
      chunkWidth: cells.width,
      chunkHeight: cells.height,
      chunk: async (row, col) => {
        const [values, shown, opacity] = await Promise.all([
          cells.block(row, col, sample),
          mask?.block(row, col, 0),
          alpha < 0 ? undefined : cells.block(row, col, alpha),
        ]);
        return {
          at: (r, c) => {
            if (shown?.at(r, c, 0) === 0 || opacity?.at(r, c, alpha) === 0) return NaN;
            const value = values.at(r, c, sample);
            return value === noData ? NaN : value * scale + offset;
          },
        };
      },
    };
  };

  const eightBit = main.getSampleFormat(0) === 1 && main.getBitsPerSample(0) === 8;
  return {
    url,
    variables,
    variable: async (name) => {
      const v = variables.find((x) => x.name === name);
      if (!v) throw new RasterError(`The file has no band ${name}.`);
      return v;
    },
    reader,
    rgbNeedsOne: true,
    natural: palette
      ? { variables: ['1'], palette: true }
      : { variables: colours === 3 && variables.length >= 3 ? ['1', '2', '3'] : ['1'] },
    ...(eightBit ? { rgbRange: [0, 255] } : {}),
    ...(approximate ? { approximate } : {}),
  };
}
