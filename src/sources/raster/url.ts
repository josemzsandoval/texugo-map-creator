/** The query of a tile URL: what a layer draws, whatever its format. */
import type { RasterSpec } from './model';

const HEX = /^[0-9a-f]{6}$/i;

/** `variable`: the parameter that names a variable (`var`, `band`). */
export function specQuery(spec: RasterSpec, variable: string): string {
  const q = new URLSearchParams({ url: spec.url });
  for (const v of spec.variables) q.append(variable, v);
  if (spec.palette) {
    q.set('palette', '1');
    return q.toString();
  }
  q.set('range', spec.range.join(','));
  if (spec.variables.length === 1) {
    if (spec.ramp) q.set('ramp', spec.ramp);
    if (spec.colors?.length) {
      q.set('colors', spec.colors.map((c) => c.replace('#', '')).join('-'));
    }
  }
  for (const [name, i] of Object.entries(spec.select ?? {})) if (i) q.append('sel', `${name}:${i}`);
  return q.toString();
}

/** Read a tile URL's query back; null when something needed is missing. */
export function parseSpecQuery(url: string, variable: string): RasterSpec | null {
  const q = new URLSearchParams(url.slice(url.indexOf('?') + 1));
  const address = q.get('url');
  const variables = q.getAll(variable);
  if (!address || (variables.length !== 1 && variables.length !== 3)) return null;
  if (q.get('palette') === '1') {
    return variables.length === 1
      ? { url: address, variables, range: [0, 255], palette: true }
      : null;
  }
  const range = (q.get('range') ?? '').split(',').map((s) => (s.trim() ? Number(s) : NaN));
  if (range.length !== 2 || !range.every(Number.isFinite)) return null;
  const colors = (q.get('colors') ?? '').split('-').filter((c) => HEX.test(c));
  const ramp = q.get('ramp');
  const select: Record<string, number> = {};
  for (const s of q.getAll('sel')) {
    const at = s.lastIndexOf(':');
    const i = Number(s.slice(at + 1));
    if (at > 0 && Number.isInteger(i) && i >= 0) select[s.slice(0, at)] = i;
  }
  return {
    url: address,
    variables,
    range: range as [number, number],
    ...(ramp ? { ramp } : {}),
    ...(colors.length ? { colors: colors.map((c) => `#${c}`) } : {}),
    ...(Object.keys(select).length ? { select } : {}),
  };
}
