/** Reads and decodes the blocks (tiles, or groups of strips) of one image of a TIFF. */
import { getDecoder, Pool, type GeoTIFFImage } from 'geotiff';

import { cached } from '../raster/cache';
import { RasterError } from '../raster/error';

type Values = ArrayLike<number> & { buffer: ArrayBufferLike; byteLength: number };
type Decoder = { decode: (block: ArrayBuffer) => Promise<ArrayBufferLike> };

export const JPEG = 7;
const LERC = 34887;
export const YCBCR = 6;
/** Strips are read in groups of about this many rows. */
const STRIP_ROWS = 256;

export interface Block {
  /** Value of a sample at a row and column of the block. */
  at: (row: number, col: number, sample: number) => number;
  bytes: number;
}

let pool: Pool | null = null;

/** Workers for decoding (none in tests, where there are no workers). */
function workers(): Pool | null {
  if (typeof Worker === 'undefined') return null;
  return (pool ??= new Pool(Math.min(4, navigator.hardwareConcurrency || 2)));
}

/** JPEG stores luminance and colour differences; geotiff.js gives them as they are. */
function toRgb(d: Uint8Array): void {
  const c = new Uint8ClampedArray(3);
  for (let i = 0; i + 2 < d.length; i += 3) {
    const y = d[i] as number;
    const cb = (d[i + 1] as number) - 128;
    const cr = (d[i + 2] as number) - 128;
    c[0] = y + 1.402 * cr;
    c[1] = y - 0.344136 * cb - 0.714136 * cr;
    c[2] = y + 1.772 * cb;
    d[i] = c[0];
    d[i + 1] = c[1];
    d[i + 2] = c[2];
  }
}

export class BlockReader {
  readonly width: number;
  readonly height: number;
  /** All samples of a cell are stored together (else one block for each sample). */
  readonly together: boolean;
  private readonly partHeight: number;
  private readonly partsPerBlock: number;
  private decoder: Promise<Decoder> | null = null;

  constructor(
    readonly image: GeoTIFFImage,
    private readonly key: string,
  ) {
    this.width = image.getTileWidth();
    this.partHeight = image.getTileHeight();
    this.partsPerBlock = image.isTiled ? 1 : Math.ceil(STRIP_ROWS / this.partHeight);
    this.height = this.partHeight * this.partsPerBlock;
    this.together = tagOf(image, 'PlanarConfiguration', 1) !== 2;
  }

  /** `sample` matters only when samples are stored apart. */
  block(row: number, col: number, sample: number): Promise<Block> {
    const s = this.together ? 0 : sample;
    return cached([this.key, row, col, s].join('|'), () => this.load(row, col, s));
  }

  private async load(row: number, col: number, sample: number): Promise<Block> {
    this.decoder ??= this.makeDecoder();
    this.decoder.catch(() => (this.decoder = null));
    const decoder = await this.decoder;
    const first = row * this.partsPerBlock;
    const count = Math.min(
      this.partsPerBlock,
      Math.ceil(this.image.getHeight() / this.partHeight) - first,
    );
    const parts = await Promise.all(
      Array.from({ length: count }, (_, i) => this.part(first + i, col, sample, decoder)),
    );
    const { width, partHeight } = this;
    const stride = this.together ? this.image.getSamplesPerPixel() : 1;
    return {
      bytes: parts.reduce((sum, p) => sum + p.byteLength, 0),
      at: (r, c, s) => {
        const part = parts[Math.floor(r / partHeight)];
        const i = ((r % partHeight) * width + c) * stride + (stride > 1 ? s : 0);
        return part?.[i] ?? NaN;
      },
    };
  }

  private async part(row: number, col: number, sample: number, decoder: Decoder): Promise<Values> {
    const { image } = this;
    const { data } = await image.getTileOrStrip(
      col,
      row,
      sample,
      decoder as Parameters<GeoTIFFImage['getTileOrStrip']>[3],
    );
    const compression = tagOf(image, 'Compression', 1);
    const values = image.getArrayForSample(sample, data as ArrayBuffer) as unknown as Values;
    if (compression === JPEG && tagOf(image, 'PhotometricInterpretation', 1) === YCBCR) {
      toRgb(values as unknown as Uint8Array);
    }
    return values;
  }

  private async makeDecoder(): Promise<Decoder> {
    const { image } = this;
    const dir = image.fileDirectory;
    const compression = tagOf(image, 'Compression', 1);
    const optional = async (tag: 'JPEGTables' | 'LercParameters') =>
      dir.hasTag(tag) ? { [tag]: await dir.loadValue(tag) } : {};
    const parameters = {
      tileWidth: this.width,
      tileHeight: this.partHeight,
      planarConfiguration: this.together ? 1 : 2,
      bitsPerSample: Array.from({ length: image.getSamplesPerPixel() }, (_, i) =>
        image.getBitsPerSample(i),
      ),
      predictor: tagOf(image, 'Predictor', 1),
      samplesPerPixel: image.getSamplesPerPixel(),
      ...(await optional('JPEGTables')),
      ...(await optional('LercParameters')),
    };
    const p = workers();
    return (
      p ? p.bindParameters(compression, parameters) : await getDecoder(compression, parameters)
    ) as Decoder;
  }
}

/** A numeric tag that geotiff.js reads with the image's directory. */
export function tagOf(image: GeoTIFFImage, name: string, fallback: number): number {
  const dir = image.fileDirectory as unknown as {
    hasTag: (n: string) => boolean;
    getValue: (n: string) => unknown;
  };
  const v = dir.hasTag(name) ? dir.getValue(name) : undefined;
  return typeof v === 'number' ? v : fallback;
}

const COMPRESSIONS = new Set([1, 5, JPEG, 8, 32773, LERC, 32946, 50000, 50001]);

/** Refuse what would be drawn wrong, with the reason. */
export function checkReadable(image: GeoTIFFImage): void {
  const compression = tagOf(image, 'Compression', 1);
  if (!COMPRESSIONS.has(compression)) {
    throw new RasterError(`The file's compression (TIFF code ${compression}) is not supported.`);
  }
  if (tagOf(image, 'PhotometricInterpretation', 1) === YCBCR && compression !== JPEG) {
    throw new RasterError('YCbCr colours without JPEG compression are not supported.');
  }
  const samples = image.getSamplesPerPixel();
  const typeOf = (i: number) => `${image.getSampleFormat(i)}/${image.getBitsPerSample(i)}`;
  for (let i = 0; i < samples; i++) {
    if (typeOf(i) !== typeOf(0)) {
      throw new RasterError('Files whose bands have different data types are not supported.');
    }
  }
  if (![1, 2, 3].includes(image.getSampleFormat(0))) {
    throw new RasterError('The data type of the file is not supported (complex numbers).');
  }
  // geotiff.js (3.0) reads the positions of the blocks in the wrong byte order.
  if (!image.littleEndian) throw new RasterError('Big-endian TIFF files are not supported.');
}
