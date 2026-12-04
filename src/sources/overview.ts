/**
 * Large GeoJSON datasets: below a zoom level the map draws only the dataset's extent
 * (a translucent rectangle, see src/document/compile.ts) instead of every feature.
 *
 * Pure helpers: the zoom level from which a dataset is drawn, the extent polygon,
 * and the user's feature-count threshold (kept in this browser).
 */
import type { Feature, Polygon } from 'geojson';

type Extent = [number, number, number, number];

/** Datasets with at least this many features get an extent preview (default). */
export const DEFAULT_OVERVIEW_THRESHOLD = 500_000;
/** Roughly how many features one screen should hold once the real layer appears. */
export const OVERVIEW_BUDGET = 50_000;
/** The highest zoom an overview waits for (the map fits extents up to zoom 16). */
export const OVERVIEW_MAX_ZOOM = 16;

/** A typical map viewport in CSS pixels, for the zoom estimates. */
const VIEWPORT: [number, number] = [1024, 768];
/** MapLibre's world size at zoom 0, in pixels. */
const TILE = 512;
const MAX_LAT = 85.0511;

function mercatorY(lat: number): number {
  const phi = (Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI) / 180;
  return (1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2; // 0 (north) … 1 (south)
}

/** The zoom at which `extent` fills a typical viewport (capped at 22 for tiny extents). */
export function fitZoom(extent: Extent): number {
  const [w, s, e, n] = extent;
  const fx = Math.max((e - w) / 360, 1e-9);
  const fy = Math.max(mercatorY(s) - mercatorY(n), 1e-9);
  const z = Math.min(Math.log2(VIEWPORT[0] / (TILE * fx)), Math.log2(VIEWPORT[1] / (TILE * fy)));
  return Math.max(0, Math.min(22, z));
}

/**
 * The zoom from which a dataset of `count` features over `extent` should be drawn.
 * Assumes features spread evenly: each zoom level shows a quarter of the area, so
 * the screen holds about `budget` features at fitZoom + ½·log2(count / budget).
 * Always above the fitted view (so fitting to the data shows the preview) and at
 * most OVERVIEW_MAX_ZOOM.
 */
export function overviewZoom(count: number, extent: Extent, budget = OVERVIEW_BUDGET): number {
  const fit = fitZoom(extent);
  const z = Math.ceil(fit + 0.5 * Math.log2(Math.max(count, 1) / Math.max(budget, 1)));
  return Math.max(1, Math.min(OVERVIEW_MAX_ZOOM, Math.max(z, Math.floor(fit) + 1)));
}

/** The extent as a closed polygon ring (west-south, counter-clockwise). */
export function extentPolygon(extent: Extent): Feature<Polygon> {
  const [w, s, e, n] = extent;
  return {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [w, s],
          [e, s],
          [e, n],
          [w, n],
          [w, s],
        ],
      ],
    },
  };
}

/** The extent's centre (lon, lat), where "Zoom in" goes. */
export function extentCenter(extent: Extent): [number, number] {
  const [w, s, e, n] = extent;
  return [(w + e) / 2, (s + n) / 2];
}

const THRESHOLD_KEY = 'texugo-map-creator.overviewThreshold';

/** The user's feature-count threshold (this browser), or the default. */
export function getOverviewThreshold(): number {
  try {
    const v = Number(localStorage.getItem(THRESHOLD_KEY));
    return Number.isFinite(v) && v >= 1 ? Math.round(v) : DEFAULT_OVERVIEW_THRESHOLD;
  } catch {
    return DEFAULT_OVERVIEW_THRESHOLD;
  }
}

export function setOverviewThreshold(n: number): void {
  try {
    if (Number.isFinite(n) && n >= 1) localStorage.setItem(THRESHOLD_KEY, String(Math.round(n)));
  } catch {
    // storage blocked: the threshold lasts for this dialog only
  }
}
