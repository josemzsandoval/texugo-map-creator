/**
 * The font-gis icon library (src/symbology/fontGis.ts): search, themes and a grid of
 * icons drawn in the layer's colour. Picking an icon gives its public (CDN) URL.
 */
import { MagnifyingGlass } from '@phosphor-icons/react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@/components/ui/cn';
import { Dialog, DialogContent } from '@/components/ui/Dialog';
import { Input } from '@/components/ui/Input';
import { Spinner } from '@/components/ui/Spinner';
import {
  FONT_GIS_ATTRIBUTION,
  FONT_GIS_HOME,
  FONT_GIS_LICENSE_URL,
  fontGisUrl,
  iconLabel,
  loadFontGisCatalogue,
  searchIcons,
  type FontGisIcon,
} from '@/symbology/fontGis';
import { TintedIcon } from '@/symbology/LegendPreview';
import { markerSrc } from '@/symbology/markers';

type Load = { state: 'loading' } | { state: 'ready'; icons: FontGisIcon[] } | { state: 'failed' };

function useFontGisIcons(enabled = true): Load {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    loadFontGisCatalogue().then(
      (c) => live && setLoad({ state: 'ready', icons: c.icons }),
      () => live && setLoad({ state: 'failed' }),
    );
    return () => {
      live = false;
    };
  }, [enabled]);
  return load;
}

export function IconPicker({
  open,
  onOpenChange,
  value,
  color,
  onPick,
  title,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The icon URL in use, or ''. */
  value: string;
  /** Preview colour. */
  color: string;
  onPick: (url: string) => void;
  title?: string;
}) {
  const { t } = useTranslation();
  const load = useFontGisIcons(open);
  const [query, setQuery] = useState('');
  const [theme, setTheme] = useState<string | null>(null);

  const icons = useMemo(() => (load.state === 'ready' ? load.icons : []), [load]);
  const themes = useMemo(() => [...new Set(icons.map((i) => i.theme))].sort(), [icons]);
  const shown = useMemo(() => searchIcons(icons, query, theme), [icons, query, theme]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={title ?? t('Choose an icon')} className="max-w-2xl">
        <div className="space-y-3" data-testid="icon-picker">
          <div className="relative">
            <MagnifyingGlass
              aria-hidden
              className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('Search icons…')}
              aria-label={t('Search icons')}
              className="h-8 pl-8 text-sm"
              autoFocus
            />
          </div>
          {themes.length > 0 && (
            <div className="flex flex-wrap gap-1" role="group" aria-label={t('Icon themes')}>
              {[null, ...themes].map((th) => (
                <button
                  key={th ?? '*'}
                  type="button"
                  aria-pressed={theme === th}
                  onClick={() => setTheme(th)}
                  className={cn(
                    'rounded-full border px-2 py-0.5 text-xs',
                    theme === th
                      ? 'border-brand-500 bg-brand-50 font-medium text-brand-700'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-100',
                  )}
                >
                  {th ? iconLabel(th) : t('All')}
                </button>
              ))}
            </div>
          )}
          <div className="h-80 overflow-y-auto rounded-md border border-slate-200 p-2">
            {load.state === 'loading' && (
              <div className="flex h-full items-center justify-center">
                <Spinner className="h-5 w-5" />
              </div>
            )}
            {load.state === 'failed' && (
              <p className="text-sm text-red-600">{t('The icon library could not be loaded.')}</p>
            )}
            {load.state === 'ready' && !shown.length && (
              <p className="text-sm text-slate-500">{t('No icons match.')}</p>
            )}
            {load.state === 'ready' && shown.length > 0 && (
              <ul
                className="grid grid-cols-[repeat(auto-fill,minmax(3rem,1fr))] gap-1"
                aria-label={t('Icons')}
              >
                {shown.map((icon) => {
                  const url = fontGisUrl(icon);
                  const selected = url === value;
                  const label = iconLabel(icon.name);
                  return (
                    <li key={icon.path}>
                      <button
                        type="button"
                        title={label}
                        aria-label={label}
                        aria-pressed={selected}
                        onClick={() => {
                          onPick(url);
                          onOpenChange(false);
                        }}
                        className={cn(
                          'flex h-12 w-full items-center justify-center rounded border',
                          selected
                            ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500'
                            : 'border-transparent hover:border-slate-300 hover:bg-slate-50',
                        )}
                        data-icon={icon.name}
                      >
                        <TintedIcon src={markerSrc(url)} color={color} size={28} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <p className="text-xs text-slate-500">
            {load.state === 'ready' && (
              <span className="mr-1">{t('{{count}} icons', { count: shown.length })}</span>
            )}
            <a href={FONT_GIS_HOME} target="_blank" rel="noreferrer" className="hover:underline">
              {FONT_GIS_ATTRIBUTION}
            </a>
            {' · '}
            <a
              href={FONT_GIS_LICENSE_URL}
              target="_blank"
              rel="noreferrer license"
              className="hover:underline"
            >
              {t('License')}
            </a>
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
