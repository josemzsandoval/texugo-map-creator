/**
 * What ArcGIS REST services say about themselves: the address of a MapServer or
 * FeatureServer, its layers, tile grid and extent, and the legend of map services
 * (MapServer / ImageServer) from the `…/legend?f=json` endpoint. The requests that add
 * a service are in build.ts.
 */
import type { SourceInfo } from '@/document/meta';

type Extent = NonNullable<SourceInfo['extent']>;

/**
 * The message of a `{"error": {…}}` answer, or null. ArcGIS sends its errors with
 * HTTP status 200.
 */
export function serviceErrorOf(json: unknown): string | null {
  const e = (json as { error?: unknown } | null | undefined)?.error;
  if (!e || typeof e !== 'object') return null;
  const { message, details } = e as { message?: unknown; details?: unknown };
  const all = [message, ...(Array.isArray(details) ? (details as unknown[]) : [])].filter(
    (m): m is string => typeof m === 'string' && !!m.trim(),
  );
  return [...new Set(all)].join(' ') || 'The service reported an error.';
}

export type ArcgisType = 'MapServer' | 'FeatureServer';

export interface ArcgisAddress {
  /** `…/MapServer` or `…/FeatureServer`, without query. */
  root: string;
  type: ArcgisType;
  /** The layer that the address names (`…/MapServer/3`). */
  layerId?: string;
  token?: string;
}

/** Any address inside a MapServer or FeatureServer; null for other URLs. */
export function parseArcgisUrl(url: string): ArcgisAddress | null {
  let u: URL;
  try {
    u = new URL(url.trim().replace(/\{[^}]*\}/g, '0'));
  } catch {
    return null;
  }
  const m = /^(.*?\/(MapServer|FeatureServer))(?:\/(\d+))?(?:\/.*)?$/i.exec(u.pathname);
  if (!m) return null;
  const token = [...u.searchParams].find(([k]) => /^token$/i.test(k))?.[1];
  return {
    root: `${u.origin}${m[1]}`,
    type: /^map/i.test(m[2] as string) ? 'MapServer' : 'FeatureServer',
    ...(m[3] ? { layerId: m[3] } : {}),
    ...(token ? { token } : {}),
  };
}

export interface ArcgisLayer {
  /** The layer id, as text. */
  name: string;
  /** With the names of its groups: `Boundaries / States`. */
  title: string;
  /** Drawn unless asked otherwise (its groups too). */
  visible: boolean;
  /** False for raster, annotation and other layers without a feature query. */
  features: boolean;
  /** The ids of its groups. */
  groups: string[];
}

interface RawLayer {
  id: number;
  name?: string;
  type?: string;
  parentLayerId?: number;
  subLayerIds?: number[] | null;
  defaultVisibility?: boolean;
}

/** The layers of a service's `?f=json`, without the groups. */
export function arcgisLayers(json: unknown): ArcgisLayer[] {
  const list = (json as { layers?: unknown } | null)?.layers;
  const raw = (Array.isArray(list) ? (list as RawLayer[]) : []).filter(
    (l) => typeof l?.id === 'number',
  );
  const byId = new Map(raw.map((l) => [l.id, l]));
  return raw
    .filter((l) => !l.subLayerIds?.length && l.type !== 'Group Layer')
    .map((l) => {
      const groups: RawLayer[] = [];
      let p = byId.get(l.parentLayerId ?? -1);
      while (p && !groups.includes(p)) {
        groups.unshift(p);
        p = byId.get(p.parentLayerId ?? -1);
      }
      return {
        name: String(l.id),
        title: [...groups, l].map((x) => x.name || String(x.id)).join(' / '),
        visible: [...groups, l].every((x) => x.defaultVisibility !== false),
        features: !l.type || l.type === 'Feature Layer',
        groups: groups.map((g) => String(g.id)),
      };
    });
}

/** Half the width of the Web Mercator world, in metres. */
const HALF_WORLD = 20037508.342789244;

interface SpatialReference {
  wkid?: number;
  latestWkid?: number;
}

