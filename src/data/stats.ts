/** Class breaks and category counts, computed in the browser. */
import type { ClassMethod } from '@/symbology/renderers';

export interface LayerStats {
  min: number | null;
  max: number | null;
  /** classes + 1 boundaries, min … max */
  breaks: number[];
}

export interface CategoryCount {
  value: string | number | boolean | null;
  count: number;
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

/** Finite numbers of a field, sorted ascending. */
export function numericValues(values: unknown[]): number[] {
  const out: number[] = [];
  for (const v of values) {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
    if (Number.isFinite(n)) out.push(n);
  }
  return out.sort((a, b) => a - b);
}

function equalBreaks(min: number, max: number, classes: number): number[] {
  const step = (max - min) / classes;
  return Array.from({ length: classes + 1 }, (_, i) => round(i === classes ? max : min + step * i));
}

function quantileBreaks(sorted: number[], classes: number): number[] {
  const n = sorted.length;
  const at = (i: number) => sorted[i] as number;
  const out = [at(0)];
  for (let i = 1; i < classes; i++) {
    const pos = (n - 1) * (i / classes);
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    out.push(round(at(lo) + (at(hi) - at(lo)) * (pos - lo)));
  }
  out.push(at(n - 1));
  return out;
}

/** Fisher–Jenks natural breaks (on a sample of at most 1000 values, for speed). */
function jenksBreaks(sorted: number[], classes: number): number[] {
  let data = sorted;
  const MAX = 1000;
  if (data.length > MAX) {
    const step = data.length / MAX;
    data = Array.from({ length: MAX }, (_, i) => sorted[Math.floor(i * step)] as number);
    data[MAX - 1] = sorted[sorted.length - 1] as number;
  }
  const n = data.length;
  const k = Math.min(classes, n);
  const lower = Array.from({ length: n + 1 }, () => new Array<number>(k + 1).fill(0));
  const vari = Array.from({ length: n + 1 }, () => new Array<number>(k + 1).fill(Infinity));
  const row = (m: number[][], i: number) => m[i] as number[];
  for (let j = 1; j <= k; j++) {
    row(lower, 1)[j] = 1;
    row(vari, 1)[j] = 0;
  }
  for (let l = 2; l <= n; l++) {
    let s1 = 0;
    let s2 = 0;
    let w = 0;
    let v = 0;
    for (let m = 1; m <= l; m++) {
      const i3 = l - m + 1;
      const val = data[i3 - 1] as number;
      s2 += val * val;
      s1 += val;
      w++;
      v = s2 - (s1 * s1) / w;
      const i4 = i3 - 1;
      if (i4 === 0) continue;
      for (let j = 2; j <= k; j++) {
        const cand = v + (row(vari, i4)[j - 1] as number);
        if ((row(vari, l)[j] as number) >= cand) {
          row(lower, l)[j] = i3;
          row(vari, l)[j] = cand;
        }
      }
    }
    row(lower, l)[1] = 1;
    row(vari, l)[1] = v;
  }
  const breaks = new Array<number>(k + 1).fill(0);
  breaks[k] = data[n - 1] as number;
  breaks[0] = data[0] as number;
  let idx = n;
  for (let j = k; j >= 2; j--) {
    const low = row(lower, idx)[j] as number;
    breaks[j - 1] = data[Math.max(0, low - 2)] as number;
    idx = low - 1;
  }
  return breaks.map(round);
}

/** classes + 1 boundaries of a numeric field. Duplicate boundaries are dropped. */
export function classify(
  values: unknown[],
  method: ClassMethod | string,
  classes: number,
): LayerStats {
  const sorted = numericValues(values);
  if (!sorted.length) return { min: null, max: null, breaks: [] };
  const min = sorted[0] as number;
  const max = sorted[sorted.length - 1] as number;
  if (min === max) return { min, max, breaks: [min, max] };
  const n = Math.max(1, Math.min(classes, 12));
  const raw =
    method === 'quantile'
      ? quantileBreaks(sorted, n)
      : method === 'jenks'
        ? jenksBreaks(sorted, n)
        : equalBreaks(min, max, n);
  const breaks = raw.filter((b, i) => i === 0 || b > (raw[i - 1] as number));
  return { min, max, breaks };
}

/** The most frequent values of a field, most frequent first (empty values count as null). */
export function categories(values: unknown[], limit = 50): CategoryCount[] {
  const counts = new Map<string, CategoryCount>();
  for (const v of values) {
    const value =
      v === undefined || v === null || v === ''
        ? null
        : typeof v === 'number' || typeof v === 'boolean'
          ? v
          : String(v);
    const key = `${typeof value}:${String(value)}`;
    const c = counts.get(key);
    if (c) c.count++;
    else counts.set(key, { value, count: 1 });
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || String(a.value).localeCompare(String(b.value)))
    .slice(0, limit);
}
