import {
  createEditor,
  createMemoryFileSystem,
  listReservedFiles,
  loadModel,
  writeChanges,
  type Editor,
  type FileSystemAdapter,
  type ReadonlyModel,
} from '@erdmaker/core';
import type { TextFiles } from './files';
import type { LogLine } from './log';

/** What the core answered one line of the log when it ran again. */
export interface ReplayAnswer {
  seq: number;
  ok: boolean;
  code?: string;
  id?: string;
  ids?: (string | null)[];
}

/** A log run again in Node: the folder's files after it and the core's answers. */
export interface Replayed {
  files: TextFiles;
  answers: ReplayAnswer[];
}

/** Every file below `dir` of the adapter as path → text. */
async function readAll(fs: FileSystemAdapter, dir = ''): Promise<TextFiles> {
  const out: TextFiles = {};
  for (const entry of await fs.list(dir)) {
    const path = dir === '' ? entry.name : `${dir}/${entry.name}`;
    if (entry.kind === 'directory') Object.assign(out, await readAll(fs, path));
    else out[path] = await fs.readText(path);
  }
  return out;
}

/** The answer's fields a log line holds (appendix F). */
function answerOf(
  seq: number,
  result: ReturnType<Editor['execute']>,
): ReplayAnswer {
  if (!result.ok) return { seq, ok: false, code: result.code };
  const answer: ReplayAnswer = { seq, ok: true };
  if (result.id !== undefined) answer.id = result.id;
  if (result.ids !== undefined) answer.ids = result.ids;
  return answer;
}

/**
 * Runs the command log `log` again with the core in Node (F10 AC-03,
 * appendix F and G.2): the folder `start` in a memory adapter; at each
 * `reset` line what was edited is saved and an editor is made from the
 * model on disk then (`loadModel` → `listReservedFiles` → `createEditor`);
 * each `execute`, `undo` and `redo` line runs on it; at the end
 * `writeChanges(fs, saved, model)`. Gives the folder's files and the
 * core's answers, for the test to compare with the page's.
 */
export async function replay(
  start: TextFiles,
  log: readonly LogLine[],
  dir = '',
): Promise<Replayed> {
  const fs = createMemoryFileSystem(start);
  let editor: Editor | undefined;
  let saved: ReadonlyModel | undefined;
  const save = async () => {
    if (editor !== undefined && saved !== undefined && editor.model !== saved) {
      await writeChanges(fs, saved, editor.model);
      saved = editor.model;
    }
  };
  const answers: ReplayAnswer[] = [];
  for (const line of log) {
    if (line.kind === 'reset') {
      await save();
      const { model } = await loadModel(fs, dir);
      const reservedFiles = await listReservedFiles(fs, dir);
      editor = createEditor(model, { reservedFiles });
      saved = model;
      continue;
    }
    if (editor === undefined) {
      throw new Error(`Line ${line.seq} comes before any reset line`);
    }
    const result =
      line.kind === 'execute'
        ? editor.execute(line.command)
        : line.kind === 'undo'
          ? editor.undo()
          : editor.redo();
    answers.push(answerOf(line.seq, result));
  }
  await save();
  return { files: await readAll(fs), answers };
}

/** The answer fields of the page's own log lines, to compare with `replay`'s. */
export const pageAnswers = (log: readonly LogLine[]): ReplayAnswer[] =>
  log.flatMap((line) => {
    if (line.kind === 'reset') return [];
    const answer: ReplayAnswer = { seq: line.seq, ok: line.ok };
    if (line.code !== undefined) answer.code = line.code;
    if (line.kind === 'execute') {
      if (line.id !== undefined) answer.id = line.id;
      if (line.ids !== undefined) answer.ids = line.ids;
    }
    return [answer];
  });
