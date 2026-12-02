/**
 * Symbology of a deck.gl layer, like QGIS's symbology tab: "Single symbol" (the
 * colour props below) or "Categorized" (a column, a colour ramp, a table of
 * categories with a tick, colour, value and legend label, plus "all other values",
 * and Classify / Add / Delete all).
 */
import { Plus, Trash, X } from '@phosphor-icons/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { Input } from '@/components/ui/Input';
import { Segmented } from '@/components/ui/Segmented';
import type { LayerField } from '@/data/fields';
import {
  addCategory,
  CATEGORY_TARGETS,
  categoryKey,
  classify,
  MAX_CATEGORIES,
  recolor,
} from '@/deck/categories';
import { labelField } from '@/deck/defaults';
import { LAYER_TYPES } from '@/deck/layerTypes';
import type { DeckCategorized, DeckCategory, DeckLayerSpec } from '@/deck/types';
import { RampSelect } from '@/features/composer/RampSelect';
import { ColorInput, Row, Section, selectClass } from '@/features/composer/SymbologyEditor';
import type { GeoFeature } from '@/map/types';
import { DEFAULT_CATEGORIZED_RAMP } from '@/symbology/ramps';

/** A category with its tick set (a ticked one stores no `visible`). */
function tick(c: DeckCategory, on: boolean): DeckCategory {
  const next: DeckCategory = { ...c, visible: false };
  if (on) delete next.visible;
  return next;
}

const display = (v: DeckCategory['value']) => (categoryKey(v) === '' ? '(empty)' : String(v));

