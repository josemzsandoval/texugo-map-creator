/** The "Add a deck.gl layer" dialog (opened from the layer list). */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { Dialog, DialogContent } from '@/components/ui/Dialog';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { fetchGeoJson, LARGE_URL_BYTES, probeSize } from '@/data/features';
import { fetchFields, inferFields } from '@/data/fields';
import { labelField, newDeckLayer, withLargeDataZoom } from '@/deck/defaults';
import { LAYER_TYPES } from '@/deck/layerTypes';
import { columnText, textColumns } from '@/deck/seeds';
import { DECK_LAYER_TYPES, type DeckLayerSpec, type DeckLayerType } from '@/deck/types';
import { newId, sourceInfoOf, type SourceInfo } from '@/document/meta';
import { announceOverview } from '@/features/add-layer/announceOverview';
import { LargeFileAlert } from '@/features/add-layer/LargeFile';
import { useComposer } from '@/features/composer/composerSlice';
import { selectClass } from '@/features/composer/SymbologyEditor';

import { loadGeoJson, sizeInfo } from '@/sources/build';
import { getOverviewThreshold } from '@/sources/overview';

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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The size of a large URL the user is asked about (bytes), or null. */
  const [largeSize, setLargeSize] = useState<number | null>(null);

  const create = async () => {
    setLargeSize(null);
    setBusy(true);
    setError(null);
    try {
      const def = LAYER_TYPES[type];
      let spec: DeckLayerSpec;
      let info: SourceInfo | null;
      if (chosen === '__url') {
        const href = new URL(url.trim(), location.href).href;
        // Read now (deck.gl shares the download): count the features, find the extent.
        const fc = await loadGeoJson(href);
        const id = newId('src');
        info = {
          kind: 'geojson-url',
          title: href.split('/').pop() || href,
          url: href,
          ...sizeInfo(fc, getOverviewThreshold()),
        };
        spec = withLargeDataZoom(
          await withLabelColumn(newDeckLayer(type, { source: id, title: def.label }), href),
          info,
        );
        add(spec, { id, spec: { type: 'geojson', data: href }, info });
      } else {
        const title = sources.find(([id]) => id === chosen)?.[1];
        info = sourceInfoOf(useComposer.getState().style, chosen);
        spec = withLargeDataZoom(
          await withLabelColumn(
            newDeckLayer(type, { source: chosen, title: `${title ?? ''} · ${def.label}` }),
          ),
          info,
        );
        add(spec);
      }
      onOpenChange(false);
      if (info && spec.minzoom !== undefined) announceOverview(info, { zoom: spec.minzoom });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (chosen !== '__url') return create();
    let href: string;
    try {
      href = new URL(url.trim(), location.href).href;
    } catch {
      return create(); // reports the bad URL
    }
    setBusy(true);
    const size = await probeSize(href);
    setBusy(false);
    if (size !== null && size > LARGE_URL_BYTES) setLargeSize(size);
    else void create();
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
              onChange={(e) => {
                setSource(e.target.value);
                setLargeSize(null);
              }}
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
                onChange={(e) => {
                  setUrl(e.target.value);
                  setLargeSize(null);
                }}
                placeholder="https://…"
              />
            </Field>
          )}
          {error && <Alert tone="error">{error}</Alert>}
          {largeSize !== null ? (
            <LargeFileAlert
              size={largeSize}
              loading={busy}
              onLoad={() => void create()}
              onCancel={() => setLargeSize(null)}
            />
          ) : (
            <Button type="submit" loading={busy} disabled={chosen === '__url' && !url.trim()}>
              {t('Add deck.gl layer')}
            </Button>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
