import { featureFilter } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';

import type { VectorStyleLayer as DataStyleLayer } from '@/map/types';

import {
  astFields,
  astToCql2,
  astToMapLibre,
  cql2ToAst,
  cqlProperty,
  cqlString,
  FilterError,
  type FieldInfo,
  type FilterNode,
} from './ast';
import { astToUi, newGroup, newRule, uiToAst, updateNode, type UiGroup } from './builderModel';
import { applyFilter, filterOf } from './layerFilter';

const FIELDS: FieldInfo[] = [
  { name: 'dbh', type: 'number' },
  { name: 'ward', type: 'string' },
  { name: 'common_name', type: 'string' },
  { name: 'alive', type: 'boolean' },
  { name: 'planted', type: 'date' },
  { name: 'geom_json', type: 'other' },
  { name: 'x', type: 'number' },
  { name: 'and', type: 'string' },
];

const P = (property: string) => ({ property });
const SPEC: FilterNode = {
  op: 'and',
  args: [
    { op: '>=', args: [P('dbh'), 10] },
    { op: '=', args: [P('ward'), '2'] },
  ],
};

function matches(ast: FilterNode, props: Record<string, unknown>): boolean {
  const f = astToMapLibre(ast, FIELDS);
  if (!f) return true;
  return featureFilter(f).filter({ zoom: 14 }, { type: 'Point', properties: props } as never);
}

describe('astToCql2', () => {
  it('writes the spec example', () => {
    expect(astToCql2(SPEC, FIELDS)).toBe("dbh >= 10 AND ward = '2'");
  });

  it('covers every operator', () => {
    const cases: [FilterNode, string][] = [
      [{ op: '<>', args: [P('dbh'), 2.5] }, 'dbh <> 2.5'],
      [{ op: '<', args: [P('dbh'), -3] }, 'dbh < -3'],
      [{ op: 'between', args: [P('dbh'), 10, 20] }, 'dbh BETWEEN 10 AND 20'],
      [{ op: 'like', args: [P('common_name'), 'Red%'] }, "common_name LIKE 'Red%'"],
      [{ op: 'in', args: [P('ward'), ['1', '2']] }, "ward IN ('1', '2')"],
      [{ op: 'isNull', args: [P('ward')] }, 'ward IS NULL'],
      [{ op: 'not', args: [{ op: 'isNull', args: [P('ward')] }] }, 'ward IS NOT NULL'],
      [{ op: 'not', args: [{ op: 'in', args: [P('ward'), ['1']] }] }, "ward NOT IN ('1')"],
      [{ op: 'not', args: [{ op: 'like', args: [P('ward'), 'a%'] }] }, "ward NOT LIKE 'a%'"],
      [{ op: 'not', args: [{ op: 'between', args: [P('dbh'), 1, 2] }] }, 'dbh NOT BETWEEN 1 AND 2'],
      [{ op: 'not', args: [{ op: '>', args: [P('dbh'), 3] }] }, 'NOT (dbh > 3)'],
      [{ op: '=', args: [P('alive'), true] }, 'alive = TRUE'],
      [{ op: '>=', args: [P('planted'), '2020-01-31'] }, "planted >= '2020-01-31'"],
      [{ op: '=', args: [P('x'), 1] }, '"x" = 1'],
      [{ op: '=', args: [P('and'), 'y'] }, '"and" = \'y\''],
    ];
    for (const [ast, text] of cases) expect(astToCql2(ast, FIELDS)).toBe(text);
  });

  it('parenthesizes nested groups', () => {
    const ast: FilterNode = {
      op: 'or',
      args: [SPEC, { op: 'isNull', args: [P('dbh')] }],
    };
    expect(astToCql2(ast, FIELDS)).toBe("(dbh >= 10 AND ward = '2') OR dbh IS NULL");
  });

  it('quotes injection-like strings as plain values', () => {
    const nasty = [
      "'; DROP TABLE data.dc_trees; --",
      "O'Brien",
      "''",
      "a' OR '1'='1",
      "ünïcødé 😀 — 'quotes'",
      '"double" \\ backslash',
      '%_ wildcards',
    ];
    for (const v of nasty) {
      const text = astToCql2({ op: '=', args: [P('ward'), v] }, FIELDS);
      expect(text).toBe(`ward = '${v.replace(/'/g, "''")}'`);
      // The literal is one token: the text between the outer quotes has no lone quote.
      expect(text.slice(8, -1).replace(/''/g, '')).not.toContain("'");
    }
    expect(cqlString("it's")).toBe("'it''s'");
  });

  it('rejects unknown fields, bad values, operators and control characters', () => {
    const bad: FilterNode[] = [
      { op: '=', args: [P('secret'), 1] },
      { op: '=', args: [P('dbh'), 'ten'] },
      { op: '=', args: [P('dbh'), Number.NaN] },
      { op: '=', args: [P('ward'), 2] },
      { op: '<', args: [P('alive'), true] },
      { op: 'like', args: [P('dbh'), '1%'] },
      { op: 'in', args: [P('ward'), []] },
      { op: 'between', args: [P('alive'), true, false] },
      { op: '=', args: [P('planted'), 'yesterday'] },
      { op: '=', args: [P('ward'), 'line\nbreak'] },
      { op: 'and', args: [] },
      { op: 'not', args: [SPEC] },
      { op: 'sql', args: [P('ward'), '1=1'] } as unknown as FilterNode,
      { op: '=', args: [{ property: 'ward"; --' }, 'x'] },
    ];
    for (const ast of bad)
      expect(() => astToCql2(ast, FIELDS), JSON.stringify(ast)).toThrow(FilterError);
    expect(() => cqlProperty('we"ird')).toThrow(FilterError);
  });
});

