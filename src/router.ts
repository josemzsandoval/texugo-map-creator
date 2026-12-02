/**
 * Three pages, chosen by the URL hash: the home page (`#/` or no hash), the map editor
 * (`#/map`) and the documentation (`#/docs`). A hash works on any static host and keeps
 * the page open on reload.
 */
import { useSyncExternalStore } from 'react';

export type Route = 'home' | 'map' | 'docs';

const HASH: Record<Route, string> = { home: '#/', map: '#/map', docs: '#/docs' };

export function routeOf(hash: string): Route {
  const h = hash.replace(/\/+$/, '');
  if (h === '#/map') return 'map';
  if (h === '#/docs' || h.startsWith('#/docs/')) return 'docs';
  return 'home';
}

export function currentRoute(): Route {
  return routeOf(window.location.hash);
}

export function navigate(route: Route): void {
  if (currentRoute() !== route) window.location.hash = HASH[route];
}

export function routeHref(route: Route): string {
  return HASH[route];
}

function subscribe(cb: () => void): () => void {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribe, currentRoute);
}
