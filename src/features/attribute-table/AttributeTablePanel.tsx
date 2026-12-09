import { CaretDown, CaretUp, Table, X } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@/components/ui/cn';
import { focusRing } from '@/components/ui/focus';
import { Spinner } from '@/components/ui/Spinner';
import { toast } from '@/components/ui/toastStore';
import { useComposer } from '@/features/composer/composerSlice';
import { slugify } from '@/features/composer/styleModel';

import { AttributeTable } from './AttributeTable';
import {
  downloadText,
  featureBBox,
  intersects,
  matchesSearch,
  selectionExtent,
  sortRows,
  toCsv,
  toGeoJson,
  toTsv,
  type ClickMode,
  type SortState,
  type TableRow,
} from './rows';
import { TableToolbar, type ExportFormat, type ExportScope } from './TableToolbar';
import { selectionOf, tabKey, useTable, type TableTarget } from './tableSlice';
import { useTableRows, useTabTitle, type TableData } from './useTableRows';

const MIN_HEIGHT = 120;
const DEFAULT_HEIGHT = 280;
const KEY_STEP = 24;
const STORAGE_KEY = 'texugo.tablePanelHeight';

function readStoredHeight(): number {
  try {
    const n = Number(localStorage.getItem(STORAGE_KEY));
    return Number.isFinite(n) && n >= MIN_HEIGHT ? n : DEFAULT_HEIGHT;
  } catch {
    return DEFAULT_HEIGHT;
  }
}

function storeHeight(h: number) {
  try {
    localStorage.setItem(STORAGE_KEY, String(h));
  } catch {
    // Private mode or blocked storage: the height just isn't remembered.
  }
}

const maxHeight = () => Math.max(MIN_HEIGHT, Math.floor(window.innerHeight * 0.6));
const clampHeight = (h: number) => Math.round(Math.min(Math.max(h, MIN_HEIGHT), maxHeight()));

function zoomTo(features: TableRow['feature'][]) {
  const box = selectionExtent(features);
  if (box) useComposer.getState().fit(box);
}

