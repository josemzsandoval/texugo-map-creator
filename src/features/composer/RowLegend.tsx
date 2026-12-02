/**
 * A layer's legend inside its row of the layer list: a "Legend" toggle (collapsed
 * by default) and the legend itself. MapLibre layers draw it from their renderer
 * (LegendPreview); deck.gl layers from `deckLegend`.
 */
import { CaretDown, CaretRight } from '@phosphor-icons/react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { DeckLegendView } from '@/deck/legend';
import { markerSrc } from '@/symbology/markers';
import { Swatch } from '@/symbology/LegendPreview';

/** "Legend ▸" and, once opened, `children`. */
export function RowLegend({ title, children }: { title: string; children: ReactNode }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button
        type="button"
        className="inline-flex min-h-11 items-center gap-0.5 rounded pr-2 text-xs text-slate-500 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus md:min-h-0 md:pr-0"
        aria-expanded={open}
        aria-controls={id}
        aria-label={
          open
            ? t('Hide the legend of {{title}}', { title })
            : t('Show the legend of {{title}}', { title })
        }
        onClick={() => setOpen(!open)}
        data-testid="legend-toggle"
      >
        {open ? (
          <CaretDown aria-hidden className="h-3 w-3" />
        ) : (
          <CaretRight aria-hidden className="h-3 w-3" />
        )}
        {t('Legend')}
      </button>
      {open && (
        <div id={id} className="mt-1 basis-full" data-testid="row-legend">
          {children}
        </div>
      )}
    </>
  );
}

const VARIES = '#94a3b8';

/** A deck.gl layer's legend (styled like the MapLibre LegendPreview). */
export function DeckLegendBody({ view }: { view: DeckLegendView }) {
  const { t } = useTranslation();
  if (view.kind === 'ramp') {
    return (
      <div className="text-xs text-slate-600" data-testid="legend">
        <div className="mb-1 font-medium text-slate-700">{t('Density')}</div>
        <div
          className="h-3 w-full rounded-sm ring-1 ring-black/10"
          style={{ background: `linear-gradient(90deg, ${view.colors.join(', ')})` }}
        />
        <div className="mt-0.5 flex justify-between">
          <span>{t('Low')}</span>
          <span>{t('High')}</span>
        </div>
      </div>
    );
  }
  if (view.kind === 'icon') {
    return (
      <div className="flex items-center gap-2 text-xs text-slate-600" data-testid="legend">
        {view.url ? (
          <Swatch shape="circle" color={VARIES} image={markerSrc(view.url)} />
        ) : (
          <Swatch shape="circle" color={VARIES} />
        )}
        {view.url ? t('All features') : t('Varies by feature')}
      </div>
    );
  }
  return (
    <div className="text-xs text-slate-600" data-testid="legend">
      {view.field && <div className="mb-1 font-medium text-slate-700">{view.field}</div>}
      <ul className="space-y-0.5">
        {view.entries.map((e, i) => (
          <li key={`${i}:${e.label ?? ''}`} className="flex items-center gap-2">
            <Swatch
              shape={view.shape}
              color={e.color ?? VARIES}
              look={e.stroke ? { stroke: { color: e.stroke, opacity: 1, width: 1 } } : undefined}
            />
            <span className={e.other ? 'truncate italic' : 'truncate'}>
              {e.color === null
                ? `${e.label ? `${e.label}: ` : ''}${t('Varies by feature')}`
                : (e.label ?? t('All features'))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
