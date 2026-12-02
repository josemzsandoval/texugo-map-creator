/**
 * Image point symbols ("markers"): `metadata.texugo_map_creator.marker` on a circle
 * layer. The circle layer stays (it carries the renderer, filter and picking) but is
 * drawn transparent; the engines draw the image instead:
 *
 * the derived `<id>__icon` symbol layer right above it (src/document/compile.ts), with
 * images added by `ensureMarkerImages` (or, in other viewers, a `styleimagemissing`
 * handler that loads the URL after the `marker:` prefix).
 *
 * Image URLs are public addresses the browser loads directly (the server must allow
 * cross-origin use). Every image is drawn into an ICON_BASE square (longest side fits), so `icon-size`
 * is simply size / ICON_BASE for any format, SVG included.
 *
 * Categorized renderers can give a category its own image (`Category.image`); other
 * categories and the "other" values use the marker's image.
 *
 * font-gis icons (src/symbology/fontGis.ts) are "tinted" markers: drawn as SDF images
 * coloured by the layer's renderer (`icon-color` = the circle colour), with an optional
 * halo. MapLibre can't mix SDF and plain images in one layer, so a tinted layer only
 * uses font-gis images (other category images are ignored).
 */
import type { LayerSpecification, Map as MlMap } from 'maplibre-gl';

import type { PointMarker, VectorStyleLayer as DataStyleLayer } from '@/map/types';

import { fontGisLocalPath, isFontGisUrl } from './fontGis';
import { graduatedSize, rendererOf } from './renderers';
import { SDF_RADIUS, toSdf } from './sdf';

export const ICON_SUFFIX = '__icon';
export const DEFAULT_MARKER_SIZE = 24;
export const MIN_MARKER_SIZE = 4;
export const MAX_MARKER_SIZE = 128;
/** Images are drawn into this square (CSS px) at PIXEL_RATIO; icon-size scales from it. */
export const ICON_BASE = 64;
export const PIXEL_RATIO = 2;
const SIDE = ICON_BASE * PIXEL_RATIO;
export const MARKER_ID_PREFIX = 'marker:';

/** Image formats browsers can draw. */
export const MARKER_FORMATS = ['PNG', 'JPEG', 'GIF', 'WebP', 'AVIF', 'BMP', 'ICO', 'SVG'];

export function iconId(styleLayerId: string): string {
  return styleLayerId + ICON_SUFFIX;
}

/** The layer's image symbol, or null (circles; also for non-point layers). */
export function markerOf(sl: DataStyleLayer): PointMarker | null {
  const m = sl.metadata.texugo_map_creator.marker;
  return sl.type === 'circle' && m && typeof m.url === 'string' && m.url ? m : null;
}

export function withMarker(sl: DataStyleLayer, marker: PointMarker | null): DataStyleLayer {
  const texugo_map_creator = { ...sl.metadata.texugo_map_creator, marker };
  if (!marker) delete (texugo_map_creator as { marker?: unknown }).marker;
  return { ...sl, metadata: { ...sl.metadata, texugo_map_creator } } as DataStyleLayer;
}

/** Where the browser loads an image: the URL itself, or the vendored font-gis copy. */
export function markerSrc(url: string): string {
  return fontGisLocalPath(url);
}

/** A tinted (font-gis) marker: drawn in the renderer's colours. */
export function isTinted(m: PointMarker | null | undefined): boolean {
  return !!m && isFontGisUrl(m.url);
}

export const DEFAULT_HALO = { color: '#ffffff', width: 1.5 };
/**
 * SDF icons are ICON_BASE texels at pixelRatio 1: MapLibre's halo maths assume one
 * texel per `icon-size` unit, so `icon-halo-width` is then true CSS pixels.
 */
const SDF_SIDE = ICON_BASE;
/** Transparent margin (texels) around SDF icons, room for the halo. */
const SDF_PAD = SDF_RADIUS;
/** The icon's own square inside the margin: icon-size scales from it. */
const SDF_INNER = SDF_SIDE - 2 * SDF_PAD;
/**
 * The widest halo an SDF can hold, as a share of the icon size (outside distances
 * reach 0.75·SDF_RADIUS texels): e.g. 3 px for a 24 px icon.
 */
export const MAX_HALO_PER_PX = (0.75 * SDF_RADIUS) / SDF_INNER;

/** The image address as stored (trimmed). */
export function publicImageUrl(url: string): string {
  return url.trim();
}

/** A renderer's category images as public URLs (other renderers unchanged). */
export function withPublicImages<R extends { type: string }>(r: R): R {
  const cats = (r as { categories?: { image?: string | null }[] }).categories;
  if (r.type !== 'categorized' || !Array.isArray(cats)) return r;
  return {
    ...r,
    categories: cats.map((c) => (c.image ? { ...c, image: publicImageUrl(c.image) } : c)),
  };
}

export function markerImageId(url: string): string {
  return MARKER_ID_PREFIX + url;
}

const keyOf = (v: unknown) => (v === null || v === undefined ? '' : String(v));

