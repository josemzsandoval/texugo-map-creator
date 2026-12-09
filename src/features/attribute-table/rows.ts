/**
 * The attribute table's records, as pure functions: which features a layer shows,
 * search, sort, extents, and CSV / GeoJSON output.
 */
import { featureFilter } from '@maplibre/maplibre-gl-style-spec';
import type { FilterSpecification } from 'maplibre-gl';

import type { GeoFeature } from '@/map/types';
import { extentOf } from '@/sources/geojson';

export type BBox = [number, number, number, number];

/** One record: the feature and its position in the source's feature array. */
export interface TableRow {
  index: number;
  feature: GeoFeature;
}

/** How a row click changes the selection (Ctrl/Cmd toggles, Shift selects a range). */
export type ClickMode = 'replace' | 'toggle' | 'range' | 'add-range';

export function clickMode(e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }): ClickMode {
  const multi = e.ctrlKey || e.metaKey;
  if (e.shiftKey) return multi ? 'add-range' : 'range';
  return multi ? 'toggle' : 'replace';
}

export type SortDir = 'asc' | 'desc';
export interface SortState {
  column: string;
  dir: SortDir;
}

/** The features a layer draws (its MapLibre filter applied), keeping source positions. */
export function rowsOf(features: GeoFeature[], filter: unknown): TableRow[] {
  const test = filter ? featureFilter(filter as FilterSpecification) : null;
  const out: TableRow[] = [];
  for (let index = 0; index < features.length; index++) {
    const feature = features[index] as GeoFeature;
    if (test) {
      const ev = {
        type: feature.geometry?.type ?? 'Unknown',
        properties: feature.properties ?? {},
      };
      if (!test.filter({ zoom: 14 }, ev as never)) continue;
    }
    out.push({ index, feature });
  }
  return out;
}

/** Property names of the first `limit` rows, in first-seen order. */
export function columnsOf(rows: TableRow[], limit = 1000): string[] {
  const seen = new Set<string>();
  const n = Math.min(rows.length, limit);
  for (let i = 0; i < n; i++) {
    for (const k of Object.keys(rows[i]?.feature.properties ?? {})) seen.add(k);
  }
  return [...seen];
}

/**
 * Columns whose values are numbers (judged on the first `limit` rows that have a
 * value): their headers and cells align right.
 */
export function numericColumnsOf(rows: TableRow[], columns: string[], limit = 200): Set<string> {
  const out = new Set<string>();
  for (const c of columns) {
    let seen = 0;
    let numeric = true;
    for (let i = 0; i < rows.length && seen < limit; i++) {
      const v = rows[i]?.feature.properties?.[c];
      if (v === null || v === undefined || v === '') continue;
      seen++;
      if (typeof v !== 'number') {
        numeric = false;
        break;
      }
    }
    if (numeric && seen > 0) out.add(c);
  }
  return out;
}

function text(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/** Does any property value contain `query` (case-insensitive)? An empty query matches all. */
export function matchesSearch(feature: GeoFeature, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  for (const v of Object.values(feature.properties ?? {})) {
    if (text(v).toLowerCase().includes(q)) return true;
  }
  return false;
}

const isEmpty = (v: unknown) => v === null || v === undefined || v === '';
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Sorted copy: numbers before text, empty values always last. */
export function sortRows(rows: TableRow[], sort: SortState | null): TableRow[] {
  if (!sort) return rows;
  const sign = sort.dir === 'asc' ? 1 : -1;
  const key = sort.column;
  return [...rows].sort((a, b) => {
    const va = a.feature.properties?.[key];
    const vb = b.feature.properties?.[key];
    const ea = isEmpty(va);
    const eb = isEmpty(vb);
    if (ea || eb) return ea === eb ? a.index - b.index : ea ? 1 : -1;
    const na = typeof va === 'number';
    const nb = typeof vb === 'number';
    if (na && nb) return sign * ((va as number) - (vb as number)) || a.index - b.index;
    if (na !== nb) return sign * (na ? -1 : 1);
    return sign * collator.compare(text(va), text(vb)) || a.index - b.index;
  });
}

const boxes = new WeakMap<GeoFeature, BBox | null>();

/** A feature's lon/lat box (cached per feature object), or null without coordinates. */
export function featureBBox(feature: GeoFeature): BBox | null {
  let box = boxes.get(feature);
  if (box === undefined) {
    box = extentOf({ type: 'FeatureCollection', features: [feature] }) ?? null;
    boxes.set(feature, box);
  }
  return box;
}

/** Do two lon/lat boxes overlap (edges included)? */
export function intersects(a: BBox, b: BBox): boolean {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

/** The box around some features, or null when none has coordinates. */
export function selectionExtent(features: GeoFeature[]): BBox | null {
  return extentOf({ type: 'FeatureCollection', features }) ?? null;
}

function csvCell(v: unknown): string {
  const s = text(v);
  return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV with a header row (properties only; RFC 4180 quoting). */
export function toCsv(rows: TableRow[], columns: string[]): string {
  const lines = [columns.map(csvCell).join(',')];
  for (const r of rows)
    lines.push(columns.map((c) => csvCell(r.feature.properties?.[c])).join(','));
  return lines.join('\r\n') + '\r\n';
}

/** Tab-separated text for the clipboard (pastes into spreadsheets). */
export function toTsv(rows: TableRow[], columns: string[]): string {
  const cell = (v: unknown) => text(v).replace(/[\t\r\n]+/g, ' ');
  const lines = [columns.map(cell).join('\t')];
  for (const r of rows) lines.push(columns.map((c) => cell(r.feature.properties?.[c])).join('\t'));
  return lines.join('\n') + '\n';
}

/** A GeoJSON FeatureCollection of the rows. */
export function toGeoJson(rows: TableRow[]): string {
  return JSON.stringify({ type: 'FeatureCollection', features: rows.map((r) => r.feature) });
}

/** Save text as a file in the browser. */
export function downloadText(text: string, fileName: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
