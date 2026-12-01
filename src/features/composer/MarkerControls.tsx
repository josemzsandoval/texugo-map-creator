import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import i18n from '@/i18n';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { Input } from '@/components/ui/Input';
import { Spinner } from '@/components/ui/Spinner';
import { Switch } from '@/components/ui/Switch';
import type { VectorStyleLayer as DataStyleLayer, PointMarker } from '@/map/types';
import {
  DEFAULT_MARKER_SIZE,
  MARKER_FORMATS,
  markerOf,
  markerSrc,
  publicImageUrl,
  MAX_MARKER_SIZE,
  MIN_MARKER_SIZE,
  withMarker,
} from '@/symbology/markers';
import { rendererOf } from '@/symbology/renderers';

import { checkMarker, type MarkerStatus } from './api';
import { useComposer } from './composerSlice';
import { NumberInput, Row, TransparencyInput } from './SymbologyEditor';

type Check =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'ok'; status: MarkerStatus }
  | { state: 'failed'; message: string };

function describe(st: MarkerStatus): string {
  return st.width && st.height ? `${st.width} × ${st.height}` : i18n.t('Image');
}

function failure(): string {
  return i18n.t('The image could not be checked. Try again.');
}

/**
 * An image URL that is only taken once the browser could load it as an image
 * (the server must allow cross-origin use). `onValid` gets the URL then.
 */
export function MarkerUrlField({
  value,
  onValid,
  label,
  id,
}: {
  /** The URL in use (already checked), or ''. */
  value: string;
  onValid: (url: string) => void;
  label: string;
  id?: string;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(value);
  const [check, setCheck] = useState<Check>({ state: 'idle' });
  const abort = useRef<AbortController | null>(null);

  useEffect(() => setDraft(value), [value]);
  useEffect(() => () => abort.current?.abort(), []);

  const run = async () => {
    const url = publicImageUrl(draft);
    if (!url) return;
    if (url !== draft) setDraft(url);
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    setCheck({ state: 'checking' });
    try {
      const st = await checkMarker(url, { signal: ctl.signal });
      if (ctl.signal.aborted) return;
      if (st.state === 'ok') {
        setCheck({ state: 'ok', status: st });
        onValid(url);
      } else {
        setCheck({ state: 'failed', message: st.message ?? t('This image cannot be used.') });
      }
    } catch {
      if (!ctl.signal.aborted) setCheck({ state: 'failed', message: failure() });
    }
  };

  const shown = check.state === 'ok' ? check.status.url : value;
  const dirty = draft.trim() !== value;

  return (
    <div className="space-y-1.5" data-testid="marker-url">
      <div className="flex items-center gap-2">
        <Input
          id={id}
          type="url"
          inputMode="url"
          placeholder="https://…/symbol.svg"
          value={draft}
          aria-label={label}
          aria-invalid={check.state === 'failed'}
          className="h-8 min-w-0 flex-1 text-xs"
          onChange={(e) => {
            setDraft(e.target.value);
            if (check.state !== 'checking') setCheck({ state: 'idle' });
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void run();
            }
          }}
        />
        <Button
          size="sm"
          variant="secondary"
          disabled={
            !draft.trim() ||
            check.state === 'checking' ||
            (!dirty && !!value && check.state !== 'failed')
          }
          onClick={() => void run()}
        >
          {check.state === 'checking' ? <Spinner className="h-3.5 w-3.5" /> : t('Check')}
        </Button>
      </div>
      <div className="flex items-center gap-2 text-xs" role="status" aria-live="polite">
        {shown && !dirty && check.state !== 'failed' && (
          <img
            src={markerSrc(shown)}
            alt={t('Symbol image')}
            className="h-8 w-8 shrink-0 rounded border border-slate-200 bg-[repeating-conic-gradient(#f1f5f9_0_25%,#fff_0_50%)] bg-[length:8px_8px] object-contain p-0.5"
          />
        )}
        {check.state === 'checking' && (
          <span className="text-slate-500">{t('Checking that the image is public…')}</span>
        )}
        {check.state === 'ok' && (
          <span className="text-emerald-700">
            {t('Public image, ready to use')} · {describe(check.status)}
          </span>
        )}
        {check.state === 'failed' && <span className="text-red-600">{check.message}</span>}
        {check.state === 'idle' && dirty && draft.trim() && (
          <span className="text-slate-500">{t('Check the address to use it.')}</span>
        )}
      </div>
    </div>
  );
}

