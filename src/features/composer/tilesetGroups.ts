/** The composer's layer list: PMTiles layers shown as groups of their inner layers. */
import i18n from '@/i18n';
import type { DataStyleLayer } from '@/map/types';

import { isTilesetMember } from './styleModel';

/** "points" / "lines" / "polygons" for a style layer type. */
export function kindLabel(type: string): string {
  if (type === 'circle') return i18n.t('points');
  if (type === 'line') return i18n.t('lines');
  return i18n.t('polygons');
}

export const GROUP_PREFIX = 'group:';

/** A row, or a PMTiles layer's style layers gathered under one header (top first). */
export type PanelEntry =
  | { kind: 'row'; sl: DataStyleLayer }
  | { kind: 'group'; layerId: string; members: DataStyleLayer[] };

export function entryId(e: PanelEntry): string {
  return e.kind === 'row' ? e.sl.id : GROUP_PREFIX + e.layerId;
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
    const lid = sl.metadata.map_creator.layer_id;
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

function arrayMove<T>(items: T[], from: number, to: number): T[] {
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved as T);
  return next;
}

const flatIds = (entries: PanelEntry[]) =>
  entries.flatMap((e) => (e.kind === 'row' ? [e.sl.id] : e.members.map((m) => m.id)));

/**
 * Style layer ids (top first) after dragging `active` onto `over`, or null for no move.
 * Inner layers move only inside their group; a group moves as one block.
 */
export function reorderedIds(entries: PanelEntry[], active: string, over: string): string[] | null {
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
    return flatIds(entries.map((e, i) => (i === gi ? { ...g, members } : e)));
  }
  const ids = entries.map(entryId);
  const from = ids.indexOf(active);
  const overGroup = groupOf.get(over);
  const to = overGroup !== undefined ? overGroup : ids.indexOf(over);
  if (from < 0 || to < 0 || from === to) return null;
  return flatIds(arrayMove(entries, from, to));
}
