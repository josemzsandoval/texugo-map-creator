import { XCircle } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import i18n from '@/i18n';
import type { LayerField } from '@/data/fields';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { Dialog, DialogContent } from '@/components/ui/Dialog';
import { Spinner } from '@/components/ui/Spinner';
import { toast } from '@/components/ui/toastStore';
import type { VectorStyleLayer as DataStyleLayer } from '@/map/types';
import { LegendPreview } from '@/symbology/LegendPreview';
import { markerSrc } from '@/symbology/markers';
import {
  applySymbology,
  exportSymbology,
  fileMarkerUrls,
  geometryOf,
  MAX_SYMBOLOGY_FILE_BYTES,
  parseSymbologyFile,
  SYMBOLOGY_SCHEMA_PATH,
  symbologyFileName,
  type SymbologyFile,
  type SymbologyGeometry,
} from '@/symbology/symbologyFile';

import { checkMarker } from './api';
import { useComposer } from './composerSlice';
import { slugify } from './styleModel';

function geometryName(g: SymbologyGeometry): string {
  return g === 'point' ? i18n.t('points') : g === 'line' ? i18n.t('lines') : i18n.t('polygons');
}

function rendererName(r: SymbologyFile['symbology']['renderer']): string {
  if (r.type === 'graduated') return i18n.t('Graduated by {{field}}', { field: r.field });
  if (r.type === 'categorized') return i18n.t('Categorized by {{field}}', { field: r.field });
  return i18n.t('Simple');
}

/** Absolute URL of the JSON Schema, so editors can validate exported files. */
function schemaUrl(): string {
  try {
    return new URL(import.meta.env.BASE_URL + SYMBOLOGY_SCHEMA_PATH, window.location.origin).href;
  } catch {
    return SYMBOLOGY_SCHEMA_PATH;
  }
}

function readText(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsText(file);
  });
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Pretty-printed JSON when the text parses, else the text unchanged. */
function formatJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2) + '\n';
  } catch {
    return text;
  }
}

type ImageCheck = { state: 'checking' } | { state: 'ok' } | { state: 'failed'; message: string };

/**
 * Check that the browser can load the image URLs of an imported file, a moment after the JSON stops changing. Results are kept per URL while the dialog is open.
 */
function useImageChecks(urls: string[]): Record<string, ImageCheck> {
  const [results, setResults] = useState<Record<string, ImageCheck>>({});
  const done = useRef(results);
  done.current = results;
  const key = JSON.stringify(urls);
  useEffect(() => {
    const todo = (JSON.parse(key) as string[]).filter((u) => !done.current[u]);
    if (!todo.length) return;
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      setResults((r) => ({
        ...r,
        ...Object.fromEntries(todo.map((u) => [u, { state: 'checking' }])),
      }));
      for (const url of todo) {
        checkMarker(url, { signal: ctl.signal })
          .then((st) => {
            if (ctl.signal.aborted) return;
            const res: ImageCheck =
              st.state === 'ok'
                ? { state: 'ok' }
                : {
                    state: 'failed',
                    message: st.message ?? i18n.t('This image cannot be used.'),
                  };
            setResults((r) => ({ ...r, [url]: res }));
          })
          .catch((e: unknown) => {
            if (ctl.signal.aborted) return;
            const message =
              e instanceof Error ? e.message : i18n.t('The image could not be checked. Try again.');
            setResults((r) => ({ ...r, [url]: { state: 'failed', message } }));
          });
      }
    }, 400);
    return () => {
      clearTimeout(timer);
      ctl.abort();
      // Unfinished checks start again next time.
      setResults((r) =>
        Object.fromEntries(Object.entries(r).filter(([, c]) => c.state !== 'checking')),
      );
    };
  }, [key]);
  return results;
}

