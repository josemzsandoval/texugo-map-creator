# Symbology files

A symbology file holds **the style of one layer** as JSON, so you can copy a style from one
layer to another, keep it with your project, or share it. It is not a map: it has no data,
sources or map view. For a whole map, see the map document in the [README](../README.md#the-document).

- Format id: `texugo-map-creator/symbology`, version `1`
- JSON Schema: [`public/schemas/texugo-map-creator-symbology-v1.schema.json`](../public/schemas/texugo-map-creator-symbology-v1.schema.json)
- File name: `<layer>.symbology.json`
- Code: [`src/symbology/symbologyFile.ts`](../src/symbology/symbologyFile.ts). The app checks files
  with the zod schema there; the JSON Schema describes the same format for editors and other
  tools. Keep the two in step.

## In the app

Select a layer, then use the buttons at the top of its style panel:

- **Export style** shows the layer's style as JSON. You can edit it, then download it or copy it.
- **Import style…** opens a `.json` file. Before anything changes you see the file's JSON (you
  can edit it), any errors, and the layer's legend before and after the import. Undo reverts an
  import like any other change.

## Example

A polygon layer coloured by population density in five quantile classes, with a white outline,
labels from `name` from zoom 6, drawn from zoom 4, and only for features with `pop > 10000`:

```json
{
  "$schema": "https://raw.githubusercontent.com/josemzsandoval/texugo-map-creator/main/public/schemas/texugo-map-creator-symbology-v1.schema.json",
  "format": "texugo-map-creator/symbology",
  "version": 1,
  "exported_at": "2026-12-02T18:30:00.000Z",
  "source": { "layer_id": "districts", "title": "Districts", "geometry": "polygon" },
  "symbology": {
    "renderer": {
      "type": "graduated",
      "field": "density",
      "method": "quantile",
      "classes": 5,
      "breaks": [12, 48, 150, 600],
      "min": 0.4,
      "max": 9800,
      "ramp": "YlOrRd",
      "colors": ["#ffffb2", "#fecc5c", "#fd8d3c", "#f03b20", "#bd0026"],
      "mode": "classed",
      "null_color": "#cccccc"
    },
    "paint": { "fill-opacity": 0.8 },
    "stroke": { "color": "#ffffff", "opacity": 1, "width": 0.8 },
    "label": {
      "field": "name",
      "size": 12,
      "color": "#1f2937",
      "halo": "#ffffff",
      "halo_width": 1.5,
      "min_zoom": 6,
      "max_zoom": null
    },
    "zoom_range": { "min": 4, "max": null },
    "filter": {
      "mode": "builder",
      "ast": { "op": ">", "args": [{ "property": "pop" }, 10000] },
      "cql2_text": "pop > 10000"
    },
    "marker": null
  }
}
```

The `$schema` address lets editors such as VS Code check the file and complete field names as
you type. The app writes the address of the schema it serves; any copy of the schema works.

## Top level

| Field         | Required | Value                                                                     |
| ------------- | -------- | ------------------------------------------------------------------------- |
| `format`      | yes      | `"texugo-map-creator/symbology"`                                          |
| `version`     | yes      | `1`. A file with a higher version is refused with a message, not misread. |
| `source`      | yes      | Where the style came from: `geometry` (required), and `layer_id`, `title` |
| `symbology`   | yes      | The style; see below                                                      |
| `exported_at` | no       | ISO 8601 date and time of the export                                      |
| `$schema`     | no       | Address of the JSON Schema                                                |

`source.geometry` is `point`, `line` or `polygon`. **A file applies only to layers of the same
geometry**: a point style can't be imported onto a polygon layer. `layer_id` and `title` are for
people reading the file; the import doesn't use them.

## `symbology`

| Field        | Required | Value                                                       |
| ------------ | -------- | ----------------------------------------------------------- |
| `renderer`   | yes      | How features get their colour (and, for points, their size) |
| `paint`      | no       | Constant paint values for the geometry                      |
| `stroke`     | no       | Polygons: the outline, or `null`                            |
| `label`      | no       | Labels, or `null` for none                                  |
| `zoom_range` | no       | Zooms the layer is drawn at; missing = all zooms            |
| `filter`     | no       | Which features are drawn, or `null` for all                 |
| `marker`     | no       | Points: draw an image instead of the circle, or `null`      |

