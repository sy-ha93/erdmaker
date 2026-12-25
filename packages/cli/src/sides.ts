import { stat } from 'node:fs/promises';
import type { FileSystemAdapter } from '@erdmaker/core';
import { codeOf, describeError } from './common.js';
import { openGitVersion } from './git.js';

/** A side of `diff`: a folder, or a version Git has of the other side's folder. */
type DiffArg =
  | { kind: 'folder'; dir: string }
  | { kind: 'git'; ref: string }
  | { kind: 'problem'; line: string };

/** A folder that is there wins over a version of that name. */
async function diffArg(arg: string): Promise<DiffArg> {
  try {
    if ((await stat(arg)).isDirectory()) return { kind: 'folder', dir: arg };
  } catch (error) {
    const code = codeOf(error);
    if (code !== 'ENOENT' && code !== 'ENOTDIR') {
      return {
        kind: 'problem',
        line: `Cannot read ${arg}: ${describeError(error)}`,
      };
    }
  }
  return { kind: 'git', ref: arg };
}

/**
 * The two sides of `diff` and `export alter`, opened for reading: each a
 * folder, or a version Git has of the other side's folder. A line to stop
 * with when one cannot be. Rejects with an adapter's failure.
 */
export async function openSides(
  names: readonly [string, string],
  open: (dir: string) => FileSystemAdapter,
): Promise<
  { before: FileSystemAdapter; after: FileSystemAdapter } | { problem: string }
> {
  const sides = [await diffArg(names[0]), await diffArg(names[1])] as const;
  const folder =
    sides[1].kind === 'folder'
      ? sides[1].dir
      : sides[0].kind === 'folder'
        ? sides[0].dir
        : '.';
  const adapters: FileSystemAdapter[] = [];
  for (const side of sides) {
    if (side.kind === 'problem') return { problem: side.line };
    if (side.kind === 'folder') {
      adapters.push(open(side.dir));
      continue;
    }
    const version = await openGitVersion(folder, side.ref);
    if ('problem' in version) return version;
    adapters.push(version.fs);
  }
  return { before: adapters[0]!, after: adapters[1]! };
}
