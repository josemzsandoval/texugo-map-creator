import { unzipSync } from 'fflate';

import i18n from '@/i18n';

import { SourceError } from '../error';

const MAX_UNZIPPED = 300 * 1024 * 1024;

/** The files of a zip with one of these extensions, by their path. */
export function openZip(bytes: Uint8Array, extensions: string[]): Map<string, Uint8Array> {
  let total = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: ({ name, originalSize }) => {
        const extension = /\.([^./]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';
        // macOS adds a hidden twin of every file.
        if (/(^|\/)(__MACOSX\/|\._)/.test(name) || !extensions.includes(extension)) return false;
        total += originalSize;
        if (total > MAX_UNZIPPED)
          throw new SourceError(i18n.t('The zip file is too large to open.'));
        return true;
      },
    });
  } catch (e) {
    if (e instanceof SourceError) throw e;
    throw new SourceError(i18n.t('The zip file could not be read: it is damaged or encrypted.'));
  }
  return new Map(Object.entries(files));
}
