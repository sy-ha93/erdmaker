import { resolve } from 'node:path';
import { build } from 'vite';

/** The viewer's program (F16) as one script with its styles inside, to be put into the exported page. */
export async function viewerProgram(): Promise<string> {
  const result = await build({
    configFile: false,
    logLevel: 'warn',
    root: resolve(import.meta.dirname, '..'),
    build: {
      write: false,
      target: 'es2022',
      copyPublicDir: false,
      lib: {
        entry: resolve(import.meta.dirname, '../src/viewer/main.ts'),
        formats: ['iife'],
        name: 'erdmakerViewer',
      },
    },
  });
  const outputs = Array.isArray(result) ? result : [result];
  for (const output of outputs) {
    if (!('output' in output)) continue;
    for (const file of output.output) {
      if (file.type === 'chunk') return file.code;
    }
  }
  throw new Error('The viewer did not build');
}
