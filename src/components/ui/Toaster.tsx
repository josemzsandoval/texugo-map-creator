import * as ToastPrimitive from '@radix-ui/react-toast';

import { cn } from './cn';
import { useToastStore } from './toastStore';

const TONES = {
  info: 'border-l-slate-400',
  success: 'border-l-accent',
  error: 'border-l-danger',
} as const;

/** Mount once (AppShell). Show messages with `toast()` from ./toastStore. */
export function Toaster() {
  const { toasts, dismiss } = useToastStore();
  return (
    <ToastPrimitive.Provider swipeDirection="right" duration={5000}>
      {toasts.map((t) => (
        <ToastPrimitive.Root
          key={t.id}
          // A toast with an action stays a little longer, so there's time to use it.
          duration={t.action ? 8000 : undefined}
          onOpenChange={(open) => !open && dismiss(t.id)}
          className={cn(
            'rounded-md border border-l-4 border-line bg-surface px-4 py-3 shadow-lg',
            TONES[t.tone ?? 'info'],
          )}
        >
          <ToastPrimitive.Title className="text-sm font-medium">{t.title}</ToastPrimitive.Title>
          {t.description && (
            <ToastPrimitive.Description className="mt-0.5 text-sm text-fg-muted">
              {t.description}
            </ToastPrimitive.Description>
          )}
          {t.action && (
            <ToastPrimitive.Action
              altText={t.action.altText}
              onClick={t.action.onClick}
              className="mt-2 inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium text-brand-700 ring-1 ring-inset ring-line-strong hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus md:min-h-8"
            >
              {t.action.label}
            </ToastPrimitive.Action>
          )}
        </ToastPrimitive.Root>
      ))}
      <ToastPrimitive.Viewport className="fixed right-4 top-16 z-50 flex w-80 flex-col gap-2" />
    </ToastPrimitive.Provider>
  );
}
