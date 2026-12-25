import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { exampleJson } from './build/example.ts';
import { writeServiceWorker } from './build/sw.ts';
import { viewerProgram } from './build/viewer.ts';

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

/** Serves the exported viewer's program, `viewer.js`, in development and writes it into the build (F16). */
function viewer(): Plugin {
  const file = 'viewer.js';
  return {
    name: 'erdmaker-viewer',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (!request.url?.split('?')[0]?.endsWith(`/${file}`)) return next();
        viewerProgram().then((program) => {
          response.setHeader('content-type', 'text/javascript');
          response.end(program);
        }, next);
      });
    },
    async generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: file,
        source: await viewerProgram(),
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
  plugins: [react(), example(), viewer(), serviceWorker()],
  // Found only when 자동 배치 is first pressed, it would reload the page then.
  optimizeDeps: { include: ['elkjs/lib/elk-api.js'] },
  server: { port: 4310, strictPort: true },
  preview: { port: 4311, strictPort: true },
  // One bundle on purpose (no code splitting): the service worker caches a fixed file list.
  build: { chunkSizeWarningLimit: 2000 },
});
