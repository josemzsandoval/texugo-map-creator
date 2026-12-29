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

| Added as                 | Style source                                                                       |
| ------------------------ | ---------------------------------------------------------------------------------- |
| GeoJSON URL / file       | `geojson` with a URL / inline data                                                 |
| CSV, shapefile, KML, GPX | `geojson` with inline data (see below)                                             |
| FlatGeobuf URL           | `vector`, `tiles: [flatgeobuf://tile/{z}/{x}/{y}?url=…]` (see below)               |
| FlatGeobuf file          | `geojson` with inline data (see below)                                             |
| OGC API Features         | `geojson`, data = `…/items?f=json&limit=N`                                         |
| WFS                      | `geojson`, data = WFS 1.1.0 GetFeature, `outputFormat=application/json`, EPSG:4326 |
| PMTiles                  | `vector` / `raster`, `url: pmtiles://…` (protocol registered in `MapCanvas`)       |
| TileJSON                 | `vector` / `raster`, `url`                                                         |
| XYZ                      | `vector` / `raster`, `tiles`                                                       |
| GeoZarr                  | `raster`, `tiles: [geozarr://tile/{z}/{x}/{y}?…]` (see below)                      |
| GeoTIFF / COG            | `raster`, `tiles: [cog://tile/{z}/{x}/{y}?…]` (see below)                          |
| WMS                      | `raster`, `tiles: [GetMap … BBOX={bbox-epsg-3857}]`                                |
| ArcGIS MapServer         | `raster`, `tiles: […/tile/{z}/{y}/{x}]` or `[…/export?… bbox={bbox-epsg-3857}]`    |
| ArcGIS FeatureServer     | `geojson`, data = `…/<layer>/query?where=1=1&f=geojson&resultRecordCount=N`        |

How each source was added is kept in `metadata.texugo_map_creator.sources[id]`. The editors
use it to pick their panels.

Fields, class breaks, categories and filter counts come from `data/features.ts`:

- GeoJSON sources: every feature. URLs are fetched once and cached.
- Vector tiles: `querySourceFeatures` on the tiles loaded now. The TileJSON or PMTiles
  `vector_layers`, or the columns of a FlatGeobuf file, add the field names.

## Vector files

`src/sources/vector/` converts CSV, zipped shapefiles, KML / KMZ, GPX and local FlatGeobuf files
to GeoJSON in the browser. Each reader loads when it is needed. The result is an ordinary inline GeoJSON source of
kind `geojson-file`, with the first format in `params.format` and the address, if any, in `url`.

- **What a file is** comes from its content, not its name. For a URL, the address only decides
  between a GeoJSON link and a converted copy.
- **`finish`** (`index.ts`) is common to all: it leaves out records without a valid position,
  rounds coordinates to 7 decimals and checks the size (5 MB) of the converted data.
- **Questions** only the user can answer (position columns, which layer of a zip) are thrown as
  `QuestionError`; the form asks and tries again.
- **Columns** become numbers only when all their values are numbers. Codes such as `08001` stay text.
- **Shapefiles:** shpjs reads only the shapes. Its table reader misreads tables with a longer header,
  so `dbf.ts` does that, and its reprojection fails silently, so it is done here with proj4.
- **Datums:** `SHIFTS` (`raster/wkt.ts`) holds those that proj4 lacks or has wrong, checked with GDAL to
  within 16 m. For other older datums the app shows a notice.

## FlatGeobuf read from a URL

