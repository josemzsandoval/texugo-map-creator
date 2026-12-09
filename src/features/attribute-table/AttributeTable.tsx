import { CaretDown, CaretUp, CornersOut } from '@phosphor-icons/react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@/components/ui/cn';
import { focusRing } from '@/components/ui/focus';
import { formatValue } from '@/map/format';

import {
  clickMode,
  featureBBox,
  numericColumnsOf,
  type ClickMode,
  type SortState,
  type TableRow,
} from './rows';

const COARSE = '(pointer: coarse)';

/** Touch screens get taller rows (44 px targets); a mouse gets compact ones. */
function useCoarsePointer(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia?.(COARSE);
      mq?.addEventListener('change', cb);
      return () => mq?.removeEventListener('change', cb);
    },
    () => window.matchMedia?.(COARSE).matches ?? false,
  );
}

export type HeaderState = 'all' | 'some' | 'none';

/**
 * The records as a virtualized grid (only the rows in view are in the DOM), so
 * layers with hundreds of thousands of features scroll smoothly.
 *
 * Keyboard: one row is in the tab order; ↑ ↓ Home End PageUp PageDown move between
 * rows (with Shift: select the range; Ctrl+Shift: add it), Space selects or
 * deselects, Ctrl+A selects all shown records, Enter zooms to the record.
 */
