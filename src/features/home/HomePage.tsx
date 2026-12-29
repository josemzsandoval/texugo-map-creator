/**
 * The home page: what Texugo Map Creator does, and the ways into the editor: a new map,
 * the draft kept in this browser, a map file, or one of the examples.
 */
import {
  BookOpen,
  CloudArrowDown,
  DownloadSimple,
  FolderOpen,
  GithubLogo,
  Globe,
  Palette,
  Plus,
  Stack,
  Translate,
  WifiHigh,
} from '@phosphor-icons/react';
import { Fragment, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { AUTHOR_GITHUB, AUTHOR_URL, REPO_URL } from '@/appInfo';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { VersionLink } from '@/components/VersionLink';
import { deckLayersOf } from '@/document/meta';
import { isDirty, mapTitle, useComposer } from '@/features/composer/composerSlice';
import { ImportDialog } from '@/features/io/ImportDialog';
import { SettingsMenu } from '@/features/settings/SettingsMenu';
import { dataLayers } from '@/map/styleDoc';
import { navigate, routeHref } from '@/router';
import { FONT_GIS_HOME, FONT_GIS_LICENSE_URL } from '@/symbology/fontGis';

import { EXAMPLES, loadExample, type Example } from './examples';

// --- the hero's map sheet: contour lines around a summit, over a graticule -----------

function contour(cx: number, cy: number, r: number, phase: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    const k = 1 + 0.14 * Math.sin(3 * a + phase) + 0.07 * Math.cos(5 * a - phase * 0.6);
    pts.push(
      `${(cx + Math.cos(a) * r * k * 1.35).toFixed(1)},${(cy + Math.sin(a) * r * k).toFixed(1)}`,
    );
  }
  return `M${pts.join('L')}Z`;
}

const CONTOURS = [
  ...Array.from({ length: 11 }, (_, i) => contour(930, 250, 26 + i * 30, 0.4 + i * 0.22)),
  ...Array.from({ length: 6 }, (_, i) => contour(160, 520, 30 + i * 34, 2.1 + i * 0.3)),
];

function MapSheet() {
  return (
    <svg
      aria-hidden
      className="pointer-events-none absolute inset-0 h-full w-full"
      viewBox="0 0 1200 560"
      preserveAspectRatio="xMidYMid slice"
    >
      <g className="stroke-admin-marker" strokeOpacity="0.16" strokeWidth="1">
        {Array.from({ length: 13 }, (_, i) => (
          <line key={`x${i}`} x1={i * 100} y1="0" x2={i * 100} y2="560" />
        ))}
        {Array.from({ length: 6 }, (_, i) => (
          <line key={`y${i}`} x1="0" y1={i * 100 + 30} x2="1200" y2={i * 100 + 30} />
        ))}
      </g>
      <g fill="none" className="stroke-brand-500" strokeOpacity="0.22">
        {CONTOURS.map((d, i) => (
          <path key={i} d={d} strokeWidth={i % 5 === 4 ? 2 : 1.2} />
        ))}
      </g>
    </svg>
  );
}

// --- page --------------------------------------------------------------------------------

function Feature({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex gap-3">
      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-700">
        {icon}
      </div>
      <div>
        <dt className="font-medium text-fg">{title}</dt>
        <dd className="mt-0.5 text-sm text-fg-muted">{children}</dd>
      </div>
    </div>
  );
}

type Pending = { kind: 'new' } | { kind: 'example'; example: Example };

