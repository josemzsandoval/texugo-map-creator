import * as LabelPrimitive from '@radix-ui/react-label';
import {
  cloneElement,
  Fragment,
  isValidElement,
  type ComponentPropsWithoutRef,
  type ReactElement,
  type ReactNode,
} from 'react';

import i18n from '@/i18n';

import { cn } from './cn';

export function Label({
  className,
  ...rest
}: ComponentPropsWithoutRef<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root className={cn('block text-sm font-medium text-fg', className)} {...rest} />
  );
}

/** Space-separated ids, without repeats. */
function joinIds(...ids: (string | undefined)[]): string | undefined {
  const all = [...new Set(ids.flatMap((v) => (v ? v.split(/\s+/) : [])).filter(Boolean))];
  return all.length ? all.join(' ') : undefined;
}

/**
 * Label + control + hint/error. A single element child gets `aria-describedby` pointing
 * at the hint (or, when there is one, the error), so screen readers read it with the
 * control. Ids the child already lists are kept.
 */
export function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {describe(children, error ? `${id}-error` : hint ? `${id}-hint` : undefined)}
      {hint && !error && (
        <div id={`${id}-hint`} className="text-xs text-fg-subtle">
          {hint}
        </div>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs text-red-700">
          {/* Messages from schemas are English keys (tKey); translate them here. */}
          {i18n.t(error)}
        </p>
      )}
    </div>
  );
}

function describe(children: ReactNode, id: string | undefined): ReactNode {
  if (!id || !isValidElement(children) || children.type === Fragment) return children;
  const el = children as ReactElement<{ 'aria-describedby'?: string }>;
  return cloneElement(el, { 'aria-describedby': joinIds(el.props['aria-describedby'], id) });
}
