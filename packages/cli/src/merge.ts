import {
  type FileSystemAdapter,
  type MergeConflict,
  MergeRefused,
  type MergeSide,
  readMergeVersions,
  validateProject,
} from '@erdmaker/core';
import {
  describeError,
  folderProblem,
  issueLine,
  oneLine,
  type Output,
} from './common.js';
import { readOnce, Refused } from './documents.js';
import { openGitVersion, stoppedMerge } from './git.js';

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
  let at = '.';
  try {
    const { dir, take, prefer, base: from, overwrite } = optionsOf(args);
    at = dir;
    const problem = await folderProblem(dir);
    if (problem !== undefined) throw new Refused(problem);
    const git = await stoppedMerge(dir, from);
    if ('problem' in git) throw new Refused(git.problem);
    const version = async (commit: string) => {
      const opened = await openGitVersion(dir, commit);
      if ('problem' in opened) throw new Refused(opened.problem);
      return readOnce(opened.fs);
    };
    const read = await readMergeVersions({
      ...(git.base !== undefined && { base: await version(git.base) }),
      ours: await version(git.ours),
      theirs: await version(git.theirs),
    });
    if (read.issues.length > 0) {
      for (const { side, issue } of read.issues) {
        err(`${side}: ${issueLine(issue)}`);
      }
      err('');
      err(`${read.issues.length} error(s) in a version; nothing written`);
      return 1;
    }
    for (const { id, side } of read.oneSided) {
      err(
        `note: model ${id} is only in ${side}; its files are as Git left them`,
      );
    }
    const folder = await read.open();
    const merged = folder.merge({ take, ...(prefer && { prefer }) });
    const nothing = merged.unknown[0];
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
    const undecided = merged.conflicts.filter(
      ({ conflict }) => !conflict.taken,
    );
    if (undecided.length > 0) {
      out(
        `${undecided.length} conflict(s) to decide; nothing written (ours: ${git.kind === 'rebase' ? 'the branch rebased onto' : 'HEAD'}, theirs: ${git.kind === 'merge' ? 'the branch merged in' : `the commit of the ${git.kind}`})`,
      );
      for (const { key, conflict } of undecided) {
        for (const line of conflictLines(conflict, key)) out(line);
      }
      out('Give --take for each, or --ours or --theirs for all of them.');
      return 1;
    }
    const fs = open(dir);
    const { write, remove, edited, guessed } = await folder.plan(
      merged,
      fs,
      git,
    );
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
    if (error instanceof MergeRefused) {
      for (const { side, issue } of error.issues) {
        err(`${side}: ${issueLine(issue)}`);
      }
      err(
        error.code === 'no-common'
          ? `No model is in both versions of ${at}`
          : error.message,
      );
      return 2;
    }
    if (!(error instanceof Refused)) throw error;
    output.err(oneLine(error.message));
    return 2;
  }
}
