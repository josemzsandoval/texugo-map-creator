# Texugo Map Creator

A browser-only map composer. Add data, style it, add deck.gl overlays, and export the
map as a **MapLibre style JSON** (style spec v8). The exported file opens again in the
app, and any MapLibre viewer can draw it.

It started as the map composer of the Texugo GIS Portal and now runs without a backend.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static files in dist/ (relative paths: host them anywhere)
npm test           # vitest
npm run lint
npm run examples   # regenerate examples/ from scripts/build-examples.ts
```

Node 20+ is required.

## What it does

- **Data sources.** Your browser reads every source directly, so each service must
  allow cross-origin requests (CORS).
  - GeoJSON from a URL, or a local file embedded in the document (up to 20 MB).
  - Vector tiles: PMTiles (`pmtiles://`), TileJSON, or an XYZ template with source-layer names.
  - Raster tiles: an XYZ template, or WMS. The app reads the WMS GetCapabilities and
    builds a GetMap tile URL with `{bbox-epsg-3857}`. You can choose a style for each
    WMS layer.
- **Service legends** appear in the layer list. WMS layers use the `LegendURL` from
  the capabilities, or `GetLegendGraphic` when there is none. ArcGIS `MapServer` and
  `ImageServer` tile or export URLs use the REST `…/legend?f=json`.
  - OGC API Features and WFS. The app lists the collections or feature types, then
    loads one GeoJSON request with a feature limit.
