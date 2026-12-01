import { useTranslation } from 'react-i18next';

import { Switch } from '@/components/ui/Switch';
import { isGlobe } from '@/map/scene';

import { useComposer } from './composerSlice';

/** Map-level view setting: the globe projection when zoomed out. */
export function SceneSection() {
  const { t } = useTranslation();
  const style = useComposer((s) => s.style);
  const setGlobe = useComposer((s) => s.setGlobe);

  return (
    <section className="flex flex-col gap-2" aria-label={t('Globe view')}>
      <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        {t('Globe view')}
      </h2>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <Switch checked={isGlobe(style)} onCheckedChange={setGlobe} aria-label={t('Globe')} />
        {t('Globe')}
        <span className="text-xs text-slate-500">{t('when zoomed out')}</span>
      </label>
    </section>
  );
}
