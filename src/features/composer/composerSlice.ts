/**
 * The composer's state: the working document (a MapLibre style; undo/redo via zundo)
 * plus the camera and UI selection (not part of the undo history).
 *
 * Title, description, source details and deck.gl layers live in the document's
 * `metadata.texugo_map_creator`, so they are undoable and travel with the exported file.
 * The working draft is kept in this browser (localStorage) between visits.
 */
import type { SourceSpecification, StyleSpecification } from 'maplibre-gl';
import { temporal } from 'zundo';
import { create } from 'zustand';

import { compileStyle, decompileStyle } from '@/document/compile';
import { META_KEY, SCHEMA_VERSION, mapMetaOf, withMapMeta } from '@/document/meta';
import { textLayerFrom } from '@/deck/defaults';
import type { DeckLayerSpec } from '@/deck/types';
import { withGlobe } from '@/map/scene';
import { dataLayers } from '@/map/styleDoc';
import type { DataStyleLayer, VectorStyleLayer } from '@/map/types';

import {
  addDeckLayer,
  addDeckSource,
  addInnerLayer,
  addSource,
  applyStack,
  groupOf,
  insertDeckLayerAbove,
  moveDataLayer,
  newMapStyle,
  omitKey,
  removeDeckLayer,
  removeGroup,
  removeLayer,
  reorderDataLayers,
  setDescription,
  setSourceTitle,
  setTitle,
  updateDataLayer,
  updateDeckLayer,
  updateSource,
  WORLD_VIEW,
  withBasemap,
  withOpacity,
  withVisibility,
  type AddableSource,
  type BBox,
  type LonLat,
  type MapView,
  type NewLayer,
} from './styleModel';
import type { SourceInfo } from '@/document/meta';

export type Selection = { kind: 'layer'; id: string } | { kind: 'deck'; id: string } | null;

export interface ComposerState {
  /** The working document. The only field in the undo history. */
  style: StyleSpecification;
  view: MapView;
  /**
   * Where the map should go once: a lon/lat box to fit (first layer added, zoom to
   * layer), or a centre and zoom (zoom in to where a large dataset is drawn).
   */
  fitTo: FitTarget | null;
  selection: Selection;
  /** docKey() at the last import/export/new map, for "unsaved changes". */
  savedKey: string | null;
  /** Bumped when a whole new document is loaded (re-creates the map). */
  docVersion: number;

  newMap: () => void;
  /** Load an exported (or hand-written) style; it must be validated first. */
  loadDocument: (style: StyleSpecification) => void;
  markExported: () => void;
  /** Returns the new style layer ids. */
  addSource: (add: AddableSource) => string[];
  removeLayer: (styleLayerId: string) => void;
  /** Every style layer that draws `sourceId` (vector tile groups). */
  removeGroup: (sourceId: string) => void;
  setGroupVisible: (sourceId: string, visible: boolean) => void;
  setGroupOpacity: (sourceId: string, opacity: number) => void;
  addInnerLayer: (sourceId: string, entry: NewLayer) => string | null;
  /** Data-stack positions, bottom = 0. */
  moveLayer: (from: number, to: number) => void;
  reorderLayers: (idsBottomToTop: string[]) => void;
  setLayerVisible: (styleLayerId: string, visible: boolean) => void;
  setLayerOpacity: (styleLayerId: string, opacity: number) => void;
  /** Edit one managed layer (vector symbology by default; raster panels pass their type). */
  updateLayer: <L extends DataStyleLayer = VectorStyleLayer>(
    styleLayerId: string,
    fn: (l: L) => L,
  ) => void;
  setTitle: (title: string) => void;
  setDescription: (description: string) => void;
  setSourceTitle: (sourceId: string, title: string) => void;
  /** Replace what a source reads (its layers stay). */
  updateSource: (sourceId: string, source: SourceSpecification) => void;
  setBasemap: (source: SourceSpecification | null) => void;
  setView: (view: MapView) => void;
  setGlobe: (on: boolean) => void;
  fit: (target: FitTarget) => void;
  consumeFit: () => void;
  select: (styleLayerId: string | null) => void;
  selectDeck: (deckId: string | null) => void;
  addDeckLayer: (
    spec: DeckLayerSpec,
    source?: { id: string; spec: SourceSpecification; info: SourceInfo },
  ) => void;
  updateDeckLayer: (id: string, fn: (d: DeckLayerSpec) => DeckLayerSpec) => void;
  /** A TextLayer labelling deck layer `id` (text from `field`), just above it. Selected. */
  addDeckTextLayer: (id: string, field?: string) => string | null;
  removeDeckLayer: (id: string) => void;
  /** Positions in the deck list, bottom = 0. */
  /** Restack data and deck.gl layers together (one undo step). */
  reorderStack: (dataIdsBottomToTop: string[], deck: DeckLayerSpec[]) => void;
}

