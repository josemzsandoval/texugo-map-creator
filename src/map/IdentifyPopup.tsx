import { X } from '@phosphor-icons/react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { formatValue } from './format';

export interface IdentifyHit {
  /** The layer title (and inner layer, for vector tiles). */
  title: string;
  subtitle?: string | null;
  properties: Record<string, unknown>;
  lngLat: [number, number];
}

/** Popup body: the layer title, a close button, and the feature's attributes. Escape closes it. */
export function IdentifyPopup({ hit, onClose }: { hit: IdentifyHit; onClose: () => void }) {
  const { t } = useTranslation();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const rows = Object.entries(hit.properties);
  return (
    <div className="flex max-h-80 w-[19rem] max-w-full flex-col text-sm">
      <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 py-1.5 pl-3 pr-1.5">
        <p className="min-w-0 flex-1 truncate font-semibold text-slate-800" title={hit.title}>
          {hit.title}
          {hit.subtitle && (
            <span className="ml-1 font-normal text-slate-500">· {hit.subtitle}</span>
          )}
        </p>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('Close')}
          title={t('Close (Esc)')}
          className="inline-flex h-8 w-8 flex-none items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-200 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          <X aria-hidden className="h-5 w-5" />
        </button>
      </div>
      <div className="min-h-0 overflow-y-auto">
        {rows.length === 0 ? (
          <p className="px-3 py-3 text-slate-500">{t('This feature has no attributes.')}</p>
        ) : (
          <dl className="divide-y divide-slate-100">
            {rows.map(([name, value]) => (
              <div
                key={name}
                className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-3 px-3 py-1.5"
              >
                <dt className="break-words text-slate-500">{name}</dt>
                <dd className="break-words font-medium text-slate-900">{formatValue(value)}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </div>
  );
}
