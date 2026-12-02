/**
 * The filter AST (CQL2-JSON shaped) and its serializers. The AST is the single
 * source of truth: `astToMapLibre` makes the style filter, and `astToCql2` a CQL2
 * text kept beside it (readable, and usable with OGC API servers).
 *
 * Only known fields are allowed, values must match the field type, and strings are
 * quoted by doubling `'`.
 */
import type { FilterSpecification } from 'maplibre-gl';

export interface PropertyRef {
  property: string;
}
export type Scalar = string | number | boolean;
export type ComparisonOp = '=' | '<>' | '<' | '<=' | '>' | '>=';

export type FilterNode =
  | { op: 'and' | 'or'; args: FilterNode[] }
  | { op: 'not'; args: [FilterNode] }
  | { op: ComparisonOp; args: [PropertyRef, Scalar] }
  | { op: 'like'; args: [PropertyRef, string] }
  | { op: 'in'; args: [PropertyRef, Scalar[]] }
  | { op: 'between'; args: [PropertyRef, Scalar, Scalar] }
  | { op: 'isNull'; args: [PropertyRef] };

export type FieldType = 'number' | 'string' | 'boolean' | 'date' | 'other';

export interface FieldInfo {
  name: string;
  type: FieldType | string;
}

/** Stored in `metadata.texugo_map_creator.filter`. */
export interface TexugoMapCreatorFilter {
  mode: 'builder' | 'text';
  ast: FilterNode | null;
  cql2_text: string;
}

export class FilterError extends Error {}

export const COMPARISONS: readonly ComparisonOp[] = ['=', '<>', '<', '<=', '>', '>='];
const KEYWORDS = new Set(
  'and or not like in between is null true false include exclude eq ne lt lte gt gte date timestamp interval bbox'.split(
    ' ',
  ),
);
// Control characters can't appear in a CQL2 string the server accepts.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

function fieldMap(fields: FieldInfo[]): Map<string, string> {
  return new Map(fields.map((f) => [f.name, f.type]));
}

function prop(p: PropertyRef, types: Map<string, string>): { name: string; type: string } {
  const type = types.get(p?.property);
  if (!p || typeof p.property !== 'string' || type === undefined) {
    throw new FilterError(`Unknown field: ${String(p?.property)}`);
  }
  return { name: p.property, type };
}

/** A property name as CQL2 text: bare when safe, else double-quoted. */
export function cqlProperty(name: string): string {
  if (/^[A-Za-z][A-Za-z0-9_]+$/.test(name) && !KEYWORDS.has(name.toLowerCase())) return name;
  if (name.includes('"') || CONTROL.test(name))
    throw new FilterError(`Unsupported field name: ${name}`);
  return `"${name}"`;
}

/** A string literal: `'…'` with `'` doubled. */
export function cqlString(s: string): string {
  if (CONTROL.test(s))
    throw new FilterError("Values can't contain control characters or line breaks");
  return `'${s.replace(/'/g, "''")}'`;
}

