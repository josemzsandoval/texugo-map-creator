/**
 * A group of mutually exclusive options (WAI-ARIA radio group pattern): one Tab stop
 * (the checked option), arrow keys move and select, Home/End jump to the ends,
 * disabled options are skipped. Each caller keeps its own look via `itemClassName`.
 */
import { useRef, type KeyboardEvent, type ReactNode } from 'react';

import { cn } from './cn';
import { focusRing } from './focus';

export interface RadioOption<T extends string> {
  value: T;
  label: ReactNode;
  /** Accessible name when `label` isn't text (icons, swatches). */
  ariaLabel?: string;
  title?: string;
  disabled?: boolean;
}

/** How a change was made: keyboard arrows only move the choice; clicks may do more. */
export type RadioSource = 'pointer' | 'keyboard';

export function RadioGroup<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
  itemClassName,
  columns,
  disabled = false,
}: {
  label: string;
  /** The checked value; none is checked when it matches no option. */
  value: T | null;
  options: RadioOption<T>[];
  onChange: (value: T, source: RadioSource) => void;
  className?: string;
  itemClassName: (checked: boolean, option: RadioOption<T>) => string;
  /** Grids: ↑/↓ move by a row of this many options (default: like ←/→). */
  columns?: number;
  disabled?: boolean;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const n = options.length;
  const enabled = (i: number) => !disabled && !options[i]?.disabled;
  const checked = options.findIndex((o) => o.value === value);
  const tabStop =
    checked >= 0 && enabled(checked) ? checked : options.findIndex((_, i) => enabled(i));

  /** The next enabled option `step` away (wrapping), or `from`. */
  const next = (from: number, step: number) => {
    for (let k = 1; k <= n; k++) {
      const i = (((from + step * k) % n) + n) % n;
      if (enabled(i)) return i;
    }
    return from;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const row = columns ?? 1;
    let to: number | null = null;
    if (e.key === 'ArrowRight') to = next(i, 1);
    else if (e.key === 'ArrowLeft') to = next(i, -1);
    else if (e.key === 'ArrowDown') to = next(i, row);
    else if (e.key === 'ArrowUp') to = next(i, -row);
    else if (e.key === 'Home') to = next(-1, 1);
    else if (e.key === 'End') to = next(n, -1);
    if (to === null) return;
    e.preventDefault();
    const o = options[to];
    if (!o || to === i) return;
    refs.current[to]?.focus();
    onChange(o.value, 'keyboard');
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      className={className}
    >
      {options.map((o, i) => {
        const on = i === checked;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={o.ariaLabel}
            title={o.title}
            disabled={!enabled(i)}
            tabIndex={i === tabStop ? 0 : -1}
            onClick={() => onChange(o.value, 'pointer')}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(focusRing, itemClassName(on, o))}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
