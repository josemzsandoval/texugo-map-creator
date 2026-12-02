import { useTranslation } from 'react-i18next';

import type { CSSProperties } from 'react';

import { cn } from '@/components/ui/cn';
import type { VectorStyleLayer as DataStyleLayer } from '@/map/types';

import { legendFor, swatchLook, type LegendShape, type SwatchLook } from './legend';
import { withAlpha } from './stroke';

/** A single-colour icon (its image as a mask) painted in `color`. */
export function TintedIcon({
  src,
  color,
  size,
  className,
  testId,
}: {
  src: string;
  color: string;
  size: number;
  className?: string;
  testId?: string;
}) {
  const mask = `url("${src.replace(/"/g, '%22')}") center / contain no-repeat`;
  const style: CSSProperties = {
    width: size,
    height: size,
    backgroundColor: color,
    mask,
    WebkitMask: mask,
  };
  return (
    <span
      aria-hidden="true"
      className={cn('inline-block shrink-0', className)}
      style={style}
      data-testid={testId}
      data-src={src}
    />
  );
}

export function Swatch({
  shape,
  color,
  size,
  look,
  image,
  tint = false,
  className,
}: {
  shape: LegendShape;
  color: string;
  /** circle radius in px (graduated size) */
  size?: number;
  look?: SwatchLook;
  /** An image point symbol (its URL): drawn instead of the shape. */
  image?: string;
  /** The image is a single-colour icon drawn in `color`. */
  tint?: boolean;
  className?: string;
}) {
  if (image) {
    const d = size ? Math.max(8, Math.min(24, size * 2)) : 18;
    return (
      <span
        className={cn('inline-flex w-6 shrink-0 items-center justify-center', className)}
        aria-hidden="true"
      >
        {tint ? (
          <TintedIcon src={image} color={color} size={d} testId="legend-image" />
        ) : (
          <img
            src={image}
            alt=""
            className="object-contain"
            style={{ width: d, height: d }}
            data-testid="legend-image"
          />
        )}
      </span>
    );
  }
  const background = withAlpha(color, look?.fillOpacity ?? 1);
  const border = look?.stroke
    ? `${Math.min(3, Math.max(1, look.stroke.width))}px solid ${withAlpha(look.stroke.color, look.stroke.opacity)}`
    : undefined;
  if (shape === 'circle') {
    const d = size ? Math.max(4, Math.min(20, size * 2)) : 12;
    return (
      <span
        className={cn('inline-flex w-5 shrink-0 items-center justify-center', className)}
        aria-hidden="true"
      >
        <span
          className={cn('inline-block rounded-full', !border && 'ring-1 ring-black/15')}
          style={{ background, border, width: d, height: d, boxSizing: 'border-box' }}
        />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-block w-5 shrink-0',
        !border && 'ring-1 ring-black/10',
        shape === 'line' ? 'h-1 rounded-sm' : 'h-3 rounded-sm',
        className,
      )}
      style={{ background, border, boxSizing: 'border-box' }}
    />
  );
}

/** The legend for one style layer, drawn from its renderer. */
export function LegendPreview({
  styleLayer,
  labels,
  compact = false,
}: {
  styleLayer: DataStyleLayer;
  /** field name → label (from /fields) */
  labels?: Record<string, string | null | undefined>;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const legend = legendFor(styleLayer);
  const look = swatchLook(styleLayer);
  if (legend.kind === 'single') {
    return compact ? null : (
      <div className="flex items-center gap-2 text-xs text-slate-600" data-testid="legend">
        <Swatch
          shape={legend.shape}
          color={legend.color}
          look={look}
          image={legend.image}
          tint={legend.tint}
        />{' '}
        {t('All features')}
      </div>
    );
  }
  const fieldLabel = labels?.[legend.field] || legend.field;
  if (legend.kind === 'gradient') {
    return (
      <div className="text-xs text-slate-600" data-testid="legend">
        <div className="mb-1 font-medium text-slate-700">{fieldLabel}</div>
        <div
          className="h-3 w-full rounded-sm ring-1 ring-black/10"
          style={{ background: `linear-gradient(90deg, ${legend.colors.join(', ')})` }}
        />
        <div className="mt-0.5 flex justify-between tabular-nums">
          <span>{legend.min}</span>
          <span>{legend.max}</span>
        </div>
      </div>
    );
  }
  return (
    <div className="text-xs text-slate-600" data-testid="legend">
      <div className="mb-1 font-medium text-slate-700">{fieldLabel}</div>
      <ul className="space-y-0.5">
        {legend.items.map((it, i) => (
          <li key={`${i}:${it.label}`} className="flex items-center gap-2">
            <Swatch
              shape={legend.shape}
              color={it.color}
              size={it.size}
              look={look}
              image={it.image}
              tint={it.tint}
            />
            <span className="truncate tabular-nums">{it.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
