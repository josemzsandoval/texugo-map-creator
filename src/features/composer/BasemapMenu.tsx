/** Pick the basemap: a preset, a custom XYZ raster template, or none. */
import { CaretDown, MapTrifold } from '@phosphor-icons/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/Button';
import { Dialog, DialogContent } from '@/components/ui/Dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';

import { BASEMAPS, basemapKey, basemapSource } from './basemaps';
import { useComposer } from './composerSlice';
import { BASEMAP_ID } from './styleModel';

export function BasemapMenu() {
  const { t } = useTranslation();
  const style = useComposer((s) => s.style);
  const setBasemap = useComposer((s) => s.setBasemap);
  const current = basemapKey(style.sources[BASEMAP_ID]);
  const [custom, setCustom] = useState(false);
  const [url, setUrl] = useState('');
  const [attribution, setAttribution] = useState('');

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="secondary" data-testid="basemap-menu">
            <MapTrifold aria-hidden className="h-4 w-4" />
            <span className="hidden sm:inline">{t('Basemap')}</span>
            <CaretDown aria-hidden className="-ml-1 h-3.5 w-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {Object.entries(BASEMAPS).map(([key, b]) => (
            <DropdownMenuItem key={key} onSelect={() => setBasemap(basemapSource(b))}>
              {b.label}
              {current === key ? ' ✓' : ''}
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem onSelect={() => setCustom(true)}>
            {t('Custom XYZ…')}
            {current === 'custom' ? ' ✓' : ''}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setBasemap(null)}>
            {t('No basemap')}
            {current === 'none' ? ' ✓' : ''}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={custom} onOpenChange={setCustom}>
        <DialogContent title={t('Custom basemap')}>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setBasemap({
                type: 'raster',
                tiles: [url.trim()],
                tileSize: 256,
                ...(attribution.trim() ? { attribution: attribution.trim() } : {}),
              });
              setCustom(false);
            }}
          >
            <Field
              id="basemap-url"
              label={t('Tile URL template')}
              hint={t('Raster tiles with {z}, {x} and {y}.')}
            >
              <Input
                id="basemap-url"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://…/{z}/{x}/{y}.png"
              />
            </Field>
            <Field id="basemap-attr" label={t('Attribution')}>
              <Input
                id="basemap-attr"
                value={attribution}
                onChange={(e) => setAttribution(e.target.value)}
              />
            </Field>
            <Button type="submit" disabled={!/\{z\}/.test(url)}>
              {t('Use this basemap')}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
