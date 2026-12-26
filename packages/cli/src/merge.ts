import { posix } from 'node:path';
import {
  FileNotFoundError,
  type FileSystemAdapter,
  findModels,
  loadModel,
  type LoadResult,
  type MergeConflict,
  mergeModels,
  type MergeResult,
  type MergeSide,
  type Model,
  type ReadonlyModel,
  serializeModel,
  validateProject,
} from '@erdmaker/core';
import { isDeepStrictEqual } from 'node:util';
import { lostByBoth, sharedAlike } from './merge-shared.js';
import {
  describeError,
  folderProblem,
  issueLine,
  oneLine,
  type Output,
} from './common.js';
import { readOnce, Refused } from './documents.js';
import { openGitVersion, type StoppedMerge, stoppedMerge } from './git.js';

export const MERGE_USAGE =
  'Usage: erdmaker merge [<dir>] [--take <what>=<ours|theirs>]... [--ours|--theirs] [--base <version>] [--overwrite]';

interface Options {
  dir: string;
  take: Map<string, MergeSide>;
  prefer?: MergeSide;
  base?: string;
  overwrite: boolean;
}

function optionsOf(args: readonly string[]): Options {
  const rest: string[] = [];
  const take = new Map<string, MergeSide>();
  let prefer: MergeSide | undefined;
  let base: string | undefined;
  let overwrite = false;
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at]!;
    if (arg === '--take' || arg.startsWith('--take=')) {
      const value = arg === '--take' ? args[(at += 1)] : arg.slice(7);
      const [, key, side] = /^(.+)=(ours|theirs)$/s.exec(value ?? '') ?? [];
      if (key === undefined || take.has(key)) throw new Refused(MERGE_USAGE);
      take.set(key, side as MergeSide);
    } else if ((arg === '--ours' || arg === '--theirs') && !prefer) {
      prefer = arg.slice(2) as MergeSide;
    } else if (arg === '--base' || arg.startsWith('--base=')) {
      const value = arg === '--base' ? args[(at += 1)] : arg.slice(7);
      if (!value || base !== undefined) throw new Refused(MERGE_USAGE);
      base = value;
    } else if (arg === '--overwrite' && !overwrite) overwrite = true;
    else if (arg === '' || arg.startsWith('-')) throw new Refused(MERGE_USAGE);
    else rest.push(arg);
  }
  if (rest.length > 1) throw new Refused(MERGE_USAGE);
  return {
    dir: rest[0] ?? '.',
    take,
    overwrite,
    ...(prefer && { prefer }),
    ...(base && { base }),
  };
}

type Name = 'base' | MergeSide;
interface Version {
  fs: FileSystemAdapter;
  models: LoadResult[];
}

/** A version's models; its files that cannot be read stop the merge. */
async function readVersion(
  dir: string,
  commit: string | undefined,
): Promise<Version> {
  if (commit === undefined) {
    return {
      fs: {
        readText: (path) => Promise.reject(new FileNotFoundError(path)),
        list: () => Promise.resolve([]),
        writeText: () => Promise.reject(new Error('read only')),
        remove: () => Promise.reject(new Error('read only')),
      },
      models: [],
    };
  }
  const opened = await openGitVersion(dir, commit);
  if ('problem' in opened) throw new Refused(opened.problem);
  const fs = readOnce(opened.fs);
  const models: LoadResult[] = [];
  for (const model of (await findModels(fs, '')).models) {
    models.push(await loadModel(fs, model));
  }
  return { fs, models };
}