function cqlValue(v: unknown, type: string): string {
  if (type === 'number') {
    if (typeof v !== 'number' || !Number.isFinite(v))
      throw new FilterError(`Expected a number, got ${String(v)}`);
    return String(v);
  }
  if (type === 'boolean') {
    if (typeof v !== 'boolean') throw new FilterError(`Expected true or false, got ${String(v)}`);
    return v ? 'TRUE' : 'FALSE';
  }
  if (typeof v !== 'string') throw new FilterError(`Expected text, got ${String(v)}`);
  if (type === 'date' && !/^\d{4}-\d{2}-\d{2}([T ][\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(v)) {
    throw new FilterError(`Expected a date (YYYY-MM-DD), got ${v}`);
  }
  return cqlString(v);
}

const ORDERED = new Set(['number', 'date', 'string']);

/** CQL2 text for an AST. Throws FilterError on anything not allowed. */
export function astToCql2(ast: FilterNode, fields: FieldInfo[]): string {
  const types = fieldMap(fields);
  /** LIKE / IN / BETWEEN, optionally negated (NOT LIKE, NOT IN, NOT BETWEEN). */
  const predicate = (
    n: Extract<FilterNode, { op: 'like' | 'in' | 'between' }>,
    negated: boolean,
  ): string => {
    const p = prop(n.args[0], types);
    const not = negated ? 'NOT ' : '';
    if (n.op === 'like') {
      if (p.type !== 'string') throw new FilterError(`LIKE needs a text field: ${p.name}`);
      return `${cqlProperty(p.name)} ${not}LIKE ${cqlValue(n.args[1], 'string')}`;
    }
    if (n.op === 'in') {
      const vals = n.args[1];
      if (!Array.isArray(vals) || vals.length === 0)
        throw new FilterError('IN needs at least one value');
      return `${cqlProperty(p.name)} ${not}IN (${vals.map((v) => cqlValue(v, p.type)).join(', ')})`;
    }
    if (!ORDERED.has(p.type))
      throw new FilterError(`BETWEEN needs a number or date field: ${p.name}`);
    return `${cqlProperty(p.name)} ${not}BETWEEN ${cqlValue(n.args[1], p.type)} AND ${cqlValue(n.args[2], p.type)}`;
  };

  const walk = (n: FilterNode, top: boolean): string => {
    switch (n.op) {
      case 'and':
      case 'or': {
        if (!Array.isArray(n.args) || n.args.length === 0) throw new FilterError('Empty group');
        if (n.args.length === 1) return walk(n.args[0] as FilterNode, top);
        const s = n.args.map((a) => walk(a, false)).join(` ${n.op.toUpperCase()} `);
        return top ? s : `(${s})`;
      }
      case 'not': {
        const inner = n.args[0];
        if (inner.op === 'isNull')
          return `${cqlProperty(prop(inner.args[0], types).name)} IS NOT NULL`;
        if (inner.op === 'like' || inner.op === 'in' || inner.op === 'between') {
          return predicate(inner, true);
        }
        if (inner.op === 'and' || inner.op === 'or' || inner.op === 'not') {
          throw new FilterError('NOT can only wrap a single condition');
        }
        return `NOT (${walk(inner, true)})`;
      }
      case 'like':
      case 'in':
      case 'between':
        return predicate(n, false);
      case 'isNull':
        return `${cqlProperty(prop(n.args[0], types).name)} IS NULL`;
      default: {
        const op = (n as { op: string }).op;
        if (!(COMPARISONS as readonly string[]).includes(op))
          throw new FilterError(`Operator not allowed: ${op}`);
        const c = n as { op: ComparisonOp; args: [PropertyRef, Scalar] };
        const p = prop(c.args[0], types);
        if (p.type === 'boolean' && op !== '=' && op !== '<>') {
          throw new FilterError(`Only = and <> work on true/false fields: ${p.name}`);
        }
        return `${cqlProperty(p.name)} ${op} ${cqlValue(c.args[1], p.type)}`;
      }
    }
  };
  return walk(ast, true);
}

type Expr = unknown[];
/** null = no client-side constraint (the server already applied it). */
type Built = { expr: Expr | null; exact: boolean };

const get = (f: string) => ['get', f];
const notNull = (f: string) => ['!=', get(f), null];

/**
 * The MapLibre filter for an AST. The server has already filtered the
 * features, so anything that can't be matched exactly client-side (LIKE with
 * inner wildcards) becomes "no constraint" rather than a wrong one; LIKE
 * `%x%` / `x%` / `%x` becomes a substring test (a superset). Inside NOT only
 * exact parts are kept.
 */
export function astToMapLibre(
  ast: FilterNode | null,
  fields: FieldInfo[],
): FilterSpecification | null {
  if (!ast) return null;
  const types = fieldMap(fields);
  const walk = (n: FilterNode): Built => {
    switch (n.op) {
      case 'and': {
        const parts = n.args.map(walk);
        const exprs = parts.map((p) => p.expr).filter((e): e is Expr => !!e);
        return {
          expr:
            exprs.length === 0 ? null : exprs.length === 1 ? (exprs[0] as Expr) : ['all', ...exprs],
          exact: parts.every((p) => p.exact),
        };
      }
      case 'or': {
        const parts = n.args.map(walk);
        // One unconstrained branch makes the whole OR unconstrained.
        if (parts.some((p) => !p.expr)) return { expr: null, exact: false };
        const exprs = parts.map((p) => p.expr as Expr);
        return {
          expr: exprs.length === 1 ? (exprs[0] as Expr) : ['any', ...exprs],
          exact: parts.every((p) => p.exact),
        };
      }
      case 'not': {
        const target = n.args[0];
        // SQL's three-valued logic: NOT of a group isn't a simple negation client-side.
        if (target.op === 'and' || target.op === 'or' || target.op === 'not') {
          return { expr: null, exact: false };
        }
        const inner = walk(target);
        if (!inner.exact || !inner.expr) return { expr: null, exact: false };
        if (target.op === 'isNull') return { expr: ['!', inner.expr], exact: true };
        // NOT (x = 1) is unknown in SQL when x is NULL, so those rows are dropped.
        const field = (target.args[0] as PropertyRef).property;
        return { expr: ['all', notNull(field), ['!', inner.expr]], exact: true };
      }
      case 'like': {
        const p = prop(n.args[0], types);
        const pattern = String(n.args[1]);
        const core = pattern.replace(/^%+/, '').replace(/%+$/, '');
        if (/[%_]/.test(core)) return { expr: null, exact: false };
        const exact = core === pattern; // no wildcard at all → equality
        if (exact) return { expr: ['==', get(p.name), core], exact: true };
        return { expr: ['in', core, ['to-string', ['coalesce', get(p.name), '']]], exact: false };
      }
      case 'in': {
        const p = prop(n.args[0], types);
        return { expr: ['in', get(p.name), ['literal', [...n.args[1]]]], exact: true };
      }
      case 'between': {
        const p = prop(n.args[0], types);
        return {
          expr: [
            'all',
            notNull(p.name),
            ['>=', get(p.name), n.args[1]],
            ['<=', get(p.name), n.args[2]],
          ],
          exact: true,
        };
      }
      case 'isNull': {
        const p = prop(n.args[0], types);
        return { expr: ['==', get(p.name), null], exact: true };
      }
      default: {
        const c = n as { op: ComparisonOp; args: [PropertyRef, Scalar] };
        const p = prop(c.args[0], types);
        if (c.op === '=') return { expr: ['==', get(p.name), c.args[1]], exact: true };
        if (c.op === '<>') {
          // NULL <> x is unknown in SQL (row dropped); in MapLibre it would be true.
          return { expr: ['all', notNull(p.name), ['!=', get(p.name), c.args[1]]], exact: true };
        }
        // Ordered comparisons on null are type errors in MapLibre (and false in SQL).
        return { expr: ['all', notNull(p.name), [c.op, get(p.name), c.args[1]]], exact: true };
      }
    }
  };
  return (walk(ast).expr as FilterSpecification | null) ?? null;
}

function isProp(v: unknown): v is PropertyRef {
  return !!v && typeof v === 'object' && typeof (v as PropertyRef).property === 'string';
}
const isScalar = (v: unknown): v is Scalar =>
  typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v));

