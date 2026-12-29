<p align="center">
  <img src="docs/assets/logo.png" alt="Texugo Map Creator logo: a honey badger standing on a layered map next to a globe" width="180">
</p>

<h1 align="center">Texugo Map Creator</h1>

<p align="center">
  <strong>Compose a map in your browser and export it as a MapLibre style, with deck.gl overlays.</strong>
</p>

<p align="center">
  No backend and no account: add data, style it, and take a plain style JSON to any MapLibre viewer.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: GPL v3 or later" src="https://img.shields.io/badge/license-GPL--3.0--or--later-blue.svg"></a>
  <a href="https://maplibre.org/"><img alt="MapLibre GL JS 5" src="https://img.shields.io/badge/MapLibre_GL_JS-5-396CB2?logo=maplibre&amp;logoColor=white"></a>
  <a href="https://deck.gl/"><img alt="deck.gl 9" src="https://img.shields.io/badge/deck.gl-9-1F2937"></a>
  <a href="https://react.dev/"><img alt="React 18" src="https://img.shields.io/badge/React-18-61DAFB?logo=react&amp;logoColor=black"></a>
  <a href="https://www.typescriptlang.org/"><img alt="TypeScript 5.9" src="https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&amp;logoColor=white"></a>
  <a href="https://vite.dev/"><img alt="Vite 5" src="https://img.shields.io/badge/Vite-5-646CFF?logo=vite&amp;logoColor=white"></a>
  <a href="https://nodejs.org/"><img alt="Node 20 or later" src="https://img.shields.io/badge/node-%E2%89%A520-339933?logo=nodedotjs&amp;logoColor=white"></a>
  <a href="src/i18n/locales"><img alt="i18n: English, Spanish, Portuguese" src="https://img.shields.io/badge/i18n-EN%20%C2%B7%20ES%20%C2%B7%20PT-orange"></a>
  <a href="#credits-and-attribution"><img alt="Icons: font-gis CC BY 4.0" src="https://img.shields.io/badge/icons-font--gis%20CC%20BY%204.0-lightgrey"></a>
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#the-document">The document</a> ·
  <a href="#examples">Examples</a> ·
  <a href="#credits-and-attribution">Credits</a> ·
  <a href="#license">License</a>
</p>

---

<p align="center">
  Texugo Map Creator writes a <strong>MapLibre style JSON</strong> (style spec v8). The app can
  open the exported file again, and any MapLibre viewer can draw it.
</p>

<p align="center">
  It started as the map composer of the Texugo GIS Portal and now runs without a backend.
</p>

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
```

You need Node 20 or later.

**Live app:** https://josemzsandoval.github.io/texugo-map-creator/ (documentation at
`#/docs`). Every push to `main` runs the tests, builds and deploys it to GitHub Pages
(`.github/workflows/deploy-pages.yml`).

| Command                  | What it does                                                 |
| ------------------------ | ------------------------------------------------------------ |
| `npm run build`          | static files in `dist/` (relative paths: host them anywhere) |
| `npm test`               | unit tests (Vitest)                                          |
| `npm run lint`           | ESLint, no warnings allowed                                  |
| `npm run examples`       | regenerate `examples/` from `scripts/build-examples.ts`      |
| `npm run icons:font-gis` | vendor the font-gis icons into `public/icons/font-gis/`      |
| `npm run i18n:extract`   | update the en/es/pt string files                             |

## Features

