import { defineConfig, type InlineConfig } from 'vite';

// Builds the script injected by the loader bookmarklet on kbhbilleder.dk into dist/bookmarklet.js.
export const bookmarkletBuildOptions: InlineConfig = {
  configFile: false,
  publicDir: false,
  build: {
    target: 'es2020',
    outDir: 'dist',
    emptyOutDir: false,
    copyPublicDir: false,
    minify: true,
    lib: {
      entry: 'src/bookmarklet/main.ts',
      formats: ['iife'],
      name: 'kbhxBookmarklet',
      fileName: () => 'bookmarklet.js',
    },
  },
};

export default defineConfig(bookmarkletBuildOptions);
