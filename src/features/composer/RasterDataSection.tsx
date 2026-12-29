import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import {
  rasterDataset,
  rasterRange,
  rasterSourceOf,
  rasterSpec,
  type RasterView,
} from '@/sources/build';
import { rasterSpecOf } from '@/sources/raster/formats';
import type { RasterDataset, RasterSpec } from '@/sources/raster/model';
import { DEFAULT_RASTER_RAMP, getRamp } from '@/symbology/ramps';

import { useComposer } from './composerSlice';
import { RampSelect } from './RampSelect';
import { ApproximateNote, RasterVariables } from './RasterVariables';
import { Row, Section, selectClass } from './SymbologyEditor';

/** A number that is applied when the field is left (each change reloads the tiles). */
function CommitNumber({
  id,
  label,
  value,
  onCommit,
  ...limits
}: {
  id?: string;
  label: string;
  value: number;
  onCommit: (v: number) => void;
  min?: number;
  max?: number;
  step?: number | 'any';
}) {
  return (
    <input
      key={value}
      id={id}
      type="number"
      aria-label={label}
      className={selectClass}
      defaultValue={value}
      {...limits}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      onBlur={(e) => {
        const text = e.target.value.trim();
        const v = Number(text);
        const ok =
          text !== '' &&
          Number.isFinite(v) &&
          v >= (limits.min ?? -Infinity) &&
          v <= (limits.max ?? Infinity);
        if (!ok) e.target.value = String(value);
        else if (v !== value) onCommit(v);
      }}
    />
  );
}

/** What a GeoZarr or COG layer draws: variables or bands, values, colours, and the slice. */
export function RasterDataSection({ sourceId }: { sourceId: string }) {
  const { t } = useTranslation();
  const source = useComposer((s) => s.style.sources[sourceId]);
  const updateSource = useComposer((s) => s.updateSource);
  const tiles = (source as { tiles?: string[] } | undefined)?.tiles?.[0];
  const drawing = rasterSpecOf(source);
  const spec = drawing?.spec;
  const format = drawing?.format ?? 'geozarr';
  const url = spec?.url ?? '';
  const data = useQuery({
    queryKey: ['raster', format, url],
    queryFn: () => rasterDataset(format, url),
    enabled: !!url,
    staleTime: Infinity,
    retry: false,
    structuralSharing: false,
  });
  const names = spec?.variables ?? [];
  const drawn = useQuery({
    queryKey: ['raster', format, url, names],
    queryFn: async () => {
      const ds = await rasterDataset(format, url);
      return Promise.all(names.map((n) => ds.variable(n)));
    },
    enabled: !!url,
    staleTime: Infinity,
    retry: false,
    structuralSharing: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useRef(0);

  if (!spec) return null;

  /** Apply a new spec, or one worked out from the data. */
  const apply = async (next: RasterSpec | ((ds: RasterDataset) => Promise<RasterSpec>)) => {
    const id = ++run.current;
    setBusy(true);
    setError(null);
    try {
      const ds = await rasterDataset(format, url);
      const wanted = typeof next === 'function' ? await next(ds) : next;
      const { source: raster } = await rasterSourceOf(format, ds, wanted);
      // Drop the answer if something newer changed the layer meanwhile (edit, undo, remove).
      const now = useComposer.getState().style.sources[sourceId] as { tiles?: string[] };
      if (id === run.current && now?.tiles?.[0] === tiles) updateSource(sourceId, raster);
    } catch (e) {
      if (id === run.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (id === run.current) setBusy(false);
    }
  };

  const setView = (view: RasterView) => {
    if (view.variables.some((v) => !v)) return;
    const { select, ramp, colors } = spec;
    void apply(async (ds) => {
      const next = await rasterSpec(ds, view, { select, ramp });
      // Keep colours that are not those of a ramp we know.
      return next.colors && colors ? { ...next, colors, ramp } : next;
    });
  };
  const fit = () =>
    void apply(async (ds) => ({
      ...spec,
      range: await rasterRange(ds, spec.variables, spec.select),
    }));

  const dimensions = new Map(
    (drawn.data ?? []).flatMap((v) => v.dimensions.map((d) => [d.name, d.size] as const)),
  );
  const [min, max] = spec.range;
  const problem = error ?? (data.error ?? drawn.error)?.message;

  return (
    <Section title={t('Data')}>
      {data.isPending ? (
        <Spinner className="h-4 w-4" />
      ) : (
        <RasterVariables
          idPrefix="raster"
          format={format}
          data={data.data}
          value={spec}
          onChange={setView}
          disabled={busy}
        />
      )}
      {[...dimensions]
        .filter(([, size]) => size > 1)
        .map(([name, size]) => (
          <Row key={name} label={name} htmlFor={`raster-dim-${name}`}>
            <CommitNumber
              id={`raster-dim-${name}`}
              label={t('Position along {{name}}', { name })}
              value={spec.select?.[name] ?? 0}
              min={0}
              max={size - 1}
              step={1}
              onCommit={(v) =>
                void apply({ ...spec, select: { ...spec.select, [name]: Math.round(v) } })
              }
            />
            <span className="shrink-0 text-xs tabular-nums text-slate-500">0–{size - 1}</span>
          </Row>
        ))}
      {!spec.palette && (
        <Row label={t('Values')}>
          <CommitNumber
            label={t('Lowest value')}
            value={min}
            step="any"
            onCommit={(v) => void apply({ ...spec, range: [v, max] })}
          />
          <span aria-hidden>–</span>
          <CommitNumber
            label={t('Highest value')}
            value={max}
            step="any"
            onCommit={(v) => void apply({ ...spec, range: [min, v] })}
          />
        </Row>
      )}
      {spec.variables.length === 1 && !spec.palette && (
        <Row label={t('Colours')}>
          <RampSelect
            label={t('Colour ramp')}
            kinds={['sequential', 'diverging']}
            value={spec.ramp ?? DEFAULT_RASTER_RAMP}
            onChange={(name) =>
              void apply({ ...spec, ramp: name, colors: [...getRamp(name).colors] })
            }
          />
        </Row>
      )}
      {!spec.palette && (
        <Button size="sm" variant="secondary" loading={busy} onClick={fit}>
          {t('Fit the values to the data')}
        </Button>
      )}
      {data.data?.approximate && <ApproximateNote />}
      {problem && <Alert tone="error">{problem}</Alert>}
    </Section>
  );
}
