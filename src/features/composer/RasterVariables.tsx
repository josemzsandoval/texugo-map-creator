import { useTranslation } from 'react-i18next';

import { Alert } from '@/components/ui/Alert';
import { Segmented } from '@/components/ui/Segmented';

import type { RasterView } from '@/sources/build';
import type { RasterFormat } from '@/sources/raster/formats';
import type { RasterDataset } from '@/sources/raster/model';

import { defaultVariables, type RasterMode } from './rasterChoice';
import { Row, selectClass } from './SymbologyEditor';

interface Name {
  name: string;
  title: string;
}

/** The variables by the group they are in, so that a narrow list shows their own names. */
function groupsOf(names: Name[]): [string, Name[]][] {
  const groups = new Map<string, Name[]>();
  for (const n of names) {
    const group = n.name.slice(0, Math.max(0, n.name.lastIndexOf('/')));
    groups.set(group, [...(groups.get(group) ?? []), n]);
  }
  return [...groups];
}

const variableOption = (n: Name) => (
  <option key={n.name} value={n.name} title={n.title}>
    {n.name.slice(n.name.lastIndexOf('/') + 1)}
  </option>
);

const bandOption = (n: Name) => (
  <option key={n.name} value={n.name}>
    {n.title === n.name ? n.name : `${n.name} · ${n.title}`}
  </option>
);

/** Said where the position of the data can't be exact. */
export function ApproximateNote() {
  const { t } = useTranslation();
  return (
    <Alert tone="info">
      {t(
        'This data uses an older national datum: its position on the map can be off by some 100 metres.',
      )}
    </Alert>
  );
}

/** Colour ramp, RGB or the file's own colours, and the variable (or band) for each. */
export function RasterVariables({
  format,
  data,
  value,
  onChange,
  idPrefix,
  disabled,
}: {
  format: RasterFormat;
  /** Its list of variables is empty when the store lists none. */
  data: RasterDataset | undefined;
  value: RasterView;
  onChange: (view: RasterView) => void;
  idPrefix: string;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const names: Name[] = data?.variables ?? [];
  const bands = format === 'cog';
  const optionOf = bands ? bandOption : variableOption;
  const { variables, palette } = value;
  const mode: RasterMode = palette ? 'palette' : variables.length === 3 ? 'rgb' : 'ramp';
  const one = bands ? t('Band') : t('Variable');
  const labels = mode === 'rgb' ? [t('Red'), t('Green'), t('Blue')] : [one];
  const set = (i: number, v: string) =>
    onChange({ variables: variables.map((x, j) => (j === i ? v : x)) });
  const modes: { value: RasterMode; label: string }[] = [
    { value: 'ramp', label: t('Colour ramp') },
    // A file with one band has nothing to combine.
    ...(!bands || names.length > 1 || mode === 'rgb'
      ? [{ value: 'rgb' as const, label: 'RGB' }]
      : []),
    ...(data?.natural?.palette || palette
      ? [{ value: 'palette' as const, label: t('Colours of the file') }]
      : []),
  ];
  return (
    <div className="space-y-2">
      {modes.length > 1 && (
        <Segmented
          label={t('Draw as')}
          value={mode}
          options={modes}
          onChange={(m) => {
            if (m === mode || disabled) return;
            if (m === 'palette') return onChange(data?.natural ?? value);
            const all = names.map((n) => n.name);
            onChange({ variables: defaultVariables(m, all, variables[0]) });
          }}
        />
      )}
      {(mode === 'palette' || (bands && names.length === 1) ? [] : variables).map((v, i) => {
        const id = `${idPrefix}-var-${i}`;
        return (
          <Row key={`${mode}-${i}`} label={labels[i] as string} htmlFor={id}>
            {names.length ? (
              <select
                id={id}
                className={selectClass}
                value={v}
                disabled={disabled}
                onChange={(e) => set(i, e.target.value)}
              >
                {!names.some((n) => n.name === v) && <option value={v}>{v}</option>}
                {groupsOf(names).map(([group, members]) =>
                  group ? (
                    <optgroup key={group} label={group}>
                      {members.map(optionOf)}
                    </optgroup>
                  ) : (
                    members.map(optionOf)
                  ),
                )}
              </select>
            ) : (
              <input
                id={id}
                key={v}
                className={selectClass}
                defaultValue={v}
                disabled={disabled}
                placeholder={t('variable name')}
                onBlur={(e) => {
                  const next = e.target.value.trim();
                  if (next !== v) set(i, next);
                }}
              />
            )}
          </Row>
        );
      })}
    </div>
  );
}
