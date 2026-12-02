import { X } from '@phosphor-icons/react';
import type { FilterSpecification } from 'maplibre-gl';
import { createContext, useContext, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import i18n from '@/i18n';
import type { LayerField } from '@/data/fields';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { Input } from '@/components/ui/Input';
import { Spinner } from '@/components/ui/Spinner';
import { astToCql2, FilterError, type FieldInfo } from '@/cql/ast';
import {
  astToUi,
  countRules,
  needsValue,
  newGroup,
  newRule,
  OP_LABELS,
  opsFor,
  uiToAst,
  updateNode,
  type UiGroup,
  type UiNode,
  type UiOp,
  type UiRule,
} from '@/cql/builderModel';
import { applyFilter, filterOf } from '@/cql/layerFilter';
import type { VectorStyleLayer as DataStyleLayer } from '@/map/types';

import { useLayerCategories, useLayerCount } from './api';
import { useComposer } from './composerSlice';
import { selectClass } from './SymbologyEditor';

const MAX_DEPTH = 3;

function message(e: unknown): string {
  if (e instanceof FilterError) return e.message;
  return i18n.t('Could not apply the filter.');
}

function CountBadge({
  layerId,
  filter,
  sourceLayer,
}: {
  layerId: string;
  filter: FilterSpecification | null;
  sourceLayer: string | null;
}) {
  const { t } = useTranslation();
  const count = useLayerCount(layerId, filter, sourceLayer);
  const cql = filter;
  if (count.isPending) return <Spinner className="h-4 w-4 text-slate-500" />;
  if (count.isError) return <Badge tone="red">{t('count failed')}</Badge>;
  const n = count.data.count.toLocaleString();
  return (
    <Badge tone={cql ? 'blue' : 'neutral'} data-testid="filter-count">
      {count.data.exact ? '' : '≈ '}
      {cql ? t('{{n}} match', { n }) : t('{{n}} features', { n })}
    </Badge>
  );
}

/** PMTiles: the inner layer whose sampled values the value suggestions come from. */
const SourceLayerContext = createContext<string | null>(null);

function ValueInput({
  rule,
  type,
  layerId,
  onChange,
}: {
  rule: UiRule;
  type: string;
  layerId: string;
  onChange: (patch: Partial<UiRule>) => void;
}) {
  const { t } = useTranslation();
  const listId = useId();
  const suggest = type === 'string' && (rule.op === '=' || rule.op === '<>' || rule.op === 'in');
  const sourceLayer = useContext(SourceLayerContext);
  const cats = useLayerCategories(
    suggest ? layerId : null,
    suggest ? rule.field : null,
    50,
    sourceLayer,
  );
  const [pending, setPending] = useState('');
  const options = (cats.data ?? []).filter((c) => c.value !== null).map((c) => String(c.value));
  const inputType = type === 'number' ? 'number' : type === 'date' ? 'date' : 'text';
  const common = 'h-8 min-w-0 flex-1';

  if (!needsValue(rule.op)) return null;
  if (type === 'boolean') {
    return (
      <select
        className={selectClass}
        value={rule.value}
        aria-label={t('Value')}
        onChange={(e) => onChange({ value: e.target.value })}
      >
        <option value="">{t('Choose…')}</option>
        <option value="true">{t('true')}</option>
        <option value="false">{t('false')}</option>
      </select>
    );
  }
  const datalist = suggest && options.length > 0 && (
    <datalist id={listId}>
      {options.map((o) => (
        <option key={o} value={o} />
      ))}
    </datalist>
  );
  if (rule.op === 'in') {
    const add = () => {
      if (pending === '' || rule.values.includes(pending)) return;
      onChange({ values: [...rule.values, pending] });
      setPending('');
    };
    return (
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap gap-1">
          {rule.values.map((v) => (
            <span
              key={v}
              className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-xs"
            >
              {v === '' ? '(empty)' : v}
              <button
                type="button"
                aria-label={t('Remove {{title}}', { title: v })}
                className="text-slate-500 hover:text-slate-700"
                onClick={() => onChange({ values: rule.values.filter((x) => x !== v) })}
              >
                <X aria-hidden className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
        <div className="flex gap-1">
          <Input
            className={common}
            type={inputType}
            list={datalist ? listId : undefined}
            value={pending}
            aria-label={t('Add a value')}
            placeholder={t('Add a value')}
            onChange={(e) => setPending(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                add();
              }
            }}
          />
          <Button type="button" size="sm" variant="secondary" onClick={add}>
            {t('Add')}
          </Button>
        </div>
        {datalist}
      </div>
    );
  }
  return (
    <>
      <Input
        className={common}
        type={inputType}
        list={datalist ? listId : undefined}
        value={rule.value}
        aria-label={rule.op === 'between' ? t('From') : t('Value')}
        placeholder={rule.op === 'like' ? 'e.g. %maple%' : undefined}
        onChange={(e) => onChange({ value: e.target.value })}
      />
      {rule.op === 'between' && (
        <>
          <span className="text-xs text-slate-500">{t('and')}</span>
          <Input
            className={common}
            type={inputType}
            value={rule.value2}
            aria-label={t('To')}
            onChange={(e) => onChange({ value2: e.target.value })}
          />
        </>
      )}
      {datalist}
    </>
  );
}

function RuleRow({
  rule,
  fields,
  layerId,
  error,
  onChange,
  onRemove,
}: {
  rule: UiRule;
  fields: LayerField[];
  layerId: string;
  error?: string;
  onChange: (r: UiRule) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const type = fields.find((f) => f.name === rule.field)?.type ?? 'other';
  const ops = rule.field ? opsFor(type) : [];
  return (
    <li className="space-y-1 rounded-md border border-slate-200 bg-surface p-2" data-rule={rule.id}>
      <div className="flex items-center gap-1">
        <select
          className={selectClass}
          value={rule.field}
          aria-label={t('Field')}
          onChange={(e) => {
            const f = fields.find((x) => x.name === e.target.value);
            const next = opsFor(f?.type ?? 'other');
            onChange({
              ...rule,
              field: e.target.value,
              op: next.includes(rule.op) ? rule.op : (next[0] as UiOp),
              value: '',
              value2: '',
              values: [],
            });
          }}
        >
          <option value="">{t('Field…')}</option>
          {fields.map((f) => (
            <option key={f.name} value={f.name}>
              {f.label || f.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="rounded px-1 text-slate-500 hover:bg-red-50 hover:text-red-600"
          aria-label={t('Remove rule')}
          onClick={onRemove}
        >
          <X aria-hidden className="h-4 w-4" />
        </button>
      </div>
      {rule.field && (
        <div className="flex flex-wrap items-center gap-1">
          <select
            className={cn(selectClass, 'max-w-[8rem] flex-none')}
            value={rule.op}
            aria-label={t('Operator')}
            onChange={(e) => onChange({ ...rule, op: e.target.value as UiOp })}
          >
            {ops.map((o) => (
              <option key={o} value={o}>
                {t(OP_LABELS[o])}
              </option>
            ))}
          </select>
          <ValueInput
            rule={rule}
            type={type}
            layerId={layerId}
            onChange={(p) => onChange({ ...rule, ...p })}
          />
        </div>
      )}
      {error && <p className="text-xs text-red-600">{error}</p>}
    </li>
  );
}

function GroupBox({
  group,
  depth,
  fields,
  layerId,
  errors,
  onChange,
  onRemove,
}: {
  group: UiGroup;
  depth: number;
  fields: LayerField[];
  layerId: string;
  errors: Record<string, string>;
  onChange: (g: UiGroup) => void;
  onRemove?: () => void;
}) {
  const { t } = useTranslation();
  const setChild = (id: string, n: UiNode | null) => onChange(updateNode(group, id, () => n));
  return (
    <div
      className={cn(
        'space-y-2 rounded-md p-2',
        depth === 0 ? 'bg-slate-50' : 'border border-dashed border-slate-300 bg-slate-50/60',
      )}
      data-group={group.id}
    >
      <div className="flex items-center gap-2 text-xs">
        <span className="text-slate-500">{t('Match')}</span>
        <div
          role="radiogroup"
          aria-label={t('Match')}
          className="inline-flex rounded bg-slate-200 p-0.5"
        >
          {(['and', 'or'] as const).map((j) => (
            <button
              key={j}
              type="button"
              role="radio"
              aria-checked={group.join === j}
              onClick={() => onChange({ ...group, join: j })}
              className={cn(
                'rounded px-2 py-0.5',
                group.join === j ? 'bg-surface font-medium shadow-sm' : 'text-slate-600',
              )}
            >
              {j === 'and' ? 'all (AND)' : 'any (OR)'}
            </button>
          ))}
        </div>
        {onRemove && (
          <button
            type="button"
            className="ml-auto text-slate-500 hover:text-red-600"
            onClick={onRemove}
            aria-label={t('Remove group')}
          >
            {t('Remove group')}
          </button>
        )}
      </div>
      <ul className="space-y-2">
        {group.children.map((c) =>
          c.kind === 'rule' ? (
            <RuleRow
              key={c.id}
              rule={c}
              fields={fields}
              layerId={layerId}
              error={errors[c.id]}
              onChange={(r) => setChild(c.id, r)}
              onRemove={() => setChild(c.id, null)}
            />
          ) : (
            <li key={c.id}>
              <GroupBox
                group={c}
                depth={depth + 1}
                fields={fields}
                layerId={layerId}
                errors={errors}
                onChange={(g) => setChild(c.id, g)}
                onRemove={() => setChild(c.id, null)}
              />
            </li>
          ),
        )}
      </ul>
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => onChange({ ...group, children: [...group.children, newRule()] })}
        >
          {t('+ Rule')}
        </Button>
        {depth + 1 < MAX_DEPTH && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() =>
              onChange({
                ...group,
                children: [
                  ...group.children,
                  newGroup(group.join === 'and' ? 'or' : 'and', [newRule()]),
                ],
              })
            }
          >
            {t('+ Group')}
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * The selected layer's filter: a visual builder (AND/OR groups of typed rules). It
 * becomes the style layer's MapLibre `filter`; the rules are kept in metadata so
 * the builder can show them again.
 */
export function FilterPanel({
  styleLayer,
  fields,
}: {
  styleLayer: DataStyleLayer;
  fields: LayerField[];
}) {
  const { t } = useTranslation();
  const update = useComposer((s) => s.updateLayer);
  const sl = styleLayer;
  const layerId = sl.metadata.texugo_map_creator.layer_id;
  const sourceLayer = sl.metadata.texugo_map_creator.source_layer ?? null;
  const saved = filterOf(sl);
  const info: FieldInfo[] = useMemo(
    () => fields.map((f) => ({ name: f.name, type: f.type })),
    [fields],
  );
  const usable = fields.filter((f) => f.type !== 'other');

  const [ui, setUi] = useState<UiGroup>(
    () => (saved ? astToUi(saved.ast) : null) ?? newGroup('and'),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const draft = useMemo(() => uiToAst(ui, info).ast, [ui, info]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved?.ast ?? null);

  const apply = () => {
    setError(null);
    const built = uiToAst(ui, info);
    setErrors(built.errors);
    if (Object.keys(built.errors).length) return;
    if (!built.ast) {
      update(sl.id, (l) => applyFilter(l, null, info));
      return;
    }
    try {
      const cql = astToCql2(built.ast, info);
      const ast = built.ast;
      update(sl.id, (l) => applyFilter(l, { mode: 'builder', ast, cql2_text: cql }, info));
    } catch (e) {
      setError(message(e));
    }
  };

  const clear = () => {
    setUi(newGroup('and'));
    setErrors({});
    setError(null);
    update(sl.id, (l) => applyFilter(l, null, info));
  };

  return (
    <SourceLayerContext.Provider value={sourceLayer}>
      <div className="space-y-3" data-testid="filter-panel">
        <div className="flex items-center gap-2">
          <span className="text-sm text-slate-600">{saved ? t('Filtered:') : t('No filter:')}</span>
          <CountBadge layerId={layerId} filter={sl.filter ?? null} sourceLayer={sourceLayer} />
          {saved && (
            <Button size="sm" variant="ghost" className="ml-auto" onClick={clear}>
              {t('Clear filter')}
            </Button>
          )}
        </div>
        {sl.filter && (
          <code
            className="block max-h-32 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-100 px-2 py-1 text-xs text-slate-700"
            data-testid="filter-expression"
            title={t('The MapLibre filter written to the style')}
          >
            {JSON.stringify(sl.filter)}
          </code>
        )}

        {error && (
          <div data-testid="filter-error">
            <Alert tone="error">{error}</Alert>
          </div>
        )}

        <GroupBox
          group={ui}
          depth={0}
          fields={usable}
          layerId={layerId}
          errors={errors}
          onChange={setUi}
        />
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={apply} disabled={!dirty && !Object.keys(errors).length}>
            {t('Apply filter')}
          </Button>
          <span className="text-xs text-slate-500">
            {countRules(ui) === 0
              ? t('No rules: the whole layer is shown.')
              : dirty
                ? t('Not applied yet.')
                : t('Applied.')}
          </span>
        </div>
      </div>
    </SourceLayerContext.Provider>
  );
}
