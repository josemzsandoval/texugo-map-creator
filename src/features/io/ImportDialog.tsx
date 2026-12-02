/** Open a map document: a file, pasted JSON, or a URL. Validated before it replaces the map. */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogContent } from '@/components/ui/Dialog';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Segmented } from '@/components/ui/Segmented';
import { toast } from '@/components/ui/toastStore';
import { mapMetaOf } from '@/document/meta';
import { parseDocument, type ValidationResult } from '@/document/validate';
import { useComposer } from '@/features/composer/composerSlice';

/** Largest document accepted (inline GeoJSON can make files big). */
const MAX_BYTES = 50 * 1024 * 1024;

export function ImportDialog({
  open,
  onOpenChange,
  dirty,
  onLoaded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The current map has changes that were not exported. */
  dirty: boolean;
  /** Called after the document has replaced the map. */
  onLoaded?: () => void;
}) {
  const { t } = useTranslation();
  const load = useComposer((s) => s.loadDocument);
  const [mode, setMode] = useState<'file' | 'paste' | 'url'>('file');
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ValidationResult | null>(null);

  const reset = () => {
    setResult(null);
    setBusy(false);
  };

  const check = (raw: string) => {
    const r = parseDocument(raw);
    setResult(r);
    return r;
  };

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_BYTES) {
      setResult({ style: null, errors: [t('The file is larger than 50 MB.')], warnings: [] });
      return;
    }
    check(await file.text());
  };

  const fetchUrl = async () => {
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch(new URL(url.trim(), location.href).href);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      check(await res.text());
    } catch (e) {
      setResult({
        style: null,
        errors: [
          t('Could not load the URL: {{error}}', {
            error: e instanceof Error ? e.message : String(e),
          }),
        ],
        warnings: [],
      });
    } finally {
      setBusy(false);
    }
  };

  const apply = () => {
    if (!result?.style) return;
    load(result.style);
    toast({
      title: t('Map loaded'),
      description: mapMetaOf(result.style).title ?? undefined,
      tone: 'success',
    });
    onOpenChange(false);
    reset();
    onLoaded?.();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) reset();
      }}
    >
      <DialogContent
        title={t('Open a map')}
        description={t('A Texugo Map Creator file or any MapLibre style JSON (version 8).')}
        className="max-w-xl"
      >
        <div className="space-y-3">
          <Segmented
            label={t('Open from')}
            value={mode}
            onChange={(m) => {
              setMode(m);
              setResult(null);
            }}
            options={[
              { value: 'file', label: t('File') },
              { value: 'paste', label: t('Paste') },
              { value: 'url', label: 'URL' },
            ]}
          />
          {mode === 'file' && (
            <Field id="import-file" label={t('JSON file')}>
              <Input
                id="import-file"
                type="file"
                accept=".json,application/json"
                onChange={(e) => void readFile(e.target.files?.[0])}
              />
            </Field>
          )}
          {mode === 'paste' && (
            <div className="space-y-2">
              <textarea
                aria-label={t('Map JSON')}
                value={text}
                rows={10}
                spellCheck={false}
                onChange={(e) => {
                  setText(e.target.value);
                  setResult(null);
                }}
                placeholder='{ "version": 8, "sources": {}, "layers": [] }'
                className="block w-full rounded-md border border-slate-300 px-2 py-1.5 font-mono text-xs focus:border-focus focus:outline-none focus:ring-1 focus:ring-focus"
              />
              <Button
                size="sm"
                variant="secondary"
                disabled={!text.trim()}
                onClick={() => check(text)}
              >
                {t('Check')}
              </Button>
            </div>
          )}
          {mode === 'url' && (
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <Field id="import-url" label={t('Style URL')}>
                  <Input
                    id="import-url"
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://…/style.json"
                  />
                </Field>
              </div>
              <Button
                variant="secondary"
                loading={busy}
                disabled={!url.trim()}
                onClick={() => void fetchUrl()}
              >
                {t('Load')}
              </Button>
            </div>
          )}

          {result && result.errors.length > 0 && (
            <Alert tone="error" title={t('The document is not valid')}>
              <ul
                className="max-h-48 list-disc space-y-0.5 overflow-y-auto pl-4 text-xs"
                data-testid="import-errors"
              >
                {result.errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </Alert>
          )}
          {result && result.warnings.length > 0 && (
            <Alert tone="info">
              <ul className="list-disc space-y-0.5 pl-4 text-xs" data-testid="import-warnings">
                {result.warnings.map((w, i) => (
                  <li key={i}>{t(w)}</li>
                ))}
              </ul>
            </Alert>
          )}
          {result?.style && (
            <div className="space-y-2">
              <p className="text-sm text-slate-700">
                {t('Ready: {{layers}} style layers, {{deck}} deck.gl layers.', {
                  layers: result.style.layers.length,
                  deck: mapMetaOf(result.style).deck?.length ?? 0,
                })}
              </p>
              {dirty && (
                <p className="text-xs text-amber-700">
                  {t('The current map has changes that were not exported; they will be replaced.')}
                </p>
              )}
              <Button onClick={apply}>{t('Open this map')}</Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
