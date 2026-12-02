import { useRef, useState, type ComponentPropsWithoutRef, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from './cn';

/** Narrowest width (px) on desktop; also the default. */
const MIN_WIDTH = 320;
/** Never take more than this share of the window, whatever the content wants. */
const MAX_VIEWPORT_SHARE = 0.6;
const KEY_STEP = 16;
const STORAGE_KEY = 'texugo.sidePanelWidth';

function readStoredWidth(): number {
  try {
    const n = Number(localStorage.getItem(STORAGE_KEY));
    return Number.isFinite(n) && n >= MIN_WIDTH ? n : MIN_WIDTH;
  } catch {
    return MIN_WIDTH;
  }
}

function storeWidth(w: number) {
  try {
    localStorage.setItem(STORAGE_KEY, String(w));
  } catch {
    // Private mode or blocked storage: the width just isn't remembered.
  }
}

/**
 * Right-hand side panel whose left edge can be dragged (desktop only). It can
 * grow only up to the width its content needs, so the user can get rid of the
 * horizontal scroll bar but not stretch the panel beyond that. Double-click the
 * edge to fit the content exactly.
 */
export function ResizablePanel({
  className,
  children,
  ...rest
}: ComponentPropsWithoutRef<'aside'>) {
  const { t } = useTranslation();
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(readStoredWidth);
  // Transient drag state: kept in a ref so dragging doesn't re-render the panel's content.
  const drag = useRef<{ startX: number; startW: number; max: number; w: number } | null>(null);

  const applyWidth = (w: number) => outerRef.current?.style.setProperty('--panel-w', `${w}px`);

  /** Width the content needs: measured with the panel at its minimum, then restored. */
  const maxWidth = (current: number) => {
    const inner = innerRef.current;
    if (!inner) return current;
    applyWidth(MIN_WIDTH);
    const chrome = inner.offsetWidth - inner.clientWidth; // border + vertical scroll bar
    const needed = Math.ceil(inner.scrollWidth + chrome);
    applyWidth(current);
    const cap = Math.max(MIN_WIDTH, Math.floor(window.innerWidth * MAX_VIEWPORT_SHARE));
    return Math.max(MIN_WIDTH, Math.min(needed, cap));
  };

  const commit = (w: number) => {
    applyWidth(w);
    setWidth(w);
    storeWidth(w);
  };

  const clamp = (w: number, max: number) => Math.round(Math.min(Math.max(w, MIN_WIDTH), max));

  return (
    <div
      ref={outerRef}
      style={{ '--panel-w': `${width}px` } as CSSProperties}
      className="absolute inset-0 z-20 flex w-full shrink-0 md:relative md:inset-auto md:z-auto md:w-[var(--panel-w)]"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t('Resize the panel')}
        aria-valuemin={MIN_WIDTH}
        aria-valuenow={width}
        title={t('Drag to resize; double-click to fit the content')}
        tabIndex={0}
        className="absolute inset-y-0 -left-1 z-10 hidden w-2 cursor-col-resize touch-none transition-colors hover:bg-focus/30 focus-visible:bg-focus/40 focus-visible:outline-none active:bg-focus/40 md:block"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { startX: e.clientX, startW: width, max: maxWidth(width), w: width };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          d.w = clamp(d.startW + (d.startX - e.clientX), Math.max(d.max, d.startW));
          applyWidth(d.w);
        }}
        onPointerUp={() => {
          const d = drag.current;
          drag.current = null;
          if (d && d.w !== width) commit(d.w);
        }}
        onPointerCancel={() => {
          drag.current = null;
          applyWidth(width);
        }}
        onDoubleClick={() => commit(maxWidth(width))}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
          e.preventDefault();
          const max = Math.max(maxWidth(width), width);
          commit(clamp(width + (e.key === 'ArrowLeft' ? KEY_STEP : -KEY_STEP), max));
        }}
      />
      <aside
        ref={innerRef}
        className={cn('flex w-full min-w-0 flex-col overflow-y-auto', className)}
        {...rest}
      >
        {children}
      </aside>
    </div>
  );
}