A field that is missing gets its default (no stroke, no label, all zooms, no filter, no marker),
so importing a file always replaces the whole style of the layer, not just the parts it lists.

**Common value types**

- **Colours**: `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()`, `rgba()`, `hsl()`, `hsla()` or a CSS
  colour name such as `teal`.
- **Opacities**: 0 to 1.
- **Widths and radii**: pixels, 0 to 100.
- **Zooms**: 0 to 24. `null` means no limit.

### `renderer`

`type` picks one of three renderers.

**`simple`**: one colour for every feature.

```json
{ "type": "simple", "color": "#2b8cbe" }
```

**`graduated`**: a numeric field in classes, from a colour ramp.

| Field        | Value                                                                                 |
| ------------ | ------------------------------------------------------------------------------------- |
| `field`      | A numeric field                                                                       |
| `method`     | `quantile`, `equal`, `jenks` or `manual`                                              |
| `classes`    | 2 to 9                                                                                |
| `breaks`     | The inner class boundaries, ascending: `classes - 1` numbers                          |
| `min`, `max` | The field's range when the breaks were worked out                                     |
| `ramp`       | The ramp's name (see below)                                                           |
| `colors`     | One colour per class, low to high. These are drawn; `ramp` only names their origin.   |
| `mode`       | `classed` (a colour per class) or `continuous` (colours blend across the range)       |
| `size`       | Points only, optional: `{ "from": 4, "to": 16 }` makes the radius grow with the class |
| `null_color` | Optional: the colour of features with no value                                        |

The breaks are stored, not recomputed, so a style keeps the same classes on another layer.
To refresh them for new data, pick the method again in the style panel.

**`categorized`**: a colour for each value of a field.

