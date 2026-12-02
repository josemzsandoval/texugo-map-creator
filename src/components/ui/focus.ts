import { cn } from './cn';

/**
 * Shared interaction classes. Every focusable control also gets a focus outline from
 * the base layer (src/index.css); components that draw their own ring use `focusRing`.
 */

/** The keyboard focus ring (replaces the base outline). */
export const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus';

/**
 * Small icon buttons (layer rows): 44 × 44 px on phones, compact (icon + 4 px) from
 * `md` up, where a mouse is the norm.
 */
export const iconButton =
  'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded md:h-auto md:w-auto md:p-1';

/** An option of a pill-style radio group (Renderer, point symbol). */
export function pillItem(checked: boolean): string {
  return cn(
    'rounded px-2 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-50',
    checked ? 'bg-surface font-medium shadow-sm' : 'text-slate-600 hover:text-slate-900',
  );
}
