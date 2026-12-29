/**
 * Built-in colour ramps (ColorBrewer + viridis). Renderers store the ramp name
 * *and* the explicit colours, so a saved map never depends on this table.
 */
export type RampKind = 'sequential' | 'diverging' | 'qualitative';

export interface Ramp {
  name: string;
  kind: RampKind;
  /** 9 colours for sequential/diverging (light → dark / low → high); 8–12 for qualitative. */
  colors: readonly string[];
}

export const RAMPS: readonly Ramp[] = [
  { name: 'YlGnBu', kind: 'sequential', colors: ['#ffffd9', '#edf8b1', '#c7e9b4', '#7fcdbb', '#41b6c4', '#1d91c0', '#225ea8', '#253494', '#081d58'] },
  { name: 'YlOrRd', kind: 'sequential', colors: ['#ffffcc', '#ffeda0', '#fed976', '#feb24c', '#fd8d3c', '#fc4e2a', '#e31a1c', '#bd0026', '#800026'] },
  { name: 'Blues', kind: 'sequential', colors: ['#f7fbff', '#deebf7', '#c6dbef', '#9ecae1', '#6baed6', '#4292c6', '#2171b5', '#08519c', '#08306b'] },
  { name: 'Greens', kind: 'sequential', colors: ['#f7fcf5', '#e5f5e0', '#c7e9c0', '#a1d99b', '#74c476', '#41ab5d', '#238b45', '#006d2c', '#00441b'] },
  { name: 'Reds', kind: 'sequential', colors: ['#fff5f0', '#fee0d2', '#fcbba1', '#fc9272', '#fb6a4a', '#ef3b2c', '#cb181d', '#a50f15', '#67000d'] },
  { name: 'Purples', kind: 'sequential', colors: ['#fcfbfd', '#efedf5', '#dadaeb', '#bcbddc', '#9e9ac8', '#807dba', '#6a51a3', '#54278f', '#3f007d'] },
  { name: 'Viridis', kind: 'sequential', colors: ['#440154', '#472d7b', '#3b528b', '#2c728e', '#21918c', '#28ae80', '#5ec962', '#addc30', '#fde725'] },
  { name: 'RdYlBu', kind: 'diverging', colors: ['#d73027', '#f46d43', '#fdae61', '#fee090', '#ffffbf', '#e0f3f8', '#abd9e9', '#74add1', '#4575b4'] },
  { name: 'RdBu', kind: 'diverging', colors: ['#b2182b', '#d6604d', '#f4a582', '#fddbc7', '#f7f7f7', '#d1e5f0', '#92c5de', '#4393c3', '#2166ac'] },
  { name: 'BrBG', kind: 'diverging', colors: ['#8c510a', '#bf812d', '#dfc27d', '#f6e8c3', '#f5f5f5', '#c7eae5', '#80cdc1', '#35978f', '#01665e'] },
  { name: 'Spectral', kind: 'diverging', colors: ['#d53e4f', '#f46d43', '#fdae61', '#fee08b', '#ffffbf', '#e6f598', '#abdda4', '#66c2a5', '#3288bd'] },
  { name: 'Set2', kind: 'qualitative', colors: ['#66c2a5', '#fc8d62', '#8da0cb', '#e78ac3', '#a6d854', '#ffd92f', '#e5c494', '#b3b3b3'] },
  { name: 'Dark2', kind: 'qualitative', colors: ['#1b9e77', '#d95f02', '#7570b3', '#e7298a', '#66a61e', '#e6ab02', '#a6761d', '#666666'] },
  { name: 'Paired', kind: 'qualitative', colors: ['#a6cee3', '#1f78b4', '#b2df8a', '#33a02c', '#fb9a99', '#e31a1c', '#fdbf6f', '#ff7f00', '#cab2d6', '#6a3d9a', '#ffff99', '#b15928'] },
  { name: 'Set3', kind: 'qualitative', colors: ['#8dd3c7', '#ffffb3', '#bebada', '#fb8072', '#80b1d3', '#fdb462', '#b3de69', '#fccde5', '#d9d9d9', '#bc80bd', '#ccebc5', '#ffed6f'] },
]; // prettier-ignore

export const DEFAULT_GRADUATED_RAMP = 'YlGnBu';
export const DEFAULT_CATEGORIZED_RAMP = 'Set2';
export const DEFAULT_GEOZARR_RAMP = 'Viridis';

export function getRamp(name: string): Ramp {
  return RAMPS.find((r) => r.name === name) ?? (RAMPS[0] as Ramp);
}

/**
 * `n` colours from a ramp. Ordered ramps are sampled evenly end to end;
 * qualitative ramps are taken in order and repeat when they run out.
 */
export function rampColors(name: string, n: number, reverse = false): string[] {
  const ramp = getRamp(name);
  const c = ramp.colors;
  let out: string[];
  if (n <= 0) out = [];
  else if (ramp.kind === 'qualitative')
    out = Array.from({ length: n }, (_, i) => c[i % c.length] as string);
  else if (n === 1) out = [c[Math.floor(c.length / 2)] as string];
  else
    out = Array.from(
      { length: n },
      (_, i) => c[Math.round((i * (c.length - 1)) / (n - 1))] as string,
    );
  return reverse ? out.reverse() : out;
}
