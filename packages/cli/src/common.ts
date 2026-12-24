import {
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type {
  DbmlImportIssue,
  DdlImportIssue,
  DdlIssue,
  Issue,
  ModelResult,
} from '@erdmaker/core';

/** Where the command writes, one line per call. */
export interface Output {
  out(line: string): void;
  err(line: string): void;
}

/**
 * C0 controls, DEL, C1 controls, the Unicode line and paragraph separators,
 * the bidirectional embedding, override and isolate controls, and (with the
 * `u` flag a pair is one character) lone surrogates.
 */
const LINE_BREAKING =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069\ud800-\udfff]/gu;
const SHORT_ESCAPES: Readonly<Record<string, string>> = {
  '\n': '\\n',
  '\r': '\\r',
  '\t': '\\t',
};

/**
 * `text` with every character that could end or garble a terminal line
 * written as a visible escape (spec FR-11): `\n`, `\r`, `\t`, otherwise
 * `\u{<hex>}` in lowercase hex. Other characters, the backslash included,
 * stay as they are, so an ordinary path prints unchanged.
 */
export function oneLine(text: string): string {
  return text.replace(
    LINE_BREAKING,
    (char) =>
      SHORT_ESCAPES[char] ?? `\\u{${char.codePointAt(0)!.toString(16)}}`,
  );
}

/** The most code points of a message the CLI prints (spec FR-11). */
export const MAX_MESSAGE = 500;

/**
 * An error's message, or the value as a string, cut to `MAX_MESSAGE` code
 * points with `…` after it when longer; never throws.
 */
export function describeError(error: unknown): string {
  let text: string;
  try {
    text = error instanceof Error ? String(error.message) : String(error);
  } catch {
    return 'unknown error';
  }
  let count = 0;
  for (let index = 0; index < text.length; count += 1) {
    if (count === MAX_MESSAGE) return `${text.slice(0, index)}…`;
    index += text.codePointAt(index)! > 0xffff ? 2 : 1;
  }
  return text;
}

/** `:<line>:<column>`, or nothing without a position. */
export const placeOf = (line?: number, column?: number): string =>
  line === undefined || column === undefined ? '' : `:${line}:${column}`;

/** `<file>:<line>:<column>: <message> [<rule>]`, `warning: ` before the message of a warning. */
export function issueLine(issue: Issue): string {
  const warning = issue.severity === 'warning' ? 'warning: ' : '';
  return `${issue.file}${placeOf(issue.line, issue.column)}: ${warning}${issue.message} [${issue.rule}]`;
}

/**
 * The model folders among the folders holding `file` (relative to the
 * opened folder): `''`, then each folder of its path in turn.
 */
function holdingModels(file: string, models: ReadonlySet<string>): string[] {
  const found = models.has('') ? [''] : [];
  const names = file.split('/');
  let dir = '';
  for (let i = 0; i < names.length - 1; i += 1) {
    dir = i === 0 ? names[0]! : `${dir}/${names[i]}`;
    if (models.has(dir)) found.push(dir);
  }
  return found;
}

/**
 * The models without errors, in model order (spec FR-11): a model with an
 * error of its own, or holding the file of a project issue (`P01` at its
 * `model.yaml`, `P02` at one inside it), is left out.
 */
export function passedModels<Model extends ModelResult>(project: {
  issues: readonly Issue[];
  models: readonly Model[];
}): Model[] {
  // The models a project issue is in, found once per issue.
  const dirs = new Set(project.models.map((model) => model.dir));
  const held = new Set<string>();
  for (const issue of project.issues) {
    for (const dir of holdingModels(issue.file, dirs)) held.add(dir);
  }
  return project.models.filter(
    (model) =>
      !held.has(model.dir) &&
      !model.issues.some((issue) => issue.severity === 'error'),
  );
}

/** Why `path` cannot be opened as a folder, or `undefined` when it can. */
export async function folderProblem(path: string): Promise<string | undefined> {
  try {
    return (await stat(path)).isDirectory()
      ? undefined
      : `Not a folder: ${path}`;
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    return code === 'ENOENT' || code === 'ENOTDIR'
      ? `Not a folder: ${path}`
      : `Cannot read ${path}: ${describeError(error)}`;
  }
}

/** The most model folders `Several models` names (F06 FR-11). */
const NAMED_MODELS = 3;

/** `Several models in <dir> (<n>): a, b, c[, …]; give one model folder`; the opened folder is `.`. */
export function severalModels(
  dir: string,
  models: readonly ModelResult[],
): string {
  const names: string[] = [];
  for (const model of models.slice(0, NAMED_MODELS)) {
    names.push(model.dir === '' ? '.' : model.dir);
  }
  const more = models.length > NAMED_MODELS ? ', …' : '';
  return `Several models in ${dir} (${models.length}): ${names.join(', ')}${more}; give one model folder`;
}

