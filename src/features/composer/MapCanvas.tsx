import 'maplibre-gl/dist/maplibre-gl.css';

import { MapboxOverlay } from '@deck.gl/mapbox';
import maplibregl, { type IControl } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { setCurrentMap } from '@/data/mapRef';
import { ICON_SUFFIX, LABEL_SUFFIX, OUTLINE_SUFFIX } from '@/document/compile';
import { deckLayersOf, mapMetaOf } from '@/document/meta';
import { IdentifyPopup, type IdentifyHit } from '@/map/IdentifyPopup';
import { applyScene } from '@/map/scene';
import { dataLayers } from '@/map/styleDoc';
import { markerUrlOf, ensureMarkerImages } from '@/symbology/markers';

import { useComposer, type FitTarget } from './composerSlice';
import { LiveMap } from './liveMap';

// `pmtiles://…` sources (once per page).
const protocol = new Protocol();
maplibregl.addProtocol('pmtiles', protocol.tile);

const DERIVED_RE = new RegExp(`(${ICON_SUFFIX}|${OUTLINE_SUFFIX}|${LABEL_SUFFIX})$`);

/** The data layer a (possibly derived) map layer id belongs to. */
function baseLayerId(id: string): string {
  return id.replace(DERIVED_RE, '');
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
    map.on('load', () => {
      // The map was created from `style`; catch up with edits made while it loaded.
      live = new LiveMap(map, overlay, style, (e) => onDeckErrorsRef.current(e));
      applyScene(map, style);
      live.sync(useComposer.getState().style);
      setCurrentMap(map);
      unsub = useComposer.subscribe((s, prev) => {
        if (s.style !== prev.style) live?.sync(s.style);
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

    map.on('click', (e) => {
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
      const info = meta.sources?.[sl.metadata.texugo_map_creator.layer_id];
      setHit({
        title: info?.title ?? sl.id,
        subtitle: sl.metadata.texugo_map_creator.source_layer ?? null,
        properties: { ...(f.properties as Record<string, unknown>) },
        lngLat: [e.lngLat.lng, e.lngLat.lat],
      });
      popup.setLngLat(e.lngLat).addTo(map);
    });

    map.on('moveend', () => {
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
