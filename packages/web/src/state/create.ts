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

/**
 * Writes a new model into the root of `fs`, which must hold nothing at all:
 * a model never mixes with files already there, as in the CLI's import.
 */
export async function createModelFolder(
  fs: FileSystemAdapter,
  model: ReadonlyModel,
): Promise<CreateResult> {
  try {
    if ((await fs.list('')).length > 0) {
      return {
        ok: false,
        reason: 'not-empty',
        message:
          '빈 폴더가 아닙니다. 폴더 고르는 창에서 새 폴더를 만들어 고르세요.',
      };
    }
    await writeModel(fs, model);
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
