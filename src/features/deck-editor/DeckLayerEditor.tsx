/**
 * Right panel for the selected deck.gl layer: data, position among the map layers,
 * opacity and zoom range, and every prop of its type. Accessor props can be a
 * constant or a MapLibre expression (ƒ), evaluated per feature.
 */
import { TextT, X } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { Input } from '@/components/ui/Input';
import { ResizablePanel } from '@/components/ui/ResizablePanel';
import { Switch } from '@/components/ui/Switch';
import { inferFields, useLayerFields, type LayerField } from '@/data/fields';
import { accessorError, isExpression, toRGBA } from '@/deck/accessors';
import { LAYER_TYPES, type PropDef } from '@/deck/layerTypes';
import { CATEGORY_TARGETS, canCategorize } from '@/deck/categories';
import { labelField } from '@/deck/defaults';
import { columnOf, columnText, constantFor, seedExpression, textColumns } from '@/deck/seeds';
import type { DeckLayerSpec } from '@/deck/types';
import { mapMetaOf } from '@/document/meta';
import { useComposer } from '@/features/composer/composerSlice';
import {
  ColorInput,
  NumberInput,
  Row,
  Section,
  selectClass,
  TransparencyInput,
} from '@/features/composer/SymbologyEditor';
import { dataLayers } from '@/map/styleDoc';
import type { GeoFeature } from '@/map/types';
import { MAX_ZOOM, MIN_ZOOM } from '@/map/zoomRange';

import { CategoriesSection } from './CategoriesSection';
import { addTextLayerFrom, canLabel } from './textLayer';
import { useDeckFeatures } from './useDeckFeatures';
import { useGeoJsonSources } from './useGeoJsonSources';

const NO_FEATURES: GeoFeature[] = [];

const hex2 = (n: number) =>
  Math.round(Math.min(255, Math.max(0, n)))
    .toString(16)
    .padStart(2, '0');

/** '#rrggbb' + alpha 0–1 for the colour controls. */
function splitColor(v: unknown): { hex: string; alpha: number } {
  const c = toRGBA(v) ?? [0, 0, 0, 255];
  return { hex: `#${hex2(c[0])}${hex2(c[1])}${hex2(c[2])}`, alpha: c[3] / 255 };
}

function joinColor(hex: string, alpha: number): string {
  return alpha >= 1 ? hex : `${hex}${hex2(alpha * 255)}`;
}

/** A JSON value typed as text; applied when it parses (and, for expressions, compiles). */
function JsonInput({
  value,
  onApply,
  validate,
  label,
  rows = 3,
}: {
  value: unknown;
  onApply: (v: unknown) => void;
  validate?: (v: unknown) => string | null;
  label: string;
  rows?: number;
}) {
  const { t } = useTranslation();
  const initial = value === undefined ? '' : JSON.stringify(value);
  const [text, setText] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const apply = () => {
    if (text.trim() === '') {
      setError(null);
      onApply(undefined);
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      setError(t('Not valid JSON.'));
      return;
    }
    const err = validate?.(parsed) ?? null;
    setError(err);
    if (!err) onApply(parsed);
  };
  return (
    <div className="w-full space-y-1">
      <textarea
        aria-label={label}
        value={text}
        rows={rows}
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
        onBlur={apply}
        className={cn(
          'block w-full rounded-md border px-2 py-1 font-mono text-xs focus:outline-none focus:ring-1',
          error
            ? 'border-red-400 focus:ring-red-400'
            : 'border-slate-300 focus:border-focus focus:ring-focus',
        )}
      />
      {error && <p className="text-xs text-red-700">{error}</p>}
    </div>
  );
}