| Field         | Value                                                                                                                                                             |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `field`       | Any field                                                                                                                                                         |
| `ramp`        | The ramp the colours came from                                                                                                                                    |
| `categories`  | Up to 1000 entries: `value` (string, number or boolean), `color`, and optionally `label` (legend text) and `image` (points with a marker: this value's own image) |
| `other_color` | The colour of values not listed                                                                                                                                   |

```json
{
  "type": "categorized",
  "field": "kind",
  "ramp": "Set2",
  "categories": [
    { "value": "park", "color": "#66c2a5", "label": "Parks" },
    { "value": "school", "color": "#fc8d62" }
  ],
  "other_color": "#b3b3b3"
}
```

**Ramp names**: sequential `YlGnBu`, `YlOrRd`, `Blues`, `Greens`, `Reds`, `Purples`, `Viridis`;
diverging `RdYlBu`, `RdBu`, `BrBG`, `Spectral`; qualitative `Set2`, `Dark2`, `Paired`, `Set3`.

### `paint`

Constant [MapLibre paint](https://maplibre.org/maplibre-style-spec/layers/) values. Colours come
from the renderer, so only these keys are read, and only the ones for the file's geometry:

| Geometry | Keys                                                                                                     |
| -------- | -------------------------------------------------------------------------------------------------------- |
| point    | `circle-radius`, `circle-opacity`, `circle-stroke-color`, `circle-stroke-width`, `circle-stroke-opacity` |
| line     | `line-width`, `line-opacity`                                                                             |
| polygon  | `fill-opacity`                                                                                           |

### `stroke`

Polygons only: `{ "color", "opacity", "width" }`, all required. `null` draws no outline.

### `label`

Labels drawn from a field. Required: `field`, `size` (1 to 200 px), `color` and `halo` (the
outline colour). The rest are optional and map onto MapLibre's
[symbol layout and paint](https://maplibre.org/maplibre-style-spec/layers/#symbol):

| Field                                                                | Value                                                                                                      |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `opacity`, `halo_opacity`                                            | 0 to 1                                                                                                     |
| `halo_width`                                                         | px                                                                                                         |
| `min_zoom`, `max_zoom`                                               | Zooms the labels show at; `null` = no limit                                                                |
| `placement`                                                          | `point`, `line` or `line-center`                                                                           |
| `anchor`                                                             | `auto`, `center`, `left`, `right`, `top`, `bottom`, `top-left`, `top-right`, `bottom-left`, `bottom-right` |
| `offset`                                                             | `[x, y]`, in ems                                                                                           |
| `distance`, `rotate`                                                 | Radial offset (ems) and rotation (degrees)                                                                 |
| `rotation_alignment`, `pitch_alignment`                              | `auto`, `map`, `viewport` (and `viewport-glyph` for rotation)                                              |
| `keep_upright`, `spacing`, `max_angle`                               | Labels along lines                                                                                         |
| `justify`, `max_width`, `line_height`, `letter_spacing`, `transform` | Text layout                                                                                                |
| `overlap`, `ignore_placement`, `padding`, `avoid_edges`              | Collisions with other labels                                                                               |

### `zoom_range`

`{ "min": 4, "max": 16 }`: the layer is drawn from zoom `min` (inclusive) up to `max`
(exclusive). `null` on either side means no limit.

### `filter`

Which features the layer draws, as [CQL2](https://docs.ogc.org/is/21-065r2/21-065r2.html):

| Field       | Value                                                                                 |
| ----------- | ------------------------------------------------------------------------------------- |
| `mode`      | `builder` or `text`                                                                   |
| `ast`       | The expression as CQL2-JSON, e.g. `{"op": ">", "args": [{"property": "pop"}, 10000]}` |
| `cql2_text` | The same expression as CQL2 text, e.g. `pop > 10000`, shown to people                 |

The app builds the MapLibre filter from `ast`. It understands the comparisons `=`, `<>`, `<`,
`<=`, `>`, `>=`, and `like`, `in`, `between`, `isNull`, combined with `and`, `or` and `not`.

### `marker`

Points only: draw an image instead of the circle. `null` keeps the circle.

| Field           | Value                                                                                                                                                                  |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `url`           | Required. A public `http(s)` address of a PNG, JPEG, GIF, WebP, AVIF, BMP, ICO or SVG image, at most 1 MB and 4096 × 4096 px                                           |
| `size`          | Required. The image's longest side, 1 to 128 px                                                                                                                        |
| `opacity`       | 0 to 1                                                                                                                                                                 |
| `rotate`        | Degrees clockwise, -360 to 360                                                                                                                                         |
| `allow_overlap` | Draw every symbol even where they overlap (default `true`)                                                                                                             |
| `halo`          | [font-gis](https://github.com/Viglino/font-gis) icons only: `{ "color", "width" }` (0 to 10 px) outlines the tinted icon. Missing = white, 1.5 px; `null` = no outline |

The browser loads each image itself, so the image server must allow cross-origin requests
(CORS). The import dialog checks every image before it applies the style. font-gis icons are
tinted with the renderer's colours; other images are drawn as they are.

## What happens on import

1. Files larger than 1 MB are refused, and so is anything that isn't JSON with
   `"format": "texugo-map-creator/symbology"`.
2. The file is checked against the format. The dialog lists up to ten problems with their
   paths, such as `symbology.renderer.colors.0: Not a colour`.
3. `source.geometry` must match the layer's geometry.
4. Everything is applied to the layer at once. Then:
   - **Fields the layer doesn't have** (used by the renderer, labels or filter) are listed, and
     the layer is marked for review. The style still applies; check it in the panel.
   - **A filter that can't be built** for the layer is skipped, and the layer keeps its own.
5. Fields the format doesn't know are ignored, so files from newer builds of version 1 still
   open.

## Writing files by hand or with other tools

- Start from an exported file: it already has every field the layer uses.
- Validate with any JSON Schema (2020-12) validator against
  `public/schemas/texugo-map-creator-symbology-v1.schema.json`, or paste the file into the import dialog, which
  shows the same errors the app would.
- Use plain values only. MapLibre expressions belong in the map document, not here; the
  renderer is what turns a field into colours.
