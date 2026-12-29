/** Open data to try a format with: fills in the form, and links to where the data comes from. */
import { ArrowSquareOut } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/Button';
import {
  DATA_EXAMPLES,
  FORMAT_NAMES,
  type DataExample,
  type ExampleFormat,
} from '@/sources/examples';

export function ExampleData({
  formats,
  onUse,
}: {
  formats: ExampleFormat[];
  /** `title` is translated, ready for the title field. */
  onUse: (example: DataExample, title: string) => void;
}) {
  const { t } = useTranslation();
  const examples = DATA_EXAMPLES.filter((e) => formats.includes(e.format));
  return (
    <section aria-label={t('Try an example')} className="border-t border-line pt-3">
      <h3 className="text-sm font-medium text-fg">{t('Try an example')}</h3>
      <ul className="mt-1 divide-y divide-line">
        {examples.map((e) => {
          const title = t(e.title);
          const name = formats.length > 1 ? `${FORMAT_NAMES[e.format]}: ${title}` : title;
          return (
            <li key={e.url} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm text-fg">{name}</p>
                <p className="text-xs text-fg-subtle">
                  <a
                    href={e.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 underline hover:text-fg"
                    aria-label={t('Data source of {{title}}', { title: name })}
                  >
                    {t('Data source')}
                    <ArrowSquareOut aria-hidden className="h-3 w-3" />
                  </a>{' '}
                  {e.provider} ({t(e.licence)})
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                aria-label={t('Use {{title}}', { title: name })}
                onClick={(event) => {
                  onUse(e, title);
                  // The form can be scrolled out of view: show what was filled in.
                  event.currentTarget.form?.querySelector<HTMLElement>('input')?.focus();
                }}
              >
                {t('Use')}
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
