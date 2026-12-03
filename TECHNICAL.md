# Technical notes

## Data flow

```
store (zustand + zundo)          the working document: a MapLibre style whose
  style ──────────────┐          managed layers keep labels/stroke/marker/opacity
                      │          in metadata only
                      ▼
            compileStyle(style)  src/document/compile.ts: derived layers, opacity, glyphs
                      │
       ┌──────────────┴───────────────┐
       ▼                              ▼
 LiveMap.sync (map)              exportStyle (file)
 style-spec diff → map calls     same compiled style + camera
 deck specs → MapboxOverlay
```

- **One style for the map and the file.** The map draws exactly the compiled style
  that the export writes. `LiveMap` (`features/composer/liveMap.ts`) diffs the
  previous compiled style against the next one, using the style spec's `diff`, and
  applies the commands to the map. It never calls `setStyle` unless the diff asks for
  it. This leaves the interleaved deck.gl layers alone.
- **deck.gl.**
  - `deck/registry.ts` builds a layer for each spec on every document change. deck.gl
    diffs the props itself.
  - The data for each layer is cached by input object and filter, so the data identity
    stays stable and deck.gl doesn't reload it.
  - Accessors that use `["zoom"]` are rebuilt on `zoomend`.
- **Undo.** Only `style` is in the zundo history. The title, description, source
  details and deck layers are all inside the style's metadata, so they undo too.
- **Draft.** The store writes the document to localStorage (`texugo-map-creator.draft`),
  500 ms after the last change. A new tab opens the draft.

## Sources

Every source describes itself in the style, so another viewer needs nothing more:

| Added as           | Style source                                                                       |
| ------------------ | ---------------------------------------------------------------------------------- |
| GeoJSON URL / file | `geojson` with a URL / inline data                                                 |
| OGC API Features   | `geojson`, data = `…/items?f=json&limit=N`                                         |
| WFS                | `geojson`, data = WFS 1.1.0 GetFeature, `outputFormat=application/json`, EPSG:4326 |
| PMTiles            | `vector` / `raster`, `url: pmtiles://…` (protocol registered in `MapCanvas`)       |
| TileJSON           | `vector` / `raster`, `url`                                                         |
| XYZ                | `vector` / `raster`, `tiles`                                                       |
| WMS                | `raster`, `tiles: [GetMap … BBOX={bbox-epsg-3857}]`                                |

How each source was added is kept in `metadata.texugo_map_creator.sources[id]`. The editors
use it to pick their panels.

Fields, class breaks, categories and filter counts come from `data/features.ts`:

- GeoJSON sources: every feature. URLs are fetched once and cached.
- Vector tiles: `querySourceFeatures` on the tiles loaded now. The TileJSON or PMTiles
  `vector_layers` add the field names.

## deck.gl version pin

deck.gl is pinned to `~9.3.12` (luma.gl 9.3.x). With deck.gl 9.4.0–9.4.2 (luma.gl 9.4.x),
Chrome and Edge on Windows, which use ANGLE's Direct3D 11 backend by default, draw deck.gl
layers wrongly:

- a HexagonLayer fills the whole canvas with one colour;
- ArcLayer colours are lost.

luma.gl logs `layout for attribute "positions" not present in buffer layout`. The OpenGL and
SwiftShader backends draw correctly. Before upgrading, open the `deck-overlays.json` example in
Chrome on Windows and check the hexagons and arc colours.

## Gaps and next steps

- OGC API and WFS load once, up to the limit. There is no paging by viewport.
- deck.gl layers read GeoJSON only. MVT and PMTiles sources are MapLibre-only.
- Filters use the visual builder only. There is no free-text filter mode yet.
- Image markers need CORS on the image server, both in the app and in other viewers.
