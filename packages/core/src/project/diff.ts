import { compareCodeUnits } from '../compare.js';
import { diffModels, type ModelDiff } from '../diff/diff.js';
import type { FileSystemAdapter } from '../fs/adapter.js';
import { type LoadResult, loadModel } from '../model/load.js';
import type { Issue, Model } from '../model/types.js';
import { findModels } from './find.js';

/** One side of a comparison: a folder of an adapter. */
export interface DiffSide {
  fs: FileSystemAdapter;
  dir: string;
}

/** A model of either side: `added` and `removed` when the other side has none of its id. */
export interface ProjectDiffModel {
  id: string;
  /** The folder on the later side, or on the earlier one when removed. */
  dir: string;
  change: 'added' | 'removed' | 'both';
  diff: ModelDiff;
}

export interface ProjectDiff {
  /**
   * Errors of reading a file into a model, by side. With any, `models` is
   * `[]`: what was not read would look removed.
   */
  issues: { before: Issue[]; after: Issue[] };
  /** How many models each side has. */
  found: { before: number; after: number };
  models: ProjectDiffModel[];
}

const EMPTY: Model = {
  dir: '',
  entities: [],
  relationships: [],
  subtypes: [],
  subjectAreas: [],
  layouts: [],
  dictionaries: [],
};

async function readSide({ fs, dir }: DiffSide): Promise<LoadResult[]> {
  const loaded: LoadResult[] = [];
  for (const model of (await findModels(fs, dir)).models) {
    loaded.push(await loadModel(fs, model));
  }
  return loaded;
}

const errorsOf = (side: readonly LoadResult[]) =>
  side.flatMap(({ issues }) =>
    issues.filter(({ severity }) => severity === 'error'),
  );

/**
 * Compares the models of two folders, paired by the model's id; one model on
 * each side is a pair whatever their ids. Rules between files are not
 * checked: a model that breaks them can still be compared. The adapters'
 * failures reject.
 */
export async function diffProjects(
  before: DiffSide,
  after: DiffSide,
): Promise<ProjectDiff> {
  const a = await readSide(before);
  const b = await readSide(after);
  const issues = { before: errorsOf(a), after: errorsOf(b) };
  const found = { before: a.length, after: b.length };
  if (issues.before.length + issues.after.length > 0) {
    return { issues, found, models: [] };
  }
  const idOf = ({ model }: LoadResult) => model.manifest?.data.id ?? model.dir;
  const models: ProjectDiffModel[] = [];
  const left = [...a];
  for (const { model } of b) {
    const id = idOf({ model } as LoadResult);
    const at =
      a.length === 1 && b.length === 1
        ? 0
        : left.findIndex((other) => idOf(other) === id);
    const [other] = at < 0 ? [] : left.splice(at, 1);
    models.push({
      id,
      dir: model.dir,
      change: other === undefined ? 'added' : 'both',
      diff: diffModels(other?.model ?? EMPTY, model),
    });
  }
  for (const loaded of left) {
    models.push({
      id: idOf(loaded),
      dir: loaded.model.dir,
      change: 'removed',
      diff: diffModels(loaded.model, EMPTY),
    });
  }
  return {
    issues,
    found,
    models: models.sort((x, y) => compareCodeUnits(x.dir, y.dir)),
  };
}
