/** The map's deck.gl layers (left column, under the MapLibre layers). */
import { ArrowDown, ArrowUp, Eye, EyeSlash, Warning, X } from '@phosphor-icons/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { Dialog, DialogContent } from '@/components/ui/Dialog';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { newDeckLayer } from '@/deck/defaults';
import { LAYER_TYPES } from '@/deck/layerTypes';
import { DECK_LAYER_TYPES, type DeckLayerType } from '@/deck/types';
import { mapMetaOf, newId } from '@/document/meta';
import { useComposer } from '@/features/composer/composerSlice';
import { selectClass } from '@/features/composer/SymbologyEditor';

import { useGeoJsonSources } from './useGeoJsonSources';

function AddDeckDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const { t } = useTranslation();
  const add = useComposer((s) => s.addDeckLayer);
  const sources = useGeoJsonSources();
  const [type, setType] = useState<DeckLayerType>('ScatterplotLayer');
  const [source, setSource] = useState<string>('');
  const [url, setUrl] = useState('');
  const chosen = source || sources[0]?.[0] || '__url';

  const submit = () => {
    const def = LAYER_TYPES[type];
    if (chosen === '__url') {
      const href = new URL(url.trim(), location.href).href;
      const id = newId('src');
      add(newDeckLayer(type, { source: id, title: def.label }), {
        id,
        spec: { type: 'geojson', data: href },
        info: { kind: 'geojson-url', title: href.split('/').pop() || href, url: href },
      });
    } else {
      const title = sources.find(([id]) => id === chosen)?.[1];
      add(newDeckLayer(type, { source: chosen, title: `${title ?? ''} · ${def.label}` }));
    }
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t('Add a deck.gl layer')}
        description={t('deck.gl draws over (or between) the MapLibre layers, from GeoJSON data.')}
      >
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium">{t('Layer type')}</legend>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {DECK_LAYER_TYPES.map((d) => (
                <label
                  key={d}
                  className={cn(
                    'flex cursor-pointer flex-col rounded-md border p-2 text-sm',
                    type === d ? 'border-brand-500 ring-1 ring-brand-500' : 'border-slate-200',
                  )}
                >
                  <span className="flex items-center gap-2 font-medium">
                    <input
                      type="radio"
                      name="deck-type"
                      checked={type === d}
                      onChange={() => setType(d)}
                    />
                    {LAYER_TYPES[d].label}
                  </span>
                  <span className="text-xs text-slate-500">{t(LAYER_TYPES[d].description)}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <Field id="deck-source" label={t('Data')}>
            <select
              id="deck-source"
              className={cn(selectClass, 'w-full')}
              value={chosen}
              onChange={(e) => setSource(e.target.value)}
            >
              {sources.map(([id, title]) => (
                <option key={id} value={id}>
                  {title}
                </option>
              ))}
              <option value="__url">{t('Another GeoJSON URL…')}</option>
            </select>
          </Field>
          {chosen === '__url' && (
            <Field id="deck-url" label={t('GeoJSON URL')}>
              <Input
                id="deck-url"
                type="url"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://…"
              />
            </Field>
          )}
          <Button type="submit" disabled={chosen === '__url' && !url.trim()}>
            {t('Add deck.gl layer')}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeckPanel({ errors }: { errors: Record<string, string> }) {
  const { t } = useTranslation();
  const style = useComposer((s) => s.style);
  const selected = useComposer((s) => (s.selection?.kind === 'deck' ? s.selection.id : null));
  const select = useComposer((s) => s.selectDeck);
  const update = useComposer((s) => s.updateDeckLayer);
  const remove = useComposer((s) => s.removeDeckLayer);
  const move = useComposer((s) => s.moveDeckLayer);
  const [adding, setAdding] = useState(false);
  const specs = mapMetaOf(style).deck ?? [];
  const topFirst = [...specs].reverse();

  return (
    <section className="flex min-h-0 flex-col gap-3" aria-label={t('deck.gl layers')}>
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          {t('deck.gl layers')}
        </h2>
        <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
          {t('Add deck.gl')}
        </Button>
      </div>
      {topFirst.length === 0 ? (
        <p className="rounded-md border border-dashed border-slate-300 p-3 text-center text-xs text-slate-500">
          {t('Scatterplots, text, arcs, heatmaps, hexagons… drawn by deck.gl over the map.')}
        </p>
      ) : (
        <ul className="space-y-2" aria-label={t('deck.gl layers, top first')}>
          {topFirst.map((d, i) => {
            const index = specs.length - 1 - i;
            const visible = d.visible !== false;
            const title = d.title || LAYER_TYPES[d.type]?.label || d.type;
            const err = errors[d.id];
            return (
              <li
                key={d.id}
                className={cn(
                  'rounded-md border bg-surface p-2 text-sm',
                  selected === d.id ? 'border-brand-500 ring-1 ring-brand-500' : 'border-slate-200',
                )}
                data-deck-layer={d.id}
              >
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    className="rounded p-1 text-slate-700 hover:bg-slate-100"
                    aria-pressed={visible}
                    aria-label={
                      visible ? t('Hide {{title}}', { title }) : t('Show {{title}}', { title })
                    }
                    onClick={() => update(d.id, (x) => ({ ...x, visible: !visible }))}
                  >
                    {visible ? (
                      <Eye aria-hidden className="h-4 w-4" />
                    ) : (
                      <EyeSlash aria-hidden className="h-4 w-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    className="min-w-0 flex-1 truncate text-left font-medium hover:underline"
                    onClick={() => select(d.id)}
                    title={title}
                  >
                    {title}
                  </button>
                  {err && (
                    <Warning aria-label={err} className="h-4 w-4 shrink-0 text-red-600">
                      <title>{err}</title>
                    </Warning>
                  )}
                  <button
                    type="button"
                    className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                    aria-label={t('Move {{title}} up', { title })}
                    disabled={i === 0}
                    onClick={() => move(index, index + 1)}
                  >
                    <ArrowUp aria-hidden className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                    aria-label={t('Move {{title}} down', { title })}
                    disabled={i === topFirst.length - 1}
                    onClick={() => move(index, index - 1)}
                  >
                    <ArrowDown aria-hidden className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    className="rounded p-1 text-slate-500 hover:bg-red-50 hover:text-red-600"
                    aria-label={t('Remove {{title}}', { title })}
                    onClick={() => remove(d.id)}
                  >
                    <X aria-hidden className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-8">
                  <Badge tone="blue">{LAYER_TYPES[d.type]?.label ?? d.type}</Badge>
                  {d.beforeId && (
                    <span className="text-xs text-slate-500">{t('between map layers')}</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <AddDeckDialog open={adding} onOpenChange={setAdding} />
    </section>
  );
}