/** Category value → image URL (categories with their own image), for categorized layers. */
function categoryImages(sl: DataStyleLayer): { field: string; images: Map<string, string> } | null {
  const r = rendererOf(sl);
  if (r.type !== 'categorized') return null;
  const tinted = isTinted(markerOf(sl));
  const images = new Map<string, string>();
  for (const c of r.categories) {
    const key = keyOf(c.value);
    if (!c.image || images.has(key)) continue;
    // One layer can't mix SDF (tinted) and plain images.
    if (isFontGisUrl(c.image) !== tinted) continue;
    images.set(key, c.image);
  }
  return { field: r.field, images };
}

/** Every image URL the layer draws (the marker's first), unique. */
export function markerUrls(sl: DataStyleLayer): string[] {
  const m = markerOf(sl);
  if (!m) return [];
  return [...new Set([m.url, ...(categoryImages(sl)?.images.values() ?? [])])];
}

/** The image URL for one feature's properties (deck.gl). */
export function markerUrlFor(sl: DataStyleLayer): (props: Record<string, unknown>) => string {
  const m = markerOf(sl);
  const cats = categoryImages(sl);
  const fallback = m?.url ?? '';
  if (!cats || !cats.images.size) return () => fallback;
  return (p) => cats.images.get(keyOf(p[cats.field])) ?? fallback;
}

/** `icon-image`: the marker's image, or a match on the category field. */
export function iconImageExpression(sl: DataStyleLayer): unknown {
  const m = markerOf(sl);
  if (!m) return null;
  const cats = categoryImages(sl);
  if (!cats || !cats.images.size) return markerImageId(m.url);
  const pairs: unknown[] = [];
  for (const [key, url] of cats.images) pairs.push(key, markerImageId(url));
  return ['match', ['to-string', ['get', cats.field]], ...pairs, markerImageId(m.url)];
}

/** Size of the longest side, px: the marker's size, or graduated "size by class" (diameter). */
export function markerSizeExpression(sl: DataStyleLayer): unknown {
  const m = markerOf(sl);
  if (!m) return null;
  const r = rendererOf(sl);
  if (r.type === 'graduated' && r.size) {
    const radius = graduatedSize(r, m.size / 2);
    return typeof radius === 'number' ? radius * 2 : ['*', 2, radius];
  }
  return m.size;
}

/** `icon-size` (a scale of the ICON_BASE square). */
export function iconSizeExpression(sl: DataStyleLayer): unknown {
  const size = markerSizeExpression(sl);
  if (size === null) return null;
  const base = isTinted(markerOf(sl)) ? SDF_INNER : ICON_BASE;
  return typeof size === 'number'
    ? Math.round((size / base) * 1000) / 1000
    : ['/', size, Math.round(base * 1000) / 1000];
}

export function iconLayout(sl: DataStyleLayer): Record<string, unknown> {
  const m = markerOf(sl);
  if (!m) return {};
  const overlap = m.allow_overlap ?? true;
  return {
    'icon-image': iconImageExpression(sl),
    'icon-size': iconSizeExpression(sl),
    'icon-rotate': m.rotate ?? 0,
    'icon-rotation-alignment': 'viewport',
    'icon-allow-overlap': overlap,
    'icon-ignore-placement': overlap,
  };
}

/** The circle colour (the renderer's colour expression), for tinted icons. */
export function iconColor(sl: DataStyleLayer): unknown {
  const c = (sl.paint as Record<string, unknown> | undefined)?.['circle-color'];
  return c ?? '#3388ff';
}

function iconPaint(sl: DataStyleLayer, m: PointMarker, opacity: number): Record<string, unknown> {
  const paint: Record<string, unknown> = { 'icon-opacity': (m.opacity ?? 1) * opacity };
  if (!isTinted(m)) return paint;
  paint['icon-color'] = iconColor(sl);
  const halo = m.halo === undefined ? DEFAULT_HALO : m.halo;
  if (halo && halo.width > 0) {
    paint['icon-halo-color'] = halo.color;
    paint['icon-halo-width'] = halo.width;
  }
  return paint;
}

/**
 * Drop category images that can't be drawn with the layer's marker kind (a layer
 * can't mix tinted font-gis icons and plain images).
 */
export function withCompatibleCategoryImages(l: DataStyleLayer, tinted: boolean): DataStyleLayer {
  const r = l.metadata.texugo_map_creator.renderer as Record<string, unknown> | null | undefined;
  if (!r || r.type !== 'categorized' || !Array.isArray(r.categories)) return l;
  let changed = false;
  const categories = (r.categories as Record<string, unknown>[]).map((c) => {
    const image = c.image as string | null | undefined;
    if (!image || isFontGisUrl(image) === tinted) return c;
    changed = true;
    return Object.fromEntries(Object.entries(c).filter(([k]) => k !== 'image'));
  });
  if (!changed) return l;
  return {
    ...l,
    metadata: {
      ...l.metadata,
      texugo_map_creator: { ...l.metadata.texugo_map_creator, renderer: { ...r, categories } },
    },
  } as DataStyleLayer;
}

