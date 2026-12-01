import { forwardRef, type InputHTMLAttributes } from 'react';

import { cn } from './cn';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { invalid, className, ...rest },
  ref,
) {
  return (
    <input
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cn(
        'block h-10 w-full rounded-md border bg-surface px-3 text-sm shadow-sm',
        'placeholder:text-fg-subtle focus:outline-none focus:ring-2',
        invalid
          ? 'border-red-400 focus:ring-red-400'
          : 'border-line-strong focus:border-focus focus:ring-focus/40',
        className,
      )}
      {...rest}
    />
  );
});
