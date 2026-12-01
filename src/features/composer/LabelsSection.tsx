import { useTranslation } from 'react-i18next';

import type { LayerField } from '@/data/fields';
import { Switch } from '@/components/ui/Switch';
import type { VectorStyleLayer as DataStyleLayer } from '@/map/types';
import { DEFAULT_LABEL, labelOf, MAX_HALO_WIDTH, withLabel } from '@/symbology/labels';

import { useComposer } from './composerSlice';
import { LabelPlacementControls } from './LabelPlacementControls';
import {
  ColorInput,
  NumberInput,
  Row,
  Section,
  selectClass,
  TransparencyInput,
} from './SymbologyEditor';

/**
 * Labels drawn by MapLibre (a derived `<id>__label` symbol layer). For other fonts,
 * outlines or backgrounds, a deck.gl Text layer can label the same source.
 */
export function LabelsSection({
  styleLayer,
  fields,
  onAddDeckText,
}: {
  styleLayer: DataStyleLayer;
  fields: LayerField[];
  /** Add a deck.gl Text layer on this layer's source (GeoJSON sources only). */
  onAddDeckText?: () => void;
}) {
  const { t } = useTranslation();
  const update = useComposer((s) => s.updateLayer);
  const sl = styleLayer;
  const label = labelOf(sl);
  const usable = fields.filter((f) => f.type !== 'other');

  const set = (patch: Partial<NonNullable<typeof label>> | null) =>
    update(sl.id, (l) => {
      if (patch === null) return withLabel(l, null);
      const base = labelOf(l) ?? { ...DEFAULT_LABEL, field: usable[0]?.name ?? '' };
      return withLabel(l, { ...base, ...patch });
    });

  return (
    <Section title={t('Labels')}>
      <>
        <Row label={t('Show labels')}>
          <Switch
            checked={!!label}
            aria-label={t('Show labels')}
            disabled={!usable.length}
            onCheckedChange={(on) => set(on ? {} : null)}
          />
        </Row>
        {label && (
          <>
            <Row label={t('Field')} htmlFor="label-field">
              <select
                id="label-field"
                className={selectClass}
                value={label.field}
                onChange={(e) => set({ field: e.target.value })}
              >
                {usable.map((f) => (
                  <option key={f.name} value={f.name}>
                    {f.label || f.name}
                  </option>
                ))}
              </select>
            </Row>
            <Row label={t('Size')} htmlFor="label-size">
              <input
                id="label-size"
                type="range"
                min={8}
                max={24}
                value={label.size}
                onChange={(e) => set({ size: Number(e.target.value) })}
                className="h-1 min-w-0 flex-1 accent-brand-600"
              />
              <span className="w-9 text-right text-xs tabular-nums">{label.size}px</span>
            </Row>
            <Row label={t('Text')} htmlFor="label-transparency">
              <ColorInput
                label={t('Label colour')}
                value={label.color}
                onChange={(c) => set({ color: c })}
              />
              <TransparencyInput
                id="label-transparency"
                label={t('Label transparency')}
                opacity={label.opacity ?? 1}
                onChange={(o) => set({ opacity: o })}
              />
            </Row>
            <Row label={t('Halo')} htmlFor="halo-transparency">
              <ColorInput
                label={t('Halo colour')}
                value={label.halo}
                onChange={(c) => set({ halo: c })}
              />
              <TransparencyInput
                id="halo-transparency"
                label={t('Halo transparency')}
                opacity={label.halo_opacity ?? 1}
                onChange={(o) => set({ halo_opacity: o })}
              />
            </Row>
            <Row label={t('Halo (px)')} htmlFor="halo-width">
              <NumberInput
                id="halo-width"
                label={t('Halo width')}
                value={label.halo_width ?? (DEFAULT_LABEL.halo_width as number)}
                min={0}
                max={MAX_HALO_WIDTH}
                step={0.2}
                onChange={(v) => set({ halo_width: v })}
              />
            </Row>
            <LabelPlacementControls type={sl.type} label={label} set={set} />
          </>
        )}
      </>
      {onAddDeckText && (
        <p className="text-xs text-slate-500">
          {t('Need other fonts, outlines or backgrounds?')}{' '}
          <button
            type="button"
            className="font-medium text-brand-700 underline"
            onClick={onAddDeckText}
          >
            {t('Add a deck.gl Text layer')}
          </button>
        </p>
      )}
    </Section>
  );
}
