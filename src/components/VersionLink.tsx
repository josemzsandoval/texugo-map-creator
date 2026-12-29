/** The release number of this build, linked to its release notes. */
import { useTranslation } from 'react-i18next';

import { APP_VERSION, RELEASE_URL } from '@/appInfo';

export function VersionLink({ className }: { className?: string }) {
  const { t } = useTranslation();
  const version = `v${APP_VERSION}`;
  const label = t('Release notes for {{version}}', { version });
  return (
    <a
      href={RELEASE_URL}
      target="_blank"
      rel="noreferrer"
      title={label}
      aria-label={label}
      className={className}
      data-testid="app-version"
    >
      {version}
    </a>
  );
}
