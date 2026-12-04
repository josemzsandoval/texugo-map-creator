/** Shared by the add-layer dialogs: asks before downloading a large URL. */
import { useTranslation } from 'react-i18next';

import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { MAX_BROWSER_BYTES } from '@/data/features';

/** Asks before downloading a URL the server says is large (`size` in bytes). */
export function LargeFileAlert({
  size,
  onLoad,
  onCancel,
  loading,
}: {
  size: number;
  onLoad: () => void;
  onCancel: () => void;
  loading?: boolean;
}) {
  const { t } = useTranslation();
  const mb = Math.round(size / 1024 / 1024).toLocaleString();
  // Past what a browser can hold, loading can only fail: don't offer it.
  const impossible = size > MAX_BROWSER_BYTES;
  return (
    <Alert tone={impossible ? 'error' : 'warning'} title={t('This is a large file')}>
      <p>
        {impossible
          ? t(
              'It is about {{size}} MB, more than a browser can read as GeoJSON (about 500 MB). Convert it to PMTiles (with tippecanoe or Planetiler) and add it as vector tiles.',
              { size: mb },
            )
          : t(
              'It is about {{size}} MB. The browser downloads and reads all of it, which can make the page slow or stop responding. For data this size, convert it to PMTiles (with tippecanoe or Planetiler) and add it as vector tiles.',
              { size: mb },
            )}
      </p>
      <div className="mt-2 flex gap-2">
        {!impossible && (
          <Button type="button" size="sm" onClick={onLoad} loading={loading}>
            {t('Load anyway')}
          </Button>
        )}
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          {t('Cancel')}
        </Button>
      </div>
    </Alert>
  );
}
