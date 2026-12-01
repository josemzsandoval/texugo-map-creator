/**
 * The visual filter builder's model: nested groups of rules, with raw input
 * strings. `uiToAst` turns it into a FilterNode (typed values, per-rule
 * errors); `astToUi` restores it from a saved AST.
 */
import type { FieldInfo, FilterNode, PropertyRef, Scalar } from './ast';

import i18n, { tKey } from '@/i18n';

export type UiOp =
  '=' | '<>' | '<' | '<=' | '>' | '>=' | 'between' | 'like' | 'in' | 'isNull' | 'isNotNull';

export interface UiRule {
  kind: 'rule';
  id: string;
  field: string;
  op: UiOp;
  value: string;
  value2: string;
  /** IN: one value per entry */
  values: string[];
}

export interface UiGroup {
  kind: 'group';
  id: string;
  join: 'and' | 'or';
  children: UiNode[];
}

export type UiNode = UiRule | UiGroup;

export const OP_LABELS: Record<UiOp, string> = {
  '=': '=',
  '<>': '≠',
  '<': '<',
  '<=': '≤',
  '>': '>',
  '>=': '≥',
  between: tKey('between'),
  like: tKey('like'),
  in: tKey('is one of'),
  isNull: tKey('is empty'),
  isNotNull: tKey('is not empty'),
};

/** Operators offered per field type. */
export function opsFor(type: string): UiOp[] {
  if (type === 'number') return ['=', '<>', '<', '<=', '>', '>=', 'between', 'isNull', 'isNotNull'];
  if (type === 'string') return ['=', '<>', 'like', 'in', 'isNull', 'isNotNull'];
  if (type === 'boolean') return ['=', 'isNull', 'isNotNull'];
  if (type === 'date') return ['=', '<>', '<', '<=', '>', '>=', 'between', 'isNull', 'isNotNull'];
  return ['isNull', 'isNotNull'];
}

let seq = 0;
export const newId = () => `n${++seq}`;

export function newRule(field = '', op: UiOp = '='): UiRule {
  return { kind: 'rule', id: newId(), field, op, value: '', value2: '', values: [] };
}

export function newGroup(join: 'and' | 'or' = 'and', children: UiNode[] = []): UiGroup {
  return { kind: 'group', id: newId(), join, children };
}

export const needsValue = (op: UiOp) => op !== 'isNull' && op !== 'isNotNull';

function typed(raw: string, type: string): { value?: Scalar; error?: string } {
  const s = raw.trim();
  if (type === 'number') {
    if (s === '') return { error: i18n.t('Enter a number') };
    const n = Number(s);
    return Number.isFinite(n) ? { value: n } : { error: `'${raw}' is not a number` };
  }
  if (type === 'boolean') {
    if (s === 'true' || s === 'false') return { value: s === 'true' };
    return { error: i18n.t('Choose true or false') };
  }
  if (type === 'date') {
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? { value: s } : { error: i18n.t('Enter a date') };
  }
  // Text keeps the user's exact value (spaces included); only empty is an error.
  return raw === '' ? { error: i18n.t('Enter a value') } : { value: raw };
}

export interface BuildResult {
  ast: FilterNode | null;
  /** rule id → message */
  errors: Record<string, string>;
}

/** Builder → AST. Empty groups are dropped; a group of one is just that child. */
export function uiToAst(root: UiGroup, fields: FieldInfo[]): BuildResult {
  const types = new Map(fields.map((f) => [f.name, f.type]));
  const errors: Record<string, string> = {};
  const fail = (id: string, msg: string) => {
    errors[id] = msg;
    return null;
  };

  const rule = (r: UiRule): FilterNode | null => {
    const type = types.get(r.field);
    if (!r.field || type === undefined) return fail(r.id, i18n.t('Choose a field'));
    if (!opsFor(type).includes(r.op)) return fail(r.id, i18n.t('Choose an operator'));
    const p: PropertyRef = { property: r.field };
    if (r.op === 'isNull') return { op: 'isNull', args: [p] };
    if (r.op === 'isNotNull') return { op: 'not', args: [{ op: 'isNull', args: [p] }] };
    if (r.op === 'in') {
      const vals: Scalar[] = [];
      for (const raw of r.values) {
        const t = typed(raw, type);
        if (t.error) return fail(r.id, t.error);
        vals.push(t.value as Scalar);
      }
      return vals.length
        ? { op: 'in', args: [p, vals] }
        : fail(r.id, i18n.t('Add at least one value'));
    }
    const a = typed(r.value, type);
    if (a.error) return fail(r.id, a.error);
    if (r.op === 'between') {
      const b = typed(r.value2, type);
      if (b.error) return fail(r.id, b.error);
      if ((a.value as number | string) > (b.value as number | string)) {
        return fail(r.id, i18n.t('The first value must not be larger than the second'));
      }
      return { op: 'between', args: [p, a.value as Scalar, b.value as Scalar] };
    }
    if (r.op === 'like') return { op: 'like', args: [p, String(a.value)] };
    return { op: r.op, args: [p, a.value as Scalar] };
  };

  const group = (g: UiGroup): FilterNode | null => {
    const parts = g.children
      .map((c) => (c.kind === 'group' ? group(c) : rule(c)))
      .filter((n): n is FilterNode => !!n);
    if (!parts.length) return null;
    if (parts.length === 1) return parts[0] as FilterNode;
    return { op: g.join, args: parts };
  };

  const ast = group(root);
  return { ast: Object.keys(errors).length ? null : ast, errors };
}

const str = (v: unknown) => (typeof v === 'string' ? v : String(v));

/** AST → builder, or null if the AST uses something the builder can't show. */
export function astToUi(ast: FilterNode | null): UiGroup | null {
  if (!ast) return newGroup();
  const node = (n: FilterNode): UiNode | null => {
    if (n.op === 'and' || n.op === 'or') {
      const children = n.args.map(node);
      return children.every(Boolean) ? newGroup(n.op, children as UiNode[]) : null;
    }
    if (n.op === 'not') {
      const inner = n.args[0];
      return inner.op === 'isNull' ? newRule(inner.args[0].property, 'isNotNull') : null;
    }
    const field = (n.args[0] as PropertyRef).property;
    const r = newRule(field, n.op === 'isNull' ? 'isNull' : n.op);
    if (n.op === 'in') r.values = n.args[1].map(str);
    else if (n.op === 'between') {
      r.value = str(n.args[1]);
      r.value2 = str(n.args[2]);
    } else if (n.op !== 'isNull') r.value = str(n.args[1]);
    return r;
  };
  const root = node(ast);
  if (!root) return null;
  return root.kind === 'group' ? root : newGroup('and', [root]);
}

// --- immutable tree edits ---------------------------------------------------------

export function updateNode(root: UiGroup, id: string, fn: (n: UiNode) => UiNode | null): UiGroup {
  const walk = (g: UiGroup): UiGroup => ({
    ...g,
    children: g.children
      .map((c) => (c.id === id ? fn(c) : c.kind === 'group' ? walk(c) : c))
      .filter((c): c is UiNode => !!c),
  });
  return root.id === id ? ((fn(root) as UiGroup | null) ?? newGroup()) : walk(root);
}

export function countRules(g: UiGroup): number {
  return g.children.reduce((n, c) => n + (c.kind === 'group' ? countRules(c) : 1), 0);
}
