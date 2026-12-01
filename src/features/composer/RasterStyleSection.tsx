import { useTranslation } from 'react-i18next';

import { tKey } from '@/i18n';
import { Button } from '@/components/ui/Button';
import type { DataStyleLayer, RasterSettings } from '@/map/types';

import { useComposer } from './composerSlice';
import { RASTER_DEFAULTS, rasterOf, withRaster, withRasterSetting } from './rasterSettings';
import { Row, Section, selectClass } from './SymbologyEditor';

type NumericKey = Exclude<keyof RasterSettings, 'raster-resampling'>;

const SLIDERS: { key: NumericKey; min: number; max: number; step: number; label: string }[] = [
  { key: 'raster-brightness-min', min: 0, max: 1, step: 0.05, label: tKey('Darkest') },
  { key: 'raster-brightness-max', min: 0, max: 1, step: 0.05, label: tKey('Brightest') },
  { key: 'raster-contrast', min: -1, max: 1, step: 0.05, label: tKey('Contrast') },
  { key: 'raster-saturation', min: -1, max: 1, step: 0.05, label: tKey('Saturation') },
  { key: 'raster-hue-rotate', min: 0, max: 360, step: 5, label: tKey('Hue rotation') },
];

/**
 * Raster tiles and WMS images are drawn as served, with MapLibre's raster adjustments
 * (brightness range, contrast, saturation, hue, resampling). Opacity is the layer
 * list's slider, like every other layer.
 */
export function RasterStyleSection({ styleLayer }: { styleLayer: DataStyleLayer }) {
  const { t } = useTranslation();
  const update = useComposer((s) => s.updateLayer);
  const settings = rasterOf(styleLayer);
  const set = <K extends keyof RasterSettings>(key: K, value: RasterSettings[K]) =>
    update<DataStyleLayer>(styleLayer.id, (l) =>
      withRaster(l, withRasterSetting(rasterOf(l), key, value)),
    );

  return (
    <Section title={t('Image')}>
      {SLIDERS.map((s) => {
        const value = settings?.[s.key] ?? RASTER_DEFAULTS[s.key];
        const id = `raster-${s.key}`;
        return (
          <Row key={s.key} label={t(s.label)} htmlFor={id}>
            <input
              id={id}
              type="range"
              min={s.min}
              max={s.max}
              step={s.step}
              value={value}
              onChange={(e) => set(s.key, Number(e.target.value))}
              className="h-1 min-w-0 flex-1 accent-brand-600"
            />
            <span className="w-10 shrink-0 text-right text-xs tabular-nums text-slate-600">
              {s.key === 'raster-hue-rotate' ? `${value}°` : value.toFixed(2)}
            </span>
          </Row>
        );
      })}
      <Row label={t('Resampling')} htmlFor="raster-resampling">
        <select
          id="raster-resampling"
          className={selectClass}
          value={settings?.['raster-resampling'] ?? 'linear'}
          onChange={(e) =>
            set('raster-resampling', e.target.value === 'nearest' ? 'nearest' : 'linear')
          }
        >
          <option value="linear">{t('Smooth (linear)')}</option>
          <option value="nearest">{t('Sharp pixels (nearest)')}</option>
        </select>
      </Row>
      <div className="pt-1">
        <Button
          size="sm"
          variant="secondary"
          disabled={!settings}
          onClick={() => update<DataStyleLayer>(styleLayer.id, (l) => withRaster(l, null))}
        >
          {t('Reset image settings')}
        </Button>
      </div>
    </Section>
  );
}