describe('astToMapLibre', () => {
  it('matches what the server would keep', () => {
    expect(astToMapLibre(SPEC, FIELDS)).toEqual([
      'all',
      ['all', ['!=', ['get', 'dbh'], null], ['>=', ['get', 'dbh'], 10]],
      ['==', ['get', 'ward'], '2'],
    ]);
    expect(matches(SPEC, { dbh: 12, ward: '2' })).toBe(true);
    expect(matches(SPEC, { dbh: 9, ward: '2' })).toBe(false);
    expect(matches(SPEC, { dbh: 12, ward: '3' })).toBe(false);
    expect(matches(SPEC, { ward: '2' })).toBe(false); // null dbh, as in SQL
  });

  it('handles IN, BETWEEN, NULL, NOT and OR', () => {
    const inAst: FilterNode = { op: 'in', args: [P('ward'), ['1', '2']] };
    expect(astToMapLibre(inAst, FIELDS)).toEqual(['in', ['get', 'ward'], ['literal', ['1', '2']]]);
    expect(matches(inAst, { ward: '2' })).toBe(true);
    expect(matches(inAst, { ward: '5' })).toBe(false);
    const between: FilterNode = { op: 'between', args: [P('dbh'), 10, 20] };
    expect([5, 10, 20, 21].map((dbh) => matches(between, { dbh }))).toEqual([
      false,
      true,
      true,
      false,
    ]);
    const notNull: FilterNode = { op: 'not', args: [{ op: 'isNull', args: [P('ward')] }] };
    expect(matches(notNull, { ward: null })).toBe(false);
    expect(matches(notNull, { ward: 'x' })).toBe(true);
    const or: FilterNode = {
      op: 'or',
      args: [
        { op: '<', args: [P('dbh'), 2] },
        { op: '>', args: [P('dbh'), 50] },
      ],
    };
    expect([1, 10, 60].map((dbh) => matches(or, { dbh }))).toEqual([true, false, true]);
  });

  it('approximates LIKE without hiding real matches', () => {
    const contains: FilterNode = { op: 'like', args: [P('common_name'), '%maple%'] };
    expect(matches(contains, { common_name: 'Red maple' })).toBe(true);
    expect(matches(contains, { common_name: 'Oak' })).toBe(false);
    const exact: FilterNode = { op: 'like', args: [P('common_name'), 'Oak'] };
    expect(astToMapLibre(exact, FIELDS)).toEqual(['==', ['get', 'common_name'], 'Oak']);
    // Inner wildcards can't be matched client-side: no constraint (the server filtered).
    expect(astToMapLibre({ op: 'like', args: [P('common_name'), 'R_d%'] }, FIELDS)).toBeNull();
    // An approximate LIKE under NOT would hide real matches, so it's dropped.
    expect(astToMapLibre({ op: 'not', args: [contains] }, FIELDS)).toBeNull();
    // …and an unconstrained OR branch makes the OR unconstrained.
    expect(
      astToMapLibre({ op: 'or', args: [SPEC, { op: 'like', args: [P('ward'), 'a_b'] }] }, FIELDS),
    ).toBeNull();
    // AND keeps the parts it can express.
    expect(
      astToMapLibre({ op: 'and', args: [SPEC, { op: 'like', args: [P('ward'), 'a_b'] }] }, FIELDS),
    ).toEqual(astToMapLibre(SPEC, FIELDS));
  });
});

describe('cql2ToAst', () => {
  it("flattens the server's binary AND/OR", () => {
    const server = {
      op: 'and',
      args: [
        {
          op: 'and',
          args: [
            { op: '>=', args: [P('dbh'), 10] },
            { op: '=', args: [P('ward'), '2'] },
          ],
        },
        { op: 'not', args: [{ op: 'isNull', args: [P('common_name')] }] },
      ],
    };
    expect(cql2ToAst(server)).toEqual({ op: 'and', args: [...SPEC.args, server.args[1]] });
  });

  it("returns null for things the app can't represent", () => {
    expect(cql2ToAst({ op: 's_intersects', args: [P('geom'), { bbox: [0, 0, 1, 1] }] })).toBeNull();
    expect(cql2ToAst({ op: 'and', args: [SPEC, { op: 'xx', args: [] }] })).toBeNull();
    expect(cql2ToAst(null)).toBeNull();
    expect(cql2ToAst({ op: '=', args: [P('dbh'), { op: 'add' }] })).toBeNull();
  });

  it('lists the fields an AST reads', () => {
    expect(astFields(SPEC).sort()).toEqual(['dbh', 'ward']);
  });
});