`src/sources/flatgeobuf/` makes vector tiles in the browser from the parts of a
[FlatGeobuf](https://flatgeobuf.org/) file that the map shows. The style has an ordinary `vector`
source with `flatgeobuf://` tiles and one `source-layer`, `features`. Published maps depend on both.

- **A tile** (`tile.ts`): the file's index gives the features in its box, which are read,
  reprojected, cut (`@maplibre/geojson-vt`) and encoded (`@maplibre/vt-pbf`), on the main thread.
  Tiles go up to zoom 16; closer levels enlarge them.
- **Requests** (`pages.ts`): all reads share 64 kB pages, kept in the cache that the raster readers
  use, and close pages are read together. Only the low-level parts of the `flatgeobuf` package are
  used: its own reader opens the file again for each area and accepts servers without ranges.
- **The index** (`index-tree.ts`) is read one level at a time, so a search takes as many round trips
  as it has levels. Files without one are refused; the converter for local files reads them.
- **Large files** (`zoom.ts`) get a `minzoom` from the number of features, their average size and
  where they are dense, and use the extent preview of large GeoJSON. A tile that would still
  need more than 100,000 features or 32 MB fails, rather than show only some of them.
- **The CRS** comes from the EPSG code or the WKT in the header. A file without either must hold
  degrees. Data across the date line is kept together, with longitudes that pass 180.
- **Left out:** binary attributes, and curves and surfaces, which GeoJSON doesn't have.

## Rasters read from a URL

GeoZarr and COG are drawn in the browser as raster tiles, through the `geozarr://` and `cog://`
protocols registered in `MapCanvas`. `src/sources/raster/` holds what they share: `model.ts` (what
a format must provide), `render.ts` (projection, choice of level, colours), `cache.ts` and
`formats.ts` (what the app uses). Nothing in these three folders imports the rest of the app:
`vite.protocols.config.ts` also builds each reader, and the FlatGeobuf one, into one module for
other MapLibre viewers: `dist/geozarr-protocol.js`, `dist/cog-protocol.js` and
`dist/flatgeobuf-protocol.js`.

- **The tile URL is the record of what is drawn** (`raster/url.ts`): the address (`url`), one `var`
  or `band` (colour ramp) or three (red, green, blue), `range`, `ramp` (a name, for the editor) and
  `colors` (what is drawn). Published maps depend on it: extend it, don't change it.
- **Speed:** tiles are drawn on the main thread. The projection runs on a grid and is
  interpolated; decoded blocks are shared and kept up to 256 MB. Large data without overviews
  starts at a closer zoom, with the extent preview that large GeoJSON uses.

### GeoZarr

`src/sources/geozarr/` reads [GeoZarr](https://github.com/zarr-developers/geozarr-spec).

- **In the tile URL**, `sel=<dimension>:<position>` picks a position along other dimensions.
- **Supported data:** Zarr version 3 with the `proj` and `spatial` conventions, and `multiscales`
  if it has levels. They are recognised by their attributes, not by the version in
  `zarr_conventions`. GeoZarr 1.0 was a draft in review when this was written (December 2026) and
  public data used `v0.1`.
- **The CRS** comes from the array, its group, or the pyramid's group, never from the store's
  root, which can describe something else.
- **Levels** use their own `spatial:transform` and the shape of their array. The relative `scale`
  of `multiscales` is ignored, because public stores have wrong ones.
- **No data:** the `_FillValue` attribute, or else the array's `fill_value`.
- **Positions:** Sentinel-2 products of the EOPF Explorer seem to give the centre of the first
  cell as the corner, so they can be drawn up to half a cell off. The app follows the metadata.

### GeoTIFF / COG

`src/sources/cog/` reads Cloud Optimized GeoTIFFs with [geotiff.js](https://geotiffjs.github.io/),
which fetches and decodes the blocks (in workers). The rest is done here:

- **Ordinary GeoTIFFs** go the same way. Without tiles, the strips are the blocks, and the file may
  have at most 4096 × 4096 pixels (`MAX_UNTILED`). Without overviews, a large file gets a `minzoom`.
- **In the tile URL**, `band` counts from 1, and `palette=1` draws the colours of the file. Other
  tools use `cog://` followed by the file's address; only `cog://tile/` is ours.
- **Requests** (`source.ts`): small reads share 64 kB pages. The block cache of geotiff.js is not
  used, because it can drop blocks that other reads still need.
- **Levels** are the images marked as reduced. Their positions follow from their real sizes, which
  are rounded, not exact halves.
- **The CRS** comes from the EPSG code or, for a system written out in full, from the geokeys
  (`geotiff-geokeys-to-proj4`, loaded on demand). That table leaves out the shifts of older national
  datums: `crs.ts` adds the common ones, and the interface warns about the others.
- **No data:** internal masks, an opacity band and `GDAL_NODATA`. In RGB a pixel is hidden only when
  none of the three bands has data, because 0 is also a normal dark value.
- **Colours:** 8-bit RGB is drawn from 0 to 255 unless you change it. JPEG images store YCbCr, which
  is converted here. A palette starts with nearest-neighbour resampling.
- **Refused, with the reason:** large files without tiles, big-endian files (geotiff.js 3.0 reads
  their block positions wrongly), bands of different types, and unknown compressions.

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
- Converted files are limited to 5 MB of GeoJSON; larger data can be read by parts from a FlatGeobuf
  URL. GeoParquet is not supported. CSV can't hold projected coordinates or WKT geometries, and KML styles are not used.
- deck.gl layers read GeoJSON only. MVT, PMTiles and FlatGeobuf sources are MapLibre-only.
- GeoZarr: no pixel values on click, no labels for positions along other dimensions (time,
  band), and no Zarr version 2 or plain CF Zarr.
- COG: no pixel values on click, no legend for the colours of a file, and one file per layer: red,
  green and blue can't come from three files.
- Filters use the visual builder only. There is no free-text filter mode yet.
- Image markers need CORS on the image server, both in the app and in other viewers.
