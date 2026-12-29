import { toast } from '@/components/ui/toastStore';
import type { SourceInfo } from '@/document/meta';
import { useComposer } from '@/features/composer/composerSlice';
import i18n from '@/i18n';
import { extentCenter } from '@/sources/overview';

/**
 * After adding a large dataset: say why it isn't drawn yet and offer to zoom in.
 * `deck`: a deck.gl layer drawn from `zoom` (no extent preview; suggest an
 * aggregate layer for the overview).
 * `place`: where to zoom in, when the middle of the extent may be empty.
 */
export function announceOverview(
  info: SourceInfo,
  deck?: { zoom: number } | null,
  place: [number, number] | null = null,
): void {
  const { overview, extent, feature_count } = info;
  const zoom = deck?.zoom ?? overview?.minzoom;
  if (!zoom || !extent) return;
  const features = (feature_count ?? 0).toLocaleString(i18n.language);
  toast({
    tone: 'warning',
    title: i18n.t('Too many records'),
    description: deck
      ? i18n.t(
          'This dataset has {{features}} features: this layer is drawn from zoom {{zoom}}. For an overview of all of them, add a Heatmap or Hexagon layer.',
          { features, zoom },
        )
      : i18n.t(
          'This dataset has {{features}} features: until zoom {{zoom}} the map shows its extent. Zoom in to see them.',
          { features, zoom },
        ),
    action: {
      label: i18n.t('Zoom in'),
      altText: i18n.t('Zoom in to where the layer is drawn'),
      onClick: () =>
        useComposer.getState().fit({ center: place ?? extentCenter(extent), zoom: zoom + 0.5 }),
    },
  });
}