describe('builder model', () => {
  function specUi(): UiGroup {
    const a = { ...newRule('dbh', '>='), value: '10' };
    const b = { ...newRule('ward', '='), value: '2' };
    return newGroup('and', [a, b]);
  }

  it('builds the spec example and round-trips through the AST', () => {
    const { ast, errors } = uiToAst(specUi(), FIELDS);
    expect(errors).toEqual({});
    expect(ast).toEqual(SPEC);
    const back = astToUi(ast);
    expect(back && uiToAst(back, FIELDS).ast).toEqual(SPEC);
  });

  it('types values and reports per-rule errors', () => {
    const r1 = { ...newRule('dbh', '>='), value: 'ten' };
    const r2 = { ...newRule('ward', 'in'), values: [] };
    const r3 = { ...newRule('dbh', 'between'), value: '20', value2: '10' };
    const r4 = newRule('', '=');
    const { ast, errors } = uiToAst(newGroup('and', [r1, r2, r3, r4]), FIELDS);
    expect(ast).toBeNull();
    expect(Object.keys(errors).sort()).toEqual([r1.id, r2.id, r3.id, r4.id].sort());
  });

  it('keeps text values exactly (quotes and spaces included)', () => {
    const r = { ...newRule('ward', '='), value: " a'; DROP --" };
    expect(uiToAst(newGroup('and', [r]), FIELDS).ast).toEqual({
      op: '=',
      args: [P('ward'), " a'; DROP --"],
    });
  });

  it('nests groups, drops empty ones, and maps IS NOT NULL', () => {
    const inner = newGroup('or', [
      { ...newRule('ward', 'in'), values: ['1', '2'] },
      newRule('dbh', 'isNull'),
    ]);
    const root = newGroup('and', [
      { ...newRule('alive', '='), value: 'true' },
      inner,
      newGroup('or'),
      newRule('ward', 'isNotNull'),
    ]);
    const { ast } = uiToAst(root, FIELDS);
    expect(ast).toEqual({
      op: 'and',
      args: [
        { op: '=', args: [P('alive'), true] },
        {
          op: 'or',
          args: [
            { op: 'in', args: [P('ward'), ['1', '2']] },
            { op: 'isNull', args: [P('dbh')] },
          ],
        },
        { op: 'not', args: [{ op: 'isNull', args: [P('ward')] }] },
      ],
    });
    expect(astToCql2(ast as FilterNode, FIELDS)).toBe(
      "alive = TRUE AND (ward IN ('1', '2') OR dbh IS NULL) AND ward IS NOT NULL",
    );
    const back = astToUi(ast);
    expect(back && uiToAst(back, FIELDS).ast).toEqual(ast);
  });

  it("an empty builder means no filter; text-only ASTs can't be shown", () => {
    expect(uiToAst(newGroup(), FIELDS)).toEqual({ ast: null, errors: {} });
    expect(astToUi({ op: 'not', args: [SPEC] })).toBeNull();
  });

  it('edits the tree immutably', () => {
    const ui = specUi();
    const first = ui.children[0] as { id: string };
    const removed = updateNode(ui, first.id, () => null);
    expect(removed.children).toHaveLength(1);
    expect(ui.children).toHaveLength(2);
  });
});

describe('applyFilter', () => {
  const sl = {
    id: 'lyr',
    type: 'circle',
    source: 'lyr',
    paint: {},
    metadata: { texugo_map_creator: { layer_id: 'x', renderer: { type: 'simple' }, filter: null } },
  } as DataStyleLayer;

  it('writes metadata and the MapLibre filter, and clears both', () => {
    const f = { mode: 'builder' as const, ast: SPEC, cql2_text: "dbh >= 10 AND ward = '2'" };
    const on = applyFilter(sl, f, FIELDS);
    expect(on.metadata.texugo_map_creator.filter).toEqual(f);
    expect(on.filter).toEqual(astToMapLibre(SPEC, FIELDS));
    expect(filterOf(on)).toEqual(f);
    const off = applyFilter(on, null, FIELDS);
    expect(off.filter).toBeUndefined();
    expect(filterOf(off)).toBeNull();
  });

  it('a text filter without an AST has no client filter', () => {
    const on = applyFilter(
      sl,
      { mode: 'text', ast: null, cql2_text: 'S_INTERSECTS(geom, BBOX(0,0,1,1))' },
      FIELDS,
    );
    expect(on.filter).toBeUndefined();
    expect(filterOf(on)?.mode).toBe('text');
  });
});