export function AttributeTable({
  label,
  rows,
  columns,
  selected,
  headerState,
  onHeaderToggle,
  sort,
  onSort,
  onRowClick,
  onToggle,
  onAnchor,
  onSelectAll,
  onZoom,
  scrollTo,
}: {
  /** Accessible name of the grid (the layer's title). */
  label: string;
  /** Rows to show, in display order. */
  rows: TableRow[];
  columns: string[];
  selected: Set<number>;
  /** How many of the shown rows are selected (the header checkbox). */
  headerState: HeaderState;
  onHeaderToggle: () => void;
  sort: SortState | null;
  onSort: (column: string) => void;
  /**
   * `position` is the row's place in `rows`; a range runs from the last clicked
   * row, or from `from` when there is none yet.
   */
  onRowClick: (row: TableRow, position: number, mode: ClickMode, from?: number) => void;
  onToggle: (row: TableRow, position: number) => void;
  /** Where the next Shift range starts (the row moved to with the keyboard). */
  onAnchor: (position: number) => void;
  onSelectAll: () => void;
  onZoom: (row: TableRow) => void;
  /** Scroll to this record (source position) when the request changes. */
  scrollTo: { index: number; n: number } | null;
}) {
  const { t } = useTranslation();
  const coarse = useCoarsePointer();
  const rowHeight = coarse ? 44 : 32;
  const scrollRef = useRef<HTMLDivElement>(null);
  const headerBox = useRef<HTMLInputElement>(null);
  const [focusPos, setFocusPos] = useState(0);
  /** Move DOM focus to `focusPos` once its row is rendered (keyboard moves only). */
  const pendingFocus = useRef(false);
  const numeric = useMemo(() => numericColumnsOf(rows, columns), [rows, columns]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 12,
  });

  useEffect(() => {
    virtualizer.measure();
  }, [rowHeight, virtualizer]);

  useEffect(() => {
    if (headerBox.current) headerBox.current.indeterminate = headerState === 'some';
  }, [headerState]);

  const pos = Math.min(focusPos, Math.max(rows.length - 1, 0));

  useEffect(() => {
    if (!scrollTo) return;
    const p = rows.findIndex((r) => r.index === scrollTo.index);
    if (p >= 0) {
      setFocusPos(p);
      virtualizer.scrollToIndex(p, { align: 'center' });
    }
    // Only a new request scrolls (not every change of rows).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollTo?.n]);

  useEffect(() => {
    if (!pendingFocus.current) return;
    pendingFocus.current = false;
    // The row may only be rendered once the scroll has happened: retry a few frames.
    let tries = 6;
    let frame = 0;
    const focus = () => {
      const el = scrollRef.current?.querySelector<HTMLElement>(`[data-pos="${pos}"]`);
      if (el) el.focus({ preventScroll: true });
      else if (--tries > 0) frame = requestAnimationFrame(focus);
    };
    focus();
    return () => cancelAnimationFrame(frame);
  }, [pos]);

  const moveTo = (p: number) => {
    const next = Math.min(Math.max(p, 0), rows.length - 1);
    virtualizer.scrollToIndex(next, { align: 'auto' });
    if (next === pos) return;
    pendingFocus.current = true;
    setFocusPos(next);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const row = rows[pos];
    if (!row || !(e.target as HTMLElement).matches('[data-pos]')) return;
    const page = Math.max(1, Math.floor((scrollRef.current?.clientHeight ?? 0) / rowHeight) - 1);
    const moves: Record<string, number> = {
      ArrowDown: pos + 1,
      ArrowUp: pos - 1,
      PageDown: pos + page,
      PageUp: pos - page,
      Home: 0,
      End: rows.length - 1,
    };
    const multi = e.ctrlKey || e.metaKey;
    if (e.key in moves) {
      e.preventDefault();
      const next = Math.min(Math.max(moves[e.key] as number, 0), rows.length - 1);
      moveTo(next);
      if (e.shiftKey) {
        onRowClick(rows[next] as TableRow, next, multi ? 'add-range' : 'range', pos);
      } else {
        onAnchor(next);
      }
    } else if (multi && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      onSelectAll();
    } else if (e.key === ' ') {
      e.preventDefault();
      onToggle(row, pos);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      onZoom(row);
    }
  };

  const template = `2.75rem 2.75rem 4rem repeat(${columns.length}, minmax(7rem, 12rem))`;
  const gridStyle: CSSProperties = { gridTemplateColumns: template };
  const cell = 'truncate px-2';
  const allLabel =
    headerState === 'all' ? t('Deselect all shown records') : t('Select all shown records');

  return (
    <div
      ref={scrollRef}
      className="min-h-0 flex-1 overflow-auto text-xs"
      role="grid"
      aria-label={label}
      aria-rowcount={rows.length + 1}
      aria-colcount={columns.length + 3}
      aria-multiselectable
      data-testid="attribute-grid"
      onKeyDown={onKeyDown}
    >
      <div className="w-max min-w-full">
        <div
          role="row"
          aria-rowindex={1}
          className="sticky top-0 z-10 grid items-stretch border-b border-line bg-sunken font-medium text-slate-700"
          style={{ ...gridStyle, height: rowHeight }}
        >
          <span role="columnheader" className="flex">
            <label className="flex flex-1 cursor-pointer items-center justify-center">
              <input
                ref={headerBox}
                type="checkbox"
                className="h-4 w-4 accent-brand-600"
                checked={headerState === 'all'}
                aria-label={allLabel}
                title={allLabel}
                onChange={onHeaderToggle}
                data-testid="select-all-shown"
              />
            </label>
          </span>
          <span role="columnheader">
            <span className="sr-only">{t('Zoom')}</span>
          </span>
          <span
            role="columnheader"
            className={cn(cell, 'flex items-center justify-end text-slate-500')}
          >
            #
          </span>
          {columns.map((c) => {
            const dir = sort?.column === c ? sort.dir : null;
            const right = numeric.has(c);
            const caret =
              dir === 'asc' ? (
                <CaretUp aria-hidden className="h-3 w-3 shrink-0" />
              ) : dir === 'desc' ? (
                <CaretDown aria-hidden className="h-3 w-3 shrink-0" />
              ) : null;
            return (
              <span
                key={c}
                role="columnheader"
                aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none'}
                className="flex min-w-0"
              >
                <button
                  type="button"
                  className={cn(
                    'flex w-full min-w-0 items-center gap-1 rounded px-2 hover:bg-slate-200/60',
                    right ? 'justify-end text-right' : 'text-left',
                    focusRing,
                  )}
                  title={t('Sort by {{column}}', { column: c })}
                  onClick={() => onSort(c)}
                >
                  {right && caret}
                  <span className="truncate">{c}</span>
                  {!right && caret}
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
                tabIndex={v.index === pos ? 0 : -1}
                data-row={row.index}
                data-pos={v.index}
                className={cn(
                  'absolute left-0 top-0 grid w-full cursor-default select-none items-stretch border-b border-line/60',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus',
                  isSelected ? 'bg-brand-100 text-slate-900' : 'bg-surface hover:bg-slate-50',
                )}
                style={{ ...gridStyle, height: rowHeight, transform: `translateY(${v.start}px)` }}
                onFocus={(e) => e.target === e.currentTarget && setFocusPos(v.index)}
                onClick={(e) => {
                  setFocusPos(v.index);
                  onRowClick(row, v.index, clickMode(e));
                }}
                onDoubleClick={() => onZoom(row)}
              >
                <span role="gridcell" className="flex">
                  {/* The whole cell is the target (WCAG 2.5.8: at least 24 px). */}
                  <label
                    className="flex flex-1 cursor-pointer items-center justify-center"
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="checkbox"
                      tabIndex={-1}
                      className="h-4 w-4 accent-brand-600"
                      checked={isSelected}
                      aria-label={t('Select record {{n}}', { n: row.index + 1 })}
                      onClick={(e) => {
                        // Shift-click a checkbox: add the range from the last one.
                        // No preventDefault: the browser would then undo the tick after
                        // React has drawn it, leaving the box unticked; React instead
                        // keeps the box in step with the selection.
                        if (!e.shiftKey) return;
                        setFocusPos(v.index);
                        onRowClick(row, v.index, 'add-range');
                      }}
                      onChange={(e) => {
                        // A Shift-click was handled as a range by onClick.
                        if ((e.nativeEvent as MouseEvent).shiftKey) return;
                        setFocusPos(v.index);
                        onToggle(row, v.index);
                      }}
                    />
                  </label>
                </span>
                <span role="gridcell" className="flex">
                  <button
                    type="button"
                    tabIndex={-1}
                    className="flex flex-1 items-center justify-center text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 disabled:opacity-30"
                    aria-label={t('Zoom to record {{n}}', { n: row.index + 1 })}
                    title={t('Zoom to record')}
                    disabled={!featureBBox(row.feature)}
                    onClick={(e) => {
                      e.stopPropagation();
                      onZoom(row);
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                  >
                    <CornersOut aria-hidden className="h-4 w-4" />
                  </button>
                </span>
                <span
                  role="gridcell"
                  className={cn(cell, 'self-center text-right tabular-nums text-slate-500')}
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
                        'self-center',
                        numeric.has(c) && 'text-right tabular-nums',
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
