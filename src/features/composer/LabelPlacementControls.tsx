import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { tKey } from '@/i18n';
import { cn } from '@/components/ui/cn';
import { Switch } from '@/components/ui/Switch';
import type { VectorStyleLayer as DataStyleLayer, LabelAnchor, LabelConfig } from '@/map/types';
import { hasZoomRange } from '@/map/zoomRange';
import { labelZoomRange, placementOf } from '@/symbology/labels';

import { NumberInput, Row, selectClass } from './SymbologyEditor';
import { ZoomRangeFields } from './ZoomRangeSection';

/**
 * Where the label sits relative to the feature, as the user sees it, in grid order.
 * MapLibre's text-anchor is the opposite side: a label *above* the point has its
 * *bottom* on the point.
 */
const POSITIONS: { anchor: LabelAnchor; title: string }[] = [
  { anchor: 'bottom-right', title: tKey('Above left') },
  { anchor: 'bottom', title: tKey('Above') },
  { anchor: 'bottom-left', title: tKey('Above right') },
  { anchor: 'right', title: tKey('Left') },
  { anchor: 'center', title: tKey('Centred') },
  { anchor: 'left', title: tKey('Right') },
  { anchor: 'top-right', title: tKey('Below left') },
  { anchor: 'top', title: tKey('Below') },
  { anchor: 'top-left', title: tKey('Below right') },
];

function Group({ title, children, open }: { title: string; children: ReactNode; open?: boolean }) {
  return (
    <details className="group rounded-md border border-slate-200" open={open}>
      <summary className="cursor-pointer select-none px-2 py-1.5 text-xs font-medium text-slate-600">
        {title}
      </summary>
      <div className="space-y-2 px-2 pb-2">{children}</div>
    </details>
  );
}