function PropControl({
  def,
  value,
  fallback,
  fields,
  features,
  title,
  onChange,
}: {
  def: PropDef;
  value: unknown;
  /** The type's default (restored when leaving expression mode). */
  fallback: unknown;
  fields: LayerField[];
  /** The layer's features: seeds and constants come from its real values. */
  features: GeoFeature[];
  /** The layer title: the last-resort constant text. */
  title: string;
  onChange: (v: unknown) => void;
}) {
  const { t } = useTranslation();
  const label = t(def.label);
  // Column-list props (the TextLayer text): a column picker unless the user opened
  // the expression (ƒ) or the value is more than "show this column".
  const [editExpr, setEditExpr] = useState(false);
  const column = def.columnList ? columnOf(value) : null;
  const pickColumn = !!def.columnList && !editExpr && column !== null;
  const expr = def.columnList ? !pickColumn : isExpression(value);
  const geometry =
    (def.kind === 'position' || def.kind === 'path') &&
    (value === undefined || value === 'geometry');
  const canExpr = !!def.accessor;

  const toggle = canExpr && (
    <button
      type="button"
      title={
        expr
          ? def.columnList
            ? t('Pick a column')
            : t('Use a constant')
          : t('Use an expression (per feature)')
      }
      aria-pressed={expr}
      aria-label={t('Expression for {{label}}', { label })}
      onClick={() => {
        if (def.columnList) {
          if (expr) {
            setEditExpr(false);
            onChange(columnText(column ?? labelField(textColumns(fields)) ?? 'name'));
          } else setEditExpr(true);
        } else if (expr) onChange(constantFor(def, value, fallback, features, title));
        else onChange(seedExpression(def, fields, features));
      }}
      className={cn(
        'h-7 w-7 shrink-0 rounded font-serif text-sm italic',
        expr
          ? 'bg-accent text-accent-fg'
          : 'text-slate-500 ring-1 ring-inset ring-slate-300 hover:bg-slate-50',
      )}
    >
      ƒ
    </button>
  );

  let control;
  if (pickColumn) {
    const columns = textColumns(fields).map((f) => f.name);
    // The current column stays listed even if the data lacks it (or is loading).
    const missing = column !== null && !columns.includes(column);
    control = (
      <select
        className={cn(selectClass, 'min-w-0 flex-1')}
        aria-label={label}
        value={column ?? ''}
        onChange={(e) => onChange(columnText(e.target.value))}
      >
        {missing && (
          <option value={column}>
            {fields.length ? t('{{column}} (not in the data)', { column }) : column}
          </option>
        )}
        {columns.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
    );
  } else if (expr) {
    control = (
      <JsonInput
        key={JSON.stringify(value)}
        value={value}
        label={label}
        validate={(v) => (isExpression(v) ? accessorError(v, def.kind) : null)}
        onApply={(v) => onChange(v)}
      />
    );
  } else if (geometry) {
    control = (
      <span className="flex-1 text-xs text-slate-500">{t('From the feature geometry')}</span>
    );
  } else if (def.kind === 'color') {
    const { hex, alpha } = splitColor(value);
    control = (
      <>
        <ColorInput label={label} value={hex} onChange={(h) => onChange(joinColor(h, alpha))} />
        <TransparencyInput
          label={t('{{label}} transparency', { label })}
          opacity={alpha}
          onChange={(a) => onChange(joinColor(hex, a))}
        />
      </>
    );
  } else if (def.kind === 'boolean') {
    control = (
      <Switch checked={value === true} aria-label={label} onCheckedChange={(v) => onChange(v)} />
    );
  } else if (def.options) {
    const current = String(value ?? '');
    // A value from an imported file that is not in the list stays selectable.
    const options =
      current && !def.options.includes(current) ? [...def.options, current] : def.options;
    const isFont = def.key === 'fontFamily';
    control = (
      <select
        className={cn(selectClass, 'min-w-0 flex-1')}
        aria-label={label}
        value={current}
        onChange={(e) => onChange(e.target.value)}
        style={isFont ? { fontFamily: current } : undefined}
      >
        {options.map((o) => (
          <option key={o} value={o} style={isFont ? { fontFamily: o } : undefined}>
            {def.optionLabels?.[o] ? t(def.optionLabels[o]) : o}
          </option>
        ))}
      </select>
    );
  } else if (def.kind === 'number') {
    control = (
      <NumberInput
        label={label}
        value={typeof value === 'number' ? value : Number(value)}
        min={def.min ?? -1e9}
        max={def.max ?? 1e9}
        step={def.step ?? 1}
        onChange={onChange}
      />
    );
  } else if (def.kind === 'position' || def.kind === 'path') {
    control = (
      <span className="flex-1 text-xs text-slate-500">{t('From the feature geometry')}</span>
    );
  } else {
    control = (
      <Input
        aria-label={label}
        className="h-8 min-w-0 flex-1 text-sm"
        value={typeof value === 'string' ? value : value === undefined ? '' : JSON.stringify(value)}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }

  return (
    <div className="flex items-start gap-2 text-sm" data-prop={def.key}>
      <span className="w-24 shrink-0 pt-1.5 text-slate-600">{label}</span>
      <div className="flex min-w-0 flex-1 items-center gap-2">{control}</div>
      {toggle}
    </div>
  );
}

export function DeckLayerEditor({ spec, error }: { spec: DeckLayerSpec; error?: string }) {
  const { t } = useTranslation();
  const style = useComposer((s) => s.style);
  const update = useComposer((s) => s.updateDeckLayer);
  const select = useComposer((s) => s.selectDeck);
  const sources = useGeoJsonSources();
  const sourceFields = useLayerFields(spec.source ?? null);
  const features = useDeckFeatures(spec).data ?? NO_FEATURES;
  // GeoJSON URL layers have no source to read fields from: infer them from the data.
  const fieldList = useMemo(
    () => (sourceFields.data?.length ? sourceFields.data : inferFields(features)),
    [sourceFields.data, features],
  );
  const def = LAYER_TYPES[spec.type];
  const [more, setMore] = useState(false);
  const values = { ...def.defaults, ...spec.props };
  const set = (patch: Partial<DeckLayerSpec>) => update(spec.id, (d) => ({ ...d, ...patch }));
  const setProp = (key: string, v: unknown) =>
    update(spec.id, (d) => {
      const props = Object.fromEntries(Object.entries(d.props).filter(([k]) => k !== key));
      return { ...d, props: v === undefined ? props : { ...props, [key]: v } };
    });
  const infos = mapMetaOf(style).sources ?? {};
  const layers = useMemo(() => [...dataLayers(style)].reverse(), [style]);
  const shown = def.props.filter((p) => more || !p.advanced);
  // Colour props the categories set (a GeoJsonLayer's line colour still outlines polygons).
  const byCategories = new Set(
    spec.style
      ? (CATEGORY_TARGETS[spec.type] ?? []).filter(
          (k) => !(spec.type === 'GeoJsonLayer' && k === 'getLineColor'),
        )
      : [],
  );

  return (
    <ResizablePanel
      aria-label={t('deck.gl layer {{title}}', { title: spec.title ?? spec.id })}
      className="border-l border-slate-200 bg-surface"
    >
      <div className="flex items-start gap-2 border-b border-slate-100 px-4 py-3">
        <div className="min-w-0 flex-1 space-y-1">
          <Input
            aria-label={t('Layer title')}
            value={spec.title ?? ''}
            onChange={(e) => set({ title: e.target.value })}
            className="h-8 font-medium"
          />
          <p className="text-xs text-slate-500">
            deck.gl {def.label} · <span className="font-mono">{spec.id}</span>
          </p>
        </div>
        <button
          type="button"
          className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 md:h-8 md:w-8"
          aria-label={t('Close the style panel')}
          onClick={() => select(null)}
        >
          <X aria-hidden className="h-4 w-4" />
        </button>
      </div>
      <div className="space-y-4 px-4 pb-6 pt-4">
        {error && <Alert tone="error">{error}</Alert>}
        <Section title={t('Data')}>
          <Row label={t('Source')} htmlFor="deck-data">
            <select
              id="deck-data"
              className={selectClass}
              value={spec.source ?? '__url'}
              onChange={(e) =>
                e.target.value === '__url'
                  ? set({ source: undefined, data: spec.data ?? '' })
                  : set({ source: e.target.value, data: undefined })
              }
            >
              {sources.map(([id, title]) => (
                <option key={id} value={id}>
                  {title}
                </option>
              ))}
              <option value="__url">{t('GeoJSON URL')}</option>
            </select>
          </Row>
          {!spec.source && (
            <Input
              aria-label={t('GeoJSON URL')}
              value={spec.data ?? ''}
              placeholder="https://…"
              onChange={(e) => set({ data: e.target.value })}
              className="h-8 text-xs"
            />
          )}
          {['ogcapi', 'arcgis-feature'].includes(infos[spec.source ?? '']?.kind ?? '') && (
            <p className="text-xs text-slate-500">
              {t('Reads the features the map loaded from the service.')}
            </p>
          )}
          <Row label={t('Filter')} htmlFor="deck-filter">
            <JsonInput
              key={JSON.stringify(spec.filter ?? null)}
              value={spec.filter}
              label={t('Filter (MapLibre expression)')}
              rows={2}
              onApply={(v) => set({ filter: v })}
            />
          </Row>
          {fieldList.length > 0 && (
            <p className="text-xs text-slate-500">
              {t('Fields')}:{' '}
              <span className="font-mono">{fieldList.map((f) => f.name).join(', ')}</span>
            </p>
          )}
          {canLabel(spec) && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void addTextLayerFrom(spec)}
              data-testid="deck-add-text-layer"
            >
              <TextT aria-hidden className="h-4 w-4" />
              {t('Add a text layer from this layer')}
            </Button>
          )}
        </Section>
        <Section title={t('Display')}>
          <Row label={t('Draw')} htmlFor="deck-before">
            <select
              id="deck-before"
              className={selectClass}
              value={spec.beforeId ?? ''}
              onChange={(e) => set({ beforeId: e.target.value || undefined })}
            >
              <option value="">{t('On top of the map')}</option>
              {layers.map((l) => (
                <option key={l.id} value={l.id}>
                  {t('Below {{title}}', {
                    title: `${infos[l.metadata.texugo_map_creator.layer_id]?.title ?? l.id}${
                      l.metadata.texugo_map_creator.source_layer
                        ? ` · ${l.metadata.texugo_map_creator.source_layer}`
                        : ''
                    }`,
                  })}
                </option>
              ))}
            </select>
          </Row>
          <Row label={t('Transparency')} htmlFor="deck-opacity">
            <TransparencyInput
              id="deck-opacity"
              label={t('Transparency')}
              opacity={spec.opacity ?? 1}
              onChange={(o) => set({ opacity: o })}
            />
          </Row>
          <Row label={t('Zoom range')}>
            <NumberInput
              label={t('From zoom')}
              value={spec.minzoom ?? MIN_ZOOM}
              min={MIN_ZOOM}
              max={MAX_ZOOM}
              step={1}
              onChange={(v) => set({ minzoom: v > MIN_ZOOM ? v : undefined })}
            />
            <span className="text-slate-500">–</span>
            <NumberInput
              label={t('To zoom')}
              value={spec.maxzoom ?? MAX_ZOOM}
              min={MIN_ZOOM}
              max={MAX_ZOOM}
              step={1}
              onChange={(v) => set({ maxzoom: v < MAX_ZOOM ? v : undefined })}
            />
          </Row>
        </Section>
        {canCategorize(spec.type) && (
          <CategoriesSection
            spec={spec}
            columns={textColumns(fieldList)}
            features={features}
            onChange={(style) => set({ style })}
          />
        )}
        <Section title={def.label}>
          {shown.map((p) =>
            byCategories.has(p.key) ? (
              <div key={p.key} className="flex items-center gap-2 text-sm">
                <span className="w-24 shrink-0 text-slate-600">{t(p.label)}</span>
                <span className="flex-1 text-xs text-slate-500">{t('From the categories')}</span>
              </div>
            ) : (
              <PropControl
                key={p.key}
                def={p}
                value={values[p.key]}
                fallback={def.defaults[p.key]}
                fields={fieldList}
                features={features}
                title={spec.title ?? ''}
                onChange={(v) => setProp(p.key, v)}
              />
            ),
          )}
          {def.props.some((p) => p.advanced) && (
            <button
              type="button"
              className="text-xs font-medium text-brand-700 hover:underline"
              onClick={() => setMore(!more)}
            >
              {more ? t('Fewer settings') : t('More settings')}
            </button>
          )}
          <p className="text-xs text-slate-500">
            {t(
              'ƒ: a MapLibre expression evaluated per feature, e.g. ["get", "population"] or ["match", ["get", "type"], "a", "#ff0000", "#0000ff"].',
            )}
          </p>
        </Section>
      </div>
    </ResizablePanel>
  );
}