function codeOf(sr: SpatialReference | undefined): number | undefined {
  const code = sr?.latestWkid ?? sr?.wkid;
  return code === 102100 || code === 102113 || code === 900913 ? 3857 : code;
}

export interface ArcgisTileGrid {
  tileSize: number;
  minzoom: number;
  maxzoom: number;
}

/** The cached tiles of a map service, when they are on the grid that web maps use. */
export function arcgisTileGrid(json: unknown): ArcgisTileGrid | null {
  const s = (json ?? {}) as {
    singleFusedMapCache?: boolean;
    minScale?: number;
    maxScale?: number;
    tileInfo?: {
      rows?: number;
      cols?: number;
      origin?: { x?: number; y?: number };
      spatialReference?: SpatialReference;
      lods?: { level: number; resolution: number; scale: number }[];
    };
  };
  const t = s.tileInfo;
  if (!s.singleFusedMapCache || !t?.rows || t.rows !== t.cols || !t.lods?.length) return null;
  if (codeOf(t.spatialReference) !== 3857) return null;
  const { rows, lods } = t;
  if (Math.abs((t.origin?.x ?? 0) + HALF_WORLD) > 1) return null;
  if (Math.abs((t.origin?.y ?? 0) - HALF_WORLD) > 1) return null;
  const standard = lods.every((l) => {
    const expected = (2 * HALF_WORLD) / (rows * 2 ** l.level);
    return Math.abs(l.resolution / expected - 1) < 1e-3;
  });
  if (!standard) return null;
  // The grid can list more levels than the cache holds: the scale range tells.
  const { minScale, maxScale } = s;
  const levels = lods
    .filter((l) => (!minScale || l.scale <= minScale * 1.01) && l.scale >= (maxScale ?? 0) * 0.99)
    .map((l) => l.level);
  if (!levels.length) return null;
  return { tileSize: rows, minzoom: Math.min(...levels), maxzoom: Math.max(...levels) };
}

const clamp = (n: number, max: number) => Math.max(-max, Math.min(max, n));

/** An ArcGIS extent in lon/lat; undefined when empty or in an unknown system. */
export async function arcgisExtent(extent: unknown): Promise<Extent | undefined> {
  const e = (extent ?? {}) as Record<string, unknown> & { spatialReference?: SpatialReference };
  const box = [e.xmin, e.ymin, e.xmax, e.ymax];
  if (!box.every((n): n is number => typeof n === 'number' && Number.isFinite(n))) return undefined;
  const [x0, y0, x1, y1] = box as Extent;
  const code = codeOf(e.spatialReference);
  if (!code || x0 > x1 || y0 > y1) return undefined;
  if (code === 3857) {
    // Extents often go past the edge of the world.
    const lon = (x: number) => (clamp(x, HALF_WORLD) / HALF_WORLD) * 180;
    const lat = (y: number) =>
      (Math.atan(Math.sinh((clamp(y, HALF_WORLD) / HALF_WORLD) * Math.PI)) * 180) / Math.PI;
    return [lon(x0), lat(y0), lon(x1), lat(y1)];
  }
  // Codes of geographic systems: degrees.
  if (code >= 4000 && code < 5000) {
    return [clamp(x0, 180), clamp(y0, 90), clamp(x1, 180), clamp(y1, 90)];
  }
  try {
    const { crsOfGeoKeys } = await import('./cog/crs');
    const { crs } = await crsOfGeoKeys({ ProjectedCSTypeGeoKey: code });
    const points: [number, number][] = [];
    for (const x of [x0, (x0 + x1) / 2, x1]) {
      for (const y of [y0, (y0 + y1) / 2, y1]) {
        const p = crs.inverse([x, y]);
        if (!p) return undefined;
        points.push(p);
      }
    }
    const lons = points.map((p) => p[0]);
    const lats = points.map((p) => p[1]);
    return [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
  } catch {
    return undefined;
  }
}

/**
 * `copyrightText` as an attribution. The service may send HTML and MapLibre draws
 * attributions as HTML: only the text is kept, escaped.
 */
export function arcgisAttribution(json: unknown): string | undefined {
  const raw = (json as { copyrightText?: unknown } | null)?.copyrightText;
  if (typeof raw !== 'string') return undefined;
  const text = new DOMParser().parseFromString(raw, 'text/html').body.textContent ?? '';
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') || undefined;
}

/** The service's own title, or its name in the address. */
export function arcgisTitle(root: string, json: unknown): string {
  const s = (json ?? {}) as { mapName?: string; documentInfo?: { Title?: string } | null };
  const name = s.mapName?.trim();
  // "Layers" is the name ArcGIS gives to maps that have none.
  return (
    s.documentInfo?.Title?.trim() ||
    (name && name !== 'Layers' ? name : '') ||
    decodeURIComponent(root.split('/').at(-2) ?? root).replace(/_/g, ' ')
  );
}

export interface ArcgisLegendItem {
  label: string;
  /** Image address (a data: URL when the service sends the image inline). */
  src: string;
}

export interface ArcgisLegendLayer {
  id: number | string;
  name: string;
  items: ArcgisLegendItem[];
}

const SERVICE_RE = /^(.*?\/rest\/services\/.+?\/(?:MapServer|ImageServer))(?:\/.*)?$/i;

/**
 * The service root of an ArcGIS tile or export URL
 * (`…/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}` →
 * `…/rest/services/World_Topo_Map/MapServer`), with its query (e.g. a token) kept;
 * null for other URLs.
 */
export function arcgisServiceOf(url: string | null | undefined): string | null {
  if (!url) return null;
  let u: URL;
  try {
    // Template placeholders are not valid in every URL part: neutralise them.
    u = new URL(url.replace(/\{[^}]*\}/g, '0'));
  } catch {
    return null;
  }
  const m = SERVICE_RE.exec(u.pathname);
  if (!m) return null;
  const params = new URLSearchParams(u.search);
  // Keep only what identifies or authorises the service.
  const keep = new URLSearchParams();
  for (const [k, v] of params) if (/^token$/i.test(k)) keep.set(k, v);
  const q = keep.toString();
  return `${u.origin}${m[1]}${q ? `?${q}` : ''}`;
}