function ImageChecks({ urls, results }: { urls: string[]; results: Record<string, ImageCheck> }) {
  const { t } = useTranslation();
  return (
    <section className="space-y-1" data-testid="image-checks">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        {t('Symbol images')}
      </h3>
      <ul className="space-y-1 text-xs">
        {urls.map((url) => {
          const c = results[url] ?? { state: 'checking' };
          return (
            <li key={url} className="flex items-center gap-2" data-state={c.state}>
              {c.state === 'ok' ? (
                <img src={markerSrc(url)} alt="" className="h-5 w-5 shrink-0 object-contain" />
              ) : c.state === 'checking' ? (
                <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                  <Spinner className="h-3.5 w-3.5" />
                </span>
              ) : (
                <XCircle aria-hidden className="h-5 w-5 shrink-0 text-red-600" />
              )}
              <span className="min-w-0 flex-1 truncate font-mono" title={url}>
                {url}
              </span>
              <span
                className={cn(
                  'shrink-0',
                  c.state === 'ok'
                    ? 'text-emerald-700'
                    : c.state === 'failed'
                      ? 'text-red-600'
                      : 'text-slate-500',
                )}
              >
                {c.state === 'ok'
                  ? t('Public image')
                  : c.state === 'failed'
                    ? c.message
                    : t('Checking…')}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The open dialog: the file name, its JSON as loaded, and the JSON being edited. */
interface Draft {
  mode: 'export' | 'import';
  name: string;
  original: string;
  text: string;
}

function Summary({ file }: { file: SymbologyFile }) {
  const { t } = useTranslation();
  const s = file.symbology;
  const zoom = s.zoom_range;
  const rows: [string, ReactNode][] = [
    [t('Geometry'), geometryName(file.source.geometry)],
    [t('Renderer'), rendererName(s.renderer)],
    [t('Labels'), s.label ? s.label.field : t('None')],
    [
      t('Visible range'),
      zoom.min === null && zoom.max === null
        ? t('All zooms')
        : `${zoom.min ?? 0} – ${zoom.max ?? 24}`,
    ],
    [t('Filter'), s.filter ? <code className="break-all">{s.filter.cql2_text}</code> : t('None')],
  ];
  if (file.source.title) rows.unshift([t('Exported from'), file.source.title]);
  return (
    <dl
      className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm"
      data-testid="symbology-summary"
    >
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-slate-500">{k}</dt>
          <dd className="min-w-0 text-slate-900">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** How the layer looks: one legend, or the current and imported ones side by side. */
function StylePreview({
  before,
  after,
  labels,
}: {
  before: DataStyleLayer;
  after?: DataStyleLayer;
  labels: Record<string, string>;
}) {
  const { t } = useTranslation();
  const panel = (title: string, sl: DataStyleLayer, testId: string) => (
    <figure className="min-w-0 rounded-md border border-slate-200 p-3" data-testid={testId}>
      <figcaption className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
        {title}
      </figcaption>
      <LegendPreview styleLayer={sl} labels={labels} />
    </figure>
  );
  return after ? (
    <div className="grid gap-3 sm:grid-cols-2">
      {panel(t('Current style'), before, 'preview-before')}
      {panel(t('After import'), after, 'preview-after')}
    </div>
  ) : (
    panel(t('Legend'), before, 'preview-before')
  );
}

function JsonEditor({
  text,
  original,
  invalid,
  onChange,
}: {
  text: string;
  original: string;
  invalid: boolean;
  onChange: (text: string) => void;
}) {
  const { t } = useTranslation();
  const edited = text !== original;
  const link =
    'text-brand-700 hover:underline disabled:cursor-default disabled:text-slate-400 disabled:no-underline';
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-3 text-xs">
        <label htmlFor="symbology-json" className="font-medium text-slate-700">
          {t('Style JSON')}
        </label>
        {edited && <span className="text-amber-700">{t('Edited')}</span>}
        <span className="flex-1" />
        <button
          type="button"
          className={link}
          disabled={invalid}
          onClick={() => onChange(formatJson(text))}
        >
          {t('Reformat')}
        </button>
        <button
          type="button"
          className={link}
          disabled={!edited}
          onClick={() => onChange(original)}
        >
          {t('Discard edits')}
        </button>
      </div>
      <textarea
        id="symbology-json"
        data-testid="symbology-json"
        value={text}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        aria-invalid={invalid}
        rows={16}
        className={cn(
          'block w-full resize-y rounded-md border bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-800',
          'focus:outline-none focus:ring-1',
          invalid
            ? 'border-red-300 focus:border-red-500 focus:ring-red-500'
            : 'border-slate-200 focus:border-focus focus:ring-focus',
        )}
      />
    </div>
  );
}

/**
 * Export the layer's symbology to a JSON file, or import one onto it. Both open
 * a JSON editor first; the summary, legends and checks follow the edited JSON.
 */
export function SymbologyFileActions({
  styleLayer,
  title,
  fields,
}: {
  styleLayer: DataStyleLayer;
  title: string;
  /** The layer's fields; import waits for them (filter and missing-field checks). */
  fields: LayerField[] | undefined;
}) {
  const { t } = useTranslation();
  const update = useComposer((s) => s.updateLayer);
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const info = useMemo(() => (fields ?? []).map((f) => ({ name: f.name, type: f.type })), [fields]);
  const labels = Object.fromEntries((fields ?? []).map((f) => [f.name, f.label || f.name]));

  // Checks and previews follow the JSON as it's typed (files are at most 1 MB).
  const text = draft?.text ?? null;
  const parsed = useMemo(() => (text === null ? null : parseSymbologyFile(text)), [text]);
  const check = useMemo(
    () => (parsed?.ok ? applySymbology(styleLayer, parsed.file, info) : null),
    [parsed, styleLayer, info],
  );
  const valid = !!parsed?.ok;
  const sameGeometry = parsed?.ok && parsed.file.source.geometry === geometryOf(styleLayer.type);
  // Importing: every image URL must load as an image first.
  const imageUrls = useMemo(
    () =>
      draft?.mode === 'import' && parsed?.ok && sameGeometry ? fileMarkerUrls(parsed.file) : [],
    [draft?.mode, parsed, sameGeometry],
  );
  const imageChecks = useImageChecks(imageUrls);
  const imagesOk = imageUrls.every((u) => imageChecks[u]?.state === 'ok');

  const openExport = () => {
    setError(null);
    const file = exportSymbology(styleLayer, title, { schemaUrl: schemaUrl() });
    const json = JSON.stringify(file, null, 2) + '\n';
    setDraft({
      mode: 'export',
      name: symbologyFileName(slugify(title)),
      original: json,
      text: json,
    });
  };

  const openImport = async (picked: File) => {
    setError(null);
    if (picked.size > MAX_SYMBOLOGY_FILE_BYTES) {
      setError(t('This file is too large to be a symbology file.'));
      return;
    }
    let raw: string;
    try {
      raw = await readText(picked);
    } catch {
      setError(t('The file could not be read.'));
      return;
    }
    const json = formatJson(raw);
    setDraft({ mode: 'import', name: picked.name, original: json, text: json });
  };

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast({ title: t('Copied to the clipboard'), tone: 'success' });
    } catch {
      toast({ title: t('Could not copy to the clipboard'), tone: 'error' });
    }
  };

  const confirmImport = (d: Draft) => {
    const p = parseSymbologyFile(d.text);
    if (!p.ok) return;
    // One store update = a single undo step.
    const result = applySymbology(styleLayer, p.file, info);
    if (!result.ok) return;
    update(styleLayer.id, () => result.layer);
    setDraft(null);
    const notes: string[] = [];
    if (result.missingFields.length) {
      notes.push(
        t('Fields not in this layer: {{fields}}. Check the style.', {
          fields: result.missingFields.join(', '),
        }),
      );
    }
    if (result.filterSkipped) notes.push(t("The file's filter was not applied."));
    toast({
      title: t('Style imported from {{name}}', { name: d.name }),
      description: notes.join(' ') || undefined,
      tone: notes.length ? 'info' : 'success',
    });
  };

  const exporting = draft?.mode === 'export';

  return (
    <div className="space-y-2" data-testid="symbology-file">
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" className="flex-1" onClick={openExport}>
          {t('Export style')}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          className="flex-1"
          disabled={!fields}
          title={t('Apply a style from a .json file to this layer')}
          onClick={() => input.current?.click()}
        >
          {t('Import style…')}
        </Button>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          className="hidden"
          aria-label={t('Symbology file to import')}
          onChange={(e) => {
            const f = e.target.files?.[0];
            // Reset, so the same file can be picked again.
            e.target.value = '';
            if (f) void openImport(f);
          }}
        />
      </div>
      {error && <Alert tone="error">{error}</Alert>}

      <Dialog open={!!draft} onOpenChange={(o) => !o && setDraft(null)}>
        {draft && (
          <DialogContent
            className="max-h-[calc(100vh-2rem)] max-w-3xl overflow-y-auto"
            title={exporting ? t('Export style') : t('Import style')}
            description={
              exporting
                ? t('The style of {{title}}, saved as {{name}}. You can edit the JSON first.', {
                    title,
                    name: draft.name,
                  })
                : t('{{name}} will replace the style of {{title}}. You can edit the JSON first.', {
                    name: draft.name,
                    title,
                  })
            }
          >
            <div className="space-y-4">
              {parsed && !parsed.ok && (
                <Alert
                  tone="error"
                  title={
                    exporting
                      ? t('This JSON is not a valid style.')
                      : t("This file can't be imported.")
                  }
                >
                  <ul className="list-disc space-y-0.5 pl-4 text-xs">
                    {parsed.errors.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                </Alert>
              )}
              {!exporting && check && !check.ok && (
                <Alert tone="error">
                  {t('This style is for {{file}}, but this layer has {{layer}}.', {
                    file: geometryName(check.error.file),
                    layer: geometryName(check.error.layer),
                  })}
                </Alert>
              )}
              {!exporting &&
                check?.ok &&
                (check.missingFields.length > 0 || check.filterSkipped) && (
                  <Alert tone="warning">
                    {check.missingFields.length > 0 &&
                      t('Fields not in this layer: {{fields}}. Check the style.', {
                        fields: check.missingFields.join(', '),
                      })}{' '}
                    {check.filterSkipped && t("The file's filter was not applied.")}
                  </Alert>
                )}
              {parsed?.ok && <Summary file={parsed.file} />}
              {imageUrls.length > 0 && <ImageChecks urls={imageUrls} results={imageChecks} />}
              {check?.ok &&
                (exporting ? (
                  // The legend of the style being saved, edits included.
                  <StylePreview before={check.layer} labels={labels} />
                ) : (
                  <StylePreview before={styleLayer} after={check.layer} labels={labels} />
                ))}
              <JsonEditor
                text={draft.text}
                original={draft.original}
                invalid={!valid}
                onChange={(text) => setDraft({ ...draft, text })}
              />
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setDraft(null)}>
                  {t('Cancel')}
                </Button>
                {exporting ? (
                  <>
                    <Button
                      variant="secondary"
                      disabled={!valid}
                      onClick={() => void copy(draft.text)}
                    >
                      {t('Copy')}
                    </Button>
                    <Button
                      disabled={!valid}
                      onClick={() => {
                        download(draft.name, draft.text);
                        setDraft(null);
                      }}
                    >
                      {t('Download')}
                    </Button>
                  </>
                ) : (
                  <Button
                    disabled={!sameGeometry || !imagesOk}
                    title={!imagesOk ? t('Waiting for the symbol images to be checked') : undefined}
                    onClick={() => confirmImport(draft)}
                  >
                    {t('Apply style')}
                  </Button>
                )}
              </div>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
