import { dictionaryFolders } from '../command/paths.js';
import { same } from '../diff/diff.js';
import { FileNotFoundError, type FileSystemAdapter } from '../fs/adapter.js';
import { type LoadResult, loadModel } from '../model/load.js';
import { serializeModel } from '../model/serialize.js';
import type { Issue, Model, ReadonlyModel } from '../model/types.js';
import { findModels } from '../project/find.js';
import {
  type MergeConflict,
  mergeModels,
  type MergeResult,
  type MergeSide,
  type ModelMergeOptions,
} from './merge.js';
import { lostByBoth, sharedAlike } from './shared.js';

type Name = 'base' | MergeSide;

/** The folder as three versions have it; no `base` when the two have none in common. */
export interface MergeVersions {
  base?: FileSystemAdapter;
  ours: FileSystemAdapter;
  theirs: FileSystemAdapter;
}

/** What Git left in the folder when it stopped. */
export interface MergeLeft {
  /** Whether Git told what it left; an old Git does not, and `left` is no answer. */
  known: boolean;
  /** The files Git left that may be of a model. */
  files: readonly string[];
  /** Every file of `ours` and of `theirs`, the ones outside the folder with `../`. */
  versions: readonly string[];
  /** The text Git left for `path`, conflict marks included; `undefined` for no file. */
  left(path: string): string | undefined | Promise<string | undefined>;
}

export type MergeRefusalCode =
  /** One version has two models with an id: `details` is the id. */
  | 'duplicate-id'
  /** No model is in both versions. */
  | 'no-common'
  /** The model's folder moved: `details` is its id, its folder in ours and in theirs. */
  | 'model-moved'
  /** A dictionary file no model of a version lists: `details` is the file. */
  | 'unlisted'
  /** Two models make the files `details` differently. */
  | 'unlike'
  /** The two versions moved the entries `details` to dictionaries of different models. */
  | 'moved-apart';

/** The versions cannot be merged; nothing was written. */
export class MergeRefused extends Error {
  constructor(
    readonly code: MergeRefusalCode,
    readonly details: readonly string[],
    message: string,
    /** What could not be read before that was found. */
    readonly issues: MergeRead['issues'] = [],
  ) {
    super(message);
    this.name = 'MergeRefused';
  }
}

export interface MergeRead {
  /** What of each version could not be read: with an error here there is no merging. */
  issues: { side: Name; issue: Issue }[];
  /** The models one version alone has: they stay as Git left them. */
  oneSided: { id: string; side: MergeSide }[];
  /** Pairs the models. Throws `MergeRefused`. */
  open(): Promise<FolderMerge>;
}

export interface FolderConflict {
  /** What `take` names it by: of several models, with the model's id before it. */
  key: string;
  /** The id of the model it is in; of a dictionary several share, the first. */
  model: string;
  conflict: MergeConflict;
}

export interface FolderMergeResult {
  /** Those `take` or `prefer` decides (`taken`) included. */
  conflicts: FolderConflict[];
  /** The keys of `take` that name nothing. */
  unknown: string[];
  /** Files two models make differently: `plan` refuses them. */
  unlike: string[];
  results: MergeResult[];
}

export interface FolderMergePlan {
  write: Map<string, string>;
  remove: Set<string>;
  /** Of the two, what neither Git nor a merge put there: someone changed it. */
  edited: Set<string>;
  /** Of `remove`, the dictionaries Git put where a folder was renamed. */
  guessed: string[];
}

export interface FolderMerge {
  /** Merges with these answers; writes and reads nothing. */
  merge(options?: ModelMergeOptions): FolderMergeResult;
  /** What to write into the folder `fs` for `merged`. Throws `MergeRefused`. */
  plan(
    merged: FolderMergeResult,
    fs: FileSystemAdapter,
    git: MergeLeft,
  ): Promise<FolderMergePlan>;
}

interface Version {
  fs: FileSystemAdapter;
  models: LoadResult[];
}

