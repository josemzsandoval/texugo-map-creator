/**
 * The legend of a raster map service layer (src/symbology/rasterLegend.ts): WMS
 * legend images, the ArcGIS REST legend, or the colour ramp of a GeoZarr variable or a COG band.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Spinner } from '@/components/ui/Spinner';
import type { SourceLegend } from '@/document/meta';
import { arcgisLegend, type ArcgisLegendLayer } from '@/sources/arcgis';
import type { RasterLegendSource } from '@/symbology/rasterLegend';

function LegendImage({ item, titled }: { item: SourceLegend; titled: boolean }) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [item.url]);
  return (
    <li>
      {titled && <div className="mb-0.5 font-medium text-slate-700">{item.title}</div>}
      {failed ? (
        <span className="italic text-slate-500">{t('Legend unavailable')}</span>
      ) : (
        <img
          src={item.url}
          alt={t('Legend of {{title}}', { title: item.title })}
          loading="lazy"
          className="max-w-full rounded-sm bg-white"
          onError={() => setFailed(true)}
          data-testid="service-legend-image"
        />
      )}
    </li>
  );
}

type ArcgisLoad =
  { state: 'loading' } | { state: 'ready'; layers: ArcgisLegendLayer[] } | { state: 'failed' };

function ArcgisLegend({ root, layers }: { root: string; layers?: string[] }) {
  const { t } = useTranslation();
  const [load, setLoad] = useState<ArcgisLoad>({ state: 'loading' });
  useEffect(() => {
    let live = true;
    setLoad({ state: 'loading' });
    arcgisLegend(root).then(
      (layers) => live && setLoad({ state: 'ready', layers }),
      () => live && setLoad({ state: 'failed' }),
    );
    return () => {
      live = false;
    };
  }, [root]);

  if (load.state === 'loading') return <Spinner className="h-4 w-4" />;
  const shown =
    load.state === 'ready'
      ? load.layers.filter((l) => !layers || layers.includes(String(l.id)))
      : [];
  if (!shown.length) {
    return <span className="italic text-slate-500">{t('Legend unavailable')}</span>;
  }
  const titled = shown.length > 1;
  return (
    <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
      {shown.map((l) => (
        <li key={String(l.id)}>
          {titled && <div className="mb-0.5 font-medium text-slate-700">{l.name}</div>}
          <ul className="space-y-0.5">
            {l.items.map((it, i) => (
              <li key={`${i}:${it.label}`} className="flex items-center gap-2">
                <img
                  src={it.src}
                  alt=""
                  className="h-5 w-5 shrink-0 object-contain"
                  data-testid="service-legend-symbol"
                />
                <span className="truncate">{it.label || t('All features')}</span>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

function RampLegend({ legend }: { legend: Extract<RasterLegendSource, { kind: 'ramp' }> }) {
  const { t, i18n } = useTranslation();
  const text = (n: number) => n.toLocaleString(i18n.language, { maximumSignificantDigits: 6 });
  return (
    <>
      <div className="mb-1 truncate font-medium text-slate-700">
        {legend.field ?? t('Band {{band}}', { band: legend.band })}
      </div>
      <div
        className="h-3 w-full rounded-sm ring-1 ring-black/10"
        style={{ background: `linear-gradient(90deg, ${legend.colors.join(', ')})` }}
      />
      <div className="mt-0.5 flex justify-between tabular-nums">
        <span>{text(legend.range[0])}</span>
        <span>{text(legend.range[1])}</span>
      </div>
    </>
  );
}

export function RasterLegend({ legend }: { legend: RasterLegendSource }) {
  return (
    <div className="text-xs text-slate-600" data-testid="legend">
      {legend.kind === 'ramp' ? (
        <RampLegend legend={legend} />
      ) : legend.kind === 'arcgis' ? (
        <ArcgisLegend root={legend.root} {...(legend.layers ? { layers: legend.layers } : {})} />
      ) : (
        <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
          {legend.items.map((it) => (
            <LegendImage key={it.url} item={it} titled={legend.items.length > 1} />
          ))}
        </ul>
      )}
    </div>
  );
}
