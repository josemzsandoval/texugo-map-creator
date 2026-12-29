/**
 * Add data to the map: GeoJSON, CSV, shapefiles, KML, GPX and FlatGeobuf (URL or file), vector tiles (XYZ, TileJSON, PMTiles),
 * raster tiles, WMS, GeoZarr and GeoTIFF / COG, OGC API Features, WFS,
 * and ArcGIS map and feature services.
 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { Dialog, DialogContent } from '@/components/ui/Dialog';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Segmented } from '@/components/ui/Segmented';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { LARGE_URL_BYTES, probeSize } from '@/data/features';
import { useComposer } from '@/features/composer/composerSlice';
import { defaultVariables } from '@/features/composer/rasterChoice';
import { ApproximateNote, RasterVariables } from '@/features/composer/RasterVariables';
import type { AddableSource } from '@/features/composer/styleModel';
import { selectClass } from '@/features/composer/SymbologyEditor';
import {
  arcgisFeatureSource,
  arcgisMapSource,
  arcgisService,
  DEFAULT_FEATURE_LIMIT,
  flatgeobufSource,
  geojsonFromUrl,
  ogcCollections,
  ogcSource,
  pmtilesSource,
  rasterDataset,
  rasterSource,
  rasterXyz,
  SourceError,
  tileJson,
  TooManyFeaturesError,
  vectorXyz,
  wfsCapabilities,
  wfsSource,
  serviceLegendUrl,
  wmsCapabilities,
  wmsSource,
  type ArcgisFeatures,
  type ArcgisService,
  type OgcCollection,
  type RasterView,
  type ServiceLayer,
} from '@/sources/build';
import type { DataExample } from '@/sources/examples';
import { getOverviewThreshold, setOverviewThreshold } from '@/sources/overview';
import { isRasterFormat, type RasterFormat } from '@/sources/raster/formats';
import type { RasterDataset } from '@/sources/raster/model';
import { vectorFromFile, vectorFromUrl, type VectorResult } from '@/sources/vector';
import { formatOfUrl } from '@/sources/vector/formats';
import { QuestionError, type Answers, type Question } from '@/sources/vector/model';

import { announceImport } from './announceImport';
import { announceLimit } from './announceLimit';
import { announceOverview } from './announceOverview';
import { addAsDeckLayer } from './deckFallback';
import { ExampleData } from './ExampleData';
import { LargeFileAlert } from './LargeFile';

function errorText(e: unknown): string {
  if (e instanceof SourceError || e instanceof Error) return e.message;
  return String(e);
}

/** Runs an async build and adds its result; shows the error otherwise. */
function useAdder(onDone: () => void) {
  const add = useComposer((s) => s.addSource);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (
    build: () => Promise<AddableSource> | AddableSource,
    after?: (added: AddableSource) => void,
    /** True when the error was dealt with: it isn't shown. */
    handled?: (e: unknown) => boolean,
  ) => {
    setBusy(true);
    setError(null);
    try {
      const added = await build();
      add(added);
      onDone();
      after?.(added);
    } catch (e) {
      if (!handled?.(e)) setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

/** The title field. The title of an example goes away when another address is typed. */
function useTitle() {
  const [title, setTitle] = useState('');
  const filled = useRef<string | null>(null);
  return {
    title,
    setTitle,
    fillTitle: (example: string) => {
      filled.current = example;
      setTitle(example);
    },
    dropFilledTitle: () => {
      if (title === filled.current) setTitle('');
      filled.current = null;
    },
  };
}

function Form({
  onSubmit,
  error,
  children,
}: {
  onSubmit: () => void;
  error: string | null;
  children: ReactNode;
}) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };
  return (
    <form className="space-y-3" onSubmit={submit}>
      {children}
      {error && <Alert tone="error">{error}</Alert>}
    </form>
  );
}

/** What only the user can tell about a file: its position columns, or which layer to add. */
function QuestionFields({
  question,
  answers,
  onChange,
}: {
  question: Question;
  answers: Answers;
  onChange: (a: Answers) => void;
}) {
  const { t } = useTranslation();
  const select = (key: keyof Answers, label: string, options: string[]) => (
    <Field id={`vf-${key}`} label={label}>
      <select
        id={`vf-${key}`}
        className={selectClass}
        required
        value={answers[key] ?? ''}
        onChange={(e) => onChange({ ...answers, [key]: e.target.value })}
      >
        <option value="" disabled>
          {t('Choose…')}
        </option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </Field>
  );
  if (question.kind === 'layer') {
    return (
      <>
        <Alert tone="info">{t('This file has several layers. Add them one at a time.')}</Alert>
        {select('layer', t('Layer'), question.layers)}
      </>
    );
  }
  return (
    <>
      <Alert tone="info">
        {t('Which columns hold the position? It must be in degrees of longitude and latitude.')}
      </Alert>
      {select('lon', t('Longitude (x)'), question.columns)}
      {select('lat', t('Latitude (y)'), question.columns)}
    </>
  );
}

type UrlFormat = 'auto' | 'geojson' | 'flatgeobuf' | 'convert';

function VectorFileTab({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const { busy, error, setError, run } = useAdder(onDone);
  const [mode, setMode] = useState<'url' | 'file'>('url');
  const [url, setUrl] = useState('');
  const { title, setTitle, fillTitle, dropFilledTitle } = useTitle();
  const [file, setFile] = useState<File | null>(null);
  const [format, setFormat] = useState<UrlFormat>('auto');
  const [question, setQuestion] = useState<Question | null>(null);
  const [answers, setAnswers] = useState<Answers>({});
  /**
   * How a URL is read: GeoJSON stays a link, FlatGeobuf is read by parts, and other formats
   * are converted and copied into the map.
   */
  const guess = formatOfUrl(url) ?? 'geojson';
  const reads =
    format !== 'auto' ? format : guess === 'geojson' || guess === 'flatgeobuf' ? guess : 'convert';
  const convert = mode === 'url' && reads === 'convert';
  const byParts = mode === 'url' && reads === 'flatgeobuf';
  const answered =
    !question || (question.kind === 'layer' ? !!answers.layer : !!answers.lon && !!answers.lat);
  // Kept as typed; parsed when loading (so the field can be cleared and retyped).
  const [threshold, setThreshold] = useState(() => String(getOverviewThreshold()));
  const [probing, setProbing] = useState(false);
  /** The size of a large URL the user is asked about (bytes), or null. */
  const [largeSize, setLargeSize] = useState<number | null>(null);
  /** A URL with more features than map layers can draw: offer deck.gl. */
  const [tooMany, setTooMany] = useState<TooManyFeaturesError | null>(null);
  const reset = () => {
    setLargeSize(null);
    setTooMany(null);
  };
  /** Another file or address: what was asked or said about the last one is void. */
  const changed = () => {
    reset();
    setQuestion(null);
    setAnswers({});
    setError(null);
  };

  const load = () => {
    reset();
    const n = Math.round(Number(threshold));
    const overviewThreshold = Number.isFinite(n) && n >= 1 ? n : getOverviewThreshold();
    const opts = { overviewThreshold };
    if (mode === 'file' || convert || byParts) {
      let done: (VectorResult & { place?: [number, number] | null }) | null = null;
      void run(
        async () => {
          done = await (mode === 'file'
            ? vectorFromFile(file as File, answers)
            : byParts
              ? flatgeobufSource(url, title)
              : vectorFromUrl(url, title, answers));
          return done.added;
        },
        (added) => {
          if (done) announceImport(done);
          if (byParts) announceOverview(added.info, null, done?.place);
        },
        (e) => {
          if (!(e instanceof QuestionError)) return false;
          setQuestion(e.question);
          return true;
        },
      );
      return;
    }
    setOverviewThreshold(overviewThreshold);
    void run(
      () =>
        geojsonFromUrl(url, title, opts).catch((e: unknown) => {
          if (e instanceof TooManyFeaturesError) setTooMany(e);
          throw e;
        }),
      (added) => announceOverview(added.info),
    );
  };

  const submit = async () => {
    if (mode !== 'url' || convert || byParts) return load();
    let href: string;
    try {
      href = new URL(url.trim(), location.href).href;
    } catch {
      return load(); // the builder reports the bad URL
    }
    setProbing(true);
    const size = await probeSize(href);
    setProbing(false);
    if (size !== null && size > LARGE_URL_BYTES) setLargeSize(size);
    else load();
  };

  return (
    <Form error={tooMany ? null : error} onSubmit={() => void submit()}>
      <Segmented
        value={mode}
        onChange={(m) => {
          setMode(m);
          changed();
        }}
        options={[
          { value: 'url', label: t('From a URL') },
          { value: 'file', label: t('From a file') },
        ]}
        label={t('Data from')}
      />
      {mode === 'url' ? (
        <>
          <Field
            id="gj-url"
            label={t('File address')}
            hint={
              convert
                ? t(
                    'CSV, zipped shapefile, KML / KMZ or GPX. A copy is kept in the map (up to 5 MB as GeoJSON): later changes to the file do not reach it. The server must allow cross-origin requests (CORS).',
                  )
                : byParts
                  ? t(
                      'FlatGeobuf. Only the parts in view are read, so the file can be very large. It needs a spatial index, and the server must allow cross-origin range requests.',
                    )
                  : t(
                      'GeoJSON, CSV, zipped shapefile, KML / KMZ, GPX or FlatGeobuf. The server must allow cross-origin requests (CORS).',
                    )
            }
          >
            <Input
              id="gj-url"
              type="url"
              required
              placeholder="https://example.org/data.geojson"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                dropFilledTitle();
                changed();
              }}
            />
          </Field>
          <Field id="gj-format" label={t('Format')}>
            <select
              id="gj-format"
              className={selectClass}
              value={format}
              onChange={(e) => {
                setFormat(e.target.value as UrlFormat);
                changed();
              }}
            >
              <option value="auto">{t('Automatic (from the address)')}</option>
              <option value="geojson">GeoJSON</option>
              <option value="flatgeobuf">FlatGeobuf</option>
              <option value="convert">{t('CSV, shapefile, KML or GPX')}</option>
            </select>
          </Field>
          <Field id="gj-title" label={t('Title (optional)')}>
            <Input id="gj-title" value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          {reads === 'geojson' && (
            <Field
              id="gj-threshold"
              label={t('Large dataset threshold (features)')}
              hint={t(
                'Datasets with at least this many features are drawn from a closer zoom level; further out the map shows their extent.',
              )}
            >
              <Input
                id="gj-threshold"
                type="number"
                min={1}
                step={1}
                required
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
              />
            </Field>
          )}
        </>
      ) : (
        <Field
          id="gj-file"
          label={t('File')}
          hint={t(
            'GeoJSON, CSV, zipped shapefile, KML / KMZ, GPX or FlatGeobuf. The data is embedded in the map (up to 5 MB as GeoJSON). For more, host it as FlatGeobuf, GeoJSON or PMTiles and add it by URL.',
          )}
        >
          <Input
            id="gj-file"
            type="file"
            accept=".json,.geojson,.csv,.tsv,.txt,.zip,.kml,.kmz,.gpx,.fgb,application/geo+json,application/json"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              changed();
            }}
          />
        </Field>
      )}
      {question && <QuestionFields question={question} answers={answers} onChange={setAnswers} />}
      {tooMany ? (
        <Alert tone="warning" title={t('Too many records')}>
          <p>{tooMany.message}</p>
          <div className="mt-2 flex gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => {
                addAsDeckLayer(tooMany);
                onDone();
              }}
            >
              {t('Draw with deck.gl')}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={reset}>
              {t('Cancel')}
            </Button>
          </div>
        </Alert>
      ) : largeSize !== null ? (
        <LargeFileAlert size={largeSize} onLoad={load} onCancel={() => setLargeSize(null)} />
      ) : (
        <Button
          type="submit"
          loading={busy || probing}
          disabled={(mode === 'url' ? !url.trim() : !file) || !answered}
        >
          {t('Add layer')}
        </Button>
      )}
      {mode === 'url' && (
        <ExampleData
          formats={['geojson', 'csv', 'shapefile', 'kml', 'gpx', 'flatgeobuf']}
          onUse={(ex, name) => {
            changed();
            setUrl(ex.url);
            fillTitle(name);
            setFormat(
              ex.format === 'geojson' || ex.format === 'flatgeobuf' ? ex.format : 'convert',
            );
          }}
        />
      )}
    </Form>
  );
}

