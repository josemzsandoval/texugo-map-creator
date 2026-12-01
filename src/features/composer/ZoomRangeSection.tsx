import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { DataStyleLayer } from '@/map/types';
import {
  hasZoomRange,
  inZoomRange,
  MAX_ZOOM,
  MIN_ZOOM,
  withZoomRange,
  zoomRangeOf,
  type ZoomRange,
} from '@/map/zoomRange';

import { useComposer } from './composerSlice';
import { NumberInput, Row, Section } from './SymbologyEditor';

const round1 = (z: number) => Math.round(z * 10) / 10;

/**
 * Min/max zoom inputs with "Use current". Min is inclusive, max is not
 * (MapLibre's rule): "min 10, max 16" shows from zoom 10 up to just below 16.
 * Empty = no limit.
 */
export function ZoomRangeFields({
  range,
  onChange,
  idPrefix,
  subject,
}: {
  range: ZoomRange;
  onChange: (next: ZoomRange) => void;
  idPrefix: string;
  /** What the range applies to (status line and accessible names). */
  subject: 'layer' | 'labels';
}) {
  const { t } = useTranslation();
  const zoom = useComposer((s) => s.view.zoom);
  const [error, setError] = useState<string | null>(null);

  const set = (next: ZoomRange) => {
    if (next.min !== null && next.max !== null && next.min >= next.max) {
      setError('The minimum zoom must be lower than the maximum zoom.');
      return;
    }
    setError(null);
    onChange(next);
  };

  const current = round1(zoom);
  const visibleNow = inZoomRange(range, zoom);

  return (
    <>
      <Row label={t('Min zoom')} htmlFor={`${idPrefix}-min`}>
        <NumberInput
          id={`${idPrefix}-min`}
          label={subject === 'labels' ? t('Label minimum zoom') : t('Minimum zoom')}
          value={range.min ?? MIN_ZOOM}
          min={MIN_ZOOM}
          max={MAX_ZOOM}
          step={0.5}
          onChange={(v) => set({ ...range, min: v > MIN_ZOOM ? v : null })}
        />
        <button
          type="button"
          className="shrink-0 text-xs text-brand-700 hover:underline"
          onClick={() => set({ ...range, min: current > MIN_ZOOM ? current : null })}
        >
          {t('Use current')}
        </button>
      </Row>
      <Row label={t('Max zoom')} htmlFor={`${idPrefix}-max`}>
        <NumberInput
          id={`${idPrefix}-max`}
          label={subject === 'labels' ? t('Label maximum zoom') : t('Maximum zoom')}
          value={range.max ?? MAX_ZOOM}
          min={MIN_ZOOM}
          max={MAX_ZOOM}
          step={0.5}
          onChange={(v) => set({ ...range, max: v < MAX_ZOOM ? v : null })}
        />
        <button
          type="button"
          className="shrink-0 text-xs text-brand-700 hover:underline"
          onClick={() => set({ ...range, max: current < MAX_ZOOM ? current : null })}
        >
          {t('Use current')}
        </button>
      </Row>
      {error && (
        <p className="text-xs text-red-600" role="alert">
          {error}
        </p>
      )}
      <p className="text-xs text-slate-500" data-testid={`${idPrefix}-status`}>
        {subject === 'labels'
          ? visibleNow
            ? t('Current zoom {{zoom}}: labels are shown.', { zoom: current })
            : t('Current zoom {{zoom}}: labels are hidden at this zoom.', { zoom: current })
          : visibleNow
            ? t('Current zoom {{zoom}}: the layer is shown.', { zoom: current })
            : t('Current zoom {{zoom}}: the layer is hidden at this zoom.', {
                zoom: current,
              })}{' '}
        {hasZoomRange(range) ? (
          <button
            type="button"
            className="text-brand-700 hover:underline"
            onClick={() => set({ min: null, max: null })}
          >
            {t('Remove the limits')}
          </button>
        ) : subject === 'labels' ? (
          t('No limits: labels are shown at every zoom.')
        ) : (
          t('No limits: the layer is shown at every zoom.')
        )}
      </p>
    </>
  );
}

/** Scale dependency: the zoom levels a layer is drawn at. */
export function ZoomRangeSection({ styleLayer }: { styleLayer: DataStyleLayer }) {
  const { t } = useTranslation();
  const update = useComposer((s) => s.updateLayer);
  return (
    <Section title={t('Visible range')}>
      <ZoomRangeFields
        idPrefix="zoom"
        subject="layer"
        range={zoomRangeOf(styleLayer)}
        onChange={(next) => update(styleLayer.id, (l) => withZoomRange(l, next))}
      />
    </Section>
  );
}