const refuse = () => Promise.reject(new Error('read only'));
const EMPTY: FileSystemAdapter = {
  readText: (path) => Promise.reject(new FileNotFoundError(path)),
  list: () => Promise.resolve([]),
  writeText: refuse,
  remove: refuse,
};

async function readVersion(fs: FileSystemAdapter): Promise<Version> {
  const models: LoadResult[] = [];
  for (const dir of (await findModels(fs, '')).models) {
    models.push(await loadModel(fs, dir));
  }
  return { fs, models };
}

const idOf = (model: ReadonlyModel) => model.manifest?.data.id ?? model.dir;

/** The text of `path`, or `undefined` for no file. */
async function textOf(
  fs: FileSystemAdapter,
  path: string,
): Promise<string | undefined> {
  try {
    return await fs.readText(path);
  } catch (error) {
    if (error instanceof FileNotFoundError) return undefined;
    throw error;
  }
}

/**
 * The model with every dictionary file its version has, listed by it or not:
 * a file it stopped listing is not a file someone removed. A file no model of
 * the version lists is as the common version has it, or stops the merge.
 */
async function withDictionaries(
  version: Version,
  model: ReadonlyModel,
  files: ReadonlySet<string>,
  base: Version,
): Promise<ReadonlyModel> {
  const own = new Set(model.dictionaries.map(({ file }) => file));
  const pool = (of: Version, file: string) =>
    of.models
      .flatMap((one) => one.model.dictionaries)
      .find((item) => item.file === file);
  const read = (of: Version, file: string) => textOf(of.fs, file);
  const added = [];
  for (const file of files) {
    if (own.has(file)) continue;
    let item = pool(version, file);
    if (item === undefined) {
      const text = await read(version, file);
      if (text === undefined) continue;
      if (text === (await read(base, file))) item = pool(base, file);
      if (item === undefined) {
        throw new MergeRefused(
          'unlisted',
          [file],
          `Nothing written: ${file} is there but no model of one of the versions lists it. Settle that file by hand`,
        );
      }
    }
    added.push(item);
  }
  return added.length === 0
    ? model
    : { ...model, dictionaries: [...model.dictionaries, ...added] };
}

const itemsOf = (model: ReadonlyModel) => [
  ...(model.manifest ? [model.manifest] : []),
  ...model.entities,
  ...model.relationships,
  ...model.subtypes,
  ...model.subjectAreas,
  ...model.layouts,
  ...model.dictionaries,
];

/** Line ends aside: Git may write CRLF where its own copy has LF. */
const lines = (text: string) => text.replaceAll('\r\n', '\n');

interface Plan {
  write: Map<string, string>;
  remove: string[];
  /** Files with something in them neither Git nor this command put there. */
  edited: string[];
}

/**
 * What to write to make the folder hold `model`. A file that says it already
 * is left alone; one that says what a version does gets that version's very
 * text, comments included, first of the version that changed it.
 */
