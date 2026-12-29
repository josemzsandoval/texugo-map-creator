/**
 * Builds the GeoZarr reader (src/sources/geozarr) as one ES module for other MapLibre
 * viewers: dist/geozarr-protocol.js. Runs after the app's build, into the same folder.
 */
import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: false,
  build: {
    emptyOutDir: false,
    chunkSizeWarningLimit: 2048,
    lib: {
      entry: fileURLToPath(new URL('./src/sources/geozarr/index.ts', import.meta.url)),
      formats: ['es'],
      fileName: () => 'geozarr-protocol.js',
    },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
