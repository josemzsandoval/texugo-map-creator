import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { geozarrDataset, geozarrRange, geozarrRaster } from '@/sources/build';
import { parseGeoZarrUrl, type GeoZarrSpec } from '@/sources/geozarr/url';
import { DEFAULT_GEOZARR_RAMP, getRamp } from '@/symbology/ramps';

import { useComposer } from './composerSlice';
import { GeoZarrVariables } from './GeoZarrVariables';
import { RampSelect } from './RampSelect';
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

/** What a GeoZarr layer draws: its variables, their range and colours, and the slice. */
export function GeoZarrStyleSection({ sourceId }: { sourceId: string }) {
  const { t } = useTranslation();
  const source = useComposer((s) => s.style.sources[sourceId]);
  const updateSource = useComposer((s) => s.updateSource);
  const tiles = (source as { tiles?: string[] } | undefined)?.tiles?.[0];
  const spec = parseGeoZarrUrl(tiles);
  const url = spec?.url ?? '';
  const data = useQuery({
    queryKey: ['geozarr', url],
    queryFn: () => geozarrDataset(url),
    enabled: !!url,
    staleTime: Infinity,
    retry: false,
    structuralSharing: false,
  });
  const names = spec?.variables ?? [];
  const drawn = useQuery({
    queryKey: ['geozarr', url, names],
    queryFn: async () => {
      const ds = await geozarrDataset(url);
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

  /** Apply a new spec; `fit` also works out the range of its values. */
  const apply = async (next: GeoZarrSpec, fit = false) => {
    const id = ++run.current;
    setBusy(true);
    setError(null);
    try {
      const ds = await geozarrDataset(url);
      const range = fit ? await geozarrRange(ds, next.variables, next.select) : next.range;
      const { source: raster } = await geozarrRaster(ds, { ...next, range });
      // Drop the answer if something newer changed the layer meanwhile (edit, undo, remove).
      const now = useComposer.getState().style.sources[sourceId] as { tiles?: string[] };
      if (id === run.current && now?.tiles?.[0] === tiles) updateSource(sourceId, raster);
    } catch (e) {
      if (id === run.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (id === run.current) setBusy(false);
    }
  };

  const setVariables = (variables: string[]) => {
    if (variables.some((v) => !v)) return;
    const ramp = getRamp(spec.ramp ?? DEFAULT_GEOZARR_RAMP);
    const { url: store, range, select } = spec;
    void apply(
      {
        url: store,
        variables,
        range,
        ...(select ? { select } : {}),
        ...(variables.length === 1
          ? { ramp: ramp.name, colors: spec.colors ?? [...ramp.colors] }
          : {}),
      },
      true,
    );
  };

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
        <GeoZarrVariables
          idPrefix="zarr"
          names={data.data?.variables ?? []}
          value={spec.variables}
          onChange={setVariables}
          disabled={busy}
        />
      )}
      {[...dimensions]
        .filter(([, size]) => size > 1)
        .map(([name, size]) => (
          <Row key={name} label={name} htmlFor={`zarr-dim-${name}`}>
            <CommitNumber
              id={`zarr-dim-${name}`}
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
      {spec.variables.length === 1 && (
        <Row label={t('Colours')}>
          <RampSelect
            label={t('Colour ramp')}
            kinds={['sequential', 'diverging']}
            value={spec.ramp ?? DEFAULT_GEOZARR_RAMP}
            onChange={(name) =>
              void apply({ ...spec, ramp: name, colors: [...getRamp(name).colors] })
            }
          />
        </Row>
      )}
      <Button size="sm" variant="secondary" loading={busy} onClick={() => void apply(spec, true)}>
        {t('Fit the values to the data')}
      </Button>
      {problem && <Alert tone="error">{problem}</Alert>}
    </Section>
  );
}
