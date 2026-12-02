/** The composer's layer list: PMTiles layers shown as groups of their inner layers. */
import type { DeckLayerSpec } from '@/deck/types';
import i18n from '@/i18n';
import type { DataStyleLayer } from '@/map/types';

import { isTilesetMember, omitKey } from './styleModel';

/** "points" / "lines" / "polygons" for a style layer type. */
export function kindLabel(type: string): string {
  if (type === 'circle') return i18n.t('points');
  if (type === 'line') return i18n.t('lines');
  return i18n.t('polygons');
}

export const GROUP_PREFIX = 'group:';
export const DECK_PREFIX = 'deck:';

/**
 * A row, a PMTiles layer's style layers gathered under one header (top first), or a
 * deck.gl layer. `belowAll`: the deck layer is drawn below a non-data layer (the
 * basemap), so it stays under every data layer.
 */
export type PanelEntry =
  | { kind: 'row'; sl: DataStyleLayer }
  | { kind: 'group'; layerId: string; members: DataStyleLayer[] }
  | { kind: 'deck'; spec: DeckLayerSpec; belowAll?: boolean };

export function entryId(e: PanelEntry): string {
  if (e.kind === 'row') return e.sl.id;
  if (e.kind === 'deck') return DECK_PREFIX + e.spec.id;
  return GROUP_PREFIX + e.layerId;
}

/** The style layer ids an entry draws (none for deck.gl), top first. */
function idsOf(e: PanelEntry): string[] {
  if (e.kind === 'row') return [e.sl.id];
  if (e.kind === 'group') return e.members.map((m) => m.id);
  return [];
}

/** Each PMTiles layer's style layers, gathered at the position of its top-most one. */
export function panelEntries(topFirst: DataStyleLayer[]): PanelEntry[] {
  const out: PanelEntry[] = [];
  const groups = new Map<string, Extract<PanelEntry, { kind: 'group' }>>();
  for (const sl of topFirst) {
    if (!isTilesetMember(sl)) {
      out.push({ kind: 'row', sl });
      continue;
    }
    const lid = sl.metadata.texugo_map_creator.layer_id;
    const g = groups.get(lid);
    if (g) g.members.push(sl);
    else {
      const ng = { kind: 'group' as const, layerId: lid, members: [sl] };
      groups.set(lid, ng);
      out.push(ng);
    }
  }
  return out;
}

/**
 * The whole stack, top first: data layers (as panelEntries) with the deck.gl layers
 * where deck.gl draws them. A deck layer with `beforeId` sits just below the entry
 * holding that style layer; without one (or with a missing one) it is on top. One
 * drawn below a non-data layer (`otherLayerIds`, e.g. the basemap) is at the bottom.
 * Deck layers sharing a spot keep their `deck[]` order (later = higher).
 */
export function stackEntries(
  topFirst: DataStyleLayer[],
  deck: DeckLayerSpec[],
  otherLayerIds: ReadonlySet<string> = new Set(),
): PanelEntry[] {
  const data = panelEntries(topFirst);
  const entryOf = new Map<string, number>();
  data.forEach((e, i) => idsOf(e).forEach((id) => entryOf.set(id, i)));
  const top: PanelEntry[] = [];
  const bottom: PanelEntry[] = [];
  const below = new Map<number, PanelEntry[]>();
  for (const spec of [...deck].reverse()) {
    const at = spec.beforeId === undefined ? undefined : entryOf.get(spec.beforeId);
    if (at !== undefined) below.set(at, [...(below.get(at) ?? []), { kind: 'deck', spec }]);
    else if (spec.beforeId !== undefined && otherLayerIds.has(spec.beforeId))
      bottom.push({ kind: 'deck', spec, belowAll: true });
    else top.push({ kind: 'deck', spec });
  }
  return [...top, ...data.flatMap((e, i) => [e, ...(below.get(i) ?? [])]), ...bottom];
}

/** What a stack order means for the document. */
export interface StackOrder {
  /** Data style layer ids, top first. */
  dataIds: string[];
  /** The deck.gl layers, bottom → top, each `beforeId` set from its place. */
  deck: DeckLayerSpec[];
}

function withBeforeId(spec: DeckLayerSpec, beforeId: string | undefined): DeckLayerSpec {
  if (spec.beforeId === beforeId) return spec;
  return beforeId ? { ...spec, beforeId } : omitKey(spec, 'beforeId');
}

/**
 * Turn a stack (top first) into document order. Each deck layer draws below the
 * bottom style layer of the nearest data entry above it, or on top if there is none.
 */
export function stackOrder(entries: PanelEntry[]): StackOrder {
  let above: string | undefined;
  let dataLeft = entries.filter((e) => e.kind !== 'deck').length;
  const deckTopFirst: DeckLayerSpec[] = [];
  for (const e of entries) {
    if (e.kind !== 'deck') {
      above = idsOf(e).at(-1);
      dataLeft--;
    } else if (e.belowAll && dataLeft === 0 && above !== undefined) {
      // Still under every data layer: keep its anchor (e.g. below the basemap).
      deckTopFirst.push(e.spec);
    } else {
      deckTopFirst.push(withBeforeId(e.spec, above));
    }
  }
  return { dataIds: flatIds(entries), deck: deckTopFirst.reverse() };
}

function arrayMove<T>(items: T[], from: number, to: number): T[] {
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved as T);
  return next;
}

const flatIds = (entries: PanelEntry[]) => entries.flatMap(idsOf);

/**
 * The document order after dragging `active` onto `over` in the stack, or null for
 * no move. Inner layers move only inside their group; a group moves as one block;
 * dropping on an inner layer means dropping on its group.
 */
export function reorderedStack(
  entries: PanelEntry[],
  active: string,
  over: string,
): StackOrder | null {
  const groupOf = new Map<string, number>();
  entries.forEach((e, i) => {
    if (e.kind === 'group') for (const m of e.members) groupOf.set(m.id, i);
  });
  const gi = groupOf.get(active);
  if (gi !== undefined) {
    if (groupOf.get(over) !== gi) return null;
    const g = entries[gi] as Extract<PanelEntry, { kind: 'group' }>;
    const ids = g.members.map((m) => m.id);
    const members = arrayMove(g.members, ids.indexOf(active), ids.indexOf(over));
    return stackOrder(entries.map((e, i) => (i === gi ? { ...g, members } : e)));
  }
  const ids = entries.map(entryId);
  const from = ids.indexOf(active);
  const overGroup = groupOf.get(over);
  const to = overGroup !== undefined ? overGroup : ids.indexOf(over);
  if (from < 0 || to < 0 || from === to) return null;
  return stackOrder(arrayMove(entries, from, to));
}
