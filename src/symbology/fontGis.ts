/**
 * font-gis icons (https://github.com/Viglino/font-gis, icons CC BY 4.0 by Jean-Marc
 * Viglino) as point symbols.
 *
 * The icons are vendored in public/icons/font-gis/ (npm run icons:font-gis), but a
 * layer stores the pinned jsDelivr address of the icon, so exported styles work in any
 * viewer. Inside the app `fontGisLocalPath` maps that address to the vendored copy.
 *
 * font-gis icons are single-colour shapes: they are drawn as SDF images tinted with
 * the layer's renderer colour (src/symbology/markers.ts).
 */

export const FONT_GIS_VERSION = '1.0.6';
/** Where stored icon URLs point (pinned release). */
export const FONT_GIS_CDN = `https://cdn.jsdelivr.net/npm/font-gis@${FONT_GIS_VERSION}/`;
/** The vendored copy, relative to the app's base URL. */
export const FONT_GIS_LOCAL_DIR = 'icons/font-gis/';
export const FONT_GIS_CATALOGUE = 'font-gis.json';
export const FONT_GIS_ATTRIBUTION = 'Icons: font-gis by Jean-Marc Viglino (CC BY 4.0)';
export const FONT_GIS_HOME = 'https://github.com/Viglino/font-gis';
export const FONT_GIS_COPYRIGHT = 'Copyright (c) 2021 Jean-Marc Viglino';
export const FONT_GIS_LICENSE_URL = 'https://creativecommons.org/licenses/by/4.0/';

/** One icon of the catalogue. */
export interface FontGisIcon {
  /** e.g. "poi-alt" */
  name: string;
  /** e.g. "poi" */
  theme: string;
  /** Extra search words. */
  search: string[];
  /** Path inside the package, e.g. "svg/poi/uEA0C-poi.svg". */
  path: string;
}

export interface FontGisCatalogue {
  version: string;
  icons: FontGisIcon[];
}

function baseUrl(): string {
  const env = (import.meta as { env?: { BASE_URL?: string } }).env;
  const base = env?.BASE_URL ?? '/';
  return base.endsWith('/') ? base : base + '/';
}

/** The stored (public) URL of an icon. */
export function fontGisUrl(icon: Pick<FontGisIcon, 'path'>): string {
  return FONT_GIS_CDN + icon.path;
}

export function isFontGisUrl(url: string | null | undefined): boolean {
  return typeof url === 'string' && url.startsWith(FONT_GIS_CDN);
}

/** The vendored copy of a font-gis URL (other URLs unchanged). */
export function fontGisLocalPath(url: string): string {
  if (!isFontGisUrl(url)) return url;
  return baseUrl() + FONT_GIS_LOCAL_DIR + url.slice(FONT_GIS_CDN.length);
}

/** The icon's name from its URL ("svg/poi/uEA0C-poi.svg" → "poi"), or null. */
export function fontGisName(url: string): string | null {
  if (!isFontGisUrl(url)) return null;
  const file = url.slice(url.lastIndexOf('/') + 1).replace(/\.svg$/i, '');
  return file.replace(/^u[0-9A-F]{4,5}-/i, '') || null;
}

/** "poi-alt" → "Poi alt" */
export function iconLabel(name: string): string {
  const s = name.replace(/[-_]+/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

let catalogue: Promise<FontGisCatalogue> | null = null;

/** The vendored catalogue (loaded once). */
export function loadFontGisCatalogue(): Promise<FontGisCatalogue> {
  if (!catalogue) {
    catalogue = fetch(baseUrl() + FONT_GIS_LOCAL_DIR + FONT_GIS_CATALOGUE)
      .then((r) => {
        if (!r.ok) throw new Error(`font-gis catalogue: HTTP ${r.status}`);
        return r.json() as Promise<FontGisCatalogue>;
      })
      .catch((e) => {
        catalogue = null;
        throw e;
      });
  }
  return catalogue;
}

/** Icons matching a query (name, theme or search words), all for an empty query. */
export function searchIcons(icons: FontGisIcon[], query: string, theme?: string | null) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return icons.filter((i) => {
    if (theme && i.theme !== theme) return false;
    if (!words.length) return true;
    const hay = [i.name, i.theme, ...i.search].join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