/** A box to fit, or a camera centre and zoom. */
export type FitTarget = BBox | { center: LonLat; zoom: number };

/** What makes the map "changed": the document without the camera. */
export function docKey(style: StyleSpecification): string {
  let rest = style;
  for (const k of ['center', 'zoom', 'bearing', 'pitch'] as const) rest = omitKey(rest, k);
  return JSON.stringify(rest);
}

function viewOf(style: StyleSpecification): MapView {
  const c = style.center;
  return {
    center: c && c.length === 2 ? [c[0] as number, c[1] as number] : WORLD_VIEW.center,
    zoom: typeof style.zoom === 'number' ? style.zoom : WORLD_VIEW.zoom,
    bearing: typeof style.bearing === 'number' ? style.bearing : 0,
    pitch: typeof style.pitch === 'number' ? style.pitch : 0,
  };
}

function roundTo(n: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

/** The working document with the current camera (what gets exported, before compiling). */
export function withView(style: StyleSpecification, view: MapView): StyleSpecification {
  const doc: StyleSpecification = {
    ...style,
    center: [roundTo(view.center[0], 6), roundTo(view.center[1], 6)],
    zoom: roundTo(view.zoom, 2),
  };
  const bearing = roundTo(view.bearing ?? 0, 1);
  const pitch = roundTo(view.pitch ?? 0, 1);
  if (bearing) doc.bearing = bearing;
  else delete doc.bearing;
  if (pitch) doc.pitch = pitch;
  else delete doc.pitch;
  return withMapMeta(doc, (m) => ({ ...m, schema_version: SCHEMA_VERSION }));
}

/** The plain MapLibre style to export (labels, outlines, markers derived). */
export function exportStyle(s: Pick<ComposerState, 'style' | 'view'>): StyleSpecification {
  return compileStyle(withView(s.style, s.view));
}

export function mapTitle(style: StyleSpecification): string {
  return mapMetaOf(style).title ?? style.name ?? '';
}

// --- the draft in this browser ---------------------------------------------------------

const DRAFT_KEY = 'texugo-map-creator.draft';

function loadDraft(): { style: StyleSpecification; savedKey: string | null } | null {
  try {
    const raw = window.localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { style?: StyleSpecification; savedKey?: string | null };
    const meta = (parsed.style?.metadata as Record<string, unknown> | undefined)?.[META_KEY];
    if (parsed.style?.version !== 8 || !meta) return null;
    return { style: parsed.style, savedKey: parsed.savedKey ?? null };
  } catch {
    return null;
  }
}

let draftTimer: ReturnType<typeof setTimeout> | null = null;

function saveDraft(s: ComposerState): void {
  if (draftTimer) clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    try {
      window.localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({ style: withView(s.style, s.view), savedKey: s.savedKey }),
      );
    } catch {
      /* storage full or blocked: the draft lives in this tab only */
    }
  }, 500);
}

const draft = typeof window === 'undefined' || import.meta.env.MODE === 'test' ? null : loadDraft();
const initialStyle = draft?.style ?? newMapStyle();

