/**
 * The documentation page (`#/docs`): what Texugo Map Creator is, the map document and its
 * JSON Schemas, and how to open a map here or in another MapLibre viewer.
 *
 * Prose goes through `rt()`: like `t()`, but `{{name}}` slots become elements (code, links,
 * button names), so identifiers never sit inside a translated string.
 */
import { ArrowSquareOut, Check, Copy, GithubLogo, MapTrifold } from '@phosphor-icons/react';
import { Fragment, useCallback, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { AUTHOR_GITHUB, AUTHOR_URL, REPO_URL } from '@/appInfo';
import { Button } from '@/components/ui/Button';
import { VersionLink } from '@/components/VersionLink';
import { SettingsMenu } from '@/features/settings/SettingsMenu';
import { routeHref } from '@/router';
import { DATA_EXAMPLES, FORMAT_NAMES } from '@/sources/examples';
import { FONT_GIS_HOME, FONT_GIS_LICENSE_URL } from '@/symbology/fontGis';

import {
  DECK_EXCERPT,
  MAP_SCHEMA_HREF,
  MAP_SCHEMA_ID,
  MINIMAL_DOCUMENT,
  pretty,
  SYMBOLOGY_EXAMPLE,
  SYMBOLOGY_SCHEMA_HREF,
  SYMBOLOGY_SCHEMA_ID,
  VIEWER_SNIPPET,
} from './docsExamples';

const STYLE_SPEC_URL = 'https://maplibre.org/maplibre-style-spec/';
const SYMBOLOGY_DOC_URL = `${REPO_URL}/blob/main/docs/symbology-json.md`;
const SOURCE_KINDS = [
  'geojson-url',
  'geojson-file',
  'vector-xyz',
  'tilejson',
  'pmtiles',
  'flatgeobuf',
  'geozarr',
  'cog',
  'raster-xyz',
  'wms',
  'ogcapi',
  'wfs',
  'arcgis-map',
  'arcgis-feature',
];
const DECK_TYPES = [
  'GeoJsonLayer',
  'ScatterplotLayer',
  'TextLayer',
  'IconLayer',
  'PathLayer',
  'ArcLayer',
  'HeatmapLayer',
  'HexagonLayer',
  'GridLayer',
];

const MARK = '\u0000';

/** `t()` whose `{{slot}}` placeholders are replaced by the given elements. */
function useRich() {
  const { t } = useTranslation();
  return useCallback(
    (key: string, parts: Record<string, ReactNode>): ReactNode[] => {
      const slots = Object.fromEntries(Object.keys(parts).map((k) => [k, `${MARK}${k}${MARK}`]));
      const text = String(t(key, slots));
      return text
        .split(MARK)
        .map((piece, i) =>
          i % 2 === 1 ? <Fragment key={i}>{parts[piece]}</Fragment> : piece || null,
        );
    },
    [t],
  );
}

// --- small building blocks -------------------------------------------------------------

function C({ children }: { children: ReactNode }) {
  return (
    <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[0.85em] text-fg">
      {children}
    </code>
  );
}

/** Several identifiers, comma separated. */
function Codes({ items }: { items: string[] }) {
  return (
    <>
      {items.map((s, i) => (
        <Fragment key={s}>
          {i > 0 && ', '}
          <C>{s}</C>
        </Fragment>
      ))}
    </>
  );
}

function A({ href, children }: { href: string; children: ReactNode }) {
  const external = /^https?:/.test(href);
  return (
    <a
      href={href}
      className="font-medium text-accent underline underline-offset-2 hover:text-accent-hover"
      {...(external ? { target: '_blank', rel: 'noreferrer' } : {})}
    >
      {children}
    </a>
  );
}

function CopyButton({ text, label }: { text: string; label?: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard (e.g. an insecure page): the text can still be selected.
    }
  };
  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={copied ? undefined : label}
      className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-xs text-fg-subtle hover:bg-slate-100 hover:text-fg"
    >
      {copied ? (
        <Check aria-hidden className="h-3.5 w-3.5" />
      ) : (
        <Copy aria-hidden className="h-3.5 w-3.5" />
      )}
      {copied ? t('Copied') : t('Copy')}
    </button>
  );
}

