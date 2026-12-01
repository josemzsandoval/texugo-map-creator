import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Alert } from './Alert';
import { Button } from './Button';
import { Dialog, DialogContent } from './Dialog';

/** Yes / no confirmation with an optional error and extra buttons. */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  tone = 'primary',
  busy,
  error,
  extra,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  tone?: 'primary' | 'danger';
  busy?: boolean;
  error?: string | null;
  /** More buttons left of Cancel (e.g. "Transfer ownership first"). */
  extra?: ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent title={title}>
        <div className="space-y-4" data-testid="confirm-dialog">
          {error && <Alert tone="error">{error}</Alert>}
          {children && <div className="space-y-2 text-sm text-slate-700">{children}</div>}
          <div className="flex flex-wrap justify-end gap-2">
            {extra}
            <Button type="button" variant="ghost" onClick={onCancel}>
              {t('Cancel')}
            </Button>
            <Button
              type="button"
              variant={tone === 'danger' ? 'danger' : 'primary'}
              loading={busy}
              onClick={onConfirm}
            >
              {confirmLabel}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