export const useComposer = create<ComposerState>()(
  temporal(
    (set, get) => ({
      style: initialStyle,
      view: viewOf(initialStyle),
      fitTo: null,
      selection: null,
      savedKey: draft ? draft.savedKey : docKey(initialStyle),
      docVersion: 0,

      newMap: () => {
        const style = newMapStyle();
        set((s) => ({
          style,
          view: viewOf(style),
          fitTo: null,
          selection: null,
          savedKey: docKey(style),
          docVersion: s.docVersion + 1,
        }));
        useComposer.temporal.getState().clear();
      },

      loadDocument: (input) => {
        const style = decompileStyle(input);
        set((s) => ({
          style,
          view: viewOf(style),
          fitTo: null,
          selection: null,
          savedKey: docKey(style),
          docVersion: s.docVersion + 1,
        }));
        useComposer.temporal.getState().clear();
      },

      markExported: () => set((s) => ({ savedKey: docKey(s.style) })),

      addSource: (add) => {
        const { style } = get();
        const first = dataLayers(style).length === 0;
        const { style: next, ids } = addSource(style, add);
        const e = add.info.extent;
        set({
          style: next,
          selection: ids.length ? { kind: 'layer', id: ids[ids.length - 1] as string } : null,
          ...(first && e ? { fitTo: e } : {}),
        });
        return ids;
      },

      removeLayer: (id) =>
        set((s) => ({
          style: removeLayer(s.style, id),
          selection: s.selection?.kind === 'layer' && s.selection.id === id ? null : s.selection,
        })),

      removeGroup: (sourceId) =>
        set((s) => {
          const ids = new Set(groupOf(s.style, sourceId).map((l) => l.id));
          const sel = s.selection;
          return {
            style: removeGroup(s.style, sourceId),
            selection: sel?.kind === 'layer' && ids.has(sel.id) ? null : sel,
          };
        }),

      setGroupVisible: (sourceId, visible) =>
        set((s) => ({
          style: groupOf(s.style, sourceId).reduce(
            (st, l) => updateDataLayer(st, l.id, (x) => withVisibility(x, visible)),
            s.style,
          ),
        })),

      setGroupOpacity: (sourceId, opacity) =>
        set((s) => ({
          style: groupOf(s.style, sourceId).reduce(
            (st, l) => updateDataLayer(st, l.id, (x) => withOpacity(x, opacity)),
            s.style,
          ),
        })),

      addInnerLayer: (sourceId, entry) => {
        const { style, id } = addInnerLayer(get().style, sourceId, entry);
        if (id) set({ style, selection: { kind: 'layer', id } });
        return id;
      },

      moveLayer: (from, to) => set((s) => ({ style: moveDataLayer(s.style, from, to) })),
      reorderLayers: (ids) => set((s) => ({ style: reorderDataLayers(s.style, ids) })),

      setLayerVisible: (id, visible) =>
        set((s) => ({ style: updateDataLayer(s.style, id, (l) => withVisibility(l, visible)) })),

      setLayerOpacity: (id, opacity) =>
        set((s) => ({ style: updateDataLayer(s.style, id, (l) => withOpacity(l, opacity)) })),

      updateLayer: (id, fn) =>
        set((s) => ({
          style: updateDataLayer(
            s.style,
            id,
            fn as unknown as (l: DataStyleLayer) => DataStyleLayer,
          ),
        })),

      setTitle: (title) => set((s) => ({ style: setTitle(s.style, title) })),
      setDescription: (d) => set((s) => ({ style: setDescription(s.style, d) })),
      setSourceTitle: (id, title) => set((s) => ({ style: setSourceTitle(s.style, id, title) })),
      updateSource: (id, source) => set((s) => ({ style: updateSource(s.style, id, source) })),
      setBasemap: (source) => set((s) => ({ style: withBasemap(s.style, source) })),
      setView: (view) => set({ view }),
      setGlobe: (on) => set({ style: withGlobe(get().style, on) }),
      fit: (target) => set({ fitTo: target }),
      consumeFit: () => set({ fitTo: null }),
      select: (id) => set({ selection: id ? { kind: 'layer', id } : null }),
      selectDeck: (id) => set({ selection: id ? { kind: 'deck', id } : null }),

      addDeckLayer: (spec, source) =>
        set((s) => {
          const base = source
            ? addDeckSource(s.style, source.id, source.spec, source.info)
            : s.style;
          return { style: addDeckLayer(base, spec), selection: { kind: 'deck', id: spec.id } };
        }),
      updateDeckLayer: (id, fn) => set((s) => ({ style: updateDeckLayer(s.style, id, fn) })),
      addDeckTextLayer: (id, field) => {
        const from = mapMetaOf(get().style).deck?.find((d) => d.id === id);
        if (!from) return null;
        const spec = textLayerFrom(from, field);
        set((s) => ({
          style: insertDeckLayerAbove(s.style, id, spec),
          selection: { kind: 'deck', id: spec.id },
        }));
        return spec.id;
      },
      removeDeckLayer: (id) =>
        set((s) => ({
          style: removeDeckLayer(s.style, id),
          selection: s.selection?.kind === 'deck' && s.selection.id === id ? null : s.selection,
        })),
      reorderStack: (ids, deck) => set((s) => ({ style: applyStack(s.style, ids, deck) })),
    }),
    {
      // Only the document is undoable; a set() that leaves it alone records nothing.
      partialize: (s) => ({ style: s.style }),
      equality: (a, b) => a.style === b.style,
      limit: 100,
    },
  ),
);

if (typeof window !== 'undefined' && import.meta.env.MODE !== 'test') {
  useComposer.subscribe((s, prev) => {
    if (s.style !== prev.style || s.view !== prev.view || s.savedKey !== prev.savedKey)
      saveDraft(s);
  });
}

export function isDirty(s: ComposerState): boolean {
  return s.savedKey === null || docKey(s.style) !== s.savedKey;
}

/** The selected style layer id (null when nothing, or a deck layer, is selected). */
export function selectedLayerId(s: ComposerState): string | null {
  return s.selection?.kind === 'layer' ? s.selection.id : null;
}