/**
 * The server's AST (`POST /cql/validate` → `ast`) as a FilterNode: checks the
 * shape and flattens nested AND/OR. Returns null for anything the app can't
 * represent (e.g. S_INTERSECTS) — those filters stay text-only.
 */
export function cql2ToAst(json: unknown): FilterNode | null {
  const walk = (j: unknown): FilterNode | null => {
    if (!j || typeof j !== 'object') return null;
    const { op, args } = j as { op?: unknown; args?: unknown };
    if (typeof op !== 'string' || !Array.isArray(args)) return null;
    if (op === 'and' || op === 'or') {
      const out: FilterNode[] = [];
      for (const a of args) {
        const n = walk(a);
        if (!n) return null;
        if (n.op === op) out.push(...(n.args as FilterNode[]));
        else out.push(n);
      }
      return out.length ? { op, args: out } : null;
    }
    if (op === 'not') {
      const n = args.length === 1 ? walk(args[0]) : null;
      return n ? { op: 'not', args: [n] } : null;
    }
    const [p, a, b] = args;
    if (!isProp(p)) return null;
    const ref = { property: p.property };
    if ((COMPARISONS as readonly string[]).includes(op) && args.length === 2 && isScalar(a)) {
      return { op: op as ComparisonOp, args: [ref, a] };
    }
    if (op === 'like' && args.length === 2 && typeof a === 'string') return { op, args: [ref, a] };
    if (op === 'in' && args.length === 2 && Array.isArray(a) && a.length && a.every(isScalar)) {
      return { op, args: [ref, [...a]] };
    }
    if (op === 'between' && args.length === 3 && isScalar(a) && isScalar(b))
      return { op, args: [ref, a, b] };
    if (op === 'isNull' && args.length === 1) return { op, args: [ref] };
    return null;
  };
  return walk(json);
}

/** Fields an AST reads. */
export function astFields(ast: FilterNode | null): string[] {
  const out = new Set<string>();
  const walk = (n: FilterNode) => {
    for (const a of n.args as unknown[]) {
      if (isProp(a)) out.add(a.property);
      else if (a && typeof a === 'object' && 'op' in (a as object)) walk(a as FilterNode);
    }
  };
  if (ast) walk(ast);
  return [...out];
}