export function HomePage() {
  const { t } = useTranslation();
  const style = useComposer((s) => s.style);
  const dirty = useComposer(isDirty);
  const [importOpen, setImportOpen] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const layerCount = dataLayers(style).length + deckLayersOf(style).length;
  const draftTitle = mapTitle(style) || t('Untitled map');

  const startNew = () => {
    useComposer.getState().newMap();
    navigate('map');
  };

  const openExample = async (example: Example) => {
    setBusy(example.file);
    setError(null);
    try {
      useComposer.getState().loadDocument(await loadExample(example.file));
      navigate('map');
    } catch (e) {
      setError(
        t('Could not open the example: {{error}}', {
          error: e instanceof Error ? e.message : String(e),
        }),
      );
    } finally {
      setBusy(null);
    }
  };

  const run = (p: Pending) => {
    if (p.kind === 'new') startNew();
    else void openExample(p.example);
  };

  /** Replacing a map with unexported changes asks first. */
  const ask = (p: Pending) => {
    if (dirty && layerCount > 0) setPending(p);
    else run(p);
  };

  return (
    <div className="min-h-dvh bg-sunken text-fg">
      <header className="relative overflow-hidden bg-admin-nav text-admin-nav-fg">
        <MapSheet />
        <div className="relative mx-auto max-w-6xl px-5 pb-14 pt-4 sm:px-8 sm:pb-20">
          <nav className="flex items-center justify-end gap-1" aria-label={t('Site')}>
            <Button
              asChild
              size="sm"
              variant="ghost"
              className="!text-admin-nav-fg hover:!bg-white/10"
            >
              <a href={routeHref('docs')} data-testid="home-docs">
                <BookOpen aria-hidden className="h-4 w-4" />
                {t('Documentation')}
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

          <div className="mt-4 grid items-center gap-6 md:mt-12 md:gap-10 md:grid-cols-[minmax(0,1fr)_auto]">
            <div className="max-w-xl">
              <h1 className="text-4xl font-bold leading-tight tracking-tight text-white sm:text-5xl">
                Texugo Map Creator
              </h1>
              <p className="mt-4 text-lg leading-relaxed text-white/90">
                {t('Build a map in your browser and save it as a MapLibre style.')}
              </p>
              <p className="mt-3 leading-relaxed">
                {t(
                  'Add GeoJSON, vector tiles, WMS or OGC API data, style it, put deck.gl overlays on top, and export a style JSON that any MapLibre viewer can open. Nothing is uploaded: the map is built on this page.',
                )}
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Button size="lg" onClick={() => ask({ kind: 'new' })} data-testid="home-new">
                  <Plus aria-hidden className="h-5 w-5" />
                  {t('New map')}
                </Button>
                <Button
                  size="lg"
                  variant="ghost"
                  className="!text-white ring-1 ring-inset ring-white/40 hover:!bg-white/10"
                  onClick={() => setImportOpen(true)}
                >
                  <FolderOpen aria-hidden className="h-5 w-5" />
                  {t('Open a map')}
                </Button>
              </div>

              {layerCount > 0 && (
                <div
                  className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-lg bg-white/[0.06] px-4 py-3 ring-1 ring-inset ring-white/15"
                  data-testid="home-draft"
                >
                  <div className="min-w-0">
                    <p className="text-sm text-admin-nav-muted">
                      {t('Your draft in this browser')}
                    </p>
                    <p className="truncate font-medium text-white">
                      {t('{{title}}, {{count}} layers', { title: draftTitle, count: layerCount })}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    className="ml-auto bg-admin-accent text-white hover:bg-admin-accent/85"
                    onClick={() => navigate('map')}
                  >
                    {t('Continue editing')}
                  </Button>
                </div>
              )}
            </div>

            <img
              src="./logo.png"
              alt={t('Texugo Map Creator logo: a honey badger standing on a map, next to a globe')}
              width={320}
              height={320}
              className="order-first w-28 drop-shadow-[0_18px_30px_rgba(0,0,0,0.35)] sm:w-40 md:order-last md:mx-auto md:w-72 lg:w-80"
            />
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-12 px-5 py-12 sm:px-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-labelledby="home-examples">
          <h2 id="home-examples" className="text-xl font-semibold tracking-tight">
            {t('Start from an example')}
          </h2>
          <p className="mt-1 text-sm text-fg-muted">
            {t('Open one to see how a map document is put together, then change it.')}
          </p>
          {error && (
            <Alert tone="error" className="mt-4">
              {error}
            </Alert>
          )}
          <ul className="mt-4 divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
            {EXAMPLES.map((ex) => (
              <li key={ex.file} className="transition-colors hover:bg-slate-50">
                <button
                  type="button"
                  onClick={() => ask({ kind: 'example', example: ex })}
                  disabled={busy !== null}
                  aria-busy={busy === ex.file || undefined}
                  className="group flex w-full items-start gap-4 px-4 pb-1.5 pt-4 text-left disabled:opacity-60"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-fg group-hover:text-accent">
                      {t(ex.title)}
                    </span>
                    <span className="mt-0.5 block text-sm text-fg-muted">{t(ex.description)}</span>
                    {ex.online && (
                      <span className="mt-1.5 inline-flex items-center gap-1 text-xs text-fg-subtle">
                        <WifiHigh aria-hidden className="h-3.5 w-3.5" />
                        {t('Reads a public demo service')}
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 shrink-0 text-sm font-medium text-accent">
                    {busy === ex.file ? t('Opening…') : t('Open')}
                  </span>
                </button>
                {/* Beside the button, not in it: links can't be inside a button. */}
                <p className="px-4 pb-4 text-xs text-fg-subtle">
                  {ex.sources.length ? (
                    <>
                      {t('Data source:')}{' '}
                      {ex.sources.map((s, i) => (
                        <Fragment key={s.url}>
                          {i > 0 && ', '}
                          <a
                            href={s.url}
                            target="_blank"
                            rel="noreferrer"
                            className="underline hover:text-fg"
                          >
                            {s.label}
                          </a>
                        </Fragment>
                      ))}
                    </>
                  ) : (
                    t('Sample data written for this app')
                  )}
                </p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="home-features">
          <h2 id="home-features" className="text-xl font-semibold tracking-tight">
            {t('What you can do')}
          </h2>
          <dl className="mt-5 space-y-5">
            <Feature
              icon={<CloudArrowDown aria-hidden className="h-5 w-5" />}
              title={t('Add data')}
            >
              {t(
                'GeoJSON, CSV, shapefile, KML, GPX and FlatGeobuf files and URLs, PMTiles, TileJSON and XYZ tiles, GeoZarr, GeoTIFF / COG, WMS, WFS, OGC API Features, and ArcGIS MapServer and FeatureServer.',
              )}
            </Feature>
            <Feature icon={<Palette aria-hidden className="h-5 w-5" />} title={t('Style it')}>
              {t(
                'Simple, graduated and categorized symbols, icons, labels, filters, zoom ranges and service legends.',
              )}
            </Feature>
            <Feature
              icon={<Stack aria-hidden className="h-5 w-5" />}
              title={t('Add deck.gl overlays')}
            >
              {t(
                'Arcs, hexagons, heatmaps, text and more, on top of the map or between its layers.',
              )}
            </Feature>
            <Feature
              icon={<DownloadSimple aria-hidden className="h-5 w-5" />}
              title={t('Export a MapLibre style')}
            >
              {t('One JSON file that this app opens again and any MapLibre viewer can draw.')}
            </Feature>
            <Feature
              icon={<Globe aria-hidden className="h-5 w-5" />}
              title={t('Basemaps and globe')}
            >
              {t('OpenStreetMap, Esri, OpenTopoMap or your own tiles, flat or on a globe.')}
            </Feature>
            <Feature
              icon={<Translate aria-hidden className="h-5 w-5" />}
              title={t('Your language')}
            >
              {t('English, Spanish and Portuguese, in light or dark mode.')}
            </Feature>
          </dl>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto max-w-6xl space-y-2 px-5 py-6 text-center text-xs text-fg-subtle sm:px-8">
          <p>
            {t('Texugo Map Creator is free software under the GNU GPL, version 3 or later.')}{' '}
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="underline hover:text-fg">
              {t('Source code')}
            </a>{' '}
            ·{' '}
            <a href={routeHref('docs')} className="underline hover:text-fg">
              {t('Documentation')}
            </a>{' '}
            · <VersionLink className="underline hover:text-fg" />
          </p>
          <p>
            {t('Point icons:')}{' '}
            <a
              href={FONT_GIS_HOME}
              target="_blank"
              rel="noreferrer"
              className="underline hover:text-fg"
            >
              font-gis
            </a>{' '}
            {t('by Jean-Marc Viglino,')}{' '}
            <a
              href={FONT_GIS_LICENSE_URL}
              target="_blank"
              rel="noreferrer license"
              className="underline hover:text-fg"
            >
              CC BY 4.0
            </a>
            . {t('Basemaps and services are credited on the map.')}
          </p>
          <p>
            {t('Made by')}{' '}
            <a
              href={AUTHOR_URL}
              target="_blank"
              rel="noreferrer author"
              className="inline-flex items-center gap-1 align-bottom underline hover:text-fg"
              data-testid="home-author"
            >
              <GithubLogo aria-hidden className="h-3.5 w-3.5" />
              {AUTHOR_GITHUB}
            </a>
          </p>
        </div>
      </footer>

      <ImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        dirty={dirty && layerCount > 0}
        onLoaded={() => navigate('map')}
      />
      <ConfirmDialog
        open={pending !== null}
        onCancel={() => setPending(null)}
        title={pending?.kind === 'new' ? t('Start a new map?') : t('Open the example?')}
        confirmLabel={pending?.kind === 'new' ? t('New map') : t('Open example')}
        tone="danger"
        onConfirm={() => {
          const p = pending;
          setPending(null);
          if (p) run(p);
        }}
      >
        {t('The current map has changes that were not exported. They will be lost.')}
      </ConfirmDialog>
    </div>
  );
}
