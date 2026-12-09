/**
 * The attribute table's state: open tabs, which records are selected, and what the
 * map highlights. UI state only: never part of the document or its undo history.
 */
import type { StyleSpecification } from 'maplibre-gl';
import { create } from 'zustand';

import { deckLayersOf } from '@/document/meta';
import { useComposer } from '@/features/composer/composerSlice';
import { dataLayers } from '@/map/styleDoc';
import type { GeoFeature } from '@/map/types';

import type { BBox } from './rows';

/** A MapLibre style layer or a deck.gl layer whose records are shown. */
export interface TableTarget {
  kind: 'layer' | 'deck';
  id: string;
}

export const tabKey = (t: TableTarget): string => `${t.kind}:${t.id}`;

const EMPTY = new Set<number>();

export interface TableState {
  /** The panel shows its tabs and grid (false: only its title bar). */
  expanded: boolean;
  tabs: TableTarget[];
  /** Key of the tab shown. */
  active: string | null;
  /** Selected records per tab: positions in the source's feature array. */
  selection: Record<string, Set<number>>;
  /** The map's visible box (for "In map view"). */
  mapBounds: BBox | null;
  /** Bring a record into view (a map click). `n` makes repeated requests distinct. */
  scrollTo: { tab: string; index: number; n: number } | null;
  /** The selected features of the active tab, drawn highlighted on the map. */
  highlight: GeoFeature[];

  open: (t: TableTarget) => void;
  closeTab: (key: string) => void;
  activate: (key: string) => void;
  setExpanded: (expanded: boolean) => void;
  setSelection: (key: string, rows: Set<number>) => void;
  clear: (key: string) => void;
  /** A record clicked on the map: select it (or toggle it, `additive`) and show it. */
  selectFromMap: (key: string, index: number, additive: boolean) => void;
  setMapBounds: (b: BBox | null) => void;
  setHighlight: (features: GeoFeature[]) => void;
}

function without<T>(rec: Record<string, T>, key: string): Record<string, T> {
  if (!(key in rec)) return rec;
  return Object.fromEntries(Object.entries(rec).filter(([k]) => k !== key));
}

export const useTable = create<TableState>()((set, get) => ({
  expanded: false,
  tabs: [],
  active: null,
  selection: {},
  mapBounds: null,
  scrollTo: null,
  highlight: [],

  open: (t) => {
    const key = tabKey(t);
    set((s) => ({
      tabs: s.tabs.some((x) => tabKey(x) === key) ? s.tabs : [...s.tabs, t],
      active: key,
      expanded: true,
    }));
  },
  closeTab: (key) =>
    set((s) => {
      const i = s.tabs.findIndex((x) => tabKey(x) === key);
      if (i < 0) return s;
      const tabs = s.tabs.filter((_, j) => j !== i);
      const neighbour = tabs[Math.min(i, tabs.length - 1)];
      return {
        tabs,
        selection: without(s.selection, key),
        active: s.active === key ? (neighbour ? tabKey(neighbour) : null) : s.active,
      };
    }),
  activate: (key) => set({ active: key }),
  setExpanded: (expanded) => set({ expanded }),
  setSelection: (key, rows) => set((s) => ({ selection: { ...s.selection, [key]: rows } })),
  clear: (key) => {
    if (get().selection[key]?.size) get().setSelection(key, new Set());
  },
  selectFromMap: (key, index, additive) =>
    set((s) => {
      let next: Set<number>;
      if (additive) {
        next = new Set(s.selection[key] ?? EMPTY);
        if (next.has(index)) next.delete(index);
        else next.add(index);
      } else {
        next = new Set([index]);
      }
      return {
        active: key,
        selection: { ...s.selection, [key]: next },
        scrollTo: { tab: key, index, n: (s.scrollTo?.n ?? 0) + 1 },
      };
    }),
  setMapBounds: (mapBounds) => set({ mapBounds }),
  setHighlight: (highlight) => set({ highlight }),
}));

/** The selection of a tab (an empty set when none). */
export function selectionOf(s: TableState, key: string | null): Set<number> {
  return (key && s.selection[key]) || EMPTY;
}

/**
 * What a tab's record positions refer to: the source spec object of a style layer,
 * or a deck.gl layer's source spec / URL. Undefined when the layer is gone.
 */
export function tabSource(style: StyleSpecification, t: TableTarget): unknown {
  if (t.kind === 'layer') {
    const sl = dataLayers(style).find((l) => l.id === t.id);
    return sl ? (style.sources[sl.source] ?? null) : undefined;
  }
  const spec = deckLayersOf(style).find((d) => d.id === t.id);
  if (!spec) return undefined;
  return spec.source ? (style.sources[spec.source] ?? null) : (spec.data ?? null);
}

/**
 * Keep tabs in step with the document: close those whose layer is gone, and forget
 * the selection of those whose data changed (record positions would point elsewhere).
 */
export function syncTabs(style: StyleSpecification, prevStyle: StyleSpecification): void {
  const s = useTable.getState();
  if (!s.tabs.length) return;
  const gone: string[] = [];
  for (const t of s.tabs) {
    const key = tabKey(t);
    const src = tabSource(style, t);
    if (src === undefined) gone.push(key);
    else if (src !== tabSource(prevStyle, t)) s.clear(key);
  }
  for (const key of gone) useTable.getState().closeTab(key);
}

useComposer.subscribe((s, prev) => {
  if (s.style !== prev.style) syncTabs(s.style, prev.style);
});

/**
 * Every feature of a tab's source, by object (deck.gl picks return the feature
 * object itself). Registered by the table when it loads a tab's records.
 */
const sourceFeatures = new Map<string, GeoFeature[]>();
const indexes = new WeakMap<GeoFeature[], Map<object, number>>();

export function registerFeatures(key: string, features: GeoFeature[]): void {
  sourceFeatures.set(key, features);
}

/** The position of a picked feature object in a tab's source, or null. */
export function indexOfObject(key: string, obj: object): number | null {
  const features = sourceFeatures.get(key);
  if (!features) return null;
  let byObj = indexes.get(features);
  if (!byObj) {
    byObj = new Map(features.map((f, i) => [f, i]));
    indexes.set(features, byObj);
  }
  return byObj.get(obj) ?? null;
}
