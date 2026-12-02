import { ArrowRight, ArrowsLeftRight, Plus, X } from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import i18n, { tKey } from '@/i18n';
import type { LayerField } from '@/data/fields';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { Input } from '@/components/ui/Input';
import { pillItem } from '@/components/ui/focus';
import { RadioGroup } from '@/components/ui/RadioGroup';
import { Spinner } from '@/components/ui/Spinner';
import { Switch } from '@/components/ui/Switch';
import type { VectorStyleLayer as DataStyleLayer } from '@/map/types';
import { isFontGisUrl } from '@/symbology/fontGis';
import { LegendPreview, TintedIcon } from '@/symbology/LegendPreview';
import { isTinted, markerOf, markerSrc } from '@/symbology/markers';
import { polygonStroke, withPolygonStroke } from '@/symbology/stroke';
import { DEFAULT_CATEGORIZED_RAMP, DEFAULT_GRADUATED_RAMP, rampColors } from '@/symbology/ramps';
import {
  applyRenderer,
  constantColor,
  innerBreaks,
  MAX_CLASSES,
  MIN_CLASSES,
  OTHER_COLOR,
  rendererOf,
  withPaint,
  type CategorizedRenderer,
  type ClassMethod,
  type GraduatedRenderer,
  type Renderer,
} from '@/symbology/renderers';

import { fetchCategories, fetchStats } from './api';
import { useComposer } from './composerSlice';
import { IconPicker } from './IconPicker';
import { MarkerUrlField, PointSymbolSection } from './MarkerControls';
import { defaultColor } from './palette';
import { RampSelect } from './RampSelect';

const METHODS: { value: Exclude<ClassMethod, 'manual'>; label: string }[] = [
  { value: 'quantile', label: tKey('Quantile') },
  { value: 'equal', label: tKey('Equal interval') },
  { value: 'jenks', label: tKey('Natural breaks (Jenks)') },
];

/** What classify() needs; breaks/min/max/colors come from /stats. */
type ClassifyInput = Pick<
  GraduatedRenderer,
  'type' | 'field' | 'method' | 'classes' | 'ramp' | 'mode'
> &
  Partial<GraduatedRenderer>;

const ID_LIKE = /(^|_)(g?id|fid|objectid)$/i;

function problem(e: unknown): string {
  if (e instanceof Error) return e.message;
  return i18n.t('Something went wrong.');
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2 border-t border-slate-100 pt-3 first:border-0 first:pt-0">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      {children}
    </section>
  );
}

export function Row({
  label,
  children,
  htmlFor,
}: {
  label: string;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <label htmlFor={htmlFor} className="w-24 shrink-0 text-slate-600">
        {label}
      </label>
      <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
    </div>
  );
}

export const selectClass =
  'h-8 min-w-0 flex-1 rounded-md border border-slate-300 bg-surface px-2 text-sm focus:border-focus focus:outline-none focus:ring-1 focus:ring-focus disabled:bg-slate-50';

