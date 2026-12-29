import { useTranslation } from 'react-i18next';

import { Segmented } from '@/components/ui/Segmented';

import { defaultVariables, type GeoZarrMode } from './geozarrChoice';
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

const optionOf = (n: Name) => (
  <option key={n.name} value={n.name} title={n.title}>
    {n.name.slice(n.name.lastIndexOf('/') + 1)}
  </option>
);

/** Colour ramp or RGB, and the variable for each. `names` is empty when the store lists none. */
export function GeoZarrVariables({
  names,
  value,
  onChange,
  idPrefix,
  disabled,
}: {
  names: Name[];
  /** One variable, or three (red, green, blue). */
  value: string[];
  onChange: (variables: string[]) => void;
  idPrefix: string;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const mode: GeoZarrMode = value.length === 3 ? 'rgb' : 'ramp';
  const labels = mode === 'rgb' ? [t('Red'), t('Green'), t('Blue')] : [t('Variable')];
  const set = (i: number, v: string) => onChange(value.map((x, j) => (j === i ? v : x)));
  return (
    <div className="space-y-2">
      <Segmented
        label={t('Draw as')}
        value={mode}
        options={[
          { value: 'ramp', label: t('Colour ramp') },
          { value: 'rgb', label: 'RGB' },
        ]}
        onChange={(m) => {
          if (m !== mode && !disabled) {
            onChange(
              defaultVariables(
                m,
                names.map((n) => n.name),
                value[0],
              ),
            );
          }
        }}
      />
      {value.map((v, i) => {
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