function CodeBlock({ code, label }: { code: string; label: string }) {
  return (
    <figure className="relative my-4 overflow-hidden rounded-lg border border-line bg-surface">
      <figcaption className="flex items-center justify-between border-b border-line px-3 py-1.5 text-xs text-fg-subtle">
        <span>{label}</span>
        <CopyButton text={code} />
      </figcaption>
      <pre className="max-h-[28rem] overflow-auto p-3 font-mono text-xs leading-relaxed text-fg">
        <code>{code}</code>
      </pre>
    </figure>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-6">
      <h2 id={`${id}-h`} className="text-2xl font-semibold tracking-tight text-fg">
        {title}
      </h2>
      <div className="mt-4 space-y-4 leading-relaxed text-fg-muted [&_li]:pl-1 [&_ol]:list-decimal [&_ol]:space-y-2 [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-6">
        {children}
      </div>
    </section>
  );
}

function H3({ children }: { children: ReactNode }) {
  return <h3 className="pt-2 text-lg font-semibold text-fg">{children}</h3>;
}

function SchemaCard({
  title,
  children,
  href,
  id,
}: {
  title: string;
  children: ReactNode;
  href: string;
  id: string;
}) {
  const { t } = useTranslation();
  return (
    <div className="rounded-lg border border-line bg-surface p-4">
      <h3 className="font-semibold text-fg">{title}</h3>
      <p className="mt-1 text-sm">{children}</p>
      <p className="mt-3 text-sm">
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
        >
          {t('Open the schema')}
          <ArrowSquareOut aria-hidden className="h-3.5 w-3.5" />
        </a>
      </p>
      <p className="mt-2 break-all text-xs">
        <span className="text-fg-subtle">$id </span>
        <C>{id}</C>
      </p>
    </div>
  );
}

// --- page ------------------------------------------------------------------------------

