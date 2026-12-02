import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Every file below `dir` as `{ "<relative path>": "<text>" }`, the paths in
 * code unit order (FR-04). Read as Node's `readFileSync(…, 'utf8')` reads:
 * a BOM stays.
 */
export function exampleJson(dir: string): Record<string, string> {
  const files: [string, string][] = [];
  const walk = (relative: string) => {
    for (const entry of readdirSync(join(dir, relative), {
      withFileTypes: true,
    })) {
      const path = relative === '' ? entry.name : `${relative}/${entry.name}`;
      if (entry.isDirectory()) walk(path);
      else files.push([path, readFileSync(join(dir, path), 'utf8')]);
    }
  };
  walk('');
  files.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return Object.fromEntries(files);
}
