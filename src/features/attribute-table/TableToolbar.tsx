import {
  type Icon,
  CaretDown,
  CopySimple,
  DownloadSimple,
  FrameCorners,
  Funnel,
  MagnifyingGlass,
  MagnifyingGlassPlus,
  SelectionAll,
  SelectionInverse,
  SelectionSlash,
} from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@/components/ui/cn';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import { focusRing } from '@/components/ui/focus';

function ToolButton({
  icon: I,
  label,
  onClick,
  disabled,
  pressed,
  testId,
}: {
  icon: Icon;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  testId?: string;
}) {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:pointer-events-none disabled:opacity-40',
        pressed && 'bg-brand-100 text-brand-700 hover:bg-brand-100',
        focusRing,
      )}
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
    >
      <I aria-hidden className="h-4 w-4" weight={pressed ? 'fill' : undefined} />
    </button>
  );
}

const Divider = () => <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-line" />;

export type ExportScope = 'selected' | 'shown';
export type ExportFormat = 'csv' | 'geojson';

export function TableToolbar({
  total,
  shown,
  selectedCount,
  search,
  onSearch,
  selectedOnly,
  onSelectedOnly,
  inView,
  onInView,
  onZoomSelected,
  canZoomSelected,
  onClear,
  onSelectAll,
  onInvert,
  onExport,
  onCopy,
  extra,
}: {
  total: number;
  shown: number;
  selectedCount: number;
  search: string;
  onSearch: (q: string) => void;
  selectedOnly: boolean;
  onSelectedOnly: (on: boolean) => void;
  inView: boolean;
  onInView: (on: boolean) => void;
  onZoomSelected: () => void;
  canZoomSelected: boolean;
  onClear: () => void;
  onSelectAll: () => void;
  onInvert: () => void;
  onExport: (scope: ExportScope, format: ExportFormat) => void;
  onCopy: () => void;
  extra?: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const n = (v: number) => v.toLocaleString(i18n.language);
  const none = selectedCount === 0;

  return (
    <div className="flex flex-wrap items-center gap-0.5 border-b border-line px-2 py-1">
      <ToolButton
        icon={MagnifyingGlassPlus}
        label={t('Zoom to selected')}
        onClick={onZoomSelected}
        disabled={!canZoomSelected}
        testId="zoom-selected"
      />
      <ToolButton
        icon={SelectionSlash}
        label={t('Clear selection')}
        onClick={onClear}
        disabled={none}
        testId="clear-selection"
      />
      <ToolButton
        icon={SelectionAll}
        label={t('Select all shown')}
        onClick={onSelectAll}
        disabled={shown === 0}
        testId="select-all"
      />
      <ToolButton
        icon={SelectionInverse}
        label={t('Invert selection')}
        onClick={onInvert}
        disabled={shown === 0}
        testId="invert-selection"
      />
      <Divider />
      <ToolButton
        icon={Funnel}
        label={t('Show selected only')}
        onClick={() => onSelectedOnly(!selectedOnly)}
        pressed={selectedOnly}
        testId="selected-only"
      />
      <ToolButton
        icon={FrameCorners}
        label={t('Show only records in the map view')}
        onClick={() => onInView(!inView)}
        pressed={inView}
        testId="in-view"
      />
      <Divider />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={cn(
              'inline-flex h-8 shrink-0 items-center gap-0.5 rounded px-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900',
              focusRing,
            )}
            aria-label={t('Export records')}
            title={t('Export records')}
            data-testid="export-records"
          >
            <DownloadSimple aria-hidden className="h-4 w-4" />
            <CaretDown aria-hidden className="h-3 w-3" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem disabled={none} onSelect={() => onExport('selected', 'csv')}>
            {t('Selected records as CSV')}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={none} onSelect={() => onExport('selected', 'geojson')}>
            {t('Selected records as GeoJSON')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={shown === 0} onSelect={() => onExport('shown', 'csv')}>
            {t('Shown records as CSV')}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={shown === 0} onSelect={() => onExport('shown', 'geojson')}>
            {t('Shown records as GeoJSON')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ToolButton
        icon={CopySimple}
        label={t('Copy selected records')}
        onClick={onCopy}
        disabled={none}
        testId="copy-selected"
      />
      <Divider />
      <label className="relative flex min-w-0 items-center">
        <span className="sr-only">{t('Search records')}</span>
        <MagnifyingGlass
          aria-hidden
          className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-slate-400"
        />
        <input
          type="search"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder={t('Search…')}
          className="h-8 w-40 rounded-md border border-line-strong bg-surface pl-7 pr-2 text-xs focus:border-focus focus:outline-none focus:ring-2 focus:ring-focus/40 sm:w-52"
          data-testid="table-search"
        />
      </label>
      {extra}
      <span
        className="ml-auto whitespace-nowrap pl-2 text-xs text-slate-600"
        data-testid="table-count"
      >
        {t('{{selected}} of {{total}} selected', { selected: n(selectedCount), total: n(total) })}
        {shown !== total && ` · ${t('{{shown}} shown', { shown: n(shown) })}`}
      </span>
    </div>
  );
}
