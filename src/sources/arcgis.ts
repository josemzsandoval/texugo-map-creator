/**
 * ArcGIS Server map services (MapServer / ImageServer) added as raster tiles: their
 * legend comes from the REST `…/legend?f=json` endpoint.
 */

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