export function CategoriesSection({
  spec,
  columns,
  features,
  onChange,
}: {
  spec: DeckLayerSpec;
  /** The layer's attribute columns (no geometry). */
  columns: LayerField[];
  features: GeoFeature[];
  onChange: (style: DeckCategorized | undefined) => void;
}) {
  const { t } = useTranslation();
  const style = spec.style;
  const [more, setMore] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);

  const run = (field: string, ramp: string, keep?: DeckCategorized) => {
    const r = classify(features, field, ramp, keep);
    setMore(r.more);
    onChange(r.style);
  };
  const setCategories = (fn: (cs: DeckCategory[]) => DeckCategory[]) =>
    style && onChange({ ...style, categories: fn(style.categories) });
  const setCategory = (i: number, patch: Partial<DeckCategory>) =>
    setCategories((cs) =>
      cs.map((c, j) => {
        if (j !== i) return c;
        const next: DeckCategory = { ...c, ...patch };
        // Keep the file tidy: defaults are not stored.
        if (next.visible !== false) delete next.visible;
        if (!next.label) delete next.label;
        return next;
      }),
    );

  const targets = (CATEGORY_TARGETS[spec.type] ?? []).map((key) => {
    const def = LAYER_TYPES[spec.type].props.find((p) => p.key === key);
    return t(def?.label ?? key);
  });
  const allTicked = !!style && style.categories.every((c) => c.visible !== false);

  return (
    <Section title={t('Symbology')}>
      <Segmented
        label={t('Symbology')}
        value={style ? 'categorized' : 'single'}
        options={[
          { value: 'single', label: t('Single symbol') },
          { value: 'categorized', label: t('Categorized') },
        ]}
        onChange={(v) => {
          if (v === 'single') onChange(undefined);
          else if (!style) {
            const field = labelField(columns);
            if (field) run(field, DEFAULT_CATEGORIZED_RAMP);
          }
        }}
      />
      {!style && columns.length === 0 && (
        <p className="text-xs text-slate-500">{t('This layer has no columns to categorize.')}</p>
      )}
      {style && (
        <div className="space-y-2">
          <Row label={t('Value')} htmlFor="deck-cat-field">
            <select
              id="deck-cat-field"
              className={selectClass}
              value={style.field}
              onChange={(e) => run(e.target.value, style.ramp)}
            >
              {!columns.some((c) => c.name === style.field) && (
                <option value={style.field}>{style.field}</option>
              )}
              {columns.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </Row>
          <Row label={t('Colour ramp')}>
            <RampSelect
              label={t('Colour ramp')}
              value={style.ramp}
              kinds={['qualitative', 'sequential', 'diverging']}
              onChange={(ramp) => onChange(recolor(style, ramp))}
            />
          </Row>

          <div className="rounded-md border border-slate-200">
            <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-600">
              <input
                type="checkbox"
                aria-label={t('Show all categories')}
                checked={allTicked}
                onChange={(e) => setCategories((cs) => cs.map((c) => tick(c, e.target.checked)))}
              />
              <span className="w-9 shrink-0">{t('Symbol')}</span>
              <span className="w-1/3 min-w-0">{t('Value')}</span>
              <span className="min-w-0 flex-1">{t('Legend')}</span>
            </div>
            <ul
              className="max-h-72 divide-y divide-slate-100 overflow-y-auto"
              aria-label={t('Categories')}
            >
              {style.categories.map((c, i) => (
                <li
                  key={`${i}:${categoryKey(c.value)}`}
                  className={cn(
                    'flex items-center gap-2 px-2 py-1 text-sm',
                    c.visible === false && 'opacity-60',
                  )}
                >
                  <input
                    type="checkbox"
                    aria-label={t('Show {{value}}', { value: display(c.value) })}
                    checked={c.visible !== false}
                    onChange={(e) => setCategory(i, { visible: e.target.checked })}
                  />
                  <ColorInput
                    label={t('Colour for {{value}}', { value: display(c.value) })}
                    value={c.color}
                    onChange={(color) => setCategory(i, { color })}
                  />
                  <span
                    className="w-1/3 min-w-0 truncate font-mono text-xs"
                    title={display(c.value)}
                  >
                    {display(c.value)}
                  </span>
                  <Input
                    aria-label={t('Legend for {{value}}', { value: display(c.value) })}
                    value={c.label ?? ''}
                    placeholder={display(c.value)}
                    onChange={(e) => setCategory(i, { label: e.target.value })}
                    className="h-7 min-w-0 flex-1 text-xs"
                  />
                  <button
                    type="button"
                    className="rounded p-1 text-slate-500 hover:bg-red-50 hover:text-red-600"
                    aria-label={t('Delete {{value}}', { value: display(c.value) })}
                    onClick={() => setCategories((cs) => cs.filter((_, j) => j !== i))}
                  >
                    <X aria-hidden className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
              <li
                className={cn(
                  'flex items-center gap-2 px-2 py-1 text-sm',
                  !style.other.visible && 'opacity-60',
                )}
              >
                <input
                  type="checkbox"
                  aria-label={t('Show all other values')}
                  checked={style.other.visible}
                  onChange={(e) =>
                    onChange({ ...style, other: { ...style.other, visible: e.target.checked } })
                  }
                />
                <ColorInput
                  label={t('Colour for all other values')}
                  value={style.other.color}
                  onChange={(color) => onChange({ ...style, other: { ...style.other, color } })}
                />
                <span className="flex-1 italic text-slate-600">{t('all other values')}</span>
              </li>
            </ul>
          </div>

          {adding !== null && (
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                // Values match as text, so "5" also matches the number 5.
                if (adding.trim()) onChange(addCategory(style, adding.trim()));
                setAdding(null);
              }}
            >
              <Input
                autoFocus
                aria-label={t('New category value')}
                value={adding}
                placeholder={t('Value')}
                onChange={(e) => setAdding(e.target.value)}
                className="h-8 min-w-0 flex-1 text-sm"
              />
              <Button size="sm" type="submit">
                {t('Add')}
              </Button>
              <Button size="sm" variant="ghost" type="button" onClick={() => setAdding(null)}>
                {t('Cancel')}
              </Button>
            </form>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              disabled={features.length === 0}
              onClick={() => run(style.field, style.ramp, style)}
            >
              {t('Classify')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAdding('')}>
              <Plus aria-hidden className="h-4 w-4" />
              {t('Add')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={style.categories.length === 0}
              onClick={() => onChange({ ...style, categories: [] })}
            >
              <Trash aria-hidden className="h-4 w-4" />
              {t('Delete all')}
            </Button>
          </div>
          {more && (
            <p className="text-xs text-amber-700">
              {t('Only the first {{n}} values got a category; the rest use “all other values”.', {
                n: MAX_CATEGORIES,
              })}
            </p>
          )}
          <p className="text-xs text-slate-500">
            {t('Categories colour: {{props}}.', { props: targets.join(', ') })}
            {spec.type === 'GeoJsonLayer' &&
              ` ${t('Line colour follows the categories on line features only.')}`}
          </p>
        </div>
      )}
    </Section>
  );
}