export function ColorInput({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  return (
    <input
      type="color"
      value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      className="h-7 w-9 shrink-0 cursor-pointer rounded border border-slate-300 bg-surface p-0.5"
    />
  );
}

export function NumberInput({
  value,
  onChange,
  min,
  max,
  step = 0.5,
  label,
  id,
}: {
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step?: number;
  label: string;
  id?: string;
}) {
  return (
    <Input
      id={id}
      type="number"
      value={Number.isFinite(value) ? value : ''}
      min={min}
      max={max}
      step={step}
      aria-label={label}
      className="h-8 w-20"
      onChange={(e) => {
        const n = Number(e.target.value);
        if (e.target.value !== '' && Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
      }}
    />
  );
}

/**
 * Transparency slider: 0 % = solid, 100 % = invisible (stored as an opacity 0–1).
 */
export function TransparencyInput({
  opacity,
  onChange,
  label,
  id,
}: {
  opacity: number;
  onChange: (opacity: number) => void;
  label: string;
  id?: string;
}) {
  const pct = Math.round((1 - (Number.isFinite(opacity) ? opacity : 1)) * 100);
  return (
    <>
      <input
        id={id}
        type="range"
        min={0}
        max={100}
        step={5}
        value={pct}
        aria-label={label}
        title={`${label}: ${pct}%`}
        onChange={(e) => onChange(Math.round(100 - Number(e.target.value)) / 100)}
        className="h-1 min-w-0 flex-1 accent-brand-600"
      />
      <span className="w-9 shrink-0 text-right text-xs tabular-nums text-slate-600">{pct}%</span>
    </>
  );
}

/**
 * The right panel for the selected layer's style: renderer (simple /
 * graduated / categorized), size, stroke, opacity, and a live legend.
 */
export function SymbologyEditor({
  styleLayer,
  fields,
  extra,
  canClassify = true,
}: {
  styleLayer: DataStyleLayer;
  /** GET /layers/{id}/fields (visible fields only). */
  fields: LayerField[];
  /** Extra sections (labels, deck hints). */
  extra?: ReactNode;
  /**
   * /stats and /categories work for this layer. Not for services discovered on a
   * federated server: then only simple symbols (and an existing renderer's edits).
   */
  canClassify?: boolean;
}) {
  const { t } = useTranslation();
  const update = useComposer((s) => s.updateLayer);
  const sl = styleLayer;
  const layerId = sl.metadata.texugo_map_creator.layer_id;
  // PMTiles: the inner layer whose sampled values classify this style layer.
  const sourceLayer = sl.metadata.texugo_map_creator.source_layer ?? null;
  const renderer = rendererOf(sl);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const numeric = fields.filter((f) => f.type === 'number');
  const categorical = fields.filter((f) => f.type !== 'other');
  const paint = (sl.paint ?? {}) as Record<string, unknown>;
  const kind = sl.type;
  const sizeKey = kind === 'circle' ? 'circle-radius' : kind === 'line' ? 'line-width' : null;
  const sizeValue =
    sizeKey && typeof paint[sizeKey] === 'number' ? (paint[sizeKey] as number) : null;
  const label = (name: string) => fields.find((f) => f.name === name)?.label || name;

  const apply = (r: Renderer, opts?: { baseSize?: number }) =>
    update(sl.id, (l) => applyRenderer(l, r, opts));
  const paintPatch = (patch: Record<string, unknown>) => update(sl.id, (l) => withPaint(l, patch));
  const opacityOf = (prop: string) =>
    typeof paint[prop] === 'number' ? (paint[prop] as number) : 1;
  const stroke = kind === 'fill' ? polygonStroke(sl) : null;
  const strokePatch = (patch: Parameters<typeof withPolygonStroke>[1]) =>
    update(sl.id, (l) => withPolygonStroke(l, patch));
  /** Image points: radius and circle stroke don't apply (nor colours, unless tinted). */
  const imagePoints = !!markerOf(sl);
  /** Icon points (font-gis): drawn in the renderer's colours. */
  const iconPoints = isTinted(markerOf(sl));

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(problem(e));
    } finally {
      setBusy(false);
    }
  };

  /** (Re)classify with the server's breaks. */
  const classify = (next: ClassifyInput) =>
    run(async () => {
      const method = next.method === 'manual' ? 'quantile' : next.method;
      const stats = await fetchStats(layerId, next.field, method, next.classes, sourceLayer);
      if (stats.min === null || stats.max === null) {
        throw new Error('This field has no values.');
      }
      const { min, max, breaks } = innerBreaks(
        stats.breaks.length ? stats.breaks : [stats.min, stats.max],
      );
      apply({
        ...next,
        method,
        min,
        max,
        breaks,
        colors: rampColors(next.ramp, breaks.length + 1),
      });
    });

  const categorize = (field: string, ramp: string) =>
    run(async () => {
      const values = (await fetchCategories(layerId, field, 100, sourceLayer)).filter(
        (v) => v.value !== null,
      );
      const colors = rampColors(ramp, values.length);
      apply({
        type: 'categorized',
        field,
        ramp,
        categories: values.map((v, i) => ({
          value: v.value as string,
          color: colors[i] as string,
        })),
        other_color: renderer.type === 'categorized' ? renderer.other_color : OTHER_COLOR,
      });
    });

  const pickType = (type: Renderer['type']) => {
    if (type === renderer.type) return;
    if (type === 'simple') {
      const color =
        (renderer.type === 'simple' ? renderer.color : undefined) ?? defaultColor(layerId);
      apply({ type: 'simple', color }, { baseSize: sizeValue ?? 4 });
    } else if (type === 'graduated') {
      // Prefer a measure over an id column (gid, tree_id, …) as the default.
      const field = (numeric.find((f) => !ID_LIKE.test(f.name)) ?? numeric[0])?.name;
      if (!field) return setError(t('This layer has no numeric fields to classify.'));
      void classify({
        type: 'graduated',
        field,
        method: 'quantile',
        classes: 5,
        ramp: DEFAULT_GRADUATED_RAMP,
        mode: 'classed',
      });
    } else {
      const field = categorical.find((f) => f.type === 'string')?.name ?? categorical[0]?.name;
      if (!field) return setError(t('This layer has no fields to categorize.'));
      void categorize(field, DEFAULT_CATEGORIZED_RAMP);
    }
  };

  return (
    <div className="space-y-4" data-testid="symbology-editor">
      <Section title={t('Renderer')}>
        <RadioGroup
          label={t('Renderer')}
          value={renderer.type}
          disabled={busy}
          options={(['simple', 'graduated', 'categorized'] as const).map((kind) => ({
            value: kind,
            label:
              kind === 'simple'
                ? t('Simple')
                : kind === 'graduated'
                  ? t('Graduated')
                  : t('Categorized'),
            disabled: !canClassify && kind !== 'simple' && renderer.type !== kind,
          }))}
          onChange={(kind) => pickType(kind)}
          className="grid grid-cols-3 gap-1 rounded-md bg-slate-100 p-1"
          itemClassName={pillItem}
        />
        {!canClassify && (
          <p className="text-xs text-slate-500" data-testid="no-classify">
            {t(
              "Graduated and categorized styles need value statistics, which this server layer doesn't provide.",
            )}
          </p>
        )}
        {error && <Alert tone="error">{error}</Alert>}

        {busy && (
          <p className="flex items-center gap-2 text-xs text-slate-500" role="status">
            <Spinner className="h-3.5 w-3.5" /> {t('Classifying…')}
          </p>
        )}
        {/* One classification at a time: a slow /stats call must not undo a newer edit. */}
        <fieldset disabled={busy} className="space-y-2 disabled:opacity-60">
          {renderer.type === 'graduated' && (
            <GraduatedControls
              r={renderer}
              numeric={numeric}
              busy={busy}
              kind={kind}
              classify={classify}
              apply={apply}
            />
          )}

          {renderer.type === 'categorized' && (
            <CategorizedControls
              r={renderer}
              fields={categorical}
              busy={busy}
              categorize={categorize}
              apply={apply}
              images={imagePoints}
              icons={iconPoints}
            />
          )}
        </fieldset>
      </Section>

      <Section title={t('Symbol')}>
        {kind === 'circle' && <PointSymbolSection key={sl.id} styleLayer={sl} />}
        {iconPoints && renderer.type === 'simple' && (
          <Row label={t('Colour')}>
            <ColorInput
              label={t('Icon colour')}
              value={constantColor(sl) ?? renderer.color ?? '#000000'}
              onChange={(c) => apply({ type: 'simple', color: c })}
            />
          </Row>
        )}
        {/* Fill (points, polygons) or the line itself: colour + transparency. */}
        {!imagePoints && (
          <Row label={kind === 'line' ? t('Line') : t('Fill')} htmlFor="sym-fill-transparency">
            {renderer.type === 'simple' ? (
              <ColorInput
                label={kind === 'line' ? t('Line colour') : t('Fill colour')}
                value={constantColor(sl) ?? renderer.color ?? '#000000'}
                onChange={(c) => apply({ type: 'simple', color: c })}
              />
            ) : (
              <span
                className="h-7 w-9 shrink-0 rounded border border-dashed border-slate-300 bg-[conic-gradient(#f59e0b,#10b981,#3b82f6,#f43f5e,#f59e0b)] opacity-70"
                title={t('Colours come from the renderer')}
                aria-hidden
              />
            )}
            <TransparencyInput
              id="sym-fill-transparency"
              label={kind === 'line' ? t('Line transparency') : t('Fill transparency')}
              opacity={opacityOf(`${kind}-opacity`)}
              onChange={(o) => paintPatch({ [`${kind}-opacity`]: o })}
            />
          </Row>
        )}
        {sizeKey && !imagePoints && !(renderer.type === 'graduated' && renderer.size) && (
          <Row label={kind === 'circle' ? t('Radius (px)') : t('Width (px)')} htmlFor="sym-size">
            <NumberInput
              id="sym-size"
              label={kind === 'circle' ? t('Radius') : t('Width')}
              value={sizeValue ?? 1}
              min={0.5}
              max={kind === 'circle' ? 30 : 20}
              onChange={(v) => paintPatch({ [sizeKey]: v })}
            />
          </Row>
        )}
        {kind === 'circle' && !imagePoints && (
          <>
            <Row label={t('Stroke')} htmlFor="sym-stroke-transparency">
              <ColorInput
                label={t('Stroke colour')}
                value={(paint['circle-stroke-color'] as string) ?? '#000000'}
                onChange={(c) => paintPatch({ 'circle-stroke-color': c })}
              />
              <TransparencyInput
                id="sym-stroke-transparency"
                label={t('Stroke transparency')}
                opacity={opacityOf('circle-stroke-opacity')}
                onChange={(o) => paintPatch({ 'circle-stroke-opacity': o })}
              />
            </Row>
            <Row label={t('Stroke (px)')} htmlFor="sym-stroke-width">
              <NumberInput
                id="sym-stroke-width"
                label={t('Stroke width')}
                value={(paint['circle-stroke-width'] as number) ?? 0}
                min={0}
                max={10}
                onChange={(v) => paintPatch({ 'circle-stroke-width': v })}
              />
            </Row>
          </>
        )}
        {kind === 'fill' && (
          <>
            <Row label={t('Stroke')} htmlFor="sym-stroke-transparency">
              <ColorInput
                label={t('Stroke colour')}
                value={typeof stroke?.color === 'string' ? stroke.color : '#000000'}
                onChange={(c) => strokePatch({ color: c })}
              />
              <TransparencyInput
                id="sym-stroke-transparency"
                label={t('Stroke transparency')}
                opacity={stroke?.opacity ?? 1}
                onChange={(o) => strokePatch({ opacity: o })}
              />
            </Row>
            <Row label={t('Stroke (px)')} htmlFor="sym-stroke-width">
              <NumberInput
                id="sym-stroke-width"
                label={t('Stroke width')}
                value={stroke?.width ?? 1}
                min={0}
                max={10}
                onChange={(v) => strokePatch({ width: v })}
              />
            </Row>
          </>
        )}
        <p className="text-xs text-slate-500">
          {t('Transparency: 0% is solid, 100% is invisible.')}
        </p>
      </Section>

      {extra}

      <Section title={t('Legend')}>
        <LegendPreview
          styleLayer={sl}
          labels={Object.fromEntries(fields.map((f) => [f.name, label(f.name)]))}
        />
      </Section>
    </div>
  );
}

