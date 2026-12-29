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
| GeoZarr            | `raster`, `tiles: [geozarr://tile/{z}/{x}/{y}?…]` (see below)                      |
| WMS                | `raster`, `tiles: [GetMap … BBOX={bbox-epsg-3857}]`                                |

How each source was added is kept in `metadata.texugo_map_creator.sources[id]`. The editors
use it to pick their panels.

Fields, class breaks, categories and filter counts come from `data/features.ts`:

- GeoJSON sources: every feature. URLs are fetched once and cached.
- Vector tiles: `querySourceFeatures` on the tiles loaded now. The TileJSON or PMTiles
  `vector_layers` add the field names.

## GeoZarr

`src/sources/geozarr/` reads [GeoZarr](https://github.com/zarr-developers/geozarr-spec) by URL
and draws it as raster tiles, through a `geozarr://` protocol registered in `MapCanvas`. It
imports nothing from the rest of the app: `vite.geozarr.config.ts` also builds it into
`dist/geozarr-protocol.js`, for other MapLibre viewers.

- **The tile URL is the record of what is drawn** (`url.ts`): store (`url`), one `var` (colour
  ramp) or three (red, green, blue), `range`, `ramp` (a name, for the editor), `colors` (what is
  drawn) and `sel=<dimension>:<position>`. Published maps depend on it: extend it, don't change it.
- **Supported data:** Zarr version 3 with the `proj` and `spatial` conventions, and `multiscales`
  if it has levels. They are recognised by their attributes, not by the version in
  `zarr_conventions`. GeoZarr 1.0 was a draft in review when this was written (December 2026) and
  public data used `v0.1`.
- **The CRS** comes from the array, its group, or the pyramid's group, never from the store's
  root, which can describe something else.
- **Levels** use their own `spatial:transform` and the shape of their array. The relative `scale`
  of `multiscales` is ignored, because public stores have wrong ones.
- **No data:** the `_FillValue` attribute, or else the array's `fill_value`.
- **Speed:** tiles are drawn on the main thread. The projection runs on a grid and is
  interpolated; decoded chunks are shared and kept up to 256 MB. Large arrays without overviews
  start at a closer zoom, with the extent preview that large GeoJSON uses.
- **Positions:** Sentinel-2 products of the EOPF Explorer seem to give the centre of the first
  cell as the corner, so they can be drawn up to half a cell off. The app follows the metadata.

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
- GeoZarr: no pixel values on click, no labels for positions along other dimensions (time,
  band), and no Zarr version 2 or plain CF Zarr.
- Filters use the visual builder only. There is no free-text filter mode yet.
- Image markers need CORS on the image server, both in the app and in other viewers.