async function planOf(
  fs: FileSystemAdapter,
  model: Model,
  now: ReadonlyMap<string, unknown>,
  versions: Record<
    Name,
    { fs: FileSystemAdapter; model: ReadonlyModel | undefined }
  >,
  git: MergeLeft,
): Promise<Plan> {
  const read = textOf;
  const dataOf = (one: ReadonlyModel | undefined) =>
    new Map<string, unknown>(
      (one ? itemsOf(one) : []).map((item) => [item.file, item.data]),
    );
  const data = dataOf(model);
  const own = {
    base: dataOf(versions.base.model),
    ours: dataOf(versions.ours.model),
    theirs: dataOf(versions.theirs.model),
  };
  const canonical = new Map(
    serializeModel(model).map((one) => [one.file, one.text]),
  );
  const plan: Plan = { write: new Map(), remove: [], edited: [] };
  const paths = new Set([
    ...canonical.keys(),
    ...own.ours.keys(),
    ...own.theirs.keys(),
  ]);
  for (const path of [...paths].sort()) {
    const current = await read(fs, path);
    let text = canonical.get(path);
    if (text === undefined) {
      if (current === undefined) continue;
      plan.remove.push(path);
    } else {
      const says = (one: ReadonlyMap<string, unknown>) =>
        one.has(path) && same(one.get(path), data.get(path));
      if (current !== undefined && says(now)) continue;
      const before = await read(versions.base.fs, path);
      const texts: string[] = [];
      for (const side of ['ours', 'theirs'] as const) {
        if (!says(own[side])) continue;
        const there = await read(versions[side].fs, path);
        if (there !== undefined) texts.push(there);
      }
      text = texts.find((one) => one !== before) ?? texts[0] ?? text;
      if (current !== undefined && lines(current) === lines(text)) continue;
      plan.write.set(path, text);
    }
    const left = await git.left(path);
    const gits = git.known
      ? left === undefined || current === undefined
        ? left === current
        : lines(left) === lines(current)
      : current === undefined ||
        (
          await Promise.all(
            Object.values(versions).map((one) => read(one.fs, path)),
          )
        ).some((one) => one !== undefined && lines(one) === lines(current));
    if (!gits) plan.edited.push(path);
  }
  return plan;
}

const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

interface Pair {
  id: string;
  scope: string;
  /** The dictionary files it lists in a version. */
  its: ReadonlySet<string>;
  base: ReadonlyModel | undefined;
  ours: ReadonlyModel;
  theirs: ReadonlyModel;
}

/**
 * Reads the models of the three versions of a folder, to merge them model by
 * model (`docs/specs/model-merge.md`): what `erdmaker merge` and the screen
 * both do. The adapters should give each file the same text each time.
 */
export async function readMergeVersions(
  sources: MergeVersions,
): Promise<MergeRead> {
  const versions: Record<Name, Version> = {
    base: await readVersion(sources.base ?? EMPTY),
    ours: await readVersion(sources.ours),
    theirs: await readVersion(sources.theirs),
  };
  const issues: MergeRead['issues'] = [];
  for (const side of ['base', 'ours', 'theirs'] as const) {
    const ids = new Set<string>();
    for (const { model, issues: found } of versions[side].models) {
      const id = idOf(model);
      if (ids.has(id)) {
        throw new MergeRefused(
          'duplicate-id',
          [id],
          `Nothing written: ${side} has two models with the id ${id}`,
          issues,
        );
      }
      ids.add(id);
      for (const issue of found) {
        if (issue.severity === 'error') issues.push({ side, issue });
      }
    }
  }
  const find = (side: Name, id: string) =>
    versions[side].models.find(({ model }) => idOf(model) === id)?.model;
  const oneSided = (['ours', 'theirs'] as const).flatMap((side) =>
    versions[side].models.flatMap(({ model }) => {
      const id = idOf(model);
      return find(side === 'ours' ? 'theirs' : 'ours', id)
        ? []
        : [{ id, side }];
    }),
  );
  return { issues, oneSided, open: () => pairsOf(versions, find) };
}

async function pairsOf(
  versions: Record<Name, Version>,
  find: (side: Name, id: string) => ReadonlyModel | undefined,
): Promise<FolderMerge> {
  const both = versions.ours.models
    .map(({ model }) => model)
    .filter((model) => find('theirs', idOf(model)));
  if (both.length === 0) {
    throw new MergeRefused('no-common', [], 'No model is in both versions');
  }
  // With several models a key says whose it is; a dictionary's says its file always.
  const several =
    Math.max(...Object.values(versions).map(({ models }) => models.length)) > 1;
  const pairs: Pair[] = [];
  for (const ours of both) {
    const id = idOf(ours);
    const theirs = find('theirs', id)!;
    const base = find('base', id);
    if (ours.dir !== theirs.dir) {
      const [here, there] = [ours.dir || '.', theirs.dir || '.'];
      throw new MergeRefused(
        'model-moved',
        [id, here, there],
        `Nothing written: model ${id} is in ${here} in ours and in ${there} in theirs. A folder that moved is not merged: move it in both versions first`,
      );
    }
    // Only what it lists in a version: of the others it cannot say who moved them.
    const its = new Set(
      [ours, theirs, ...(base ? [base] : [])].flatMap((one) =>
        one.dictionaries.map(({ file }) => file),
      ),
    );
    const whole = (side: Name, model: ReadonlyModel) =>
      withDictionaries(versions[side], model, its, versions.base);
    pairs.push({
      id,
      scope: several ? `${id}::` : '',
      its,
      base: base && (await whole('base', base)),
      ours: await whole('ours', ours),
      theirs: await whole('theirs', theirs),
    });
  }
  return {
    merge: (options = {}) => mergePairs(pairs, options),
    plan: (merged, fs, git) => planPairs(pairs, versions, merged, fs, git),
  };
}

