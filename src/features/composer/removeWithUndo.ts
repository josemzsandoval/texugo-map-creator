/**
 * Remove something from the map at once, with an "Undo" toast instead of a
 * confirmation dialog. The toast's Undo only applies while the map is still exactly as
 * the removal left it; any later change closes the toast (Ctrl+Z still works).
 */
import { dismissToast, toast } from '@/components/ui/toastStore';
import i18n from '@/i18n';

import { useComposer } from './composerSlice';

export function removeWithUndo(title: string, remove: () => void): void {
  const before = useComposer.getState().style;
  remove();
  const after = useComposer.getState().style;
  if (after === before) return; // nothing was removed

  let id = 0;
  const unsubscribe = useComposer.subscribe((s) => {
    if (s.style !== after) dismissToast(id);
  });
  id = toast({
    title: i18n.t('Removed {{title}}', { title }),
    action: {
      label: i18n.t('Undo'),
      altText: i18n.t('Undo removing {{title}} (Ctrl+Z)', { title }),
      onClick: () => {
        if (useComposer.getState().style === after) useComposer.temporal.getState().undo();
      },
    },
    onDismiss: unsubscribe,
  });
}