- **Data sources.** Your browser reads every source directly, so each service must
  allow cross-origin requests (CORS).
  - GeoJSON from a URL, or a local file embedded in the document (up to 5 MB). URL datasets above a configurable feature count (500,000 by default) start at a closer zoom level, and the map shows their extent until then. Above 1,000,000 features (more than MapLibre layers can draw in a browser) the app offers to draw the data with deck.gl instead.
  - FlatGeobuf, read directly from its URL. Only the parts in view are downloaded, so the file
    can hold many gigabytes. It needs a spatial index (GDAL writes one by default:
    `ogr2ogr -f FlatGeobuf output.fgb input.gpkg`), and the server must support range requests.
    Large files start at a closer zoom level, and the map shows their extent until then.
  - CSV (or tab-separated), zipped shapefiles, KML / KMZ and GPX, from a local file or a URL.
    Local FlatGeobuf files work the same way.
    The browser converts them to GeoJSON, which is embedded in the map: up to 5 MB once
    converted. Data from a URL is a copy, so later changes there do not reach the map.
    - CSV needs a longitude and a latitude column, in degrees. The app finds them by name or
      asks for them. Commas, semicolons, tabs and decimal commas are understood.
    - Shapefiles are reprojected from the system in their `.prj`. Some older national datums
      are not known exactly, and the app says so when it adds one.
  - Vector tiles: PMTiles (`pmtiles://`), TileJSON, or an XYZ template with source-layer names.
  - Raster tiles: an XYZ template, or WMS. The app reads the WMS GetCapabilities and
    builds a GetMap tile URL with `{bbox-epsg-3857}`. You can choose a style for each
    WMS layer.
  - GeoZarr (Zarr version 3 with the GeoZarr conventions), read directly from its URL. Draw
    one variable with a colour ramp and a legend, or three as red, green and blue.
  - GeoTIFF, ideally cloud-optimized (COG), read directly from its URL. Draw one band with a
    colour ramp and a legend, three as red, green and blue, or the colours that the file gives
    its classes. The server must support range requests, and the file must hold its position and
    coordinate system. Files without tiles are read only up to 4096 × 4096 pixels, and large ones
    without overviews are drawn only when you zoom in. For the rest, make a COG with GDAL:
    `gdal_translate input.tif output.tif -of COG`.
  - OGC API Features and WFS. The app lists the collections or feature types, then
    loads one GeoJSON request with a feature limit.
  - ArcGIS `MapServer`, by its address. The app lists the layers to choose from and draws them
    as images. Services with ready-made tiles on the usual web map grid use those instead.
  - ArcGIS `FeatureServer` (or the feature layers of a `MapServer`), by its address. One layer
    is loaded as one GeoJSON request with a feature limit. Servers also have their own limit,
    often 1,000 or 2,000 features: the app says when a layer is not complete.
  - A `token` in an ArcGIS address is saved in the map and in its exports.
- **Service legends** appear in the layer list. WMS layers use the `LegendURL` from
  the capabilities, or `GetLegendGraphic` when there is none. ArcGIS `MapServer` and
  `ImageServer` layers use the REST `…/legend?f=json`, for the layers drawn.
