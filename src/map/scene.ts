/**
 * The map-level globe setting saved in the style document (`projection`), shared by
 * the viewer and the composer. Maps are flat: no tilt.
 */
import type { Map as MlMap, StyleSpecification } from 'maplibre-gl';

export function isGlobe(style: StyleSpecification): boolean {
  const p = style.projection as { type?: unknown } | undefined;
  return p?.type === 'globe';
}

/** The style with the globe on or off (off removes the key: Mercator is the default). */
export function withGlobe(style: StyleSpecification, on: boolean): StyleSpecification {
  const rest = Object.fromEntries(
    Object.entries(style).filter(([k]) => k !== 'projection'),
  ) as StyleSpecification;
  return on ? { ...rest, projection: { type: 'globe' } } : rest;
}

/** Apply a changed `projection` to a live map (the composer edits it in place). */
export function applyScene(map: MlMap, style: StyleSpecification, prev?: StyleSpecification) {
  if (!prev || isGlobe(style) !== isGlobe(prev)) {
    map.setProjection({ type: isGlobe(style) ? 'globe' : 'mercator' });
  }
}
