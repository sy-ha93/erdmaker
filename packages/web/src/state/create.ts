import { isGitFolder } from '../fs/git';
import {
  writeModel,
  type FileSystemAdapter,
  type ReadonlyModel,
} from '@erdmaker/core';

/** What became of making a model folder (ddl-screen FR-03). */
export type CreateResult =
  | { ok: true }
  | {
      ok: false;
      reason: 'cancelled' | 'not-empty' | 'failed';
      message: string;
    };

/** One import at a time, over the tabs of the app: two could take one folder for empty. */
const alone = <T>(work: () => Promise<T>): Promise<T> => {
  // Types say it is always there; a test's page and an old browser may lack it.
  const locks = navigator.locks as LockManager | null | undefined;
  return locks ? locks.request('erdmaker-import', work) : work();
};

/**
 * Writes a new model into the root of `fs`, which must hold nothing but `.git`:
 * a model never mixes with files already there, as in the CLI's import.
 */
export const createModelFolder = (
  fs: FileSystemAdapter,
  model: ReadonlyModel,
): Promise<CreateResult> => alone(() => writeInto(fs, model));

async function writeInto(
  fs: FileSystemAdapter,
  model: ReadonlyModel,
): Promise<CreateResult> {
  try {
    // A new repository's own folder does not count: the screen never reads it.
    if ((await fs.list('')).some((entry) => !isGitFolder(entry.name))) {
      return {
        ok: false,
        reason: 'not-empty',
        message:
          '빈 폴더가 아닙니다. 폴더 고르는 창에서 새 폴더를 만들어 고르세요.',
      };
    }
    await writeModel(fs, model, { fresh: true });
    return { ok: true };
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      reason: 'failed',
      message: `폴더에 쓰지 못했습니다. 일부 파일이 남았을 수 있습니다: ${why}`,
    };
  }
}
