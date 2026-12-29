import { toast } from '@/components/ui/toastStore';
import i18n from '@/i18n';
import type { VectorResult } from '@/sources/vector';

/** After adding a converted file: say what was left out, or that its position is not exact. */
export function announceImport({ added, skipped, approximate }: VectorResult): void {
  const notes: string[] = [];
  if (skipped) {
    notes.push(
      i18n.t('Records left out because they have no valid position: {{skipped}} of {{total}}.', {
        skipped: skipped.toLocaleString(i18n.language),
        total: (skipped + (added.info.feature_count ?? 0)).toLocaleString(i18n.language),
      }),
    );
  }
  if (approximate) {
    notes.push(
      i18n.t(
        'This data uses an older national datum: its position on the map can be off by up to a few hundred metres.',
      ),
    );
  }
  if (!notes.length) return;
  toast({
    tone: 'warning',
    title: i18n.t('{{title}} was added', { title: added.info.title }),
    description: notes.join(' '),
  });
}