function FieldSelect({
  fields,
  value,
  onChange,
  disabled,
}: {
  fields: LayerField[];
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <select
      id="sym-field"
      className={selectClass}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
    >
      {!fields.some((f) => f.name === value) && <option value={value}>{value}</option>}
      {fields.map((f) => (
        <option key={f.name} value={f.name}>
          {f.label || f.name}
        </option>
      ))}
    </select>
  );
}

function GraduatedControls({
  r,
  numeric,
  busy,
  kind,
  classify,
  apply,
}: {
  r: GraduatedRenderer;
  numeric: LayerField[];
  busy: boolean;
  kind: DataStyleLayer['type'];
  classify: (next: ClassifyInput) => Promise<void>;
  apply: (r: Renderer) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<Record<number, string>>({});
  const recolor = (ramp: string) =>
    apply({ ...r, ramp, colors: rampColors(ramp, r.breaks.length + 1) });
  return (
    <div className="space-y-2">
      <Row label={t('Field')} htmlFor="sym-field">
        <FieldSelect
          fields={numeric}
          value={r.field}
          disabled={busy}
          onChange={(field) => void classify({ ...r, field })}
        />
      </Row>
      <Row label={t('Method')} htmlFor="sym-method">
        <select
          id="sym-method"
          className={selectClass}
          value={r.method}
          disabled={busy}
          onChange={(e) => void classify({ ...r, method: e.target.value as ClassMethod })}
        >
          {METHODS.map((m) => (
            <option key={m.value} value={m.value}>
              {t(m.label)}
            </option>
          ))}
          {r.method === 'manual' && <option value="manual">{t('Manual (edited)')}</option>}
        </select>
      </Row>
      <Row label={t('Classes')} htmlFor="sym-classes">
        <select
          id="sym-classes"
          className={selectClass}
          value={r.classes}
          disabled={busy}
          onChange={(e) => void classify({ ...r, classes: Number(e.target.value) })}
        >
          {Array.from({ length: MAX_CLASSES - MIN_CLASSES + 1 }, (_, i) => i + MIN_CLASSES).map(
            (n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ),
          )}
        </select>
      </Row>
      <Row label={t('Ramp')}>
        <RampSelect
          label={t('Colour ramp')}
          value={r.ramp}
          kinds={['sequential', 'diverging']}
          onChange={recolor}
        />
      </Row>
      <Row label={t('Mode')}>
        <label className="flex items-center gap-2 text-sm">
          <Switch
            checked={r.mode === 'continuous'}
            onCheckedChange={(v) => apply({ ...r, mode: v ? 'continuous' : 'classed' })}
            aria-label={t('Continuous colours')}
          />
          {r.mode === 'continuous' ? t('Continuous') : t('Classed')}
        </label>
        <Button
          size="sm"
          variant="ghost"
          title={t('Reverse the colours')}
          className="ml-auto"
          onClick={() => apply({ ...r, colors: [...r.colors].reverse() })}
        >
          <ArrowsLeftRight aria-hidden className="h-4 w-4" />
          {t('Reverse')}
        </Button>
      </Row>
      {kind === 'circle' && (
        <Row label={t('Size by class')}>
          <Switch
            checked={!!r.size}
            onCheckedChange={(v) => apply({ ...r, size: v ? { from: 2, to: 10 } : null })}
            aria-label={t('Graduated size')}
          />
          {r.size && (
            <>
              <NumberInput
                label={t('Smallest radius')}
                value={r.size.from}
                min={0.5}
                max={30}
                onChange={(from) => apply({ ...r, size: { from, to: r.size?.to ?? 10 } })}
              />
              <ArrowRight aria-hidden className="h-4 w-4" />
              <NumberInput
                label={t('Largest radius')}
                value={r.size.to}
                min={0.5}
                max={30}
                onChange={(to) => apply({ ...r, size: { from: r.size?.from ?? 2, to } })}
              />
            </>
          )}
        </Row>
      )}
      {r.mode === 'classed' && (
        <div className="space-y-1" aria-label={t('Class breaks')}>
          <p className="text-xs text-slate-500">{t('Breaks (edit to set your own)')}</p>
          {r.breaks.map((b, i) => (
            <div key={i} className="flex items-center gap-2 text-sm">
              <span
                aria-hidden="true"
                className="h-3 w-5 rounded-sm ring-1 ring-black/10"
                style={{ background: r.colors[i + 1] }}
              />
              <Input
                type="number"
                aria-label={t('Break {{n}}', { n: i + 1 })}
                className="h-7 w-28"
                value={draft[i] ?? String(b)}
                onChange={(e) => setDraft({ ...draft, [i]: e.target.value })}
                onBlur={(e) => {
                  const n = Number(e.target.value);
                  setDraft((d) =>
                    Object.fromEntries(Object.entries(d).filter(([k]) => k !== String(i))),
                  );
                  if (e.target.value === '' || !Number.isFinite(n) || n === b) return;
                  const breaks = [...r.breaks];
                  breaks[i] = n;
                  const sorted = [...breaks].sort((x, y) => x - y);
                  const lo = sorted[0] ?? r.min;
                  const hi = sorted[sorted.length - 1] ?? r.max;
                  if (new Set(sorted).size !== sorted.length || lo <= r.min || hi >= r.max) return;
                  apply({ ...r, method: 'manual', breaks: sorted });
                }}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function CategorizedControls({
  r,
  fields,
  busy,
  categorize,
  apply,
  images = false,
  icons = false,
}: {
  r: CategorizedRenderer;
  fields: LayerField[];
  busy: boolean;
  categorize: (field: string, ramp: string) => Promise<void>;
  apply: (r: Renderer) => void;
  /** Image points: each category can have its own image. */
  images?: boolean;
  /** Icon points (font-gis): category images come from the icon library. */
  icons?: boolean;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<number | null>(null);
  const [picking, setPicking] = useState<number | null>(null);
  /** The category's own image, when it can be drawn with this layer's marker kind. */
  const ownImage = (c: { image?: string | null }) =>
    c.image && isFontGisUrl(c.image) === icons ? c.image : null;
  const setImage = (i: number, image: string | null) =>
    apply({
      ...r,
      categories: r.categories.map((x, j) => {
        if (j !== i) return x;
        const rest = Object.fromEntries(
          Object.entries(x).filter(([k]) => k !== 'image'),
        ) as typeof x;
        return image ? { ...rest, image } : rest;
      }),
    });
  const recolor = (ramp: string) => {
    const colors = rampColors(ramp, r.categories.length);
    apply({
      ...r,
      ramp,
      categories: r.categories.map((c, i) => ({ ...c, color: colors[i] as string })),
    });
  };
  return (
    <div className="space-y-2">
      <Row label={t('Field')} htmlFor="sym-field">
        <FieldSelect
          fields={fields}
          value={r.field}
          disabled={busy}
          onChange={(f) => void categorize(f, r.ramp)}
        />
      </Row>
      <Row label={t('Ramp')}>
        <RampSelect
          label={t('Colour ramp')}
          value={r.ramp}
          kinds={['qualitative', 'sequential', 'diverging']}
          onChange={recolor}
        />
      </Row>
      <ul className="max-h-64 space-y-1 overflow-y-auto pr-1" aria-label={t('Categories')}>
        {r.categories.map((c, i) => (
          <li key={`${i}:${String(c.value)}`} className="text-sm">
            <div className="flex items-center gap-2">
              <ColorInput
                label={t('Colour for {{value}}', { value: String(c.value) })}
                value={c.color}
                onChange={(color) =>
                  apply({
                    ...r,
                    categories: r.categories.map((x, j) => (j === i ? { ...x, color } : x)),
                  })
                }
              />
              {images && (
                <button
                  type="button"
                  className={cn(
                    'flex h-7 w-7 shrink-0 items-center justify-center rounded border text-xs',
                    editing === i ? 'border-brand-500 ring-1 ring-brand-500' : 'border-slate-300',
                    !ownImage(c) && 'border-dashed text-slate-500',
                  )}
                  aria-label={
                    icons
                      ? t('Icon for {{value}}', { value: String(c.value) })
                      : t('Image for {{value}}', { value: String(c.value) })
                  }
                  aria-expanded={editing === i}
                  title={
                    ownImage(c) ?? (icons ? t('Use the layer icon') : t('Use the layer image'))
                  }
                  onClick={() => setEditing(editing === i ? null : i)}
                >
                  {ownImage(c) && icons ? (
                    <TintedIcon src={markerSrc(c.image as string)} color={c.color} size={20} />
                  ) : ownImage(c) ? (
                    <img
                      src={markerSrc(c.image as string)}
                      alt=""
                      className="h-5 w-5 object-contain"
                    />
                  ) : (
                    <Plus aria-hidden className="h-4 w-4" />
                  )}
                </button>
              )}
              <span className="min-w-0 flex-1 truncate" title={String(c.value)}>
                {c.value === '' ? '(empty)' : String(c.value)}
              </span>
              <button
                type="button"
                className="rounded px-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
                aria-label={t('Move {{value}} to Other', { value: String(c.value) })}
                onClick={() => apply({ ...r, categories: r.categories.filter((_, j) => j !== i) })}
              >
                <X aria-hidden className="h-4 w-4" />
              </button>
            </div>
            {images && icons && editing === i && (
              <div className="mb-2 ml-9 mt-1 flex items-center gap-3">
                <Button size="sm" variant="secondary" onClick={() => setPicking(i)}>
                  {t('Choose icon…')}
                </Button>
                {ownImage(c) && (
                  <button
                    type="button"
                    className="text-xs text-brand-700 hover:underline"
                    onClick={() => setImage(i, null)}
                  >
                    {t('Use the layer icon')}
                  </button>
                )}
              </div>
            )}
            {images && !icons && editing === i && (
              <div className="mb-2 ml-9 mt-1 space-y-1">
                <MarkerUrlField
                  label={t('Image address for {{value}}', { value: String(c.value) })}
                  value={ownImage(c) ?? ''}
                  onValid={(url) => setImage(i, url)}
                />
                {ownImage(c) && (
                  <button
                    type="button"
                    className="text-xs text-brand-700 hover:underline"
                    onClick={() => setImage(i, null)}
                  >
                    {t('Use the layer image')}
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {icons && (
        <IconPicker
          open={picking !== null}
          onOpenChange={(o) => !o && setPicking(null)}
          value={picking !== null ? (ownImage(r.categories[picking] ?? {}) ?? '') : ''}
          color={picking !== null ? (r.categories[picking]?.color ?? '#475569') : '#475569'}
          title={
            picking !== null
              ? t('Icon for {{value}}', { value: String(r.categories[picking]?.value ?? '') })
              : undefined
          }
          onPick={(url) => picking !== null && setImage(picking, url)}
        />
      )}
      <div className="flex items-center gap-2 text-sm">
        <ColorInput
          label={t('Other colour')}
          value={r.other_color}
          onChange={(other_color) => apply({ ...r, other_color })}
        />
        <span className="flex-1 text-slate-600">{t('Other')}</span>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => void categorize(r.field, r.ramp)}
        >
          {t('Reload values')}
        </Button>
      </div>
      <p className="text-xs text-slate-500">
        {t('The 100 most common values get their own colour.')}
      </p>
    </div>
  );
}
