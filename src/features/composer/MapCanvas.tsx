import 'maplibre-gl/dist/maplibre-gl.css';

import { MapboxOverlay } from '@deck.gl/mapbox';
import maplibregl, { type IControl } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { setCurrentMap } from '@/data/mapRef';
import { indexOfObject, tabKey, useTable } from '@/features/attribute-table/tableSlice';
import { ICON_SUFFIX, LABEL_SUFFIX, OUTLINE_SUFFIX } from '@/document/compile';
import { deckLayersOf, mapMetaOf } from '@/document/meta';
import { IdentifyPopup, type IdentifyHit } from '@/map/IdentifyPopup';
import { applyScene } from '@/map/scene';
import { ensureSelectionLayers, setSelectionFeatures } from '@/map/selectionHighlight';
import { dataLayers } from '@/map/styleDoc';
import { markerUrlOf, ensureMarkerImages } from '@/symbology/markers';

import { useComposer, type FitTarget } from './composerSlice';
import { LiveMap } from './liveMap';

// `pmtiles://…` sources (once per page).
const protocol = new Protocol();
maplibregl.addProtocol('pmtiles', protocol.tile);
// `flatgeobuf://…`, `geozarr://…` and `cog://…` tiles: each reader loads with the first one.
maplibregl.addProtocol('flatgeobuf', async (request, abort) =>
  (await import('@/sources/flatgeobuf')).flatgeobufProtocol(request, abort),
);
maplibregl.addProtocol('geozarr', async (request, abort) =>
  (await import('@/sources/geozarr')).geozarrProtocol(request, abort),
);
maplibregl.addProtocol('cog', async (request, abort) =>
  (await import('@/sources/cog')).cogProtocol(request, abort),
);

const DERIVED_RE = new RegExp(`(${ICON_SUFFIX}|${OUTLINE_SUFFIX}|${LABEL_SUFFIX})$`);

/** The data layer a (possibly derived) map layer id belongs to. */
function baseLayerId(id: string): string {
  return id.replace(DERIVED_RE, '');
}

