import { toast } from '@/components/ui/toastStore';
import i18n from '@/i18n';
import type { ArcgisFeatures } from '@/sources/build';

/** After adding a feature layer: say when the server sent only a part of it. */
export function announceLimit({ added, limited }: ArcgisFeatures): void {
  if (!limited) return;
  const shown = limited.shown.toLocaleString(i18n.language);
  toast({
    tone: 'warning',
    title: i18n.t('{{title}} was added', { title: added.info.title }),
    description: limited.total
      ? i18n.t(
          'The map has {{shown}} of its {{total}} features: the limit you set, or the most the server sends at once.',
          { shown, total: limited.total.toLocaleString(i18n.language) },
        )
      : i18n.t(
          'The map has {{shown}} of its features: the limit you set, or the most the server sends at once.',
          { shown },
        ),
  });
}