function mergePairs(
  pairs: readonly Pair[],
  { take = new Map(), prefer }: ModelMergeOptions,
): FolderMergeResult {
  // A dictionary's answers go for every model that has it, and those that
  // `prefer` gives in one model too: until no more come.
  const shared = new Map(
    [...take].filter(([key]) =>
      // By its form: the file may be one of no version, where a folder was renamed.
      /^.+?::(?:(?:word|term|domain):|dictionary(?:\/|$))/.test(key),
    ),
  );
  let results: MergeResult[] = [];
  for (let before = -1; before !== shared.size;) {
    before = shared.size;
    results = pairs.map(({ scope, base, ours, theirs }) => {
      const own = [...take].flatMap(([key, side]): [string, MergeSide][] =>
        !shared.has(key) && key.startsWith(scope)
          ? [[key.slice(scope.length), side]]
          : [],
      );
      return mergeModels(base, ours, theirs, {
        take: new Map([...own, ...shared]),
        ...(prefer && { prefer }),
      });
    });
    for (const one of results.flatMap(({ conflicts }) => conflicts)) {
      if (one.file !== undefined && one.taken && !shared.has(one.key)) {
        shared.set(one.key, one.taken);
      }
    }
  }
  const unlike = sharedAlike(
    pairs.map(({ its, base }, n) => ({ its, base, model: results[n]!.model })),
  );
  const matched = new Set<string>();
  const conflicts = new Map<string, FolderConflict>();
  for (const [n, { id, scope }] of pairs.entries()) {
    const merged = results[n]!;
    for (const key of take.keys()) {
      const own = shared.has(key)
        ? key
        : key.startsWith(scope)
          ? key.slice(scope.length)
          : undefined;
      if (own !== undefined && !merged.unknown.includes(own)) matched.add(key);
    }
    for (const conflict of merged.conflicts) {
      const key =
        conflict.file === undefined ? `${scope}${conflict.key}` : conflict.key;
      const known = conflicts.get(key);
      // One model may still ask what is decided in another.
      if (known === undefined || (known.conflict.taken && !conflict.taken)) {
        conflicts.set(key, { key, model: known?.model ?? id, conflict });
      }
    }
  }
  return {
    conflicts: [...conflicts.values()],
    unknown: [...take.keys()].filter((key) => !matched.has(key)),
    unlike: [...unlike],
    results,
  };
}