- **Symbology** (simple, graduated, categorized), point icons, image markers, polygon outlines,
  labels, a filter builder, zoom ranges and raster adjustments. Each layer's symbology
  can be exported and imported as JSON: see [docs/symbology-json.md](docs/symbology-json.md).
  - **Point icons** come from [font-gis](https://github.com/Viglino/font-gis), by
    Jean-Marc Viglino, under CC BY 4.0 ([credits](#credits-and-attribution)). They are
    drawn in the renderer's colours, with an optional halo.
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
  custom XYZ template (with its own attribution), or none. There is also a globe view.
- **Open and export**:
  - Open a file, pasted JSON, or a URL. Plain MapLibre styles work too: their circle,
    line, fill and raster layers become editable.
  - Export by downloading, copying or viewing the JSON.
  - Undo and redo are available. The working draft is kept in the browser's localStorage.
- **Home page** (`#/`): start a new map, continue the draft kept in this browser, open
  a file, or start from one of the examples. The editor is at `#/map` and loads
  MapLibre and deck.gl only when it opens.
- **Documentation page** (`#/docs`): what the app does, the map document and its JSON
  Schemas, how to open a map here, and how to use the exported style in another MapLibre
  viewer. Linked from the home page and the editor's Export menu.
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

- **FlatGeobuf, GeoZarr and COG layers** are sources with `flatgeobuf://` (vector), `geozarr://` and
  `cog://` (raster) tiles. Other viewers need the protocol that draws them. Each is published with the app as one module:

  ```js
  import { flatgeobufProtocol } from 'https://josemzsandoval.github.io/texugo-map-creator/flatgeobuf-protocol.js';
  import { geozarrProtocol } from 'https://josemzsandoval.github.io/texugo-map-creator/geozarr-protocol.js';
  import { cogProtocol } from 'https://josemzsandoval.github.io/texugo-map-creator/cog-protocol.js';
  maplibregl.addProtocol('flatgeobuf', flatgeobufProtocol);
  maplibregl.addProtocol('geozarr', geozarrProtocol);
  maplibregl.addProtocol('cog', cogProtocol);
  ```

- **The JSON Schema** is in `public/schemas/texugo-map-creator-v1.schema.json`. The app
  checks a document in three steps when opening it:
  1. `validateStyleMin` from the MapLibre style spec.
  2. zod schemas that match the JSON Schema.
  3. Reference checks: deck sources, `beforeId`, and duplicate ids.

## Examples

`examples/` holds seven documents. Open them with **Open → File**.

| File                      | Shows                                                                    |
| ------------------------- | ------------------------------------------------------------------------ |
| `world-cities.json`       | inline GeoJSON, graduated circles, labels, a deck.gl Text layer          |
| `deck-overlays.json`      | Arc, Hexagon and Heatmap layers on a dark basemap                        |
| `vector-tiles-wms.json`   | TileJSON vector tiles (MapLibre demo tiles) and a WMS overlay            |
| `ogc-api-features.json`   | an OGC API Features collection (pygeoapi demo) and a deck.gl Scatterplot |
| `geozarr-sentinel-2.json` | a Sentinel-2 scene read from a GeoZarr store, as red, green and blue     |
| `cog-sentinel-2.json`     | a Sentinel-2 true-colour image read from a Cloud Optimized GeoTIFF       |
| `flatgeobuf-census.json`  | 11 million US census blocks read by parts from a 12 GB FlatGeobuf file   |

The last five need their public services to be online.

### Example data for every format

**Add layer** offers open data to try each format with: **Use** fills in the form. The
addresses are in `src/sources/examples.ts` and on the documentation page (`#/docs`).

| Format               | Data                                   | Source                                                                                                       | License                                |
| -------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------- |
| GeoJSON              | Countries of the world                 | [Natural Earth](https://www.naturalearthdata.com/downloads/110m-cultural-vectors/110m-admin-0-countries/)    | public domain                          |
| CSV                  | Earthquakes of the past 30 days        | [USGS](https://earthquake.usgs.gov/earthquakes/feed/v1.0/csv.php)                                            | public domain                          |
| Shapefile            | Countries of the world                 | [Natural Earth](https://www.naturalearthdata.com/downloads/110m-cultural-vectors/110m-admin-0-countries/)    | public domain                          |
| KML                  | Earthquakes of the past week           | [USGS](https://earthquake.usgs.gov/earthquakes/feed/v1.0/kml.php)                                            | public domain                          |
| GPX                  | Free-flow toll motorways in France     | [data.gouv.fr](https://www.data.gouv.fr/datasets/autoroutes-et-peages-en-flux-libre)                         | Licence Ouverte 2.0                    |
| FlatGeobuf           | US counties                            | [FlatGeobuf](https://github.com/flatgeobuf/flatgeobuf/tree/master/test/data)                                 | test data of a BSD-2-Clause repository |
| PMTiles              | Firenze (vector)                       | [Protomaps, © OpenStreetMap contributors](https://docs.protomaps.com/basemaps/downloads)                     | ODbL                                   |
| PMTiles              | Black and white world map (raster)     | [Stamen Design, © OpenStreetMap contributors](https://maps.stamen.com/)                                      | CC BY, ODbL                            |
| TileJSON             | OpenStreetMap of the world             | [OpenFreeMap, © OpenStreetMap contributors](https://openfreemap.org/)                                        | ODbL                                   |
| XYZ (vector)         | Countries of the world                 | [MapLibre, Natural Earth](https://github.com/maplibre/demotiles)                                             | public domain                          |
| XYZ (raster)         | Blue Marble satellite image            | [NASA GIBS](https://nasa-gibs.github.io/gibs-api-docs/)                                                      | NASA open data                         |
| WMS                  | OpenStreetMap of the world             | [terrestris, © OpenStreetMap contributors](https://www.terrestris.de/en/openstreetmap-wms/)                  | ODbL                                   |
| GeoZarr              | Satellite scene of Lisboa (Sentinel-2) | [Copernicus, EOPF Explorer](https://explorer.eopf.copernicus.eu/)                                            | Copernicus open data                   |
| GeoTIFF / COG        | Satellite image of Lisboa (Sentinel-2) | [Copernicus, Earth Search](https://earth-search.aws.element84.com/v1)                                        | Copernicus open data                   |
| OGC API Features     | Large lakes                            | [pygeoapi, Natural Earth](https://demo.pygeoapi.io/master/collections/lakes)                                 | public domain                          |
| WFS                  | Provinces of the Netherlands           | [CBS, PDOK](https://www.pdok.nl/introductie/-/article/cbs-gebiedsindelingen)                                 | CC BY 4.0                              |
| ArcGIS MapServer     | Watersheds of the United States        | [USGS](https://www.usgs.gov/national-hydrography/watershed-boundary-dataset)                                 | public domain                          |
| ArcGIS FeatureServer | Amtrak stations in the United States   | [US Department of Transportation](https://www.arcgis.com/home/item.html?id=1ed62a9f46304679aaa396bed4c8565a) | public domain                          |

NASA imagery: we acknowledge the use of imagery provided by services from NASA's Global Imagery
Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS).

## Project layout

```
src/
  document/   the format: meta types, compile/decompile, zod schema, validation
  deck/       deck.gl layer catalogue, accessor compiler, spec → layer registry
  data/       features of a source, field inference, class breaks / categories
  sources/    URL / file / service → MapLibre source (+ capabilities parsing)
    vector/      CSV, shapefile, KML, GPX and local FlatGeobuf → GeoJSON
    flatgeobuf/  the FlatGeobuf reader and its flatgeobuf:// protocol (also built on its own)
    raster/      what GeoZarr and COG share: projection, tile drawing, cache
    geozarr/     the GeoZarr reader and its geozarr:// protocol (also built on its own)
    cog/         the COG reader and its cog:// protocol (also built on its own)
  features/
    home/        home page: new map, draft, open, examples
    docs/        the documentation page (#/docs) and its checked examples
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
public/icons/font-gis/  vendored font-gis icons (CC BY 4.0), their catalogue and NOTICE
docs/             symbology-json.md (symbology file format), assets/ (logo)
```

See [TECHNICAL.md](TECHNICAL.md) for how the parts fit together.

## Tech stack

| Area           | Libraries                                                                                                                                                                                                                                                                         |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Map            | [MapLibre GL JS](https://maplibre.org/), [MapLibre style spec](https://maplibre.org/maplibre-style-spec/), [PMTiles](https://github.com/protomaps/PMTiles), [FlatGeobuf](https://flatgeobuf.org/), [zarrita](https://zarrita.dev/), [proj4js](https://github.com/proj4js/proj4js) |
| Overlays       | [deck.gl](https://deck.gl/) (core, layers, aggregation layers, MapLibre interop)                                                                                                                                                                                                  |
| UI             | [React](https://react.dev/), [Radix UI](https://www.radix-ui.com/), [Tailwind CSS](https://tailwindcss.com/), [Phosphor Icons](https://phosphoricons.com/), [dnd kit](https://dndkit.com/)                                                                                        |
| State and data | [Zustand](https://zustand.docs.pmnd.rs/) + [zundo](https://github.com/charkour/zundo), [TanStack Query](https://tanstack.com/query), [zod](https://zod.dev/)                                                                                                                      |
| i18n           | [i18next](https://www.i18next.com/), [react-i18next](https://react.i18next.com/)                                                                                                                                                                                                  |
| Tooling        | [Vite](https://vite.dev/), [Vitest](https://vitest.dev/), TypeScript, ESLint, Prettier                                                                                                                                                                                            |

## Credits and attribution

### font-gis icons (CC BY 4.0)

The point icons are **[font-gis](https://github.com/Viglino/font-gis)** by **Jean-Marc
Viglino**, Copyright (c) 2021 Jean-Marc Viglino, used under the
[Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/)
license (npm package version 1.0.6).

- **Changes:** the SVG files in [`public/icons/font-gis/svg/`](public/icons/font-gis/svg)
  are copied unmodified. Texugo Map Creator draws them as single-colour SDF images,
  tinted with each layer's colour and an optional halo.
- **No endorsement:** the author of font-gis is not connected with this project and does
  not endorse it.
- **Not GPL:** this project's GPL-3.0-or-later license does not cover the icons. They stay
  under CC BY 4.0. Read the [attribution notice](public/icons/font-gis/NOTICE.md), the
  [CC BY 4.0 text](public/icons/font-gis/LICENSE-CC-BY.md) and the
  [font-gis license overview](public/icons/font-gis/LICENSE.md).
- **Your maps:** exported styles point to the jsDelivr copy of each icon. If you publish
  a map that uses these icons, credit them too, for example:
  _Icons: [font-gis](https://github.com/Viglino/font-gis) by Jean-Marc Viglino,
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)._

The app's icon picker shows the same credit, with links to the source and the license.

### Basemaps and map data

The built-in basemaps are third-party services. Their credits are written into the
style as source `attribution`, and MapLibre shows them on the map. Each service's terms
and usage policy apply to your use.

| Basemap                                    | Attribution                                                                                                                                                                                                                    |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| OpenStreetMap                              | © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), data under the [ODbL](https://opendatacommons.org/licenses/odbl/). See the [tile usage policy](https://operations.osmfoundation.org/policies/tiles/). |
| Esri Light/Dark Gray Canvas, World Imagery | Tiles © [Esri](https://www.esri.com/) and its data providers. See the [Esri terms of use](https://www.esri.com/en-us/legal/terms/full-master-agreement).                                                                       |
| OpenTopoMap                                | © OpenStreetMap contributors, SRTM. Map style © [OpenTopoMap](https://opentopomap.org/) ([CC BY-SA](https://creativecommons.org/licenses/by-sa/3.0/)).                                                                         |

Label glyphs and the vector-tiles example come from the
[MapLibre demo tiles](https://github.com/maplibre/demotiles) (`demotiles.maplibre.org`).

### Example services

- `ogc-api-features.json` reads the [pygeoapi](https://pygeoapi.io/) demo server
  (`demo.pygeoapi.io`).
- `vector-tiles-wms.json` reads the [terrestris](https://www.terrestris.de/) OSM WMS
  (`ows.terrestris.de`), with data © OpenStreetMap contributors.
- `geozarr-sentinel-2.json` reads a scene of the [EOPF Explorer](https://explorer.eopf.copernicus.eu/)
  catalogue: contains modified Copernicus Sentinel data 2026.
- `cog-sentinel-2.json` reads an image of [Earth Search](https://earth-search.aws.element84.com/v1),
  by Element 84, on AWS: contains modified Copernicus Sentinel data 2026.
- `flatgeobuf-census.json` reads a sample file of the [FlatGeobuf](https://flatgeobuf.org/) project,
  hosted by [Septima](https://septima.dk/): US Census Bureau blocks, from IPUMS NHGIS.
- The cities in `world-cities.json` and `deck-overlays.json` are hand-written sample data.

### Open-source libraries

Texugo Map Creator is built on open-source software, including:

- MapLibre GL JS, PMTiles, FlatGeobuf and geotiff-geokeys-to-proj4 (BSD-3-Clause);
- togeojson (BSD-2-Clause);
- the MapLibre style spec (ISC);
- deck.gl, React, Radix UI, Tailwind CSS, Phosphor Icons, Zustand, zundo, TanStack
  Query, dnd kit, i18next, zarrita, geotiff.js, proj4js, shpjs, Papa Parse,
  fflate, zod, Vite and Vitest (MIT).

Each package keeps its own license, which `npm install` places in
`node_modules/<package>/LICENSE`.

## License

Texugo Map Creator is free software: you can redistribute it and/or modify it under the
terms of the [GNU General Public License](LICENSE) as published by the Free Software
Foundation, either version 3 of the License, or (at your option) any later version
(`GPL-3.0-or-later`).

Third-party material keeps its own license. For example, the font-gis icons are under
CC BY 4.0, as [Credits and attribution](#credits-and-attribution) describes.

<div align="center">
<sub>Made with 🦡 and maps.</sub>
</div>
