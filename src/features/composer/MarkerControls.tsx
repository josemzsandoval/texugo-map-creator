import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import i18n from '@/i18n';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { pillItem } from '@/components/ui/focus';
import { RadioGroup } from '@/components/ui/RadioGroup';
import { Spinner } from '@/components/ui/Spinner';
import { Switch } from '@/components/ui/Switch';
import type { VectorStyleLayer as DataStyleLayer, PointMarker } from '@/map/types';
import { fontGisName, iconLabel, isFontGisUrl } from '@/symbology/fontGis';
import { TintedIcon } from '@/symbology/LegendPreview';
import {
  DEFAULT_HALO,
  DEFAULT_MARKER_SIZE,
  isTinted,
  MARKER_FORMATS,
  markerOf,
  markerSrc,
  publicImageUrl,
  MAX_MARKER_SIZE,
  MIN_MARKER_SIZE,
  previewColor,
  withCompatibleCategoryImages,
  withMarker,
} from '@/symbology/markers';
import { rendererOf } from '@/symbology/renderers';

import { checkMarker, type MarkerStatus } from './api';
import { useComposer } from './composerSlice';
import { IconPicker } from './IconPicker';
import { ColorInput, NumberInput, Row, TransparencyInput } from './SymbologyEditor';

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

type SymbolKind = 'circle' | 'icon' | 'image';

/** An 8 px SDF holds about 3 px of halo around a 24 px icon (MAX_HALO_PER_PX). */
const MAX_HALO_WIDTH = 4;

/** The symbol of a point layer: a circle, an icon from the library or an image URL. */
export function PointSymbolSection({ styleLayer }: { styleLayer: DataStyleLayer }) {
  const { t } = useTranslation();
  const update = useComposer((s) => s.updateLayer);
  const marker = markerOf(styleLayer);
  const current: SymbolKind = !marker ? 'circle' : isTinted(marker) ? 'icon' : 'image';
  const [wanted, setWanted] = useState<SymbolKind>(current);
  const [picking, setPicking] = useState(false);
  // Circle follows the layer; icon/image can be chosen before the marker exists.
  const kind: SymbolKind = wanted === 'circle' ? current : wanted;
  // A marker of the other kind isn't shown in this mode (it's about to be replaced).
  const shown = marker && current === kind ? marker : null;
  const r = rendererOf(styleLayer);
  const sizeByClass = r.type === 'graduated' && !!r.size;

  const patch = (p: Partial<PointMarker>) =>
    update(styleLayer.id, (l) => {
      const m = markerOf(l);
      return m ? withMarker(l, { ...m, ...p }) : l;
    });
  const setUrl = (url: string) =>
    update(styleLayer.id, (l) => {
      const m = markerOf(l);
      const next = withMarker(l, { ...(m ?? { size: DEFAULT_MARKER_SIZE }), url });
      return withCompatibleCategoryImages(next, isFontGisUrl(url));
    });
  const halo = shown?.halo === undefined ? DEFAULT_HALO : shown.halo;
  const labels: Record<SymbolKind, string> = {
    circle: t('Circle'),
    icon: t('Icon'),
    image: t('Image URL'),
  };
  const color = previewColor(styleLayer);

  return (
    <div className="space-y-2">
      <RadioGroup
        label={t('Point symbol')}
        value={kind}
        options={(['circle', 'icon', 'image'] as const).map((k) => ({
          value: k,
          label: labels[k],
        }))}
        onChange={(k, source) => {
          setWanted(k);
          if (k === 'circle' && marker) update(styleLayer.id, (l) => withMarker(l, null));
          // Arrow keys only move the choice; a click (or Space/Enter) opens the library.
          if (k === 'icon' && !isTinted(marker) && source === 'pointer') setPicking(true);
        }}
        className="grid grid-cols-3 gap-1 rounded-md bg-slate-100 p-1"
        itemClassName={pillItem}
      />
      {kind === 'icon' && (
        <div className="flex items-center gap-2" data-testid="icon-controls">
          {shown && (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-slate-200">
              <TintedIcon
                src={markerSrc(shown.url)}
                color={color}
                size={24}
                testId="icon-preview"
              />
            </span>
          )}
          <span className="min-w-0 flex-1 truncate text-sm text-slate-700">
            {shown ? iconLabel(fontGisName(shown.url) ?? '') : t('No icon chosen yet')}
          </span>
          <Button size="sm" variant="secondary" onClick={() => setPicking(true)}>
            {shown ? t('Change…') : t('Choose icon…')}
          </Button>
          <IconPicker
            open={picking}
            onOpenChange={setPicking}
            value={shown?.url ?? ''}
            color={color}
            onPick={setUrl}
          />
        </div>
      )}
      {kind === 'image' && (
        <div className="space-y-2" data-testid="marker-controls">
          <MarkerUrlField
            id="sym-marker-url"
            label={t('Image address (URL)')}
            value={shown?.url ?? ''}
            onValid={setUrl}
          />
          {!shown && (
            <p className="text-xs text-slate-500">
              {t(
                'A public image on the internet ({{formats}}). The server must allow cross-origin use; the image is checked before it is used.',
                { formats: MARKER_FORMATS.join(', ') },
              )}
            </p>
          )}
        </div>
      )}
      {shown && (
        <div className="space-y-2">
          {!sizeByClass && (
            <Row label={t('Size (px)')} htmlFor="sym-marker-size">
              <NumberInput
                id="sym-marker-size"
                label={t('Image size')}
                value={shown.size}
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
              value={shown.rotate ?? 0}
              min={-180}
              max={180}
              step={5}
              onChange={(rotate) => patch({ rotate })}
            />
          </Row>
          <Row label={kind === 'icon' ? t('Icon') : t('Image')} htmlFor="sym-marker-transparency">
            <TransparencyInput
              id="sym-marker-transparency"
              label={t('Image transparency')}
              opacity={shown.opacity ?? 1}
              onChange={(opacity) => patch({ opacity })}
            />
          </Row>
          {kind === 'icon' && (
            <Row label={t('Halo')} htmlFor="sym-marker-halo">
              <Switch
                checked={!!halo && halo.width > 0}
                onCheckedChange={(v) => patch({ halo: v ? DEFAULT_HALO : null })}
                aria-label={t('Draw a halo around the icon')}
              />
              {halo && halo.width > 0 && (
                <>
                  <ColorInput
                    label={t('Halo colour')}
                    value={halo.color}
                    onChange={(c) => patch({ halo: { ...halo, color: c } })}
                  />
                  <NumberInput
                    id="sym-marker-halo"
                    label={t('Halo width')}
                    value={halo.width}
                    min={0.5}
                    max={MAX_HALO_WIDTH}
                    step={0.5}
                    onChange={(width) => patch({ halo: { ...halo, width } })}
                  />
                </>
              )}
            </Row>
          )}
          <Row label={t('Overlap')}>
            <label className="flex items-center gap-2 text-sm">
              <Switch
                checked={shown.allow_overlap ?? true}
                onCheckedChange={(v) => patch({ allow_overlap: v })}
                aria-label={t('Show overlapping symbols')}
              />
              {(shown.allow_overlap ?? true) ? t('Show all') : t('Hide overlapping')}
            </label>
          </Row>
          {r.type === 'categorized' && (
            <p className="text-xs text-slate-500">
              {kind === 'icon'
                ? t(
                    'The icon takes the colours of the renderer above; categories can have their own icon.',
                  )
                : t('Categories can have their own image (Renderer above); others use this one.')}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
