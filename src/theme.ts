/**
 * Light / dark mode. The choice is kept in this browser (localStorage); with no
 * choice the system setting wins. `dark` on <html> switches the palette (src/theme.css);
 * public/theme-init.js applies it before the first paint.
 */
import { useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';

const KEY = 'texugo-map-creator.theme';
const listeners = new Set<() => void>();

function saved(): Theme | null {
  try {
    const v = window.localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

function systemDark(): MediaQueryList | null {
  return typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;
}

export function currentTheme(): Theme {
  return saved() ?? (systemDark()?.matches ? 'dark' : 'light');
}

function apply(): void {
  document.documentElement.classList.toggle('dark', currentTheme() === 'dark');
  for (const l of listeners) l();
}

export function setTheme(theme: Theme): void {
  try {
    window.localStorage.setItem(KEY, theme);
  } catch {
    /* storage blocked: applies to this page only */
  }
  document.documentElement.classList.toggle('dark', theme === 'dark');
  for (const l of listeners) l();
}

/** Follow system changes while the user hasn't picked a theme. */
systemDark()?.addEventListener?.('change', () => {
  if (!saved()) apply();
});

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useTheme(): [Theme, (t: Theme) => void] {
  const theme = useSyncExternalStore(subscribe, () =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  );
  return [theme, setTheme];
}