type InnerRow = { id: string; type: 'circle' | 'line' | 'fill' };

const NO_ROWS: InnerRow[] = [{ id: '', type: 'fill' }];
const VECTOR_MAXZOOM = 14;
const RASTER_MAXZOOM = 22;

function VectorTab({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const { busy, error, setError, run } = useAdder(onDone);
  const [mode, setMode] = useState<'pmtiles' | 'tilejson' | 'xyz'>('pmtiles');
  const [url, setUrl] = useState('');
  const { title, setTitle, fillTitle, dropFilledTitle } = useTitle();
  const [rows, setRows] = useState<InnerRow[]>(NO_ROWS);
  const [maxzoom, setMaxzoom] = useState(VECTOR_MAXZOOM);
  /** What an example filled in: it goes away with its address, unless the user changed it. */
  const preset = useRef<DataExample | null>(null);

  const submit = () =>
    void run(() => {
      if (mode === 'pmtiles') return pmtilesSource(url, title);
      if (mode === 'tilejson') return tileJson(url, title);
      return vectorXyz(
        url,
        rows.filter((r) => r.id.trim()).map((r) => ({ ...r, id: r.id.trim() })),
        { title, maxzoom },
      );
    });

  return (
    <Form error={error} onSubmit={submit}>
      <Segmented
        value={mode}
        onChange={setMode}
        options={[
          { value: 'pmtiles', label: 'PMTiles' },
          { value: 'tilejson', label: 'TileJSON' },
          { value: 'xyz', label: t('XYZ template') },
        ]}
        label={t('Tile source')}
      />
      <Field
        id="vt-url"
        label={
          mode === 'pmtiles'
            ? t('PMTiles file URL')
            : mode === 'tilejson'
              ? t('TileJSON URL')
              : t('Tile URL template')
        }
        hint={
          mode === 'xyz'
            ? t('With {z}, {x} and {y}, e.g. https://example.org/tiles/{z}/{x}/{y}.pbf')
            : mode === 'pmtiles'
              ? t('Vector or raster PMTiles. The server must allow cross-origin range requests.')
              : t('A TileJSON document listing the tiles and their vector layers.')
        }
      >
        <Input
          id="vt-url"
          required
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            dropFilledTitle();
            if (preset.current?.rows === rows) setRows(NO_ROWS);
            if (preset.current?.maxzoom === maxzoom) setMaxzoom(VECTOR_MAXZOOM);
            preset.current = null;
          }}
          placeholder="https://…"
        />
      </Field>
      <Field id="vt-title" label={t('Title (optional)')}>
        <Input id="vt-title" value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      {mode === 'xyz' && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{t('Source layers to draw')}</legend>
          {rows.map((r, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input
                aria-label={t('Source layer name')}
                placeholder={t('source-layer name')}
                value={r.id}
                className="h-8 min-w-0 flex-1 text-sm"
                onChange={(e) =>
                  setRows(rows.map((x, j) => (j === i ? { ...x, id: e.target.value } : x)))
                }
              />
              <select
                aria-label={t('Draw as')}
                className={selectClass}
                value={r.type}
                onChange={(e) =>
                  setRows(
                    rows.map((x, j) =>
                      j === i ? { ...x, type: e.target.value as InnerRow['type'] } : x,
                    ),
                  )
                }
              >
                <option value="fill">{t('polygons')}</option>
                <option value="line">{t('lines')}</option>
                <option value="circle">{t('points')}</option>
              </select>
            </div>
          ))}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setRows([...rows, { id: '', type: 'line' }])}
          >
            {t('+ Source layer')}
          </Button>
          <Field id="vt-maxzoom" label={t('Max zoom of the tiles')}>
            <Input
              id="vt-maxzoom"
              type="number"
              min={0}
              max={24}
              value={maxzoom}
              onChange={(e) => setMaxzoom(Number(e.target.value))}
            />
          </Field>
        </fieldset>
      )}
      <Button type="submit" loading={busy} disabled={!url.trim()}>
        {t('Add layer')}
      </Button>
      <ExampleData
        formats={[mode === 'xyz' ? 'vector-xyz' : mode]}
        onUse={(ex, name) => {
          setError(null);
          setUrl(ex.url);
          fillTitle(name);
          preset.current = ex;
          if (ex.rows) setRows(ex.rows);
          if (ex.maxzoom) setMaxzoom(ex.maxzoom);
        }}
      />
    </Form>
  );
}