async function planPairs(
  pairs: readonly Pair[],
  versions: Record<Name, Version>,
  { results, unlike: differing }: FolderMergeResult,
  fs: FileSystemAdapter,
  git: MergeLeft,
): Promise<FolderMergePlan> {
  /** What the folder says now; a file with conflict marks says nothing. */
  const now = new Map<string, unknown>();
  for (const dir of (await findModels(fs, '')).models) {
    const { model } = await loadModel(fs, dir);
    for (const item of itemsOf(model)) now.set(item.file, item.data);
  }
  const unlike = new Set(differing);
  const write = new Map<string, string>();
  const remove = new Set<string>();
  const edited = new Set<string>();
  const kept = new Set<string>();
  for (const [n, { base, ours, theirs }] of pairs.entries()) {
    const { model } = results[n]!;
    const plan = await planOf(
      fs,
      model,
      now,
      {
        base: { fs: versions.base.fs, model: base },
        ours: { fs: versions.ours.fs, model: ours },
        theirs: { fs: versions.theirs.fs, model: theirs },
      },
      git,
    );
    for (const [path, text] of plan.write) {
      if ((write.get(path) ?? text) !== text || remove.has(path)) {
        unlike.add(path);
      }
      write.set(path, text);
    }
    for (const path of plan.remove) {
      if (write.has(path)) unlike.add(path);
      remove.add(path);
    }
    for (const path of plan.edited) edited.add(path);
    for (const { file } of itemsOf(model)) kept.add(file);
  }
  if (unlike.size > 0) {
    throw new MergeRefused(
      'unlike',
      [...unlike],
      `Nothing written: two models make ${[...unlike].join(', ')} differently. Settle that file by hand`,
    );
  }
  const lost = lostByBoth(
    pairs.map(({ base, ours, theirs }, n) => ({
      base,
      ours,
      theirs,
      merged: results[n]!.model,
    })),
  );
  if (lost.length > 0) {
    throw new MergeRefused(
      'moved-apart',
      lost,
      `Nothing written: ours and theirs moved ${lost.join(', ')} to dictionaries of different models. Settle the place by hand`,
    );
  }
  const guessed = await guessedByGit(
    pairs,
    results.map(({ model }) => model),
    versions,
    fs,
    git,
    (path) => kept.has(path) || remove.has(path),
  );
  for (const path of guessed) remove.add(path);
  return { write, remove, edited, guessed };
}

/**
 * The dictionaries Git put where a folder was renamed, as it guessed: in no
 * version, and still as Git wrote them. Git keeps the name of the file, so
 * when every file of that name in the two versions is a dictionary merged
 * here, what is in it is in the merged model. Any other file is left.
 */
async function guessedByGit(
  pairs: readonly Pair[],
  models: readonly Model[],
  versions: Record<Name, Version>,
  fs: FileSystemAdapter,
  git: MergeLeft,
  settled: (path: string) => boolean,
): Promise<string[]> {
  const read = new Set(pairs.flatMap(({ its }) => [...its]));
  const named = new Map<string, string[]>();
  for (const path of git.versions) {
    const name = baseName(path);
    named.set(name, [...(named.get(name) ?? []), path]);
  }
  const known = new Set(
    pairs.flatMap(({ base, ours, theirs }) =>
      [ours, theirs, ...(base ? [base] : [])].flatMap(({ dictionaries }) =>
        dictionaries.flatMap(({ data }) =>
          [data.words, data.terms, data.domains].flatMap((list) =>
            (list ?? []).map(({ id }) => id),
          ),
        ),
      ),
    ),
  );
  /** Whether every entry in it is one the merge read; conflict marks may be in it. */
  const isKnown = (text: string) =>
    [...text.matchAll(/^\s*-\s+id:\s*(.*?)\s*$/gm)].every(([, id]) =>
      known.has(id!.replace(/^(["'])(.*)\1$/, '$2')),
    );
  const folders = models.flatMap(({ dir, manifest }) =>
    dictionaryFolders(dir, manifest),
  );
  const guessed: string[] = [];
  for (const path of git.files) {
    if (!folders.some((one) => one === '' || path.startsWith(`${one}/`))) {
      continue;
    }
    if (settled(path)) continue;
    const from = named.get(baseName(path)) ?? [];
    if (from.length === 0 || !from.every((one) => read.has(one))) continue;
    const texts = await Promise.all(
      Object.values(versions).map((one) => textOf(one.fs, path)),
    );
    if (texts.some((one) => one !== undefined)) continue;
    const current = await textOf(fs, path);
    const left = await git.left(path);
    if (
      current !== undefined &&
      left !== undefined &&
      lines(left) === lines(current) &&
      isKnown(current)
    ) {
      guessed.push(path);
    }
  }
  return guessed;
}
