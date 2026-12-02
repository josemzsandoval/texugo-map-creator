import { defineConfig } from 'i18next-cli';

// `npm run i18n:extract` collects every t('...') string (and rt('...'), see DocsPage) into src/i18n/locales/*.json.
// English values are the keys themselves; es/pt get empty values to translate.
export default defineConfig({
  locales: ['en', 'es', 'pt'],
  extract: {
    input: ['src/**/*.{ts,tsx}'],
    ignore: ['src/**/*.test.{ts,tsx}', 'src/test/**'],
    output: 'src/i18n/locales/{{language}}.json',
    mergeNamespaces: true,
    keySeparator: false,
    nsSeparator: false,
    functions: ['t', '*.t', 'tKey', 'rt'],
    primaryLanguage: 'en',
    sort: true,
    removeUnusedKeys: true,
  },
});