/** The symbol of a point layer: a circle, or an image from a public URL. */
export function PointSymbolSection({ styleLayer }: { styleLayer: DataStyleLayer }) {
  const { t } = useTranslation();
  const update = useComposer((s) => s.updateLayer);
  const marker = markerOf(styleLayer);
  const [wantImage, setWantImage] = useState(!!marker);
  const image = !!marker || wantImage;
  const r = rendererOf(styleLayer);
  const sizeByClass = r.type === 'graduated' && !!r.size;

  const patch = (p: Partial<PointMarker>) =>
    update(styleLayer.id, (l) => {
      const m = markerOf(l);
      return m ? withMarker(l, { ...m, ...p }) : l;
    });

  return (
    <div className="space-y-2">
      <div
        role="radiogroup"
        aria-label={t('Point symbol')}
        className="grid grid-cols-2 gap-1 rounded-md bg-slate-100 p-1"
      >
        {(['circle', 'image'] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            role="radio"
            aria-checked={image === (kind === 'image')}
            onClick={() => {
              if (kind === 'circle') {
                setWantImage(false);
                if (marker) update(styleLayer.id, (l) => withMarker(l, null));
              } else {
                setWantImage(true);
              }
            }}
            className={cn(
              'rounded px-2 py-1 text-sm',
              image === (kind === 'image')
                ? 'bg-surface font-medium shadow-sm'
                : 'text-slate-600 hover:text-slate-900',
            )}
          >
            {kind === 'circle' ? t('Circle') : t('Image')}
          </button>
        ))}
      </div>
      {image && (
        <div className="space-y-2" data-testid="marker-controls">
          <MarkerUrlField
            id="sym-marker-url"
            label={t('Image address (URL)')}
            value={marker?.url ?? ''}
            onValid={(url) =>
              update(styleLayer.id, (l) => {
                const m = markerOf(l);
                return withMarker(l, { ...(m ?? { size: DEFAULT_MARKER_SIZE }), url });
              })
            }
          />
          {!marker && (
            <p className="text-xs text-slate-500">
              {t(
                'A public image on the internet ({{formats}}). The server must allow cross-origin use; the image is checked before it is used.',
                { formats: MARKER_FORMATS.join(', ') },
              )}
            </p>
          )}
          {marker && (
            <>
              {!sizeByClass && (
                <Row label={t('Size (px)')} htmlFor="sym-marker-size">
                  <NumberInput
                    id="sym-marker-size"
                    label={t('Image size')}
                    value={marker.size}
                    min={MIN_MARKER_SIZE}
                    max={MAX_MARKER_SIZE}
                    step={1}
                    onChange={(size) => patch({ size })}
                  />
                </Row>
              )}
              <Row label={t('Rotation (°)')} htmlFor="sym-marker-rotate">
                <NumberInput
                  id="sym-marker-rotate"
                  label={t('Image rotation')}
                  value={marker.rotate ?? 0}
                  min={-180}
                  max={180}
                  step={5}
                  onChange={(rotate) => patch({ rotate })}
                />
              </Row>
              <Row label={t('Image')} htmlFor="sym-marker-transparency">
                <TransparencyInput
                  id="sym-marker-transparency"
                  label={t('Image transparency')}
                  opacity={marker.opacity ?? 1}
                  onChange={(opacity) => patch({ opacity })}
                />
              </Row>
              <Row label={t('Overlap')}>
                <label className="flex items-center gap-2 text-sm">
                  <Switch
                    checked={marker.allow_overlap ?? true}
                    onCheckedChange={(v) => patch({ allow_overlap: v })}
                    aria-label={t('Show overlapping symbols')}
                  />
                  {(marker.allow_overlap ?? true) ? t('Show all') : t('Hide overlapping')}
                </label>
              </Row>
              {r.type === 'categorized' && (
                <p className="text-xs text-slate-500">
                  {t('Categories can have their own image (Renderer above); others use this one.')}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
