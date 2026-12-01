/** The live MapLibre map (vector tile sampling, zoom to layer). Null before it loads. */
import type { Map as MlMap } from 'maplibre-gl';

let map: MlMap | null = null;

export function setCurrentMap(m: MlMap | null): void {
  map = m;
}

export function currentMap(): MlMap | null {
  return map;
}
