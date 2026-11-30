/// <reference types="vitest/config" />
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig, build, type Plugin } from 'vite';
import { bookmarkletBuildOptions } from './vite.bookmarklet.config.ts';

const base = '/kbh-explorer/';

// In dev, serve the bookmarklet bundle on demand so the loader link works against `vite dev`.
function devBookmarklet(): Plugin {
  return {
    name: 'kbhx-dev-bookmarklet',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith(`${base}bookmarklet.js`)) return next();
        try {
          const out = await build({
            ...bookmarkletBuildOptions,
            logLevel: 'warn',
            build: { ...bookmarkletBuildOptions.build, write: false },
          });
          const outputs = Array.isArray(out) ? out : [out];
          const chunk = outputs.flatMap((o) => ('output' in o ? o.output : [])).find((c) => c.type === 'chunk');
          res.setHeader('content-type', 'text/javascript');
          res.setHeader('cache-control', 'no-store');
          res.end(chunk && 'code' in chunk ? chunk.code : '');
        } catch (e) {
          next(e);
        }
      });
    },
  };
}

export default defineConfig({
  base,
  plugins: [svelte(), devBookmarklet()],
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
