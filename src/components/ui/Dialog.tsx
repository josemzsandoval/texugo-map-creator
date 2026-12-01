import { X } from '@phosphor-icons/react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from './cn';

export const Dialog = DialogPrimitive.Root;
export const DialogClose = DialogPrimitive.Close;

export function DialogContent({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-slate-950/60 dark:bg-black/70" />
      <DialogPrimitive.Content
        className={cn(
          // Phones: never taller than the screen; long dialogs scroll inside.
          'fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto',
          'rounded-lg bg-surface p-6 shadow-xl focus:outline-none',
          className,
        )}
      >
        <DialogPrimitive.Close
          aria-label={t('Close')}
          className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-md text-fg-subtle hover:bg-slate-100 hover:text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          <X aria-hidden className="h-4 w-4" />
        </DialogPrimitive.Close>
        <DialogPrimitive.Title className="pr-8 text-lg font-semibold">
          {title}
        </DialogPrimitive.Title>
        {description && (
          <DialogPrimitive.Description className="mt-1 text-sm text-fg-muted">
            {description}
          </DialogPrimitive.Description>
        )}
        <div className="mt-4">{children}</div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