/** The records of the active tab: toolbar and grid. */
function ActiveTab({ target, data }: { target: TableTarget; data: TableData }) {
  const { t } = useTranslation();
  const key = tabKey(target);
  const title = useTabTitle(target);
  const { rows, columns, loading, error } = data;
  const selected = useTable((s) => selectionOf(s, key));
  const setSelection = useTable((s) => s.setSelection);
  const mapBounds = useTable((s) => s.mapBounds);
  const scrollTo = useTable((s) => (s.scrollTo?.tab === key ? s.scrollTo : null));
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [inView, setInView] = useState(false);
  const [sort, setSort] = useState<SortState | null>(null);
  /** The last clicked row (display position), where Shift-click ranges start. */
  const anchor = useRef<number | null>(null);

  useEffect(() => {
    const id = setTimeout(() => setSearch(searchInput), 200);
    return () => clearTimeout(id);
  }, [searchInput]);

  const selectedRows = useMemo(
    () => (rows ?? []).filter((r) => selected.has(r.index)),
    [rows, selected],
  );

  // The selection only changes what is shown with "Selected only" (re-sorting a large
  // layer on every click would be slow).
  const onlySelected = selectedOnly ? selected : null;
  const viewBounds = inView ? mapBounds : null;
  const shown = useMemo(() => {
    if (!rows) return [];
    const bounds = viewBounds;
    const kept =
      search || onlySelected || bounds
        ? rows.filter((r) => {
            if (onlySelected && !onlySelected.has(r.index)) return false;
            if (bounds) {
              const box = featureBBox(r.feature);
              if (!box || !intersects(box, bounds)) return false;
            }
            return matchesSearch(r.feature, search);
          })
        : rows;
    return sortRows(kept, sort);
  }, [rows, search, onlySelected, viewBounds, sort]);

  const select = (next: Set<number>) => setSelection(key, next);

  /** How many shown rows are selected: drives the header checkbox. */
  const headerState = useMemo(() => {
    let n = 0;
    for (const r of shown) if (selected.has(r.index)) n++;
    return n === 0 ? 'none' : n === shown.length ? 'all' : 'some';
  }, [shown, selected]);

  const onHeaderToggle = () => {
    const next = new Set(selected);
    if (headerState === 'all') for (const r of shown) next.delete(r.index);
    else for (const r of shown) next.add(r.index);
    select(next);
  };

  const onRowClick = (row: TableRow, pos: number, mode: ClickMode, from?: number) => {
    const start = anchor.current ?? from ?? null;
    if ((mode === 'range' || mode === 'add-range') && start !== null) {
      anchor.current = start;
      const [a, b] = [Math.min(start, pos), Math.max(start, pos)];
      const next = mode === 'add-range' ? new Set(selected) : new Set<number>();
      for (let i = a; i <= b; i++) next.add((shown[i] as TableRow).index);
      select(next);
      return;
    }
    anchor.current = pos;
    if (mode === 'replace') {
      select(selected.size === 1 && selected.has(row.index) ? new Set() : new Set([row.index]));
    } else {
      onToggle(row, pos);
    }
  };

  const onToggle = (row: TableRow, pos: number) => {
    anchor.current = pos;
    const next = new Set(selected);
    if (next.has(row.index)) next.delete(row.index);
    else next.add(row.index);
    select(next);
  };

  const onSort = (column: string) =>
    setSort((s) =>
      s?.column !== column
        ? { column, dir: 'asc' }
        : s.dir === 'asc'
          ? { column, dir: 'desc' }
          : null,
    );

  const onSelectAll = () => {
    const next = new Set(selected);
    for (const r of shown) next.add(r.index);
    select(next);
  };

  const onInvert = () => {
    const next = new Set(selected);
    for (const r of shown) {
      if (next.has(r.index)) next.delete(r.index);
      else next.add(r.index);
    }
    select(next);
  };

  const fileBase = slugify(title) || 'records';
  const onExport = (scope: ExportScope, format: ExportFormat) => {
    const out = scope === 'selected' ? sortRows(selectedRows, sort) : shown;
    if (format === 'csv') downloadText(toCsv(out, columns), `${fileBase}.csv`, 'text/csv');
    else downloadText(toGeoJson(out), `${fileBase}.geojson`, 'application/geo+json');
  };

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(toTsv(sortRows(selectedRows, sort), columns));
      toast({
        title: t('{{count}} records copied', { count: selectedRows.length }),
        tone: 'success',
      });
    } catch {
      toast({ title: t('Could not copy to the clipboard'), tone: 'error' });
    }
  };

  if (error) {
    return (
      <p className="p-3 text-sm text-red-700" role="alert">
        {t('Could not load the records: {{error}}', { error })}
      </p>
    );
  }
  if (loading || !rows) {
    return (
      <p className="flex items-center gap-2 p-3 text-sm text-slate-600">
        <Spinner /> {t('Loading records…')}
      </p>
    );
  }

  return (
    <>
      <TableToolbar
        total={rows.length}
        shown={shown.length}
        selectedCount={selectedRows.length}
        search={searchInput}
        onSearch={setSearchInput}
        selectedOnly={selectedOnly}
        onSelectedOnly={setSelectedOnly}
        inView={inView}
        onInView={setInView}
        onZoomSelected={() => zoomTo(selectedRows.map((r) => r.feature))}
        canZoomSelected={selectedRows.some((r) => featureBBox(r.feature))}
        onClear={() => select(new Set())}
        onSelectAll={onSelectAll}
        onInvert={onInvert}
        onExport={onExport}
        onCopy={() => void onCopy()}
      />
      {shown.length ? (
        <AttributeTable
          label={title}
          headerState={headerState}
          onHeaderToggle={onHeaderToggle}
          rows={shown}
          columns={columns}
          selected={selected}
          sort={sort}
          onSort={onSort}
          onRowClick={onRowClick}
          onToggle={onToggle}
          onAnchor={(p) => {
            anchor.current = p;
          }}
          onSelectAll={onSelectAll}
          onZoom={(r) => zoomTo([r.feature])}
          scrollTo={scrollTo}
        />
      ) : (
        <p className="p-3 text-sm text-slate-600">
          {rows.length ? t('No records match.') : t('This layer has no records.')}
        </p>
      )}
    </>
  );
}

function TabButton({ target, active }: { target: TableTarget; active: boolean }) {
  const { t } = useTranslation();
  const key = tabKey(target);
  const title = useTabTitle(target);
  const activate = useTable((s) => s.activate);
  const close = useTable((s) => s.closeTab);
  return (
    <div
      className={cn(
        'flex max-w-[14rem] shrink-0 items-center rounded-t border border-b-0 text-xs',
        active
          ? 'border-line bg-surface font-medium text-slate-900'
          : 'border-transparent text-slate-600 hover:bg-slate-100',
      )}
    >
      <button
        type="button"
        role="tab"
        aria-selected={active}
        className={cn('min-w-0 truncate rounded px-2 py-1', focusRing)}
        title={title}
        onClick={() => activate(key)}
      >
        {title}
      </button>
      <button
        type="button"
        className={cn(
          'mr-1 rounded p-0.5 text-slate-500 hover:bg-slate-200 hover:text-slate-800',
          focusRing,
        )}
        aria-label={t('Close the table of {{title}}', { title })}
        onClick={() => close(key)}
      >
        <X aria-hidden className="h-3 w-3" />
      </button>
    </div>
  );
}

