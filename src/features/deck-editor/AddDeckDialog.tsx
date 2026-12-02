/** The "Add a deck.gl layer" dialog (opened from the layer list). */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { Dialog, DialogContent } from '@/components/ui/Dialog';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { fetchGeoJson } from '@/data/features';
import { fetchFields, inferFields } from '@/data/fields';
import { labelField, newDeckLayer } from '@/deck/defaults';
import { LAYER_TYPES } from '@/deck/layerTypes';
import { columnText, textColumns } from '@/deck/seeds';
import { DECK_LAYER_TYPES, type DeckLayerSpec, type DeckLayerType } from '@/deck/types';
import { newId } from '@/document/meta';
import { useComposer } from '@/features/composer/composerSlice';
import { selectClass } from '@/features/composer/SymbologyEditor';

import { useGeoJsonSources } from './useGeoJsonSources';

/**
 * A new TextLayer shows a column its data has (a name-like one), not a fixed "name".
 * `url`: the GeoJSON of a source not added yet.
 */
async function withLabelColumn(spec: DeckLayerSpec, url?: string): Promise<DeckLayerSpec> {
  if (spec.type !== 'TextLayer') return spec;
  try {
    const fields = url
      ? inferFields((await fetchGeoJson(url)).features)
      : await fetchFields(spec.source as string);
    const column = labelField(textColumns(fields));
    return column ? { ...spec, props: { ...spec.props, getText: columnText(column) } } : spec;
  } catch {
    return spec; // data not readable yet: keep the default
  }
}

export function AddDeckDialog({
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

  const submit = async () => {
    const def = LAYER_TYPES[type];
    if (chosen === '__url') {
      const href = new URL(url.trim(), location.href).href;
      const id = newId('src');
      add(await withLabelColumn(newDeckLayer(type, { source: id, title: def.label }), href), {
        id,
        spec: { type: 'geojson', data: href },
        info: { kind: 'geojson-url', title: href.split('/').pop() || href, url: href },
      });
    } else {
      const title = sources.find(([id]) => id === chosen)?.[1];
      add(
        await withLabelColumn(
          newDeckLayer(type, { source: chosen, title: `${title ?? ''} · ${def.label}` }),
        ),
      );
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
            void submit();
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