const idOf = (model: ReadonlyModel) => model.manifest?.data.id ?? model.dir;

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
  const read = async (of: Version, file: string) => {
    try {
      return await of.fs.readText(file);
    } catch (error) {
      if (error instanceof FileNotFoundError) return undefined;
      throw error;
    }
  };
  const added = [];
  for (const file of files) {
    if (own.has(file)) continue;
    let item = pool(version, file);
    if (item === undefined) {
      const text = await read(version, file);
      if (text === undefined) continue;
      if (text === (await read(base, file))) item = pool(base, file);
      if (item === undefined) {
        throw new Refused(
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

const shown = (value: unknown): string =>
  value === undefined ? '(none)' : JSON.stringify(value);

/** A conflict on a few lines: what it is, the three values, and its key. */
function conflictLines(one: MergeConflict, key: string): string[] {
  const what = [
    `${one.kind} ${one.id}${one.name ? ` ${JSON.stringify(one.name)}` : ''}`,
    ...(one.part
      ? [
          `${one.part.kind} ${one.part.id}${one.part.name ? ` ${JSON.stringify(one.part.name)}` : ''}`,
        ]
      : []),
    ...(one.field === undefined ? [] : [one.field]),
  ].join(', ');
  const values =
    one.field === undefined || one.used
      ? (['ours', 'theirs'] as const).map(
          (side) =>
            `    ${side}: ${one[side] === undefined ? 'removed it' : one.used ? 'needs it' : 'changed it'}`,
        )
      : (['base', 'ours', 'theirs'] as const).map(
          (side) => `    ${side}: ${shown(one[side])}`,
        );
  return [
    `  ${what}`,
    ...values,
    `    --take '${key.replaceAll("'", `'\\''`)}=<ours|theirs>'`,
  ];
}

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
  git: StoppedMerge,
): Promise<Plan> {
  const read = async (of: FileSystemAdapter, path: string) => {
    try {
      return await of.readText(path);
    } catch (error) {
      if (error instanceof FileNotFoundError) return undefined;
      throw error;
    }
  };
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
        one.has(path) && isDeepStrictEqual(one.get(path), data.get(path));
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
    const left = git.left(path);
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

/**
 * `erdmaker merge [<dir>]` (`docs/specs/model-merge.md`): finishes a merge
 * Git stopped in, model by model, from the three versions Git has. Writes the
 * files of the folder only, never Git. 0 when written (or nothing to do), 1
 * when something has to be decided or the merged model has errors, 2 when it
 * could not run.
 */
export async function mergeMain(
  args: readonly string[],
  output: Output,
  open: (dir: string) => FileSystemAdapter,
): Promise<number> {
  const out = (line: string) => output.out(oneLine(line));
  const err = (line: string) => output.err(oneLine(line));
  try {
    const { dir, take, prefer, base: from, overwrite } = optionsOf(args);
    const problem = await folderProblem(dir);
    if (problem !== undefined) throw new Refused(problem);
    const git = await stoppedMerge(dir, from);
    if ('problem' in git) throw new Refused(git.problem);
    const versions: Record<Name, Version> = {
      base: await readVersion(dir, git.base),
      ours: await readVersion(dir, git.ours),
      theirs: await readVersion(dir, git.theirs),
    };
    let unreadable = 0;
    for (const name of ['base', 'ours', 'theirs'] as const) {
      const ids = new Set<string>();
      for (const { model, issues } of versions[name].models) {
        if (ids.has(idOf(model))) {
          throw new Refused(
            `Nothing written: ${name} has two models with the id ${idOf(model)}`,
          );
        }
        ids.add(idOf(model));
        for (const issue of issues) {
          if (issue.severity !== 'error') continue;
          err(`${name}: ${issueLine(issue)}`);
          unreadable += 1;
        }
      }
    }
    if (unreadable > 0) {
      err('');
      err(`${unreadable} error(s) in a version; nothing written`);
      return 1;
    }

    const find = (name: Name, id: string) =>
      versions[name].models.find(({ model }) => idOf(model) === id)?.model;
    const both = versions.ours.models
      .map(({ model }) => model)
      .filter((model) => find('theirs', idOf(model)));
    for (const side of ['ours', 'theirs'] as const) {
      for (const { model } of versions[side].models) {
        if (find(side === 'ours' ? 'theirs' : 'ours', idOf(model))) continue;
        err(
          `note: model ${idOf(model)} is only in ${side}; its files are as Git left them`,
        );
      }
    }
    if (both.length === 0) {
      throw new Refused(`No model is in both versions of ${dir}`);
    }
    const fs = open(dir);
    /** What the folder says now; a file with conflict marks says nothing. */
    const now = new Map<string, unknown>();
    for (const dir of (await findModels(fs, '')).models) {
      const { model } = await loadModel(fs, dir);
      for (const item of itemsOf(model)) now.set(item.file, item.data);
    }
    // With several models a key says whose it is; a dictionary's says its file always.
    const several =
      Math.max(...Object.values(versions).map(({ models }) => models.length)) >
      1;
    const matched = new Set<string>();
    const open_ = new Map<string, MergeConflict>();
    const write = new Map<string, string>();
    const remove = new Set<string>();
    const edited = new Set<string>();
    const kept = new Set<string>();
    const pairs: {
      id: string;
      scope: string;
      its: ReadonlySet<string>;
      base: ReadonlyModel | undefined;
      ours: ReadonlyModel;
      theirs: ReadonlyModel;
    }[] = [];
    for (const ours of both) {
      const id = idOf(ours);
      const theirs = find('theirs', id)!;
      const base = find('base', id);
      if (ours.dir !== theirs.dir) {
        throw new Refused(
          `Nothing written: model ${id} is in ${ours.dir || '.'} in ours and in ${theirs.dir || '.'} in theirs. A folder that moved is not merged: move it in both versions first`,
        );
      }
      // Only what it lists in a version: of the others it cannot say who moved them.
      const its = new Set(
        [ours, theirs, ...(base ? [base] : [])].flatMap((one) =>
          one.dictionaries.map(({ file }) => file),
        ),
      );
      const full = {
        base:
          base &&
          (await withDictionaries(versions.base, base, its, versions.base)),
        ours: await withDictionaries(versions.ours, ours, its, versions.base),
        theirs: await withDictionaries(
          versions.theirs,
          theirs,
          its,
          versions.base,
        ),
      };
      pairs.push({ id, scope: several ? `${id}::` : '', its, ...full });
    }
    // A dictionary's answers go for every model that has it, and those that
    // `--ours` or `--theirs` gives in one model too: until no more come.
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
      pairs.map(({ its, base }, n) => ({
        its,
        base,
        model: results[n]!.model,
      })),
    );
    for (const [n, { scope, ...full }] of pairs.entries()) {
      const merged = results[n]!;
      for (const key of take.keys()) {
        const own = shared.has(key)
          ? key
          : key.startsWith(scope)
            ? key.slice(scope.length)
            : undefined;
        if (own !== undefined && !merged.unknown.includes(own))
          matched.add(key);
      }
      for (const one of merged.conflicts) {
        if (one.taken) continue;
        open_.set(one.file === undefined ? `${scope}${one.key}` : one.key, one);
      }
      const plan = await planOf(
        fs,
        merged.model,
        now,
        {
          base: { fs: versions.base.fs, model: full.base },
          ours: { fs: versions.ours.fs, model: full.ours },
          theirs: { fs: versions.theirs.fs, model: full.theirs },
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
      for (const { file } of itemsOf(merged.model)) kept.add(file);
    }
    // A dictionary Git put where a folder was renamed, as it guessed: in no
    // version, and still as Git wrote it. Git keeps the name of the file, so
    // when every file of that name in the two versions is a dictionary merged
    // here, what is in it is in the merged model. Any other file is left.
    const guessed: string[] = [];
    const read = new Set(pairs.flatMap(({ its }) => [...its]));
    const named = new Map<string, string[]>();
    for (const path of git.versions) {
      const name = posix.basename(path);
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
    const folders = results.flatMap(({ model }) =>
      (model.manifest?.data.dictionaries ?? ['dictionary']).map((entry) =>
        posix.join(model.dir, entry).replace(/\/$/, ''),
      ),
    );
    for (const path of git.files) {
      if (!folders.some((one) => one === '.' || path.startsWith(`${one}/`))) {
        continue;
      }
      if (kept.has(path) || remove.has(path)) continue;
      const from = named.get(posix.basename(path)) ?? [];
      if (from.length === 0 || !from.every((one) => read.has(one))) continue;
      const texts = await Promise.all(
        [...Object.values(versions).map((one) => one.fs), fs].map(
          async (of) => {
            try {
              return await of.readText(path);
            } catch (error) {
              if (error instanceof FileNotFoundError) return undefined;
              throw error;
            }
          },
        ),
      );
      const current = texts.pop();
      const left = git.left(path);
      if (
        texts.every((one) => one === undefined) &&
        current !== undefined &&
        left !== undefined &&
        lines(left) === lines(current) &&
        isKnown(current)
      ) {
        guessed.push(path);
        remove.add(path);
      }
    }
    const nothing = [...take.keys()].find((key) => !matched.has(key));
    if (nothing !== undefined) {
      const whole = [...take.keys()].find((key) =>
        nothing.startsWith(`${key}/`),
      );
      throw new Refused(
        whole === undefined
          ? `Nothing is named ${nothing}`
          : `Nothing written: ${nothing} is in ${whole}, which --take gives as a whole. Give one of the two`,
      );
    }
    if (open_.size > 0) {
      out(
        `${open_.size} conflict(s) to decide; nothing written (ours: ${git.kind === 'rebase' ? 'the branch rebased onto' : 'HEAD'}, theirs: ${git.kind === 'merge' ? 'the branch merged in' : `the commit of the ${git.kind}`})`,
      );
      for (const [key, one] of open_) {
        for (const line of conflictLines(one, key)) out(line);
      }
      out('Give --take for each, or --ours or --theirs for all of them.');
      return 1;
    }
    if (unlike.size > 0) {
      throw new Refused(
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
      throw new Refused(
        `Nothing written: ours and theirs moved ${lost.join(', ')} to dictionaries of different models. Settle the place by hand`,
      );
    }
    if (edited.size > 0 && !overwrite) {
      for (const path of edited) err(`${path}: changed by hand`);
      throw new Refused(
        `Nothing written: ${edited.size} file(s) would lose what was changed by hand. Give --overwrite to write over them`,
      );
    }
    try {
      // First, for a name that differs in its case alone.
      for (const path of remove) await fs.remove(path);
      for (const [path, text] of write) await fs.writeText(path, text);
    } catch (error) {
      throw new Refused(`Cannot write ${dir}: ${describeError(error)}`);
    }
    out(`Merged: ${write.size} file(s) written, ${remove.size} removed`);
    for (const path of guessed) {
      out(
        `Removed ${path}: Git put it there for a renamed folder; what it has is in the merged dictionaries`,
      );
    }
    // The folder as it now is, what Git left of other models included.
    const project = await validateProject(open(dir), '');
    const wrong = [
      ...project.issues,
      ...project.models.flatMap(({ issues }) => issues),
    ].filter(({ severity }) => severity === 'error');
    for (const issue of wrong) err(issueLine(issue));
    if (wrong.length > 0) {
      err('');
      err(
        `${wrong.length} error(s): the merged model is not right. Repair the model before the commit`,
      );
      return 1;
    }
    out('Look it over, then git add the folder and go on with Git.');
    return 0;
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    output.err(oneLine(error.message));
    return 2;
  }
}
