import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { readOpfsFiles, type ByteFiles } from './opfs';

/** The built CLI (`pnpm build` first, as for the preview). */
const CLI = fileURLToPath(new URL('../../../cli/dist/bin.js', import.meta.url));

/** What `erdmaker validate` gave, and the temporary folder it ran on (removed by then). */
export interface ValidateRun {
  code: number | null;
  stdout: string;
  stderr: string;
  folder: string;
}

/**
 * Writes `files` (path → bytes, as `readOpfsFiles` gives them) into a new
 * temporary folder, runs `node packages/cli/dist/bin.js validate <folder>`
 * on it and removes the folder, whether the run passed, failed or threw
 * (F10 AC-01, appendix G.2).
 */
export function validateFiles(files: ByteFiles): ValidateRun {
  const folder = mkdtempSync(join(tmpdir(), 'erdmaker-e2e-'));
  try {
    for (const [path, bytes] of Object.entries(files)) {
      const names = path.split('/');
      // The folder's own paths only: nothing is written outside it.
      if (names.some((name) => name === '' || name === '.' || name === '..')) {
        throw new Error(`Not a relative file path: ${path}`);
      }
      const file = join(folder, ...names);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, Uint8Array.from(bytes));
    }
    const run = spawnSync(process.execPath, [CLI, 'validate', folder], {
      encoding: 'utf8',
      timeout: 30_000,
    });
    if (run.error !== undefined) throw run.error;
    return { code: run.status, stdout: run.stdout, stderr: run.stderr, folder };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** `validateFiles` on the bytes of the OPFS folder `folder` as they are now. */
export async function validateOpfs(
  page: Page,
  folder: string,
): Promise<ValidateRun> {
  return validateFiles(await readOpfsFiles(page, folder));
}