export const codeOf = (error: unknown): unknown =>
  (error as { code?: unknown } | null)?.code;

/** The text of `path`, or the exit-2 line of FR-13 when it cannot be had. */
export async function readInput(
  path: string,
): Promise<{ text: string } | { problem: string }> {
  try {
    if (!(await stat(path)).isFile()) return { problem: `Not a file: ${path}` };
  } catch (error) {
    const code = codeOf(error);
    return code === 'ENOENT' || code === 'ENOTDIR'
      ? { problem: `Not a file: ${path}` }
      : { problem: `Cannot read ${path}: ${describeError(error)}` };
  }
  let bytes: Uint8Array;
  try {
    bytes = await readFile(path);
  } catch (error) {
    return { problem: `Cannot read ${path}: ${describeError(error)}` };
  }
  try {
    // A BOM is left in: `importDdl` drops one itself (FR-01 step 3), so the
    // CLI and the API see the same text and give the same places.
    return {
      text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
        bytes,
      ),
    };
  } catch {
    return { problem: `Cannot read ${path}: it is not UTF-8 text` };
  }
}

/**
 * Why the model cannot go to `dir` (FR-13): a folder with any entry, dot
 * files included, or something else there. A path that is not there, a
 * folder under a file included, is no problem: the write finds out.
 */
export async function outputProblem(dir: string): Promise<string | undefined> {
  // As the write finds it: `link/..` is the folder that holds the link.
  const at = resolve(dir);
  try {
    if (!(await stat(at)).isDirectory()) return `Not a folder: ${dir}`;
    if ((await readdir(at)).length > 0) {
      return `Output folder is not empty: ${dir}`;
    }
  } catch (error) {
    const code = codeOf(error);
    if (code === 'ENOENT' || code === 'ENOTDIR') return undefined;
    return `Cannot write ${dir}: ${describeError(error)}`;
  }
  return undefined;
}

/** The file that says an import is writing to a folder. */
const CLAIM = '.erdmaker-import';

/**
 * Runs `write` with `dir` this process's own: of two imports to one empty
 * folder one is refused, not mixed with the other. The line to stop with, or
 * `undefined` when it wrote.
 */
export async function writeClaimed(
  dir: string,
  write: () => Promise<unknown>,
): Promise<string | undefined> {
  const at = resolve(dir);
  const claim = join(at, CLAIM);
  const taken = `Output folder is not empty: ${dir}`;
  try {
    await mkdir(at, { recursive: true });
    await writeFile(claim, '', { flag: 'wx' });
  } catch (error) {
    return codeOf(error) === 'EEXIST' && (await outputProblem(dir)) === taken
      ? taken
      : `Cannot write ${dir}: ${describeError(error)}`;
  }
  // Ctrl+C: the claim left behind would refuse the next try.
  const interrupted = () => {
    rmSync(claim, { force: true });
    process.exit(130);
  };
  process.once('SIGINT', interrupted);
  process.once('SIGTERM', interrupted);
  try {
    // Another may have come and gone since the folder was seen empty.
    if ((await readdir(at)).length > 1) return taken;
    await write();
    return undefined;
  } catch (error) {
    return `Cannot write ${dir}: ${describeError(error)}`;
  } finally {
    process.off('SIGINT', interrupted);
    process.off('SIGTERM', interrupted);
    await rm(claim, { force: true });
  }
}

/** `<file>:<line>:<column>: <message> [<code>]`, or `<file>: …` without a place (FR-13). */
export function importIssueLine(
  file: string,
  issue: DdlImportIssue | DbmlImportIssue,
): string {
  const warning = issue.severity === 'warning' ? 'warning: ' : '';
  return `${file}${placeOf(issue.line, issue.column)}: ${warning}${issue.message} [${issue.code}]`;
}

/**
 * Writes the lines of the project issues and of each model's issues, in
 * that order, and returns the number of errors among them.
 */
export function reportIssues(
  project: { issues: readonly Issue[]; models: readonly ModelResult[] },
  err: (line: string) => void,
): number {
  let errors = 0;
  const report = (issue: Issue) => {
    if (issue.severity === 'error') errors += 1;
    err(issueLine(issue));
  };
  for (const issue of project.issues) report(issue);
  for (const model of project.models) {
    for (const issue of model.issues) report(issue);
  }
  return errors;
}

/** `<file>:<line>:<column>: <message> [<code>]`, `warning: ` before the message of a warning (F06 FR-11). */
export function ddlIssueLine(issue: DdlIssue): string {
  const warning = issue.severity === 'warning' ? 'warning: ' : '';
  return `${issue.file}${placeOf(issue.line, issue.column)}: ${warning}${issue.message} [${issue.code}]`;
}