/** The colour of an icon layer for previews (varying renderers → slate). */
export function previewColor(sl: DataStyleLayer): string {
  const c = iconColor(sl);
  return typeof c === 'string' ? c : '#475569';
}

/** The runtime `<id>__icon` symbol layer for an image-point layer, or null. */
export function iconLayerFor(
  sl: DataStyleLayer,
  sourceLayer: string | null = null,
  opacity = 1,
): LayerSpecification | null {
  const m = markerOf(sl);
  if (!m) return null;
  return {
    id: iconId(sl.id),
    type: 'symbol',
    source: sl.source,
    ...(sourceLayer ? { 'source-layer': sourceLayer } : {}),
    layout: iconLayout(sl),
    paint: iconPaint(sl, m, opacity),
    ...(sl.filter ? { filter: sl.filter } : {}),
  } as LayerSpecification;
}

// --- images ------------------------------------------------------------------------

const images = new Map<string, Promise<ImageData | null>>();

function canvas(w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

type Drawable = CanvasImageSource & { width: number; height: number };

async function decode(blob: Blob): Promise<{ img: Drawable; w: number; h: number } | null> {
  // SVG goes through <img> (ImageBitmap can't always size it); others through ImageBitmap.
  if (!blob.type.includes('svg') && typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob);
      return { img: bmp, w: bmp.width, h: bmp.height };
    } catch {
      // fall back to <img>
    }
  }
  if (typeof Image === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
  const src = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    // An SVG without width/height has no natural size: treat it as square.
    const w = img.naturalWidth || SIDE;
    const h = img.naturalHeight || SIDE;
    return { img: img as Drawable, w, h };
  } finally {
    URL.revokeObjectURL(src);
  }
}

/** A grey dot for images that can't be loaded (`side` texels square). */
function fallbackImage(side = SIDE): ImageData | null {
  const c = canvas(side, side);
  const ctx = c?.getContext('2d');
  if (!c || !ctx) return null;
  ctx.beginPath();
  ctx.arc(side / 2, side / 2, side * 0.3, 0, Math.PI * 2);
  ctx.fillStyle = '#94a3b8';
  ctx.fill();
  ctx.lineWidth = side * 0.06;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  return ctx.getImageData(0, 0, side, side);
}

async function rasterize(url: string): Promise<ImageData | null> {
  const sdf = isFontGisUrl(url);
  const side = sdf ? SDF_SIDE : SIDE;
  const c = canvas(side, side);
  const ctx = c?.getContext('2d');
  if (!c || !ctx) return null;
  const fallback = () => {
    const data = fallbackImage(side);
    if (data && sdf) data.data.set(toSdf(data.data, side, side));
    return data;
  };
  try {
    const res = await fetch(markerSrc(url), { mode: 'cors' });
    if (!res.ok) return fallback();
    const decoded = await decode(await res.blob());
    if (!decoded) return fallback();
    const { img, w, h } = decoded;
    const room = sdf ? SDF_INNER : SIDE;
    const scale = room / Math.max(w, h);
    const dw = w * scale;
    const dh = h * scale;
    ctx.drawImage(img, (side - dw) / 2, (side - dh) / 2, dw, dh);
    if ('close' in img && typeof img.close === 'function') img.close();
    const data = ctx.getImageData(0, 0, side, side);
    if (sdf) data.data.set(toSdf(data.data, side, side));
    return data;
  } catch {
    return fallback();
  }
}

/** An image URL drawn into the ICON_BASE square (cached; null without a canvas). */
export function loadMarkerImage(url: string): Promise<ImageData | null> {
  let p = images.get(url);
  if (!p) {
    p = rasterize(url);
    images.set(url, p);
  }
  return p;
}

/** Forget cached images (tests). */
export function clearMarkerImages(): void {
  images.clear();
}

const EMPTY_PIXEL = { width: 1, height: 1, data: new Uint8Array(4) };

/**
 * Add the images for `urls` to a map. A transparent placeholder goes in at once (no
 * "missing image" warnings), replaced when the image has loaded.
 */
export function ensureMarkerImages(map: MlMap, urls: string[]): void {
  for (const url of urls) {
    const id = markerImageId(url);
    if (map.hasImage(id)) continue;
    const sdf = isFontGisUrl(url);
    map.addImage(id, EMPTY_PIXEL, { sdf });
    void loadMarkerImage(url).then((data) => {
      if (!data || !map.style || !map.hasImage(id)) return;
      map.removeImage(id);
      // SDF icons are built at pixelRatio 1 (see SDF_SIDE).
      map.addImage(id, data, { pixelRatio: sdf ? 1 : PIXEL_RATIO, sdf });
    });
  }
}

/** The URL behind a marker image id, or null for other images. */
export function markerUrlOf(imageId: string): string | null {
  return imageId.startsWith(MARKER_ID_PREFIX) ? imageId.slice(MARKER_ID_PREFIX.length) : null;
}
