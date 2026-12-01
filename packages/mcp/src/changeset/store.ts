import { FileNotFoundError, type FileSystemAdapter } from '@erdmaker/core';
import { serializeChangeset } from './envelope.js';
import { changesetIdPrefix, isChangesetId } from './ids.js';
import { changesetPath, changesetsDir, gitignorePath } from './paths.js';
import type { Changeset } from './types.js';
import { compareCodeUnits } from './util.js';

// The only file of the server that writes or removes files through the
// adapter (FR-13 2); the model itself is written by `save.ts`.

/** How many random values a new id may take before giving up (FR-03). */
const TRIES = 5;

/**
 * The ids of a model's changesets: the files right under its changeset
 * folder named `<id>.json` with `<id>` a changeset id, in code unit order
 * (the adapter promises no order). None when there is no such folder.
 */
export async function listChangesetIds(
  fs: FileSystemAdapter,
  modelDir: string,
): Promise<string[]> {
  const ids: string[] = [];
  for (const entry of await fs.list(changesetsDir(modelDir))) {
    if (entry.kind !== 'file' || !entry.name.endsWith('.json')) continue;
    const id = entry.name.slice(0, -'.json'.length);
    if (isChangesetId(id)) ids.push(id);
  }
  return ids.sort(compareCodeUnits);
}

/** The text of a changeset file; `undefined` when there is none. Other failures pass on. */
export async function readChangesetText(
  fs: FileSystemAdapter,
  modelDir: string,
  id: string,
): Promise<string | undefined> {
  try {
    return await fs.readText(changesetPath(modelDir, id));
  } catch (error) {
    if (error instanceof FileNotFoundError) return undefined;
    throw error;
  }
}

/** Five random values gave five names already taken (FR-03). */
export class ChangesetIdError extends Error {
  constructor() {
    super(`Cannot choose a changeset id: ${TRIES} names were taken`);
    this.name = 'ChangesetIdError';
  }
}

/**
 * A new changeset id, `<YYYYMMDD>t<HHMMSS>z-<random()>`, whose file is not
 * there yet. Asks `random` again while the name is taken, five times at most.
 * Throws a `TypeError` when the id made is not a changeset id (a `random`
 * or a date that does not give one).
 */
export async function chooseChangesetId(
  fs: FileSystemAdapter,
  modelDir: string,
  date: Date,
  random: () => string,
): Promise<string> {
  const taken = new Set(
    (await fs.list(changesetsDir(modelDir))).map((entry) => entry.name),
  );
  const prefix = changesetIdPrefix(date);
  for (let i = 0; i < TRIES; i += 1) {
    const id = `${prefix}${random()}`;
    if (!isChangesetId(id)) {
      throw new TypeError(`Not a changeset id: ${JSON.stringify(id)}`);
    }
    if (!taken.has(`${id}.json`)) return id;
  }
  throw new ChangesetIdError();
}

/**
 * Writes a changeset file whole. Before it, writes `.erdmaker/.gitignore`
 * as `*` when there is none; one that is there is left as it is (decision 8).
 */
export async function writeChangeset(
  fs: FileSystemAdapter,
  modelDir: string,
  id: string,
  changeset: Changeset,
): Promise<void> {
  const ignore = gitignorePath(modelDir);
  try {
    await fs.readText(ignore);
  } catch (error) {
    if (!(error instanceof FileNotFoundError)) throw error;
    await fs.writeText(ignore, '*\n');
  }
  await fs.writeText(
    changesetPath(modelDir, id),
    serializeChangeset(changeset),
  );
}

/** Removes a changeset file (FR-07 5). */
export async function removeChangeset(
  fs: FileSystemAdapter,
  modelDir: string,
  id: string,
): Promise<void> {
  await fs.remove(changesetPath(modelDir, id));
}

/** The adapter a server object holds: the one it was given, watched (plan 2.24). */
export interface GuardedAdapter extends FileSystemAdapter {
  /** Forgets the refusals of the call before. */
  startCall(): void;
  /** Whether `value`, or a value of its `cause` chain, is one the adapter refused with in this call. */
  rejectedByAdapter(value: unknown): boolean;
}

/** How far down a `cause` chain `rejectedByAdapter` looks. */
const CAUSE_DEPTH = 32;

/**
 * `fs` with each refusal noted: the four methods pass on what `fs` gives
 * and what it refuses with, unchanged (so the core still knows its
 * `FileNotFoundError`). A tool error is `io` only when the value caught
 * came from the adapter (FR-11); an error over a value the adapter gave
 * back is not one.
 */
export function guardAdapter(fs: FileSystemAdapter): GuardedAdapter {
  let refused = new Set<unknown>();
  const watch = async <T>(call: () => Promise<T>): Promise<T> => {
    try {
      return await call();
    } catch (error) {
      refused.add(error);
      throw error;
    }
  };
  return {
    readText: (path) => watch(() => fs.readText(path)),
    writeText: (path, text) => watch(() => fs.writeText(path, text)),
    list: (dir) => watch(() => fs.list(dir)),
    remove: (path) => watch(() => fs.remove(path)),
    startCall() {
      refused = new Set();
    },
    rejectedByAdapter(value) {
      let at = value;
      for (let depth = 0; depth < CAUSE_DEPTH; depth += 1) {
        if (refused.has(at)) return true;
        try {
          if (typeof at !== 'object' || at === null || !('cause' in at)) {
            return false;
          }
          at = (at as { cause?: unknown }).cause;
        } catch {
          return false;
        }
      }
      return false;
    },
  };
}