/** The map's visible box, for the attribute table's "In map view". */
function publishBounds(map: maplibregl.Map): void {
  const b = map.getBounds();
  useTable.getState().setMapBounds([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
}

/** A record clicked on the map, when its layer's attribute table is open. */
function selectInTable(key: string, index: number | null, o: MouseEvent): void {
  const table = useTable.getState();
  if (index === null || !table.tabs.some((x) => tabKey(x) === key)) return;
  table.selectFromMap(key, index, o.shiftKey || o.ctrlKey || o.metaKey);
}

/** Fit a box (up to zoom 16), or go to a centre and zoom. */
function goTo(map: maplibregl.Map, target: FitTarget, instant: boolean): void {
  const duration = instant ? { duration: 0 } : {};
  if (Array.isArray(target)) map.fitBounds(target, { padding: 40, maxZoom: 16, ...duration });
  else map.easeTo({ center: target.center, zoom: target.zoom, ...duration });
}

/**
 * The composer's map. Created once per loaded document; afterwards every store
 * change is applied in place by LiveMap (no map re-creation).
 */
export function MapCanvas({
  docVersion,
  onDeckErrors,
}: {
  /** Changes when a different document is loaded (re-creates the map). */
  docVersion: number;
  onDeckErrors: (errors: Record<string, string>) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const onDeckErrorsRef = useRef(onDeckErrors);
  onDeckErrorsRef.current = onDeckErrors;
  const popupNode = useRef<HTMLDivElement>(document.createElement('div'));
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const [hit, setHit] = useState<IdentifyHit | null>(null);
  const closePopup = useCallback(() => popupRef.current?.remove(), []);

  useEffect(() => {
    if (!container.current) return;
    const { style, view } = useComposer.getState();
    const map = new maplibregl.Map({
      container: container.current,
      style: LiveMap.initialStyle(style),
      center: view.center,
      zoom: view.zoom,
      bearing: view.bearing ?? 0,
      pitch: view.pitch ?? 0,
      maxPitch: 70,
    });
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    map.addControl(new maplibregl.ScaleControl({}), 'bottom-left');
    const overlay = new MapboxOverlay({ interleaved: true, layers: [] });
    map.addControl(overlay as unknown as IControl);
    // Image markers of other styles (`marker:<url>`), e.g. after an import.
    map.on('styleimagemissing', (e) => {
      const url = markerUrlOf(e.id);
      if (url) ensureMarkerImages(map, [url]);
    });

    const popup = new maplibregl.Popup({
      closeButton: false,
      maxWidth: '22rem',
      className: 'texugo-map-creator-popup',
      offset: 10,
    }).setDOMContent(popupNode.current);
    popup.on('close', () => setHit(null));
    popupRef.current = popup;

    let live: LiveMap | null = null;
    let unsub: () => void = () => undefined;
    let unsubTable: () => void = () => undefined;
    map.on('load', () => {
      // The map was created from `style`; catch up with edits made while it loaded.
      live = new LiveMap(map, overlay, style, (e) => onDeckErrorsRef.current(e));
      applyScene(map, style);
      live.sync(useComposer.getState().style);
      setCurrentMap(map);
      ensureSelectionLayers(map);
      setSelectionFeatures(map, useTable.getState().highlight);
      publishBounds(map);
      unsubTable = useTable.subscribe((s, prev) => {
        if (s.highlight !== prev.highlight) setSelectionFeatures(map, s.highlight);
      });
      unsub = useComposer.subscribe((s, prev) => {
        if (s.style !== prev.style) {
          live?.sync(s.style);
          ensureSelectionLayers(map); // new layers go on top: keep the selection above them
        }
        if (s.fitTo && s.fitTo !== prev.fitTo) {
          goTo(map, s.fitTo, false);
          useComposer.getState().consumeFit();
        }
      });
      const pending = useComposer.getState().fitTo;
      if (pending) {
        goTo(map, pending, true);
        useComposer.getState().consumeFit();
      }
    });

    /** Identify (popup) and select in the attribute table what is under a point. */
    const identify = (point: maplibregl.Point, lngLat: maplibregl.LngLat, o: MouseEvent) => {
      const e = { point, lngLat };
      const doc = useComposer.getState().style;
      const meta = mapMetaOf(doc);
      // deck.gl first: it draws on top (or between) the MapLibre layers.
      const picked = overlay.pickObject({ x: e.point.x, y: e.point.y, radius: 4 });
      if (picked?.object) {
        const spec = deckLayersOf(doc).find((d) => d.id === picked.layer?.id);
        const obj = picked.object as { properties?: Record<string, unknown>; count?: number };
        const properties =
          obj.properties ??
          (typeof obj.count === 'number' ? { count: obj.count } : (obj as Record<string, unknown>));
        if (spec) {
          const key = tabKey({ kind: 'deck', id: spec.id });
          selectInTable(key, indexOfObject(key, picked.object as object), o);
        }
        setHit({
          title: spec?.title ?? picked.layer?.id ?? 'deck.gl',
          subtitle: 'deck.gl',
          properties,
          lngLat: [e.lngLat.lng, e.lngLat.lat],
        });
        popup.setLngLat(e.lngLat).addTo(map);
        return;
      }
      const managed = new Map(dataLayers(doc).map((l) => [l.id, l]));
      const candidates = map
        .getStyle()
        .layers.map((l) => l.id)
        .filter((id) => managed.has(baseLayerId(id)) && !id.endsWith(LABEL_SUFFIX));
      const f = map.queryRenderedFeatures(e.point, { layers: candidates })[0];
      const sl = f ? managed.get(baseLayerId(f.layer.id)) : undefined;
      if (!f || !sl || sl.type === 'raster') {
        popup.remove();
        return;
      }
      // GeoJSON sources have `generateId` on the live map: the id is the record's position.
      if (typeof f.id === 'number') selectInTable(tabKey({ kind: 'layer', id: sl.id }), f.id, o);
      const info = meta.sources?.[sl.metadata.texugo_map_creator.layer_id];
      setHit({
        title: info?.title ?? sl.id,
        subtitle: sl.metadata.texugo_map_creator.source_layer ?? null,
        properties: { ...(f.properties as Record<string, unknown>) },
        lngLat: [e.lngLat.lng, e.lngLat.lat],
      });
      popup.setLngLat(e.lngLat).addTo(map);
    };

    map.on('click', (e) => identify(e.point, e.lngLat, e.originalEvent));
    // Shift starts a box zoom, which swallows the click: a Shift-click without a drag
    // ends as `boxzoomcancel`. Treat it as a click, so Shift adds to the selection.
    map.on('boxzoomcancel', (e: { originalEvent?: Event }) => {
      const o = e.originalEvent;
      if (!(o instanceof MouseEvent)) return; // Escape, not a click
      const r = map.getCanvasContainer().getBoundingClientRect();
      const point = new maplibregl.Point(o.clientX - r.left, o.clientY - r.top);
      identify(point, map.unproject(point), o);
    });

    map.on('moveend', () => {
      publishBounds(map);
      const c = map.getCenter();
      useComposer.getState().setView({
        center: [c.lng, c.lat],
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch(),
      });
    });

    return () => {
      unsub();
      unsubTable();
      popup.remove();
      popupRef.current = null;
      live?.destroy();
      setCurrentMap(null);
      map.remove();
    };
  }, [docVersion]);

  return (
    <>
      <div className="absolute inset-0">
        <div ref={container} className="h-full w-full" data-testid="map-canvas" />
      </div>
      {hit && createPortal(<IdentifyPopup hit={hit} onClose={closePopup} />, popupNode.current)}
    </>
  );
}
