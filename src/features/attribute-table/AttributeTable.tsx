import { CaretDown, CaretUp, MagnifyingGlassPlus } from '@phosphor-icons/react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useRef, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@/components/ui/cn';
import { focusRing } from '@/components/ui/focus';
import { formatValue } from '@/map/format';

import { clickMode, featureBBox, type ClickMode, type SortState, type TableRow } from './rows';

const ROW_HEIGHT = 30;

/**
 * The records as a virtualized grid (only the rows in view are in the DOM), so
 * layers with hundreds of thousands of features scroll smoothly.
 */
export function AttributeTable({
  rows,
  columns,
  selected,
  sort,
  onSort,
  onRowClick,
  onToggle,
  onZoom,
  scrollTo,
}: {
  /** Rows to show, in display order. */
  rows: TableRow[];
  columns: string[];
  selected: Set<number>;
  sort: SortState | null;
  onSort: (column: string) => void;
  /** `position` is the row's place in `rows`. */
  onRowClick: (row: TableRow, position: number, mode: ClickMode) => void;
  onToggle: (row: TableRow, position: number) => void;
  onZoom: (row: TableRow) => void;
  /** Scroll to this record (source position) when the request changes. */
  scrollTo: { index: number; n: number } | null;
}) {
  const { t } = useTranslation();
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });

  useEffect(() => {
    if (!scrollTo) return;
    const pos = rows.findIndex((r) => r.index === scrollTo.index);
    if (pos >= 0) virtualizer.scrollToIndex(pos, { align: 'center' });
    // Only a new request scrolls (not every change of rows).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollTo?.n]);

  const template = `2.25rem 2.25rem 4rem repeat(${columns.length}, minmax(7rem, 12rem))`;
  const gridStyle: CSSProperties = { gridTemplateColumns: template };
  const cell = 'truncate px-2';

  return (
    <div
      ref={scrollRef}
      className="min-h-0 flex-1 overflow-auto text-xs"
      role="grid"
      aria-rowcount={rows.length + 1}
      aria-colcount={columns.length + 3}
      aria-multiselectable
      data-testid="attribute-grid"
    >
      <div className="w-max min-w-full">
        <div
          role="row"
          aria-rowindex={1}
          className="sticky top-0 z-10 grid items-center border-b border-line bg-sunken font-medium text-slate-700"
          style={{ ...gridStyle, height: ROW_HEIGHT }}
        >
          <span role="columnheader">
            <span className="sr-only">{t('Selected')}</span>
          </span>
          <span role="columnheader">
            <span className="sr-only">{t('Zoom')}</span>
          </span>
          <span role="columnheader" className={cn(cell, 'text-right text-slate-500')}>
            #
          </span>
          {columns.map((c) => {
            const dir = sort?.column === c ? sort.dir : null;
            return (
              <span
                key={c}
                role="columnheader"
                aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none'}
                className="min-w-0"
              >
                <button
                  type="button"
                  className={cn(
                    'flex w-full items-center gap-1 rounded px-2 py-1 text-left hover:bg-slate-200/60',
                    focusRing,
                  )}
                  title={t('Sort by {{column}}', { column: c })}
                  onClick={() => onSort(c)}
                >
                  <span className="truncate">{c}</span>
                  {dir === 'asc' && <CaretUp aria-hidden className="h-3 w-3 shrink-0" />}
                  {dir === 'desc' && <CaretDown aria-hidden className="h-3 w-3 shrink-0" />}
                </button>
              </span>
            );
          })}
        </div>
        <div className="relative" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((v) => {
            const row = rows[v.index] as TableRow;
            const isSelected = selected.has(row.index);
            const props = row.feature.properties ?? {};
            return (
              <div
                key={row.index}
                role="row"
                aria-rowindex={v.index + 2}
                aria-selected={isSelected}
                data-row={row.index}
                className={cn(
                  'absolute left-0 top-0 grid w-full cursor-default select-none items-center border-b border-line/60',
                  isSelected ? 'bg-brand-100 text-slate-900' : 'bg-surface hover:bg-slate-50',
                )}
                style={{ ...gridStyle, height: ROW_HEIGHT, transform: `translateY(${v.start}px)` }}
                onClick={(e) => onRowClick(row, v.index, clickMode(e))}
                onDoubleClick={() => onZoom(row)}
              >
                <span role="gridcell" className="flex justify-center">
                  <input
                    type="checkbox"
                    className="h-3.5 w-3.5 accent-brand-600"
                    checked={isSelected}
                    aria-label={t('Select record {{n}}', { n: row.index + 1 })}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() => onToggle(row, v.index)}
                  />
                </span>
                <span role="gridcell" className="flex justify-center">
                  <button
                    type="button"
                    className={cn(
                      'rounded p-0.5 text-slate-500 hover:bg-slate-200 hover:text-slate-800 disabled:opacity-30',
                      focusRing,
                    )}
                    aria-label={t('Zoom to record {{n}}', { n: row.index + 1 })}
                    title={t('Zoom to record')}
                    disabled={!featureBBox(row.feature)}
                    onClick={(e) => {
                      e.stopPropagation();
                      onZoom(row);
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                  >
                    <MagnifyingGlassPlus aria-hidden className="h-3.5 w-3.5" />
                  </button>
                </span>
                <span
                  role="gridcell"
                  className={cn(cell, 'text-right tabular-nums text-slate-500')}
                >
                  {row.index + 1}
                </span>
                {columns.map((c) => {
                  const value = formatValue(props[c]);
                  return (
                    <span
                      key={c}
                      role="gridcell"
                      className={cn(
                        cell,
                        typeof props[c] === 'number' && 'text-right tabular-nums',
                      )}
                      title={value}
                    >
                      {value}
                    </span>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
