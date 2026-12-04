import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** One file the service worker caches: its path in the list and its bytes. */
export interface PrecacheFile {
  readonly path: string;
  readonly bytes: Uint8Array;
}

const VERSION_PLACEHOLDER = "'__ERDMAKER_VERSION__'";
const FILES_PLACEHOLDER = "'__ERDMAKER_FILES__'";
const WORKER = 'sw.js';

const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The cache version (FR-17): the first 16 hex digits of the SHA-256 over
 * `<path> NUL <byte count> NUL <bytes>` of every file in path code unit
 * order. Any path or any byte that differs gives another version; the order
 * the files come in does not.
 */
export function precacheVersion(files: readonly PrecacheFile[]): string {
  const hash = createHash('sha256');
  for (const file of [...files].sort((a, b) => byCodeUnit(a.path, b.path))) {
    hash.update(file.path);
    hash.update('\0');
    hash.update(String(file.bytes.length));
    hash.update('\0');
    hash.update(file.bytes);
  }
  return hash.digest('hex').slice(0, 16);
}

/** Every file below `dir`, as `/`-separated paths relative to it. */
function filesBelow(dir: string, relative = ''): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(dir, relative), {
    withFileTypes: true,
  })) {
    const path = relative === '' ? entry.name : `${relative}/${entry.name}`;
    if (entry.isDirectory()) out.push(...filesBelow(dir, path));
    else out.push(path);
  }
  return out;
}

/**
 * Writes `<dist>/sw.js` from the worker template (`public/sw.js`): the list is
 * every file of the build but the worker itself, `index.html` as `./`, and
 * the version is over that list's paths and bytes.
 */
export function writeServiceWorker(
  dist: string,
  template: string,
): { version: string; files: string[] } {
  for (const placeholder of [VERSION_PLACEHOLDER, FILES_PLACEHOLDER]) {
    if (!template.includes(placeholder)) {
      throw new Error(`The worker template has no ${placeholder}`);
    }
  }
  const files: PrecacheFile[] = filesBelow(dist)
    .filter((path) => path !== WORKER)
    .map((path) => ({
      path: path === 'index.html' ? './' : `./${path}`,
      bytes: readFileSync(join(dist, path)),
    }));
  const version = precacheVersion(files);
  const list = files.map((file) => file.path).sort(byCodeUnit);
  const worker = template
    .split(VERSION_PLACEHOLDER)
    .join(`'${version}'`)
    .split(FILES_PLACEHOLDER)
    .join(JSON.stringify(list));
  writeFileSync(join(dist, WORKER), worker);
  return { version, files: list };
}
