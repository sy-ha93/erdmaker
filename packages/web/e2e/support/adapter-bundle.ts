import { fileURLToPath } from 'node:url';
import { build, type Rolldown } from 'vite';

/** `packages/web`. */
const WEB = fileURLToPath(new URL('../../', import.meta.url));

/** The global the bundle sets in the page. */
export const ADAPTER_GLOBAL = '__adapterUnderTest';

/**
 * `src/fs/handle-fs.ts` and what it imports (the core) as one classic
 * script that sets `globalThis.__adapterUnderTest` to the module's exports
 * (P-01). Built in memory; nothing goes to `dist`.
 */
export async function adapterBundle(): Promise<string> {
  const result = await build({
    configFile: false,
    root: WEB,
    logLevel: 'silent',
    publicDir: false,
    build: {
      write: false,
      minify: false,
      emptyOutDir: false,
      lib: {
        entry: `${WEB}src/fs/handle-fs.ts`,
        formats: ['iife'],
        name: ADAPTER_GLOBAL,
      },
    },
  });
  const outputs = (
    Array.isArray(result) ? result : [result]
  ) as Rolldown.RolldownOutput[];
  const chunks = outputs
    .flatMap((output) => output.output)
    .filter((item): item is Rolldown.OutputChunk => item.type === 'chunk');
  if (chunks.length !== 1) {
    throw new Error(`Expected one chunk, got ${chunks.length}`);
  }
  return chunks[0].code;
}
