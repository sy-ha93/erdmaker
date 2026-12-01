import {
  FileNotFoundError,
  findModels,
  listReservedFiles,
  loadModel,
  validateModel,
  type FileSystemAdapter,
  type Issue,
  type LoadResult,
  type ReadonlyModel,
} from '@erdmaker/core';
import {
  compareCodeUnits,
  joinPath,
  listChangesetIds,
  parseChangeset,
  readChangesetText,
  replayChangeset,
  type Changeset,
  type Replay,
} from './changeset/index.js';
import { ToolFailure, type ToolErrorBody } from './errors.js';
import { listText } from './text.js';

// FR-02: picking a model, reading it, and the view a tool reads.

/** A model folder the call picked. */
export interface Picked {
  /** The folder as the adapter knows it (`''` for the opened folder). */
  dir: string;
  /** The folder as results and messages show it (`.` for the opened folder). */
  shown: string;
}

export const shownDir = (dir: string): string => (dir === '' ? '.' : dir);

/** How many folders an error lists (FR-11). */
const LISTED = 10;

/** `no-model`: the opened folder holds no model (appendix C.2). */
export const noModel = (): ToolFailure =>
  new ToolFailure({
    code: 'no-model',
    message: 'No model found in the opened folder',
  });

/**
 * Picks the model of a call (FR-02 1-2): `model` must be one of the
 * folders found, as it is (`.` is the opened folder; nothing else is
 * normalized); without it the one model there is. No model at all comes
 * first.
 */
export async function pickModel(
  fs: FileSystemAdapter,
  model: string | undefined,
): Promise<Picked> {
  const { models } = await findModels(fs, '');
  if (models.length === 0) throw noModel();
  const shown = models.map(shownDir);
  if (model !== undefined) {
    const dir = model === '.' ? '' : model;
    if (!models.includes(dir)) {
      throw new ToolFailure({
        code: 'model-not-found',
        message: `No model at "${model}". Models: ${listText(shown)}`,
        models: shown.slice(0, LISTED),
      });
    }
    return { dir, shown: shownDir(dir) };
  }
  if (models.length === 1) return { dir: models[0]!, shown: shown[0]! };
  throw new ToolFailure({
    code: 'model-required',
    message: `Several models (${models.length}): ${listText(shown)}; pass "model"`,
    models: shown.slice(0, LISTED),
  });
}

/** A picked model, read. */
export interface Opened {
  picked: Picked;
  loaded: LoadResult;
  /** The `id` and `name` of its `model.yaml`. */
  id: string;
  name: string;
  /** What an editor of it must not take for new files (FR-02). */
  reservedFiles: string[];
}

/** `model-unreadable` for the picked folder (appendix C.2). */
function unreadable(picked: Picked, issues: readonly Issue[]): ToolFailure {
  return new ToolFailure({
    code: 'model-unreadable',
    message: `Cannot read the model at ${picked.shown}: ${issues[0]?.message ?? 'model.yaml is missing'}`,
    issues,
  });
}

/**
 * Reads the picked model (FR-02 3). A `model.yaml` gone, or one not read
 * into the model, is `model-unreadable`. The reserved files are
 * `listReservedFiles` and the files of the read errors, once each, sorted.
 */
export async function openModel(
  fs: FileSystemAdapter,
  picked: Picked,
): Promise<Opened> {
  let loaded: LoadResult;
  try {
    loaded = await loadModel(fs, picked.dir);
  } catch (error) {
    if (error instanceof FileNotFoundError) throw unreadable(picked, []);
    throw error;
  }
  const manifest = loaded.model.manifest;
  if (manifest === undefined) {
    const file = joinPath(picked.dir, 'model.yaml');
    throw unreadable(
      picked,
      loaded.issues.filter((issue) => issue.file === file),
    );
  }
  const reserved = new Set(await listReservedFiles(fs, picked.dir));
  for (const issue of loaded.issues) {
    if (issue.severity === 'error') reserved.add(issue.file);
  }
  return {
    picked,
    loaded,
    id: manifest.data.id,
    name: manifest.data.name,
    reservedFiles: [...reserved].sort(compareCodeUnits),
  };
}

/** The ids of the picked model's pending changesets, in code unit order. */
export function pendingIds(
  fs: FileSystemAdapter,
  picked: Picked,
): Promise<string[]> {
  return listChangesetIds(fs, picked.dir);
}

/**
 * `changeset-not-found`, its message starting with `head` (`No changeset
 * "<id>"` or `No open changeset`) and naming the pending ones.
 */
export async function changesetNotFound(
  fs: FileSystemAdapter,
  picked: Picked,
  head: string,
): Promise<ToolFailure> {
  const ids = await pendingIds(fs, picked);
  return new ToolFailure({
    code: 'changeset-not-found',
    message: `${head} for model "${picked.shown}". Pending: ${ids.length === 0 ? 'none' : listText(ids)}`,
    changesets: ids.slice(0, LISTED),
  });
}