function ServiceLayerPicker({
  layers,
  selected,
  onToggle,
  multiple,
  wms,
}: {
  layers: ServiceLayer[];
  selected: string[];
  onToggle: (name: string) => void;
  multiple: boolean;
  /** WMS: style choice and legend preview for the selected layers. */
  wms?: {
    url: string;
    version: string;
    styles: Record<string, string>;
    onStyle: (layer: string, style: string) => void;
  };
}) {
  const { t } = useTranslation();
  return (
    <ul
      className="max-h-56 space-y-1 overflow-y-auto rounded-md border border-slate-200 p-2"
      aria-label={t('Layers of the service')}
    >
      {layers.map((l) => (
        <li key={l.name}>
          <label className="flex items-start gap-2 text-sm">
            <input
              type={multiple ? 'checkbox' : 'radio'}
              name="service-layer"
              className="mt-1"
              checked={selected.includes(l.name)}
              onChange={() => onToggle(l.name)}
            />
            <span className="min-w-0">
              <span className="block truncate">{l.title}</span>
              {l.title !== l.name && (
                <span className="block truncate font-mono text-xs text-slate-500">{l.name}</span>
              )}
            </span>
          </label>
          {wms && selected.includes(l.name) && <WmsLayerExtras layer={l} wms={wms} />}
        </li>
      ))}
    </ul>
  );
}