function Select<T extends string>({
  id,
  value,
  options,
  onChange,
}: {
  id: string;
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <select
      id={id}
      className={selectClass}
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
    >
      {options.map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
  );
}

/** Placement, orientation, text layout and collision options for a label. */
export function LabelPlacementControls({
  type,
  label,
  set,
}: {
  type: DataStyleLayer['type'];
  label: LabelConfig;
  set: (patch: Partial<LabelConfig>) => void;
}) {
  const { t } = useTranslation();
  const p = placementOf(type, label);
  const onPoint = p.placement === 'point';
  const auto = onPoint && p.anchor === 'auto';
  const zoomRange = labelZoomRange(label);

  return (
    <div className="space-y-2" data-testid="label-placement">
      <Group title={t('Placement')} open>
        <Row label={t('Place')} htmlFor="label-placement">
          <Select
            id="label-placement"
            value={p.placement}
            options={[
              ['point', type === 'line' ? t('At a point') : t('On the feature')],
              ['line', type === 'fill' ? t('Along the outline') : t('Along the line (repeated)')],
              [
                'line-center',
                type === 'fill' ? t('Along the outline, once') : t('Along the line, once'),
              ],
            ]}
            onChange={(v) => set({ placement: v })}
          />
        </Row>
        {onPoint && (
          <>
            <Row label={t('Position')}>
              <div
                role="radiogroup"
                aria-label={t('Label position')}
                className={cn('grid grid-cols-3 gap-0.5', auto && 'opacity-40')}
              >
                {POSITIONS.map(({ anchor, title }) => {
                  const on = !auto && p.anchor === anchor;
                  return (
                    <button
                      key={anchor}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      aria-label={t(title)}
                      title={t(title)}
                      disabled={auto}
                      onClick={() => set({ anchor })}
                      className={cn(
                        'flex h-6 w-6 items-center justify-center rounded border',
                        on
                          ? 'border-accent bg-accent'
                          : 'border-slate-300 bg-surface hover:bg-slate-100',
                      )}
                    >
                      {anchor === 'center' ? (
                        <span
                          className={cn(
                            'h-1.5 w-1.5 rounded-full',
                            on ? 'bg-surface' : 'bg-slate-500',
                          )}
                        />
                      ) : (
                        <span
                          className={cn('h-1 w-3 rounded-sm', on ? 'bg-surface' : 'bg-slate-300')}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
              <label className="flex items-center gap-1.5 text-xs text-slate-600">
                <Switch
                  checked={auto}
                  aria-label={t('Automatic position')}
                  onCheckedChange={(on) =>
                    set({ anchor: on ? 'auto' : type === 'circle' ? 'top' : 'center' })
                  }
                />
                {t('Auto')}
              </label>
            </Row>
            {auto && (
              <p className="text-xs text-slate-500">
                {t('Tries several positions around the feature and uses the first one with room.')}
              </p>
            )}
          </>
        )}
        {auto ? (
          <Row label={t('Distance (em)')} htmlFor="label-distance">
            <NumberInput
              id="label-distance"
              label={t('Distance from the feature')}
              value={p.distance}
              min={0}
              max={10}
              step={0.1}
              onChange={(v) => set({ distance: v })}
            />
          </Row>
        ) : (
          <Row label={t('Offset (em)')} htmlFor={onPoint ? 'label-offset-x' : 'label-offset-y'}>
            {onPoint && (
              <NumberInput
                id="label-offset-x"
                label={t('Horizontal offset (right is positive)')}
                value={p.offset[0]}
                min={-10}
                max={10}
                step={0.1}
                onChange={(v) => set({ offset: [v, p.offset[1]] })}
              />
            )}
            <NumberInput
              id="label-offset-y"
              label={t('Vertical offset (down is positive)')}
              value={p.offset[1]}
              min={-10}
              max={10}
              step={0.1}
              onChange={(v) => set({ offset: [p.offset[0], v] })}
            />
            <span className="text-xs text-slate-500">{onPoint ? 'x, y' : 'up/down'}</span>
          </Row>
        )}
        {!onPoint && p.placement === 'line' && (
          <Row label={t('Repeat (px)')} htmlFor="label-spacing">
            <NumberInput
              id="label-spacing"
              label={t('Distance between repeated labels')}
              value={p.spacing}
              min={1}
              max={2000}
              step={10}
              onChange={(v) => set({ spacing: v })}
            />
          </Row>
        )}
      </Group>

      <Group title={t('Orientation')}>
        <Row label={t('Rotation (°)')} htmlFor="label-rotate">
          <NumberInput
            id="label-rotate"
            label={t('Rotation in degrees, clockwise')}
            value={p.rotate}
            min={-360}
            max={360}
            step={5}
            onChange={(v) => set({ rotate: v })}
          />
        </Row>
        <Row label={t('Rotate with')} htmlFor="label-rotation-alignment">
          <Select
            id="label-rotation-alignment"
            value={p.rotation_alignment}
            options={[
              ['auto', onPoint ? t('Auto (screen)') : t('Auto (the line)')],
              ['map', t('The map')],
              ['viewport', t('The screen')],
              ...(onPoint
                ? []
                : [
                    ['viewport-glyph', t('Screen, letter by letter')] as ['viewport-glyph', string],
                  ]),
            ]}
            onChange={(v) => set({ rotation_alignment: v })}
          />
        </Row>
        {!onPoint && (
          <>
            <Row label={t('Keep upright')}>
              <Switch
                checked={p.keep_upright}
                aria-label={t('Keep labels upright')}
                onCheckedChange={(on) => set({ keep_upright: on })}
              />
            </Row>
            <Row label={t('Max bend (°)')} htmlFor="label-max-angle">
              <NumberInput
                id="label-max-angle"
                label={t('Largest angle between letters on a curved line')}
                value={p.max_angle}
                min={0}
                max={180}
                step={5}
                onChange={(v) => set({ max_angle: v })}
              />
            </Row>
          </>
        )}
      </Group>

      <Group title={t('Text layout')}>
        <Row label={t('Alignment')} htmlFor="label-justify">
          <Select
            id="label-justify"
            value={auto ? (label.justify ?? 'auto') : p.justify}
            options={[
              ['auto', t('Auto (by position)')],
              ['left', t('Left')],
              ['center', t('Centre')],
              ['right', t('Right')],
            ]}
            onChange={(v) => set({ justify: v })}
          />
        </Row>
        <Row label={t('Case')} htmlFor="label-transform">
          <Select
            id="label-transform"
            value={p.transform}
            options={[
              ['none', t('As in the data')],
              ['uppercase', 'UPPERCASE'],
              ['lowercase', 'lowercase'],
            ]}
            onChange={(v) => set({ transform: v })}
          />
        </Row>
        <Row label={t('Wrap at (em)')} htmlFor="label-max-width">
          <NumberInput
            id="label-max-width"
            label={t('Wrap width in ems')}
            value={p.max_width}
            min={1}
            max={100}
            step={1}
            onChange={(v) => set({ max_width: v })}
          />
        </Row>
        <Row label={t('Line height')} htmlFor="label-line-height">
          <NumberInput
            id="label-line-height"
            label={t('Line height in ems')}
            value={p.line_height}
            min={0.5}
            max={5}
            step={0.1}
            onChange={(v) => set({ line_height: v })}
          />
        </Row>
        <Row label={t('Spacing (em)')} htmlFor="label-letter-spacing">
          <NumberInput
            id="label-letter-spacing"
            label={t('Letter spacing in ems')}
            value={p.letter_spacing}
            min={-1}
            max={2}
            step={0.05}
            onChange={(v) => set({ letter_spacing: v })}
          />
        </Row>
      </Group>

      <Group title={t('Zoom range')} open={hasZoomRange(zoomRange)}>
        <ZoomRangeFields
          idPrefix="label-zoom"
          subject="labels"
          range={zoomRange}
          onChange={(r) => set({ min_zoom: r.min, max_zoom: r.max })}
        />
        <p className="text-xs text-slate-500">
          {t(
            "Applies inside the layer's visible range: labels never show where the layer is hidden.",
          )}
        </p>
      </Group>

      <Group title={t('Overlap')}>
        <Row label={t('Overlapping')} htmlFor="label-overlap">
          <Select
            id="label-overlap"
            value={p.overlap}
            options={[
              ['never', t('Hide labels that collide')],
              ['always', t('Always show')],
              ['cooperative', t('Show unless they hit other labels')],
            ]}
            onChange={(v) => set({ overlap: v })}
          />
        </Row>
        <Row label={t('Let others cover')}>
          <Switch
            checked={p.ignore_placement}
            aria-label={t('Let other labels overlap these')}
            onCheckedChange={(on) => set({ ignore_placement: on })}
          />
        </Row>
        <Row label={t('Padding (px)')} htmlFor="label-padding">
          <NumberInput
            id="label-padding"
            label={t('Empty space kept around each label')}
            value={p.padding}
            min={0}
            max={50}
            step={1}
            onChange={(v) => set({ padding: v })}
          />
        </Row>
        <Row label={t('Avoid tile edges')}>
          <Switch
            checked={p.avoid_edges}
            aria-label={t('Avoid tile edges')}
            onCheckedChange={(on) => set({ avoid_edges: on })}
          />
        </Row>
      </Group>
    </div>
  );
}
