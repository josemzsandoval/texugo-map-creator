/**
 * Keeps a live MapLibre map (and its deck.gl overlay) in step with the composer's
 * document without recreating the map.
 *
 * The map draws `compileStyle(doc)`, the same style the export writes. Changes are
 * applied as a diff between the previous and the next compiled style (style-spec
 * `diff`), so the deck.gl layers interleaved into the map are left alone.
 *
 * One difference: GeoJSON sources no MapLibre layer draws (the data of deck.gl layers)
 * are left out. deck.gl reads them from the app's own copy (src/data/features.ts);
 * MapLibre would load and index them again in its worker and send all the data back
 * to the page, which freezes it for minutes with millions of features.
 */
import type { MapboxOverlay } from '@deck.gl/mapbox';
import { diff } from '@maplibre/maplibre-gl-style-spec';
import type { GeoJSONSource, Map as MlMap, StyleSpecification } from 'maplibre-gl';

import { buildDeckLayers } from '@/deck/registry';
import { compileStyle } from '@/document/compile';
import { deckLayersOf } from '@/document/meta';
import { applyScene } from '@/map/scene';
import { isVectorLayer } from '@/map/styleDoc';
import { ensureMarkerImages, markerUrls } from '@/symbology/markers';

/** Camera commands: the user moves the map, the document only stores where it starts. */
const IGNORED = new Set([
  'setCenter',
  'setCenterAltitude',
  'setZoom',
  'setBearing',
  'setPitch',
  'setRoll',
  // metadata and other non-drawing layer fields
  'setLayerProperty',
  // handled by applyScene
  'setProjection',
]);

/**
 * A compiled style without the GeoJSON sources no layer of the map uses. GeoJSON
 * sources get `generateId`, so a feature clicked on the map is known by its position
 * in the source (the attribute table's record).
 */
export function mapStyle(style: StyleSpecification): StyleSpecification {
  const used = new Set(style.layers.map((l) => (l as { source?: string }).source));
  const sources: StyleSpecification['sources'] = {};
  let changed = false;
  for (const [id, src] of Object.entries(style.sources)) {
    if (src.type !== 'geojson') sources[id] = src;
    else if (!used.has(id)) changed = true;
    else if (src.generateId) sources[id] = src;
    else {
      sources[id] = { ...src, generateId: true };
      changed = true;
    }
  }
  return changed ? { ...style, sources } : style;
}

export class LiveMap {
  /** What the map draws: `mapStyle(compiled)`. */
  private current: StyleSpecification;
  /** The whole compiled style (deck.gl layers find their sources here). */
  private compiled: StyleSpecification;
  private doc: StyleSpecification;
  private deckZoomDependent = false;
  private lastDeckZoom = -1;

  constructor(
    private readonly map: MlMap,
    private readonly overlay: MapboxOverlay,
    doc: StyleSpecification,
    private readonly onDeckErrors: (errors: Record<string, string>) => void,
  ) {
    this.doc = doc;
    this.compiled = compileStyle(doc);
    this.current = mapStyle(this.compiled);
    this.loadImages(doc);
    this.syncDeck();
    map.on('zoomend', this.onZoom);
  }

  /** The style the map was created with. */
  static initialStyle(doc: StyleSpecification): StyleSpecification {
    return mapStyle(compileStyle(doc));
  }

  private onZoom = () => {
    if (this.deckZoomDependent && Math.round(this.map.getZoom() * 4) !== this.lastDeckZoom) {
      this.syncDeck();
    }
  };

  private loadImages(doc: StyleSpecification): void {
    const urls = doc.layers.filter(isVectorLayer).flatMap((l) => markerUrls(l));
    if (urls.length) ensureMarkerImages(this.map, urls);
  }

  /** Bring the map in line with `doc`. */
  sync(doc: StyleSpecification): void {
    const prevDoc = this.doc;
    this.doc = doc;
    this.compiled = compileStyle(doc);
    const next = mapStyle(this.compiled);
    this.loadImages(doc);
    let rebuilt = false;
    for (const { command, args } of diff(this.current, next)) {
      if (IGNORED.has(command)) continue;
      try {
        if (command === 'setStyle') {
          this.map.setStyle(next);
          rebuilt = true;
          break;
        }
        if (command === 'setGeoJSONSourceData') {
          const [id, data] = args as [string, unknown];
          (this.map.getSource(id) as GeoJSONSource | undefined)?.setData(data as never);
          continue;
        }
        const fn = (this.map as unknown as Record<string, (...a: unknown[]) => unknown>)[command];
        if (typeof fn === 'function') fn.apply(this.map, args as unknown[]);
      } catch (e) {
        // A command the map refuses: start over from the whole style.
        console.warn(`texugo-map-creator: ${command} failed, reloading the style`, e);
        this.map.setStyle(next);
        rebuilt = true;
        break;
      }
    }
    this.current = next;
    applyScene(this.map, doc, rebuilt ? undefined : prevDoc);
    this.syncDeck();
  }

  /** Rebuild the deck.gl layers (they diff their own props and keep their data). */
  syncDeck(): void {
    const zoom = this.map.getZoom();
    const built = buildDeckLayers(deckLayersOf(this.doc), this.compiled, zoom);
    this.deckZoomDependent = built.zoomDependent;
    this.lastDeckZoom = Math.round(zoom * 4);
    this.overlay.setProps({ layers: built.layers });
    this.onDeckErrors(built.errors);
  }

  destroy(): void {
    this.map.off('zoomend', this.onZoom);
  }
}
