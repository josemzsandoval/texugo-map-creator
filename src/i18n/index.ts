/**
 * Interface translations (i18next). The English text is the key:
 *   t('Save profile')  ->  es.json: { "Save profile": "Guardar perfil" }
 * A missing or empty translation falls back to the English text.
 *
 * After adding or changing strings: `npm run i18n:extract`, then fill in es.json / pt.json.
 */
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import en from './locales/en.json';
import es from './locales/es.json';
import pt from './locales/pt.json';

export const LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Español' },
  { value: 'pt', label: 'Português' },
] as const;
export type Language = (typeof LANGUAGES)[number]['value'];

function isLanguage(code: string | undefined | null): code is Language {
  return LANGUAGES.some((l) => l.value === code);
}

/** Language for signed-out visitors: the browser's, if we have it. */
export function browserLanguage(): Language {
  const langs = typeof navigator === 'undefined' ? [] : (navigator.languages ?? []);
  for (const tag of langs) {
    const code = tag.slice(0, 2).toLowerCase();
    if (isLanguage(code)) return code;
  }
  return 'en';
}

void i18n.use(initReactI18next).init({
  // Each file is a flat { "English text": "translation" } (written by `npm run i18n:extract`).
  resources: { en: { translation: en }, es: { translation: es }, pt: { translation: pt } },
  lng: import.meta.env.MODE === 'test' ? 'en' : browserLanguage(),
  fallbackLng: 'en',
  // Keys are English sentences: ':' and '.' are ordinary characters.
  keySeparator: false,
  nsSeparator: false,
  returnEmptyString: false,
  interpolation: { escapeValue: false }, // React escapes
});

/**
 * Marks a string for extraction without translating it yet: for messages defined at
 * module load (zod schemas, option lists). Translate where shown, with t(message).
 */
export function tKey<S extends string>(s: S): S {
  return s;
}

/** Switch the interface language (unknown codes -> English). */
export function setLanguage(code: string | undefined | null): void {
  const lng = isLanguage(code) ? code : 'en';
  if (i18n.language !== lng) void i18n.changeLanguage(lng);
  if (typeof document !== 'undefined') document.documentElement.lang = lng;
}

/** The current interface language (for Intl display names etc.). */
export function currentLanguage(): Language {
  return isLanguage(i18n.language) ? i18n.language : 'en';
}

export default i18n;