- **Symbology** (simple, graduated, categorized), point icons, image markers, polygon outlines,
  labels, a filter builder, zoom ranges and raster adjustments. Each layer's symbology
  can be exported and imported as JSON (`public/schemas/symbology-v1.schema.json`).
  - **Point icons** come from [font-gis](https://github.com/Viglino/font-gis), by
    Jean-Marc Viglino. The icons are licensed CC BY 4.0. They are drawn in the
    renderer's colours, with an optional halo.
  - The icons are vendored in `public/icons/font-gis/` by `npm run icons:font-gis`.
  - Layers store the pinned jsDelivr address of each icon, so exported styles work in
    any viewer.
- **Class breaks, categories and filter counts** are worked out in the browser:
  - GeoJSON sources use all of their features.
  - Vector tiles use only the tiles currently loaded on the map.
- **deck.gl overlays**: GeoJson, Scatterplot, Text, Icon, Path, Arc, Heatmap, Hexagon and Grid.
  - Each one reads a GeoJSON source of the map, or its own GeoJSON URL.
  - It can be drawn on top of the map, or between MapLibre layers (`beforeId`).
  - Its props are constants, or MapLibre expressions evaluated for each feature.
- **Basemaps**: OpenStreetMap, Esri Light/Dark Gray, OpenTopoMap, Esri World Imagery, a
  custom XYZ template, or none. There is also a globe view.
- **Open and export**:
  - Open a file, pasted JSON, or a URL. Plain MapLibre styles work too: their circle,
    line, fill and raster layers become editable.
  - Export by downloading, copying or viewing the JSON.
  - Undo and redo are available. The working draft is kept in the browser's localStorage.
- The interface is in English, Spanish and Portuguese, with light and dark themes.

## The document

The document is a plain MapLibre style. Everything Texugo Map Creator adds sits under
`metadata.texugo_map_creator`:

```jsonc
{
  "version": 8,
  "name": "World cities",
  "center": [10, 25],
  "zoom": 1.6,
  "glyphs": "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf",
  "sources": {
    "basemap": {
      "type": "raster",
      "tiles": ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      "tileSize": 256,
    },
    "src_cities": { "type": "geojson", "data": { "type": "FeatureCollection", "features": [] } },
  },
  "layers": [
    { "id": "basemap", "type": "raster", "source": "basemap" },
    {
      "id": "lyr_6d5996ce",
      "type": "circle",
      "source": "src_cities",
      "paint": { "circle-color": ["step", ["get", "population"], "#ffffb2", 3150000, "#fecc5c"] },
      "metadata": {
        "texugo_map_creator": {
          "layer_id": "src_cities",
          "renderer": { "type": "graduated" },
          "label": { "field": "name" },
        },
      },
    },
    {
      "id": "lyr_6d5996ce__label",
      "type": "symbol",
      "source": "src_cities",
      "metadata": { "texugo_map_creator": { "derived": true } },
    },
  ],
  "metadata": {
    "texugo_map_creator": {
      "schema_version": 1,
      "title": "World cities",
      "sources": { "src_cities": { "kind": "geojson-file", "title": "Cities" } },
      "deck": [
        {
          "id": "dk_a2ac789b",
          "type": "TextLayer",
          "source": "src_cities",
          "beforeId": "lyr_6d5996ce",
          "props": { "getText": ["get", "continent"], "getSize": 11, "getColor": "#289edb" },
        },
      ],
    },
  },
}
```

- **Managed layers** carry `metadata.texugo_map_creator`: `layer_id` (their source),
  renderer, filter rules, label, stroke, marker and opacity. Their `paint` and `filter`
  are always the source of truth for drawing.
- **Derived layers** are rebuilt from that metadata on export and tagged
  `"derived": true`. Opening a file removes them and builds them again, so the
  document round-trips.
  - `<id>__label`: labels.
  - `<id>__outline`: polygon strokes.
  - `<id>__icon`: image markers. Image ids are `marker:<url>`; another viewer needs a
    `styleimagemissing` handler that loads the URL.
    - font-gis icons are SDF images, added with `{sdf: true}`, so a viewer must also
      add them as SDF. `icon-color` repeats the circle's colour expression.
- **Layer opacity** is folded into the opacity paint as `["*", value, opacity]`. An
  image marker's circle is written as `["*", value, 0]`.
- **deck.gl layers** live in `metadata.texugo_map_creator.deck`, bottom to top:
  - `type`: one of the nine layer classes above.
  - `source` (a GeoJSON source of the style) or `data` (a GeoJSON URL).
  - `beforeId`, `visible`, `opacity`, `minzoom`/`maxzoom`, and an optional `filter`
    (a MapLibre filter expression).
  - `props`: deck.gl props.
    - Colours are written `#rrggbb[aa]` or `[r,g,b,a]`.
    - A value that is an array starting with an operator name is a MapLibre expression.
    - Positions and paths default to the feature geometry (`"geometry"`).
    - `IconLayer` takes `iconUrl`.

  Other MapLibre viewers ignore this metadata. They draw the style without the deck.gl
  layers.

- **The JSON Schema** is in `public/schemas/texugo-map-creator-v1.schema.json`. The app
  checks a document in three steps when opening it:
  1. `validateStyleMin` from the MapLibre style spec.
  2. zod schemas that match the JSON Schema.
  3. Reference checks: deck sources, `beforeId`, and duplicate ids.

## Examples

`examples/` holds four documents. Open them with **Open → File**.

| File                    | Shows                                                                    |
| ----------------------- | ------------------------------------------------------------------------ |
| `world-cities.json`     | inline GeoJSON, graduated circles, labels, a deck.gl Text layer          |
| `deck-overlays.json`    | Arc, Hexagon and Heatmap layers on a dark basemap                        |
| `vector-tiles-wms.json` | TileJSON vector tiles (MapLibre demo tiles) and a WMS overlay            |
| `ogc-api-features.json` | an OGC API Features collection (pygeoapi demo) and a deck.gl Scatterplot |

The last two need their public services to be online.

## Project layout

```
src/
  document/   the format: meta types, compile/decompile, zod schema, validation
  deck/       deck.gl layer catalogue, accessor compiler, spec → layer registry
  data/       features of a source, field inference, class breaks / categories
  sources/    URL / file / service → MapLibre source (+ capabilities parsing)
  features/
    composer/    page, store (zustand + zundo), live map sync, layer and style panels
    add-layer/   the add-layer dialog
    deck-editor/ deck.gl layer list and editor
    io/          open dialog, export helpers
  symbology/  renderers, labels, markers, legend, symbology file format
  cql/        filter builder model and its MapLibre/CQL2 output
  map/        shared map types and helpers
  components/ui/  small Radix + Tailwind UI kit
  i18n/       i18next setup and en/es/pt strings
public/schemas/   JSON Schemas (map document, symbology file)
examples/         sample documents
scripts/          build-examples.ts, fetch-font-gis.ts (vendors the icons)
public/icons/font-gis/  vendored font-gis icons (CC BY 4.0) and their catalogue
```

See [TECHNICAL.md](TECHNICAL.md) for how the parts fit together.
