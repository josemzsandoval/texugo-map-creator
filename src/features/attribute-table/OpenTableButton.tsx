import { Table } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';

import { cn } from '@/components/ui/cn';
import { focusRing } from '@/components/ui/focus';

import { tabKey, useTable, type TableTarget } from './tableSlice';

/** "Open the attribute table" on a layer row (pressed while its tab is open). */
export function OpenTableButton({ target, title }: { target: TableTarget; title: string }) {
  const { t } = useTranslation();
  const key = tabKey(target);
  const isOpen = useTable((s) => s.tabs.some((x) => tabKey(x) === key));
  const open = useTable((s) => s.open);
  return (
    <button
      type="button"
      title={t('Attribute table')}
      aria-label={t('Open the attribute table of {{title}}', { title })}
      aria-pressed={isOpen}
      data-testid="open-table"
      onClick={(e) => {
        e.stopPropagation();
        open(target);
      }}
      className={cn(
        'flex h-11 w-11 shrink-0 items-center justify-center rounded hover:bg-slate-100 md:h-7 md:w-7',
        focusRing,
        isOpen ? 'text-brand-600' : 'text-slate-500 hover:text-slate-700',
      )}
    >
      <Table aria-hidden className="h-4 w-4" weight={isOpen ? 'fill' : 'regular'} />
    </button>
  );
}