/**
 * The attribute table, docked under the map: collapsed to a title bar by default;
 * one tab per layer opened from the layer list; drag its top edge to resize.
 */
export function AttributeTablePanel() {
  const { t } = useTranslation();
  const expanded = useTable((s) => s.expanded);
  const setExpanded = useTable((s) => s.setExpanded);
  const tabs = useTable((s) => s.tabs);
  const active = useTable((s) => s.active);
  const [height, setHeight] = useState(readStoredHeight);
  const ref = useRef<HTMLElement>(null);
  const drag = useRef<{ startY: number; startH: number; h: number } | null>(null);
  const activeTab = tabs.find((x) => tabKey(x) === active) ?? null;
  const data = useTableRows(activeTab);
  const activeSelection = useTable((s) => selectionOf(s, active));

  // The map highlights the selection of the tab shown (also while collapsed).
  useEffect(() => {
    const rows = activeTab ? data.rows : null;
    useTable
      .getState()
      .setHighlight(
        rows ? rows.filter((r) => activeSelection.has(r.index)).map((r) => r.feature) : [],
      );
  }, [activeTab, data.rows, activeSelection]);

  const applyHeight = (h: number) => ref.current?.style.setProperty('height', `${h}px`);
  const commit = (h: number) => {
    applyHeight(h);
    setHeight(h);
    storeHeight(h);
  };

  return (
    <section
      ref={ref}
      aria-label={t('Attribute table')}
      className="relative flex max-h-[50%] shrink-0 md:max-h-[60%] flex-col border-t border-line bg-surface"
      style={expanded ? { height: clampHeight(height) } : undefined}
      data-testid="attribute-table"
      data-expanded={expanded}
    >
      {expanded && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label={t('Resize the attribute table')}
          aria-valuemin={MIN_HEIGHT}
          aria-valuenow={height}
          tabIndex={0}
          className="absolute inset-x-0 -top-1 z-20 h-2 cursor-row-resize touch-none transition-colors hover:bg-focus/30 focus-visible:bg-focus/40 focus-visible:outline-none active:bg-focus/40"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            const h = clampHeight(height);
            drag.current = { startY: e.clientY, startH: h, h };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            d.h = clampHeight(d.startH + (d.startY - e.clientY));
            applyHeight(d.h);
          }}
          onPointerUp={() => {
            const d = drag.current;
            drag.current = null;
            if (d) commit(d.h);
          }}
          onPointerCancel={() => {
            drag.current = null;
            applyHeight(clampHeight(height));
          }}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            e.preventDefault();
            commit(clampHeight(clampHeight(height) + (e.key === 'ArrowUp' ? KEY_STEP : -KEY_STEP)));
          }}
        />
      )}
      <div className="flex h-9 shrink-0 items-end gap-1 border-b border-line bg-sunken px-2">
        <button
          type="button"
          className={cn(
            'mb-1 flex shrink-0 items-center gap-1.5 rounded px-1.5 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-200/70',
            focusRing,
          )}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          data-testid="toggle-table"
        >
          <Table aria-hidden className="h-4 w-4" />
          {t('Attribute table')}
          {!expanded && tabs.length > 0 && (
            <span className="rounded-full bg-slate-200 px-1.5 tabular-nums text-slate-700">
              {tabs.length}
            </span>
          )}
          {expanded ? (
            <CaretDown aria-hidden className="h-3 w-3" />
          ) : (
            <CaretUp aria-hidden className="h-3 w-3" />
          )}
        </button>
        {expanded && (
          <div role="tablist" className="flex min-w-0 items-end gap-0.5 overflow-x-auto">
            {tabs.map((x) => (
              <TabButton key={tabKey(x)} target={x} active={tabKey(x) === active} />
            ))}
          </div>
        )}
      </div>
      {expanded &&
        (activeTab ? (
          <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
            <ActiveTab key={active} target={activeTab} data={data} />
          </div>
        ) : (
          <p className="p-3 text-sm text-slate-600">
            {t('Click the table icon of a layer to see its records.')}
          </p>
        ))}
    </section>
  );
}