/** Reads and checks the changeset `id` of an opened model (FR-03). */
export async function readChangeset(
  fs: FileSystemAdapter,
  opened: Opened,
  id: string,
): Promise<Changeset> {
  const text = await readChangesetText(fs, opened.picked.dir, id);
  if (text === undefined) {
    throw await changesetNotFound(fs, opened.picked, `No changeset "${id}"`);
  }
  return checkedChangeset(text, id, opened);
}

/** The changeset `id` of an opened model from its text, checked (FR-03). */
export function checkedChangeset(
  text: string,
  id: string,
  opened: Opened,
): Changeset {
  const parsed = parseChangeset(text, id, opened.id);
  if (!parsed.ok) {
    throw new ToolFailure({
      code: 'changeset-invalid',
      message: parsed.message,
    });
  }
  return parsed.changeset;
}

/**
 * The error of a changeset that no longer runs on the files (FR-04): the
 * core's refusal with the changeset id and `stale: true` (`invalid-command`
 * without `stale`), or `changeset-stale` with the item that no longer holds.
 */
export function staleFailure(
  id: string,
  replay: Extract<Replay, { ok: false }>,
): ToolFailure {
  if ('rejected' in replay) {
    const { code, message, issues, index } = replay.rejected;
    const body: ToolErrorBody = { code, message, issues, index, changeset: id };
    if (code !== 'invalid-command') body.stale = true;
    return new ToolFailure(body);
  }
  const { message, generated, generatedKey } = replay.stale;
  return new ToolFailure({
    code: 'changeset-stale',
    message,
    changeset: id,
    stale: true,
    generated,
    generatedKey,
  });
}

/** An issue without its place in the file (decision 31). */
export function placeless<T extends { line?: number; column?: number }>(
  issue: Readonly<T>,
): T {
  const copy = { ...issue } as T;
  delete copy.line;
  delete copy.column;
  return copy;
}

/** The model a tool reads (FR-02 4), with its issues. */
export interface View {
  model: ReadonlyModel;
  /** The read issues and those of validation; without places when a changeset is on it. */
  issues: Issue[];
  /** The files' positions; none when a changeset is on it. */
  positions?: LoadResult['positions'];
  /** The changeset on it. */
  changeset?: string;
}

/**
 * The view of an opened model: the files as they are, or with the
 * changeset `changesetId` run on them (FR-04).
 */
export async function viewOf(
  fs: FileSystemAdapter,
  opened: Opened,
  changesetId: string | undefined,
): Promise<View> {
  const { model, issues, positions } = opened.loaded;
  if (changesetId === undefined) {
    return {
      model,
      issues: [...issues, ...validateModel(model, positions)],
      positions,
    };
  }
  const changeset = await readChangeset(fs, opened, changesetId);
  const replay = replayChangeset(
    model,
    changesetId,
    changeset,
    opened.reservedFiles,
  );
  if (!replay.ok) throw staleFailure(changesetId, replay);
  return {
    model: replay.model,
    issues: [...issues.map(placeless), ...replay.issues.map(placeless)],
    changeset: changesetId,
  };
}

/** The `model` of a successful result (FR-02). */
export interface ModelHead {
  dir: string;
  id: string;
  name: string;
}

/** What a tool that reads one model works from. */
export interface Seen {
  head: ModelHead;
  opened: Opened;
  view: View;
}

/** Picks, reads and views the model of a call with `model` and `changeset` (FR-02 1-4). */
export async function seeModel(
  fs: FileSystemAdapter,
  input: { model?: unknown; changeset?: unknown },
): Promise<Seen> {
  const picked = await pickModel(fs, input.model as string | undefined);
  const opened = await openModel(fs, picked);
  const view = await viewOf(fs, opened, input.changeset as string | undefined);
  return {
    head: { dir: picked.shown, id: opened.id, name: opened.name },
    opened,
    view,
  };
}

/** A changeset read and checked, with its id. */
export interface Pending {
  id: string;
  changeset: Changeset;
}

/**
 * The changeset this server object has open for the opened model (FR-05
 * 3.1, FR-07 1), read and checked. None when there is none or its file went
 * away; then it is no longer open.
 */
export async function openChangeset(
  fs: FileSystemAdapter,
  openChangesets: Map<string, string>,
  opened: Opened,
): Promise<Pending | undefined> {
  const { dir } = opened.picked;
  const id = openChangesets.get(dir);
  if (id === undefined) return undefined;
  const text = await readChangesetText(fs, dir, id);
  if (text === undefined) {
    openChangesets.delete(dir);
    return undefined;
  }
  return { id, changeset: checkedChangeset(text, id, opened) };
}

/** The errors and warnings among `issues` (FR-07 6). */
export function issueCounts(issues: readonly Readonly<Issue>[]): {
  errors: number;
  warnings: number;
} {
  const errors = issues.filter((issue) => issue.severity === 'error').length;
  return { errors, warnings: issues.length - errors };
}
