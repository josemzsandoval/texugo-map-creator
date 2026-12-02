import { CaretDown, Check } from '@phosphor-icons/react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { useTranslation } from 'react-i18next';

import { cn } from '@/components/ui/cn';
import { getRamp, RAMPS, type Ramp, type RampKind } from '@/symbology/ramps';

const KIND_ORDER: readonly RampKind[] = ['qualitative', 'sequential', 'diverging'];

/** Smooth gradient for ordered ramps, hard-edged blocks for qualitative ones. */
function rampBackground(ramp: Ramp): string {
  const c = ramp.colors;
  if (ramp.kind !== 'qualitative') return `linear-gradient(90deg, ${c.join(', ')})`;
  const step = 100 / c.length;
  const stops = c.map(
    (col, i) => `${col} ${(i * step).toFixed(2)}% ${((i + 1) * step).toFixed(2)}%`,
  );
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}

function RampSwatch({ ramp, className }: { ramp: Ramp; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn('block h-4 shrink-0 rounded-sm ring-1 ring-black/10', className)}
      style={{ background: rampBackground(ramp) }}
    />
  );
}

/** Colour ramp picker whose options show the ramp's colours. */
export function RampSelect({
  value,
  kinds,
  onChange,
  label,
}: {
  value: string;
  kinds: RampKind[];
  onChange: (v: string) => void;
  label: string;
}) {
  const { t } = useTranslation();
  const ramp = getRamp(value);
  const kindLabel: Record<RampKind, string> = {
    qualitative: t('Qualitative'),
    sequential: t('Sequential'),
    diverging: t('Diverging'),
  };
  const groups = KIND_ORDER.filter((k) => kinds.includes(k));

  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>
        <button
          type="button"
          aria-label={`${label}: ${ramp.name}`}
          className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md border border-slate-300 bg-surface px-2 text-left text-sm focus:border-focus focus:outline-none focus:ring-1 focus:ring-focus data-[state=open]:border-focus"
        >
          <RampSwatch ramp={ramp} className="w-16" />
          <span className="min-w-0 flex-1 truncate">{ramp.name}</span>
          <CaretDown aria-hidden className="h-3.5 w-3.5 shrink-0 text-slate-500" />
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          align="start"
          sideOffset={4}
          collisionPadding={8}
          aria-label={label}
          className="z-50 max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto rounded-md border border-line bg-surface p-1 shadow-lg"
        >
          <Menu.RadioGroup value={ramp.name} onValueChange={onChange}>
            {groups.map((kind, gi) => (
              <div key={kind} role="group" aria-label={kindLabel[kind]}>
                {gi > 0 && <Menu.Separator className="my-1 h-px bg-line" />}
                <Menu.Label className="px-2 pb-1 pt-1.5 text-xs text-fg-subtle">
                  {kindLabel[kind]}
                </Menu.Label>
                {RAMPS.filter((r) => r.kind === kind).map((r) => (
                  <Menu.RadioItem
                    key={r.name}
                    value={r.name}
                    className="flex cursor-pointer select-none items-center gap-2 rounded py-1.5 pl-7 pr-2 text-sm outline-none data-[highlighted]:bg-slate-100 relative"
                  >
                    <Menu.ItemIndicator className="absolute left-2 flex items-center">
                      <Check aria-hidden className="h-3.5 w-3.5" />
                    </Menu.ItemIndicator>
                    <RampSwatch ramp={r} className="w-24" />
                    <span className="whitespace-nowrap">{r.name}</span>
                  </Menu.RadioItem>
                ))}
              </div>
            ))}
          </Menu.RadioGroup>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
