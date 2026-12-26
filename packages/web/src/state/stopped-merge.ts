import {
  type FileSystemAdapter,
  type FolderMerge,
  type FolderMergePlan,
  type FolderMergeResult,
  type Issue,
  type MergeLeft,
  type MergeRead,
  MergeRefused,
  readMergeVersions,
} from '@erdmaker/core';
import type { GitCommit, StoppedKind, StoppedMerge } from '../fs/git';
import { refusedText } from '../view/stopped-merge';
import { noticeReason } from './notices';

/** The merge the opened repository waits in, as the bands and the tab tell it. */
export interface StoppedInfo {
  kind: StoppedKind;
  /** Which one it is: the kind and the two commits. */
  key: string;
}

export const keyOf = ({ kind, ours, theirs }: StoppedMerge): string =>
  `${kind}:${ours.id}:${theirs.id}`;

/** A stopped merge read, to settle in the dialog. */
export interface MergeSession {
  key: string;
  kind: StoppedKind;
  branch: string | null;
  ours: GitCommit;
  theirs: GitCommit;
  oneSided: MergeRead['oneSided'];
  folder: FolderMerge;
  left: MergeLeft;
}

export type MergeOpened =
  | { ok: true; session: MergeSession }
  /** Which version to start from is a person's to say. */
  | { ok: false; kind: StoppedKind; starts: GitCommit[] }
  | {
      ok: false;
      message: string;
      /** What a version has that cannot be read. */
      unread?: { kind: StoppedKind; issues: MergeRead['issues'] };
    };

export type MergePlanned =
  { ok: true; plan: FolderMergePlan } | { ok: false; message: string };

export type MergeWritten =
  | { ok: true; written: number; removed: number }
  /** `plan`: the folder changed since the one shown; this is it now. */
  | { ok: false; message: string; plan?: FolderMergePlan };

/** The adapter with each file and folder read once. */
function readOnce(fs: FileSystemAdapter): FileSystemAdapter {
  const texts = new Map<string, Promise<string>>();
  const lists = new Map<string, ReturnType<FileSystemAdapter['list']>>();
  return {
    ...fs,
    readText(path) {
      let text = texts.get(path);
      if (text === undefined) texts.set(path, (text = fs.readText(path)));
      return text;
    },
    list(path) {
      let list = lists.get(path);
      if (list === undefined) lists.set(path, (list = fs.list(path)));
      return list;
    },
  };
}

/** Git's files could not be read here: Git itself can. */
export const unreadText = (error: unknown): string =>
  `Git 저장소를 읽지 못했습니다: ${noticeReason(error)}. 명령줄의 erdmaker merge로 합칠 수 있습니다.`;

const problem = (error: unknown): string =>
  error instanceof MergeRefused ? refusedText(error) : unreadText(error);

/** Reads the three versions of the merge `found`, from the start chosen. */
export async function openStoppedMerge(
  found: StoppedMerge | null,
  start?: string,
): Promise<MergeOpened> {
  if (found === null) {
    return { ok: false, message: '이 저장소에는 멈춘 병합이 없습니다.' };
  }
  const { kind, starts } = found;
  if (starts.length > 1 && !starts.some(({ id }) => id === start)) {
    return { ok: false, kind, starts };
  }
  if (kind === 'revert' && starts.length === 0) {
    return { ok: false, message: '첫 커밋을 되돌리는 것은 합칠 수 없습니다.' };
  }
  try {
    const { versions, left } = await found.open(start);
    const read = await readMergeVersions({
      ...(versions.base && { base: readOnce(versions.base) }),
      ours: readOnce(versions.ours),
      theirs: readOnce(versions.theirs),
    });
    if (read.issues.length > 0) {
      return {
        ok: false,
        message:
          '읽지 못한 파일이 있는 버전은 합칠 수 없습니다. 그 파일을 그쪽에서 고쳐 커밋한 뒤 다시 하세요.',
        unread: { kind, issues: read.issues },
      };
    }
    return {
      ok: true,
      session: {
        key: keyOf(found),
        kind,
        branch: found.branch,
        ours: found.ours,
        theirs: found.theirs,
        oneSided: read.oneSided,
        folder: await read.open(),
        left,
      },
    };
  } catch (error) {
    return { ok: false, message: problem(error) };
  }
}

/** What to write into the folder `fs` for `merged`. */
export async function planStoppedMerge(
  { folder, left }: MergeSession,
  merged: FolderMergeResult,
  fs: FileSystemAdapter,
): Promise<MergePlanned> {
  try {
    return { ok: true, plan: await folder.plan(merged, readOnce(fs), left) };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof MergeRefused
          ? refusedText(error)
          : `폴더를 읽지 못했습니다: ${noticeReason(error)}`,
    };
  }
}

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
  a.size === b.size && [...a].every((one) => b.has(one));

export const samePlan = (a: FolderMergePlan, b: FolderMergePlan): boolean =>
  a.write.size === b.write.size &&
  [...a.write].every(([path, text]) => b.write.get(path) === text) &&
  sameSet(a.remove, b.remove) &&
  sameSet(a.edited, b.edited);

/** Writes the plan; the files that go first, for a name that differs in its case alone. */
export async function writePlan(
  { write, remove }: FolderMergePlan,
  fs: FileSystemAdapter,
): Promise<MergeWritten> {
  let done = 0;
  try {
    for (const path of remove) {
      await fs.remove(path);
      done += 1;
    }
    for (const [path, text] of write) {
      await fs.writeText(path, text);
      done += 1;
    }
    return { ok: true, written: write.size, removed: remove.size };
  } catch (error) {
    return {
      ok: false,
      message: `파일에 쓰지 못했습니다${done > 0 ? `(${done}개를 쓴 뒤입니다. 다시 합치면 이어서 씁니다)` : ''}: ${noticeReason(error)}`,
    };
  }
}

/** The errors of the merged models: each version can be right and both together wrong. */
export const mergedErrors = ({ results }: FolderMergeResult): Issue[] =>
  results.flatMap(({ issues }) =>
    issues.filter(({ severity }) => severity === 'error'),
  );
