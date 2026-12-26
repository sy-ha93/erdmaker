import {
  FileNotFoundError,
  type FileSystemAdapter,
  findModels,
  loadModel,
  type LoadResult,
  type MergeConflict,
  mergeModels,
  type MergeSide,
  type Model,
  type ReadonlyModel,
  serializeModel,
} from '@erdmaker/core';
import { isDeepStrictEqual } from 'node:util';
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
  'Usage: erdmaker merge [<dir>] [--take <what>=<ours|theirs>]... [--ours|--theirs] [--overwrite]';

interface Options {
  dir: string;
  take: Map<string, MergeSide>;
  prefer?: MergeSide;
  overwrite: boolean;
}

function optionsOf(args: readonly string[]): Options {
  const rest: string[] = [];
  const take = new Map<string, MergeSide>();
  let prefer: MergeSide | undefined;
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
    } else if (arg === '--overwrite' && !overwrite) overwrite = true;
    else if (arg === '' || arg.startsWith('-')) throw new Refused(MERGE_USAGE);
    else rest.push(arg);
  }
  if (rest.length > 1) throw new Refused(MERGE_USAGE);
  return { dir: rest[0] ?? '.', take, overwrite, ...(prefer && { prefer }) };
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
function conflictLines(one: MergeConflict): string[] {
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
    one.field === undefined
      ? (['ours', 'theirs'] as const).map(
          (side) =>
            `    ${side}: ${one[side] === undefined ? 'removed it' : one.used ? 'needs it' : 'changed it'}`,
        )
      : (['base', 'ours', 'theirs'] as const).map(
          (side) => `    ${side}: ${shown(one[side])}`,
        );
  return [`  ${what}`, ...values, `    --take '${one.key}=<ours|theirs>'`];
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
 * What to write to make the folder hold `model`: a file as it is in either
 * version keeps that version's very text, comments included.
 */
async function planOf(
  fs: FileSystemAdapter,
  model: Model,
  versions: readonly { fs: FileSystemAdapter; model: ReadonlyModel }[],
  git: StoppedMerge,
): Promise<Plan> {
  const wanted = new Map<string, string>();
  const data = new Map(itemsOf(model).map((item) => [item.file, item.data]));
  const own = versions.map(
    (one) => new Map(itemsOf(one.model).map((item) => [item.file, item.data])),
  );
  for (const { file, text } of serializeModel(model)) {
    let kept: string | undefined;
    for (const [n, version] of versions.entries()) {
      const there = own[n]!.get(file);
      if (there !== undefined && isDeepStrictEqual(there, data.get(file))) {
        kept ??= await version.fs.readText(file);
      }
    }
    wanted.set(file, kept ?? text);
  }
  const plan: Plan = { write: new Map(), remove: [], edited: [] };
  const paths = new Set([
    ...wanted.keys(),
    ...own.flatMap((one) => [...one.keys()]),
  ]);
  for (const path of [...paths].sort()) {
    const text = wanted.get(path);
    let current: string | undefined;
    try {
      current = await fs.readText(path);
    } catch (error) {
      if (!(error instanceof FileNotFoundError)) throw error;
    }
    if (
      current === text ||
      (text && current && lines(current) === lines(text))
    ) {
      continue;
    }
    if (text === undefined) plan.remove.push(path);
    else plan.write.set(path, text);
    const { texts, open, settled } = git.index(path);
    const gits =
      !settled &&
      (current === undefined
        ? open || texts.length === 0
        : texts.some((one) => lines(one) === lines(current)) ||
          (open && /^<{7} /m.test(current) && /^>{7} /m.test(current)));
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
    const { dir, take, prefer, overwrite } = optionsOf(args);
    const problem = await folderProblem(dir);
    if (problem !== undefined) throw new Refused(problem);
    const git = await stoppedMerge(dir);
    if ('problem' in git) throw new Refused(git.problem);
    const versions: Record<Name, Version> = {
      base: await readVersion(dir, git.base),
      ours: await readVersion(dir, git.ours),
      theirs: await readVersion(dir, git.theirs),
    };
    if (versions.ours.models.length + versions.theirs.models.length === 0) {
      throw new Refused(`No model found in ${dir}`);
    }
    if (git.severalBases) {
      err('note: the two versions have several common ones; the first is used');
    }

    const find = (name: Name, id: string) =>
      versions[name].models.find(({ model }) => idOf(model) === id);
    const fs = open(dir);
    const unknown = new Map([...take.keys()].map((key) => [key, 0]));
    const open_: MergeConflict[] = [];
    const plans: Plan[] = [];
    const wrong: string[] = [];
    let unreadable = 0;
    let models = 0;
    for (const { model: ours } of versions.ours.models) {
      const id = idOf(ours);
      const theirs = find('theirs', id);
      const base = find('base', id);
      // A model one version alone has is files Git has settled, or its own question.
      if (!theirs) continue;
      models += 1;
      let readable = true;
      for (const name of ['base', 'ours', 'theirs'] as const) {
        for (const issue of find(name, id)?.issues ?? []) {
          if (issue.severity !== 'error') continue;
          err(`${name}: ${issueLine(issue)}`);
          unreadable += 1;
          readable = false;
        }
      }
      if (!readable) continue;
      const merged = mergeModels(base?.model, ours, theirs.model, {
        take,
        ...(prefer && { prefer }),
      });
      for (const key of merged.unknown) {
        unknown.set(key, (unknown.get(key) ?? 0) + 1);
      }
      for (const one of merged.conflicts) {
        // A shared dictionary is in several models: asked once.
        if (!one.taken && !open_.some(({ key }) => key === one.key)) {
          open_.push(one);
        }
      }
      for (const issue of merged.issues) {
        if (issue.severity === 'error') wrong.push(issueLine(issue));
      }
      plans.push(
        await planOf(
          fs,
          merged.model,
          [
            { fs: versions.ours.fs, model: ours },
            { fs: versions.theirs.fs, model: theirs.model },
          ],
          git,
        ),
      );
    }
    if (unreadable > 0) {
      err('');
      err(`${unreadable} error(s) in a version; nothing written`);
      return 1;
    }
    if (models === 0) {
      out('Nothing to merge: no model is in both versions');
      return 0;
    }
    const nothing = [...unknown].filter(([, n]) => n === models);
    if (nothing.length > 0) {
      throw new Refused(`Nothing is named ${nothing[0]![0]}`);
    }
    if (open_.length > 0) {
      out(
        `${open_.length} conflict(s) to decide; nothing written (ours: ${git.kind === 'rebase' ? 'the branch rebased onto' : 'HEAD'}, theirs: ${git.kind === 'merge' ? 'the branch merged in' : `the commit of the ${git.kind}`})`,
      );
      for (const one of open_) for (const line of conflictLines(one)) out(line);
      out('Give --take for each, or --ours or --theirs for all of them.');
      return 1;
    }
    const edited = [...new Set(plans.flatMap((plan) => plan.edited))];
    if (edited.length > 0 && !overwrite) {
      for (const path of edited) err(`${path}: changed by hand`);
      throw new Refused(
        `Nothing written: ${edited.length} file(s) would lose what was changed by hand. Give --overwrite to write over them`,
      );
    }
    const write = new Map(plans.flatMap((plan) => [...plan.write]));
    const remove = new Set(plans.flatMap((plan) => plan.remove));
    try {
      for (const [path, text] of write) await fs.writeText(path, text);
      for (const path of remove) if (!write.has(path)) await fs.remove(path);
    } catch (error) {
      throw new Refused(`Cannot write ${dir}: ${describeError(error)}`);
    }
    out(`Merged: ${write.size} file(s) written, ${remove.size} removed`);
    for (const line of new Set(wrong)) err(line);
    if (wrong.length > 0) {
      err('');
      err(
        `${new Set(wrong).size} error(s): the merged model is not right. Repair the model before the commit`,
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
