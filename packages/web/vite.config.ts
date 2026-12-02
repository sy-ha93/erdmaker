import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { exampleJson } from './build/example.ts';
import { writeServiceWorker } from './build/sw.ts';

/** `format/v0/examples/shop`, read at every request and build, never copied (FR-04). */
const EXAMPLE_DIR = resolve(
  import.meta.dirname,
  '../../format/v0/examples/shop',
);
const EXAMPLE_FILE = 'example-shop.json';

/** Serves `example-shop.json` in development and writes it into the build. */
function example(): Plugin {
  return {
    name: 'erdmaker-example',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url?.split('?')[0]?.endsWith(`/${EXAMPLE_FILE}`)) {
          response.setHeader('content-type', 'application/json');
          response.end(JSON.stringify(exampleJson(EXAMPLE_DIR)));
        } else {
          next();
        }
      });
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: EXAMPLE_FILE,
        source: JSON.stringify(exampleJson(EXAMPLE_DIR)),
      });
    },
  };
}

/** Fills the built `sw.js` with the file list and the version once the build is written (FR-17). */
function serviceWorker(): Plugin {
  let outDir = '';
  return {
    name: 'erdmaker-sw',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      writeServiceWorker(
        outDir,
        readFileSync(resolve(import.meta.dirname, 'public/sw.js'), 'utf8'),
      );
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), example(), serviceWorker()],
  server: { port: 4310, strictPort: true },
  preview: { port: 4311, strictPort: true },
  // One bundle on purpose (no code splitting): the service worker caches a fixed file list.
  build: { chunkSizeWarningLimit: 1000 },
});