/** `${root}/legend?f=json` (the root's query kept). */
export function arcgisLegendUrl(root: string): string {
  const u = new URL(root);
  u.pathname = u.pathname.replace(/\/$/, '') + '/legend';
  u.searchParams.set('f', 'json');
  return u.href;
}

interface RawLegend {
  layers?: {
    layerId?: number | string;
    layerName?: string;
    legend?: { label?: string; url?: string; imageData?: string; contentType?: string }[];
  }[];
  error?: { message?: string };
}

/** Legend JSON → layers of label + image. */
export function parseArcgisLegend(root: string, json: unknown): ArcgisLegendLayer[] {
  const raw = (json ?? {}) as RawLegend;
  if (raw.error) throw new Error(raw.error.message || 'The service reported an error.');
  const base = new URL(root);
  const out: ArcgisLegendLayer[] = [];
  for (const l of raw.layers ?? []) {
    const id = l.layerId ?? out.length;
    const items: ArcgisLegendItem[] = [];
    for (const e of l.legend ?? []) {
      let src = '';
      if (e.imageData) src = `data:${e.contentType || 'image/png'};base64,${e.imageData}`;
      else if (e.url) {
        const u = new URL(base.href);
        u.pathname = `${u.pathname.replace(/\/$/, '')}/${id}/images/${e.url}`;
        src = /^https?:/i.test(e.url) ? e.url : u.href;
      }
      if (src) items.push({ label: e.label ?? '', src });
    }
    if (items.length) out.push({ id, name: l.layerName ?? String(id), items });
  }
  return out;
}

const cache = new Map<string, Promise<ArcgisLegendLayer[]>>();

/** The legend of an ArcGIS service (cached per service). */
export function arcgisLegend(root: string): Promise<ArcgisLegendLayer[]> {
  let p = cache.get(root);
  if (!p) {
    p = fetch(arcgisLegendUrl(root), { headers: { Accept: 'application/json' } })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((json) => parseArcgisLegend(root, json));
    p.catch(() => cache.delete(root));
    cache.set(root, p);
  }
  return p;
}
