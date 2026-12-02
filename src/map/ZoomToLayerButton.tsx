import { CornersOut } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';

import { cn } from '@/components/ui/cn';

/** "Zoom to layer" in the viewer's and the composer's layer lists. */
export function ZoomToLayerButton({
  title,
  onClick,
  className,
}: {
  title: string;
  onClick: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      data-closes-panel
      title={t('Zoom to layer')}
      aria-label={t('Zoom to {{title}}', { title })}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cn(
        'flex h-11 w-11 shrink-0 items-center md:h-7 md:w-7 justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
        className,
      )}
    >
      <CornersOut aria-hidden className="h-4 w-4" />
    </button>
  );
}
