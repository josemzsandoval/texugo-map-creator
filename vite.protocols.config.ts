/**
 * Builds a raster reader (src/sources/geozarr, src/sources/cog) as one ES module for other
 * MapLibre viewers: dist/geozarr-protocol.js, dist/cog-protocol.js. The mode names the
 * reader. Runs after the app's build, into the same folder.
 */
import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => {
  if (mode !== 'geozarr' && mode !== 'cog') throw new Error('Use --mode geozarr or --mode cog.');
  return {
    publicDir: false,
    // A library build keeps process.env.NODE_ENV, and any mode but this one means development.
    define: { 'process.env.NODE_ENV': '"production"' },
    build: {
      emptyOutDir: false,
      chunkSizeWarningLimit: 2048,
      lib: {
        entry: fileURLToPath(new URL(`./src/sources/${mode}/index.ts`, import.meta.url)),
        formats: ['es'],
        fileName: () => `${mode}-protocol.js`,
      },
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
  };
});