export function DocsPage() {
  const { t } = useTranslation();
  const rt = useRich();

  const sections = [
    { id: 'docs-about', title: t('What Texugo Map Creator is') },
    { id: 'docs-start', title: t('Making a map') },
    { id: 'docs-data', title: t('Example data') },
    { id: 'docs-document', title: t('The map document') },
    { id: 'docs-schemas', title: t('The JSON Schemas') },
    { id: 'docs-open', title: t('Opening a map') },
    { id: 'docs-viewer', title: t('Using the map in another MapLibre viewer') },
    { id: 'docs-symbology', title: t('Symbology files') },
  ] as const;
  const title = (id: (typeof sections)[number]['id']) =>
    sections.find((s) => s.id === id)?.title ?? '';

  const meta = <C>metadata.texugo_map_creator</C>;
  const b = (s: string) => <strong className="font-medium text-fg">{s}</strong>;

  return (
    <div className="min-h-dvh bg-sunken text-fg">
      <header className="bg-admin-nav text-admin-nav-fg">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-5 py-3 sm:px-8">
          <a
            href={routeHref('home')}
            className="flex items-center gap-2 rounded"
            aria-label={t('Texugo Map Creator home')}
          >
            <img src="./logo.png" alt="" aria-hidden className="h-9 w-9" />
            <span className="font-semibold text-white">Texugo Map Creator</span>
          </a>
          <VersionLink className="rounded text-xs text-admin-nav-muted hover:text-white" />
          <nav className="ml-auto flex items-center gap-1" aria-label={t('Site')}>
            <Button
              asChild
              size="sm"
              variant="ghost"
              className="!text-admin-nav-fg hover:!bg-white/10"
            >
              <a href={routeHref('map')}>
                <MapTrifold aria-hidden className="h-4 w-4" />
                {t('Open the editor')}
              </a>
            </Button>
            <Button
              asChild
              size="sm"
              variant="ghost"
              className="!text-admin-nav-fg hover:!bg-white/10"
            >
              <a href={REPO_URL} target="_blank" rel="noreferrer">
                <GithubLogo aria-hidden className="h-4 w-4" />
                GitHub
              </a>
            </Button>
            <SettingsMenu />
          </nav>
        </div>
        <div className="mx-auto max-w-6xl px-5 pb-10 pt-6 sm:px-8">
          <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
            {t('Documentation')}
          </h1>
          <p className="mt-3 max-w-2xl text-white/90">
            {t(
              'How Texugo Map Creator works, what a map file contains, and how to open a map here or in another MapLibre viewer.',
            )}
          </p>
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-10 sm:px-8 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <nav aria-label={t('On this page')} className="lg:sticky lg:top-6 lg:self-start">
          <p className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">
            {t('On this page')}
          </p>
          {/* Buttons, not #anchors: the hash picks the page (src/router.ts). */}
          <ul className="mt-2 space-y-1 text-sm">
            {sections.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  className="text-left text-fg-muted hover:text-accent"
                  onClick={() =>
                    document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth' })
                  }
                >
                  {s.title}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <main className="min-w-0 max-w-3xl space-y-14">
          <Section id="docs-about" title={title('docs-about')}>
            <p>
              {t(
                'Texugo Map Creator builds a map in your browser and saves it as a MapLibre style: one JSON file that this app opens again and any MapLibre viewer can draw.',
              )}
            </p>
            <ul>
              <li>
                {t(
                  'No backend and no account. Nothing is uploaded: the map is built on this page.',
                )}
              </li>
              <li>
                {t(
                  'Your browser reads every data source itself, so each service must allow cross-origin requests (CORS).',
                )}
              </li>
              <li>
                {t(
                  'The map you are working on is kept in this browser as a draft. Export it to keep a copy or to share it.',
                )}
              </li>
              <li>{t('Every change can be undone and redone (Ctrl+Z, Ctrl+Shift+Z).')}</li>
            </ul>
          </Section>

          <Section id="docs-start" title={title('docs-start')}>
            <ol>
              <li>
                {rt('Start a new map, open a file, or open one of the {{examples}}.', {
                  examples: <A href={routeHref('home')}>{t('examples on the home page')}</A>,
                })}
              </li>
              <li>
                {rt(
                  'Press {{add}} to add data: GeoJSON, CSV, shapefile, KML, GPX and FlatGeobuf files and URLs, PMTiles, TileJSON and XYZ vector tiles, XYZ raster tiles, GeoZarr, GeoTIFF / COG, WMS, WFS, OGC API Features, and ArcGIS MapServer and FeatureServer.',
                  { add: b(t('Add layer')) },
                )}{' '}
                {rt(
                  'Ordinary GeoTIFFs work too, but those without tiles only up to {{size}} pixels. Large ones without overviews are drawn only when you zoom in. For the rest, make a COG with GDAL: {{command}}.',
                  {
                    size: '4096 × 4096',
                    command: <C>gdal_translate input.tif output.tif -of COG</C>,
                  },
                )}{' '}
                {t(
                  'CSV needs longitude and latitude columns in degrees, and a shapefile must be zipped. These files are converted to GeoJSON and kept inside the map (up to 5 MB).',
                )}{' '}
                {t(
                  'For larger data, host a FlatGeobuf file and add its URL: only the parts in view are read, so it can hold many gigabytes.',
                )}
              </li>
              <li>
                {t(
                  'Select a layer to style it: simple, graduated or categorized colours, icons, labels, a filter and the zooms it is drawn at.',
                )}
              </li>
              <li>
                {t(
                  'Add deck.gl overlays (arcs, hexagons, heatmaps, text and more) on top of the map or between its layers.',
                )}
              </li>
              <li>{t('Pick a basemap and, if you like, the globe view.')}</li>
              <li>
                {rt('Use {{export}} to download the style JSON, copy it, or view it.', {
                  export: b(t('Export')),
                })}
              </li>
            </ol>
          </Section>

          <Section id="docs-data" title={title('docs-data')}>
            <p>
              {rt(
                'Open data to try each format with. In {{add}}, {{use}} fills in the form for you; or copy an address from here. These are public services of other organisations, so one can be offline at times.',
                { add: b(t('Add layer')), use: b(t('Use')) },
              )}
            </p>
            <dl className="divide-y divide-line rounded-lg border border-line bg-surface">
              {DATA_EXAMPLES.map((e) => (
                <div key={e.url} className="px-4 py-3">
                  <dt className="font-medium text-fg">
                    {FORMAT_NAMES[e.format]}: {t(e.title)}
                  </dt>
                  <dd className="mt-1 flex items-start gap-2 text-sm">
                    <span className="min-w-0 flex-1 break-all">
                      <C>{e.url}</C>
                    </span>
                    <CopyButton
                      text={e.url}
                      label={t('Copy the address of {{title}}', {
                        title: `${FORMAT_NAMES[e.format]}: ${t(e.title)}`,
                      })}
                    />
                  </dd>
                  {e.layer && (
                    <dd className="mt-1 break-all text-sm">
                      {t('Layer')}: <C>{e.layer}</C>
                    </dd>
                  )}
                  {e.rows && (
                    <dd className="mt-1 text-sm">
                      {t('Source layers to draw')}: <Codes items={e.rows.map((r) => r.id)} />
                    </dd>
                  )}
                  {e.maxzoom && (
                    <dd className="mt-1 text-sm">
                      {t('Max zoom of the tiles')}: {e.maxzoom}
                    </dd>
                  )}
                  <dd className="mt-1 text-sm">
                    <A href={e.sourceUrl}>{t('Data source')}</A> {e.provider} ({t(e.licence)})
                  </dd>
                </div>
              ))}
            </dl>
          </Section>

          <Section id="docs-document" title={title('docs-document')}>
            <p>
              {rt(
                'A map is saved as a MapLibre style, version 8 (see the {{spec}}). Everything Texugo Map Creator adds sits under {{meta}}: other viewers ignore it and still draw the map.',
                { spec: <A href={STYLE_SPEC_URL}>{t('MapLibre style specification')}</A>, meta },
              )}
            </p>

            <H3>{t('A small map')}</H3>
            <p>{t('A basemap, a GeoJSON source with two points, and one circle layer:')}</p>
            <CodeBlock code={pretty(MINIMAL_DOCUMENT)} label="my-first-map.json" />

            <H3>{t('The map settings')}</H3>
            <p>{rt('Under {{meta}} at the top of the style:', { meta })}</p>
            <div className="overflow-x-auto rounded-lg border border-line bg-surface">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line text-fg">
                  <tr>
                    <th className="px-3 py-2 font-medium">{t('Field')}</th>
                    <th className="px-3 py-2 font-medium">{t('Value')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line align-top">
                  <tr>
                    <td className="px-3 py-2">
                      <C>schema_version</C>
                    </td>
                    <td className="px-3 py-2">
                      {rt('Required. Always {{one}}.', { one: <C>1</C> })}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2">
                      <Codes items={['title', 'description']} />
                    </td>
                    <td className="px-3 py-2">{t('The map title and description.')}</td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2">
                      <C>sources</C>
                    </td>
                    <td className="px-3 py-2">
                      {rt(
                        'How each source was added, by source id: {{kind}} and {{title}}, and for services {{url}}, {{params}}, {{extent}} and {{legends}}. Kinds: {{kinds}}.',
                        {
                          kind: <C>kind</C>,
                          title: <C>title</C>,
                          url: <C>url</C>,
                          params: <C>params</C>,
                          extent: <C>extent</C>,
                          legends: <C>legends</C>,
                          kinds: <Codes items={SOURCE_KINDS} />,
                        },
                      )}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2">
                      <C>deck</C>
                    </td>
                    <td className="px-3 py-2">{t('The deck.gl layers, bottom to top.')}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <H3>{t('Layers')}</H3>
            <ul>
              <li>
                {rt(
                  'Layers you edit in the app carry {{meta}} with {{layer_id}} (the id of their source) and their style settings: renderer, filter, label, stroke, marker and opacity. Their {{paint}} and {{filter}} are what MapLibre draws.',
                  {
                    meta,
                    layer_id: <C>layer_id</C>,
                    paint: <C>paint</C>,
                    filter: <C>filter</C>,
                  },
                )}
              </li>
              <li>
                {rt(
                  'The app also writes helper layers for labels ({{label}}), polygon outlines ({{outline}}) and image markers ({{icon}}). They are marked {{derived}}: opening a map removes them and builds them again from the settings, so there is no need to edit them.',
                  {
                    label: <C>&lt;id&gt;__label</C>,
                    outline: <C>&lt;id&gt;__outline</C>,
                    icon: <C>&lt;id&gt;__icon</C>,
                    derived: <C>"derived": true</C>,
                  },
                )}
              </li>
              <li>
                {rt("A layer's opacity is multiplied into its opacity paint as {{expr}}.", {
                  expr: <C>["*", value, opacity]</C>,
                })}
              </li>
              <li>
                {t(
                  'Layers without these settings, such as symbol or background layers from another style, are drawn and exported as they are, but are not listed in the layer panel.',
                )}
              </li>
            </ul>

            <H3>{t('deck.gl layers')}</H3>
            <p>
              {rt('Each entry of {{deck}} is one deck.gl layer. This one writes the place names:', {
                deck: <C>metadata.texugo_map_creator.deck</C>,
              })}
            </p>
            <CodeBlock code={pretty(DECK_EXCERPT)} label="deck.gl" />
            <ul>
              <li>
                {rt('{{type}}: one of {{types}}.', {
                  type: <C>type</C>,
                  types: <Codes items={DECK_TYPES} />,
                })}
              </li>
              <li>
                {rt(
                  '{{source}}: a GeoJSON source of the style. Or {{data}}: a GeoJSON URL of its own.',
                  { source: <C>source</C>, data: <C>data</C> },
                )}
              </li>
              <li>
                {rt(
                  '{{beforeId}}: draw the layer below this style layer. Without it, the layer is drawn on top of the map.',
                  { beforeId: <C>beforeId</C> },
                )}
              </li>
              <li>
                {rt(
                  '{{props}}: deck.gl props. A value is a constant (colours as {{hex}} or {{rgba}}) or a MapLibre expression read from each feature, such as {{get}}. Positions and paths come from the feature geometry.',
                  {
                    props: <C>props</C>,
                    hex: <C>#rrggbb[aa]</C>,
                    rgba: <C>[r, g, b, a]</C>,
                    get: <C>["get", "name"]</C>,
                  },
                )}
              </li>
              <li>
                {rt('Optional: {{others}}.', {
                  others: (
                    <Codes
                      items={[
                        'title',
                        'visible',
                        'opacity',
                        'minzoom',
                        'maxzoom',
                        'filter',
                        'style',
                      ]}
                    />
                  ),
                })}
              </li>
            </ul>
          </Section>

          <Section id="docs-schemas" title={title('docs-schemas')}>
            <p>
              {t(
                'Two JSON Schemas (draft 2020-12) describe the files Texugo Map Creator writes. Editors and other tools use them to check a file and to suggest field names as you type.',
              )}
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <SchemaCard title={t('Map document')} href={MAP_SCHEMA_HREF} id={MAP_SCHEMA_ID}>
                {t("A whole map: the MapLibre style and Texugo Map Creator's settings.")}
              </SchemaCard>
              <SchemaCard
                title={t('Symbology file')}
                href={SYMBOLOGY_SCHEMA_HREF}
                id={SYMBOLOGY_SCHEMA_ID}
              >
                {t('The style of one layer, to copy to another layer or to share.')}
              </SchemaCard>
            </div>

            <H3>{t('Using a schema')}</H3>
            <ul>
              <li>
                {rt(
                  'Put {{schema}} at the top of a file, with the schema address, and editors such as VS Code check the file as you type. The app accepts this key in both kinds of file.',
                  { schema: <C>"$schema"</C> },
                )}
              </li>
              <li>
                {t(
                  'Check files in a script or a CI job with any JSON Schema validator that supports draft 2020-12.',
                )}
              </li>
              <li>
                {t(
                  "The map schema checks the outline of the style and Texugo Map Creator's settings in detail. The MapLibre parts (paint, layout, expressions) are checked by the MapLibre style specification's validator, as the app does when it opens a map.",
                )}
              </li>
            </ul>
            <CodeBlock
              code={pretty({ $schema: MAP_SCHEMA_ID, version: 8, sources: {}, layers: [] })}
              label="my-map.json"
            />
          </Section>

          <Section id="docs-open" title={title('docs-open')}>
            <p>
              {rt(
                'Press {{open}} in the editor, or {{openMap}} on the home page. A map can come from:',
                {
                  open: b(t('Open')),
                  openMap: b(t('Open a map')),
                },
              )}
            </p>
            <ul>
              <li>{rt('{{file}}: a JSON file of up to 50 MB.', { file: b(t('File')) })}</li>
              <li>
                {rt('{{paste}}: paste the JSON, then press {{check}}.', {
                  paste: b(t('Paste')),
                  check: b(t('Check')),
                })}
              </li>
              <li>
                {rt(
                  '{{url}}: your browser downloads the file, so its server must allow cross-origin requests (CORS).',
                  { url: b('URL') },
                )}
              </li>
            </ul>
            <p>
              {t(
                'Before a map replaces the one you have, the app checks it in three steps and shows what it found:',
              )}
            </p>
            <ol>
              <li>
                {t(
                  "The MapLibre style specification's validator: the style must be version 8 and well formed.",
                )}
              </li>
              <li>
                {rt(
                  "Texugo Map Creator's settings under {{meta}}, with the same rules as the JSON Schema.",
                  {
                    meta,
                  },
                )}
              </li>
              <li>
                {t(
                  'References: the source of every deck.gl layer must exist and be a GeoJSON source, and deck.gl layer ids must differ from each other and from the style layer ids.',
                )}
              </li>
            </ol>
            <p>
              {rt(
                "Errors stop the map from opening, and each one names its place in the file. Warnings don't: for example, a deck.gl layer whose {{beforeId}} names no layer is drawn on top of the map.",
                { beforeId: <C>beforeId</C> },
              )}
            </p>
            <p>
              {t(
                'If the current map has changes that were not exported, the app tells you before it replaces them.',
              )}
            </p>

            <H3>{t('Plain MapLibre styles')}</H3>
            <p>
              {t(
                'A style made elsewhere opens too. Its circle, line, fill and raster layers become layers you can edit; its other layers are drawn as they are.',
              )}
            </p>

            <H3>{t('Writing a map by hand')}</H3>
            <ol>
              <li>
                {t('Start from the small map above, or export a map from the app and change it.')}
              </li>
              <li>
                {rt('Add each source to {{sources}} of {{meta}}, with its kind and title.', {
                  sources: <C>sources</C>,
                  meta,
                })}
              </li>
              <li>
                {rt(
                  'Give each layer you want to edit {{meta}} with {{layer_id}} set to the id of its source.',
                  {
                    meta,
                    layer_id: <C>layer_id</C>,
                  },
                )}
              </li>
              <li>
                {rt(
                  'Open it with {{open}} → {{paste}} and press {{check}}: the app lists every problem.',
                  {
                    open: b(t('Open')),
                    paste: b(t('Paste')),
                    check: b(t('Check')),
                  },
                )}
              </li>
            </ol>
          </Section>

          <Section id="docs-viewer" title={title('docs-viewer')}>
            <p>
              {rt(
                'The exported file is a standard MapLibre style. Give it to the {{style}} option of MapLibre GL JS, or open it in any other MapLibre viewer:',
                { style: <C>style</C> },
              )}
            </p>
            <CodeBlock code={VIEWER_SNIPPET} label="main.js" />
            <ul>
              <li>
                {rt(
                  'Only Texugo Map Creator draws the deck.gl layers. Other viewers ignore them; to show them, build deck.gl layers from {{deck}} in your own page.',
                  { deck: <C>metadata.texugo_map_creator.deck</C> },
                )}
              </li>
              <li>
                {rt(
                  'PMTiles sources ({{pm}}) need the PMTiles protocol, as in the first lines of the example.',
                  {
                    pm: <C>pmtiles://…</C>,
                  },
                )}
              </li>
              <li>
                {rt(
                  'FlatGeobuf ({{fgb}}), GeoZarr ({{gz}}) and COG ({{cog}}) sources need their protocols: JavaScript modules published with this app ({{fgbFile}}, {{gzFile}}, {{cogFile}}). The example imports them; you can also host copies.',
                  {
                    fgb: <C>flatgeobuf://…</C>,
                    fgbFile: <C>flatgeobuf-protocol.js</C>,
                    gz: <C>geozarr://…</C>,
                    cog: <C>cog://…</C>,
                    gzFile: <C>geozarr-protocol.js</C>,
                    cogFile: <C>cog-protocol.js</C>,
                  },
                )}
              </li>
              <li>
                {rt(
                  'Point layers drawn with an image use the image id {{marker}}. The viewer adds each image when MapLibre asks for it ({{event}}), as the example does.',
                  { marker: <C>marker:&lt;url&gt;</C>, event: <C>styleimagemissing</C> },
                )}
              </li>
              <li>
                {rt(
                  "font-gis icons are tinted with the layer's colours, so they must be added as SDF images ({{sdf}}). The app builds them in {{markers}} and {{sdfFile}}; copy that code to draw them the same way.",
                  {
                    sdf: <C>{'{ sdf: true }'}</C>,
                    markers: (
                      <A href={`${REPO_URL}/blob/main/src/symbology/markers.ts`}>markers.ts</A>
                    ),
                    sdfFile: <A href={`${REPO_URL}/blob/main/src/symbology/sdf.ts`}>sdf.ts</A>,
                  },
                )}
              </li>
              <li>
                {rt(
                  'The credits of basemaps and services are in the attribution of their sources, and MapLibre shows them on the map. If the map uses {{fontGis}} icons, credit them too ({{license}}).',
                  {
                    fontGis: <A href={FONT_GIS_HOME}>font-gis</A>,
                    license: <A href={FONT_GIS_LICENSE_URL}>CC BY 4.0</A>,
                  },
                )}
              </li>
            </ul>
          </Section>

          <Section id="docs-symbology" title={title('docs-symbology')}>
            <p>
              {t(
                'A symbology file holds the style of one layer, not a whole map: its renderer, paint, outline, labels, zoom range, filter and marker. Use it to copy a style from one layer to another, or to share it.',
              )}
            </p>
            <ul>
              <li>
                {rt(
                  'Select a layer. {{export}}, at the top of its style panel, shows the style as JSON to download or copy.',
                  { export: b(t('Export style')) },
                )}
              </li>
              <li>
                {rt(
                  '{{import}} opens a file and shows any errors and the legend before and after. Undo reverts an import.',
                  { import: b(t('Import style…')) },
                )}
              </li>
              <li>
                {rt('A file applies only to layers of the same geometry: {{geoms}}.', {
                  geoms: <Codes items={['point', 'line', 'polygon']} />,
                })}
              </li>
              <li>
                {t(
                  "Parts a file leaves out get their defaults, so an import replaces the layer's whole style.",
                )}
              </li>
            </ul>
            <CodeBlock code={pretty(SYMBOLOGY_EXAMPLE)} label="places.symbology.json" />
            <p>
              {rt('Every field is described in the {{doc}}.', {
                doc: <A href={SYMBOLOGY_DOC_URL}>{t('symbology file reference')}</A>,
              })}
            </p>
          </Section>
        </main>
      </div>

      <footer className="border-t border-line">
        <div className="mx-auto max-w-6xl space-y-2 px-5 py-6 text-center text-xs text-fg-subtle sm:px-8">
          <p>
            {t('Texugo Map Creator is free software under the GNU GPL, version 3 or later.')}{' '}
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="underline hover:text-fg">
              {t('Source code')}
            </a>
          </p>
          <p>
            {t('Made by')}{' '}
            <a
              href={AUTHOR_URL}
              target="_blank"
              rel="noreferrer author"
              className="inline-flex items-center gap-1 align-bottom underline hover:text-fg"
              data-testid="docs-author"
            >
              <GithubLogo aria-hidden className="h-3.5 w-3.5" />
              {AUTHOR_GITHUB}
            </a>
          </p>
        </div>
      </footer>
    </div>
  );
}
