import {
  findModels,
  loadModel,
  type FileSystemAdapter,
  type ReadonlyModel,
} from '@erdmaker/core';

/** Reads a model to compare; a file that cannot be read stops the comparison, as it would look removed. */
async function readWhole(
  fs: FileSystemAdapter,
  dir: string,
  side: string,
): Promise<ReadonlyModel> {
  const { model, issues } = await loadModel(fs, dir);
  const error = issues.find(({ severity }) => severity === 'error');
  if (error !== undefined) {
    throw new Error(
      `${side}에 읽지 못한 파일이 있습니다: ${error.file}:${error.line} ${error.message}`,
    );
  }
  return model;
}

/**
 * The model of `dir` as `version` has it, paired as the core's
 * `diffProjects` pairs them: by the model's id, or the only model of each
 * side. A version without it gives an empty model: everything was added.
 */
export async function modelAt(
  version: FileSystemAdapter,
  name: string,
  folder: FileSystemAdapter,
  dir: string,
): Promise<ReadonlyModel> {
  const now = await readWhole(folder, dir, '지금 폴더');
  const id = now.manifest?.data.id;
  const there = (await findModels(version, '')).models;
  if (there.length === 1) {
    const only = await readWhole(version, there[0], name);
    if (only.manifest?.data.id === id) return only;
    if ((await findModels(folder, '')).models.length === 1) return only;
  } else {
    // The same folder first: nearly always the one.
    const order = [...there].sort(
      (a, b) => Number(b === dir) - Number(a === dir),
    );
    let unread: string | undefined;
    for (const other of order) {
      const { model } = await loadModel(version, other);
      if (model.manifest === undefined) unread ??= other;
      if (model.manifest?.data.id === id) {
        return readWhole(version, other, name);
      }
    }
    // It may be the one: without it everything would look added.
    if (unread !== undefined) await readWhole(version, unread, name);
  }
  return {
    dir,
    entities: [],
    relationships: [],
    subtypes: [],
    subjectAreas: [],
    layouts: [],
    dictionaries: [],
  };
}