/** A selected WMS layer: its style (when there are several) and legend preview. */
function WmsLayerExtras({
  layer,
  wms,
}: {
  layer: ServiceLayer;
  wms: NonNullable<Parameters<typeof ServiceLayerPicker>[0]['wms']>;
}) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  const style = wms.styles[layer.name] ?? '';
  const legend = serviceLegendUrl(wms.url, wms.version, layer, style || undefined);
  useEffect(() => setFailed(false), [legend]);
  const styles = layer.styles ?? [];
  return (
    <div className="ml-6 mt-1 space-y-1">
      {styles.length > 1 && (
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <span className="shrink-0">{t('Style')}</span>
          <select
            className={cn(selectClass, 'h-7 py-0 text-xs')}
            value={style}
            onChange={(e) => wms.onStyle(layer.name, e.target.value)}
            aria-label={t('Style of {{title}}', { title: layer.title })}
          >
            <option value="">{t('Default')}</option>
            {styles.map((s) => (
              <option key={s.name} value={s.name}>
                {s.title}
              </option>
            ))}
          </select>
        </label>
      )}
      {!failed && (
        <img
          src={legend}
          alt={t('Legend of {{title}}', { title: layer.title })}
          loading="lazy"
          className="max-h-24 max-w-full rounded-sm bg-white"
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}

/** GeoZarr and COG: read what the data holds, then choose what to draw. */
function RasterDataForm({ format, onDone }: { format: RasterFormat; onDone: () => void }) {
  const { t } = useTranslation();
  const { busy, error, setError, run } = useAdder(onDone);
  const [url, setUrl] = useState('');
  const { title, setTitle, fillTitle, dropFilledTitle } = useTitle();
  const [data, setData] = useState<RasterDataset | null>(null);
  const [view, setView] = useState<RasterView>({ variables: [] });
  const [loading, setLoading] = useState(false);
  const typed = useRef('');
  const cog = format === 'cog';
  /** Another address: what was read from the last one is void. */
  const changeUrl = (value: string) => {
    typed.current = value;
    setUrl(value);
    setData(null);
  };

  const discover = async () => {
    setLoading(true);
    setError(null);
    try {
      const ds = await rasterDataset(format, url);
      if (typed.current !== url) return; // the address changed while it loaded
      setData(ds);
      const names = ds.variables.map((v) => v.name);
      setView(ds.natural ?? { variables: defaultVariables('ramp', names) });
    } catch (e) {
      if (typed.current === url) setError(errorText(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Form
      error={error}
      onSubmit={() =>
        data ? void run(() => rasterSource(format, data, view, title)) : void discover()
      }
    >
      <Field
        id="z-url"
        label={cog ? t('GeoTIFF / COG address') : t('GeoZarr address')}
        hint={
          cog
            ? t(
                'A GeoTIFF (.tif), ideally cloud-optimized (COG). It needs a coordinate system. Large files without tiles cannot be read. The server must allow cross-origin range requests.',
              )
            : t(
                'A Zarr version 3 store, group or array with GeoZarr metadata. The server must allow cross-origin range requests.',
              )
        }
      >
        <Input
          id="z-url"
          required
          value={url}
          onChange={(e) => {
            changeUrl(e.target.value);
            dropFilledTitle();
          }}
          placeholder={cog ? 'https://example.org/image.tif' : 'https://example.org/data.zarr'}
        />
      </Field>
      {data && (
        <>
          {!data.variables.length && (
            <Alert tone="info">
              {t('This store does not list its variables: type the name of the one to draw.')}
            </Alert>
          )}
          <RasterVariables
            idPrefix="z"
            format={format}
            data={data}
            value={view}
            onChange={setView}
            disabled={busy}
          />
          {data.approximate && <ApproximateNote />}
          <Field id="z-title" label={t('Title (optional)')}>
            <Input id="z-title" value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
        </>
      )}
      <Button
        type="submit"
        loading={busy || loading}
        disabled={!url.trim() || (!!data && view.variables.some((v) => !v))}
      >
        {data ? t('Add layer') : cog ? t('Read the file') : t('List variables')}
      </Button>
      <ExampleData
        formats={[format]}
        onUse={(ex, name) => {
          setError(null);
          changeUrl(ex.url);
          fillTitle(name);
        }}
      />
    </Form>
  );
}

function RasterTab({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const { busy, error, setError, run } = useAdder(onDone);
  const [mode, setMode] = useState<'wms' | 'arcgis-map' | 'xyz' | RasterFormat>('wms');
  const [url, setUrl] = useState('');
  const { title, setTitle, fillTitle, dropFilledTitle } = useTitle();
  const [tileSize, setTileSize] = useState(256);
  const [maxzoom, setMaxzoom] = useState(RASTER_MAXZOOM);
  /** The example in use: its layer is picked once the layers are listed. */
  const preset = useRef<DataExample | null>(null);
  const [caps, setCaps] = useState<{ version: string; layers: ServiceLayer[] } | null>(null);
  const [arcgis, setArcgis] = useState<ArcgisService | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [styles, setStyles] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  /** What was read from the last address is void. */
  const forget = () => {
    setCaps(null);
    setArcgis(null);
  };

  const discover = async () => {
    setLoading(true);
    setError(null);
    forget();
    try {
      if (mode === 'arcgis-map') {
        const s = await arcgisService(url, 'map');
        setArcgis(s);
        const wanted = s.layers.find((l) => l.name === preset.current?.layer);
        setPicked(wanted ? [wanted.name] : s.initial);
        return;
      }
      const c = await wmsCapabilities(url);
      setCaps(c);
      setStyles({});
      const first = c.layers.find((l) => l.name === preset.current?.layer) ?? c.layers[0];
      setPicked(first ? [first.name] : []);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  };

  const submit = () => {
    if (mode === 'xyz') return void run(() => rasterXyz(url, { title, tileSize, maxzoom }));
    if (arcgis) return void run(() => arcgisMapSource(arcgis, picked, { title }));
    if (!caps) return void discover();
    void run(() =>
      wmsSource(
        url,
        caps.version,
        caps.layers.filter((l) => picked.includes(l.name)),
        { title, styles },
      ),
    );
  };

  const modes = (
    <Segmented
      value={mode}
      onChange={(m) => {
        setMode(m);
        forget();
        setError(null);
      }}
      options={[
        { value: 'wms', label: 'WMS' },
        { value: 'arcgis-map', label: 'ArcGIS MapServer' },
        { value: 'xyz', label: t('XYZ tiles') },
        { value: 'geozarr', label: 'GeoZarr' },
        { value: 'cog', label: 'GeoTIFF / COG' },
      ]}
      label={t('Raster source')}
    />
  );
  if (isRasterFormat(mode)) {
    return (
      <div className="space-y-3">
        {modes}
        <RasterDataForm key={mode} format={mode} onDone={onDone} />
      </div>
    );
  }

  const toggle = (n: string) =>
    setPicked(picked.includes(n) ? picked.filter((x) => x !== n) : [...picked, n]);
  const read = caps ?? arcgis;
  return (
    <Form error={error} onSubmit={submit}>
      {modes}
      <Field
        id="r-url"
        label={
          mode === 'wms'
            ? t('WMS address')
            : mode === 'xyz'
              ? t('Tile URL template')
              : t('Service address')
        }
        hint={
          mode === 'wms'
            ? t('The service address (GetCapabilities is read from it).')
            : mode === 'xyz'
              ? t('With {z}, {x} and {y} (or {bbox-epsg-3857}).')
              : t(
                  'The address of the MapServer or of one of its layers. A token in it is saved in the map.',
                )
        }
      >
        <Input
          id="r-url"
          required
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            forget();
            if (preset.current?.maxzoom === maxzoom) setMaxzoom(RASTER_MAXZOOM);
            preset.current = null;
            dropFilledTitle();
          }}
          placeholder="https://…"
        />
      </Field>
      {mode === 'xyz' && (
        <>
          <Field id="r-size" label={t('Tile size (px)')}>
            <select
              id="r-size"
              className={selectClass}
              value={tileSize}
              onChange={(e) => setTileSize(Number(e.target.value))}
            >
              <option value={256}>256</option>
              <option value={512}>512</option>
            </select>
          </Field>
          <Field id="r-maxzoom" label={t('Max zoom of the tiles')}>
            <Input
              id="r-maxzoom"
              type="number"
              min={0}
              max={24}
              value={maxzoom}
              onChange={(e) => setMaxzoom(Number(e.target.value))}
            />
          </Field>
        </>
      )}
      {caps && (
        <ServiceLayerPicker
          layers={caps.layers}
          selected={picked}
          multiple
          onToggle={toggle}
          wms={{
            url,
            version: caps.version,
            styles,
            onStyle: (layer, style) => setStyles({ ...styles, [layer]: style }),
          }}
        />
      )}
      {arcgis &&
        (arcgis.tiles ? (
          <Alert tone="info">
            {t('This service is ready-made tiles: all its layers are drawn together.')}
          </Alert>
        ) : (
          <ServiceLayerPicker layers={arcgis.layers} selected={picked} multiple onToggle={toggle} />
        ))}
      {(mode === 'xyz' || read) && (
        <Field id="r-title" label={t('Title (optional)')}>
          <Input id="r-title" value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
      )}
      <Button
        type="submit"
        loading={busy || loading}
        disabled={!url.trim() || (!!read && !arcgis?.tiles && !picked.length)}
      >
        {mode !== 'xyz' && !read ? t('List layers') : t('Add layer')}
      </Button>
      <ExampleData
        formats={[mode === 'xyz' ? 'raster-xyz' : mode]}
        onUse={(ex, name) => {
          setError(null);
          setUrl(ex.url);
          forget();
          fillTitle(name);
          preset.current = ex;
          if (ex.maxzoom) {
            setMaxzoom(ex.maxzoom);
            setTileSize(256);
          }
        }}
      />
    </Form>
  );
}

function FeaturesTab({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const { busy, error, setError, run } = useAdder(onDone);
  const [mode, setMode] = useState<'ogcapi' | 'wfs' | 'arcgis-feature'>('ogcapi');
  const [url, setUrl] = useState('');
  const [layers, setLayers] = useState<(ServiceLayer | OgcCollection)[] | null>(null);
  const [arcgis, setArcgis] = useState<ArcgisService | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [limit, setLimit] = useState(DEFAULT_FEATURE_LIMIT);
  /** The layer an example is about, picked once the layers are listed. */
  const wanted = useRef<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);

  const discover = async () => {
    setLoading(true);
    setError(null);
    setLayers(null);
    try {
      const service = mode === 'arcgis-feature' ? await arcgisService(url, 'features') : null;
      const list =
        service?.layers ??
        (mode === 'ogcapi' ? await ogcCollections(url) : (await wfsCapabilities(url)).layers);
      setArcgis(service);
      setLayers(list);
      const first = wanted.current ?? service?.initial[0];
      setPicked((list.find((l) => l.name === first) ?? list[0])?.name ?? null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  };

  const submit = () => {
    const layer = layers?.find((l) => l.name === picked);
    if (!layer) return void discover();
    if (mode === 'arcgis-feature') {
      const from = arcgis?.layers.find((l) => l.name === picked);
      if (!arcgis || !from) return;
      let result: ArcgisFeatures | null = null;
      return void run(
        async () => (result = await arcgisFeatureSource(arcgis, from, limit)).added,
        () => result && announceLimit(result),
      );
    }
    void run(() =>
      mode === 'ogcapi'
        ? ogcSource(url, layer as OgcCollection, limit)
        : wfsSource(url, layer, limit),
    );
  };

  return (
    <Form error={error} onSubmit={submit}>
      <Segmented
        value={mode}
        onChange={(m) => {
          setMode(m);
          setLayers(null);
        }}
        options={[
          { value: 'ogcapi', label: 'OGC API Features' },
          { value: 'wfs', label: 'WFS' },
          { value: 'arcgis-feature', label: 'ArcGIS FeatureServer' },
        ]}
        label={t('Feature service')}
      />
      <Field
        id="f-url"
        label={t('Service address')}
        hint={
          mode === 'ogcapi'
            ? t('The landing page, /collections, or one collection.')
            : mode === 'wfs'
              ? t('The WFS address (GetCapabilities is read from it). Needs GeoJSON output.')
              : t(
                  'The address of the FeatureServer (or MapServer) or of one of its layers. A token in it is saved in the map.',
                )
        }
      >
        <Input
          id="f-url"
          required
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            setLayers(null);
            wanted.current = undefined;
          }}
          placeholder="https://…"
        />
      </Field>
      {layers && (
        <>
          <ServiceLayerPicker
            layers={layers}
            selected={picked ? [picked] : []}
            multiple={false}
            onToggle={setPicked}
          />
          <Field
            id="f-limit"
            label={t('Maximum features')}
            hint={t('Features are loaded once, up to this number.')}
          >
            <Input
              id="f-limit"
              type="number"
              min={1}
              max={100000}
              value={limit}
              onChange={(e) => setLimit(Math.max(1, Number(e.target.value) || 1))}
            />
          </Field>
        </>
      )}
      <Button type="submit" loading={busy || loading} disabled={!url.trim()}>
        {layers ? t('Add layer') : t('List layers')}
      </Button>
      <ExampleData
        formats={[mode]}
        onUse={(ex) => {
          setError(null);
          setUrl(ex.url);
          setLayers(null);
          wanted.current = ex.layer;
        }}
      />
    </Form>
  );
}

export function AddLayerDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState('geojson');
  const done = () => onOpenChange(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t('Add a layer')}
        description={t('Data is read by your browser: services must allow cross-origin requests.')}
        className="max-w-xl"
      >
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="mb-4 flex-wrap">
            <TabsTrigger value="geojson">{t('Vector files')}</TabsTrigger>
            <TabsTrigger value="vector">{t('Vector tiles')}</TabsTrigger>
            <TabsTrigger value="raster">{t('Raster / WMS')}</TabsTrigger>
            <TabsTrigger value="features">{t('Feature services')}</TabsTrigger>
          </TabsList>
          <TabsContent value="geojson">
            <VectorFileTab onDone={done} />
          </TabsContent>
          <TabsContent value="vector">
            <VectorTab onDone={done} />
          </TabsContent>
          <TabsContent value="raster">
            <RasterTab onDone={done} />
          </TabsContent>
          <TabsContent value="features">
            <FeaturesTab onDone={done} />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
