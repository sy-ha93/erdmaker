import { stat } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import {
  checkNamingProject,
  type DdlProjectResult,
  ddlDialects,
  diffProjects,
  type DdlPrerequisites,
  exportDdlProject,
  type FileSystemAdapter,
  importDdl,
  type NamingProjectResult,
  type NamingReport,
  type NamingViolation,
  type ProjectDiff,
  type ProjectResult,
  slugify,
  validateProject,
  writeModel,
} from '@erdmaker/core';
import { createNodeFileSystem } from '@erdmaker/core/node';
import {
  codeOf,
  ddlIssueLine,
  describeError,
  folderProblem,
  importIssueLine,
  issueLine,
  oneLine,
  type Output,
  outputProblem,
  passedModels,
  placeOf,
  readInput,
  reportIssues,
  severalModels,
  writeClaimed,
} from './common.js';
import { diffLines } from './diff-text.js';
import {
  DOCUMENT_USAGE,
  documentMain,
  IMPORT_DBML_USAGE,
  isDocument,
} from './documents.js';
import { openGitVersion } from './git.js';

export {
  ddlIssueLine,
  describeError,
  MAX_MESSAGE,
  oneLine,
  type Output,
  passedModels,
} from './common.js';

/** The usage of `export ddl` (F06 FR-11). */
const EXPORT_USAGE =
  'Usage: erdmaker export ddl <dir> --dialect <mysql|postgresql>';
/** The usage of `import ddl` (F07 FR-13). */
const IMPORT_USAGE =
  'Usage: erdmaker import ddl <file> --dialect <mysql|postgresql> --out <dir> [--no-subject-areas]';
/** The usage of `diff` (F14). */
const DIFF_USAGE = 'Usage: erdmaker diff <a> [<b>]';
const withoutUsage = (line: string) => line.slice('Usage: '.length);
/** The usages of `export` and `import`, for a kind they do not know. */
const EXPORT_KINDS = [EXPORT_USAGE, ...Object.values(DOCUMENT_USAGE)]
  .map(withoutUsage)
  .join(' | ');
const IMPORT_KINDS = [IMPORT_USAGE, IMPORT_DBML_USAGE]
  .map(withoutUsage)
  .join(' | ');
/** The usage without a command, or with one it does not know. */
const USAGE = `Usage: erdmaker <validate|check-naming> <dir> | ${EXPORT_KINDS} | ${IMPORT_KINDS} | ${withoutUsage(DIFF_USAGE)}`;
/** What `--help` prints: a line for each command. */
const HELP = [
  'Usage: erdmaker <command>',
  '',
  ...[
    'Usage: erdmaker validate <dir>',
    'Usage: erdmaker check-naming <dir>',
    EXPORT_USAGE,
    ...Object.values(DOCUMENT_USAGE),
    IMPORT_USAGE,
    IMPORT_DBML_USAGE,
    DIFF_USAGE,
  ].map((line) => `  ${withoutUsage(line)}`),
  '',
  '<dir> is a model folder (with model.yaml) or a project folder with models in it.',
];
const COMMAND_USAGE = {
  validate: 'Usage: erdmaker validate <dir>',
  'check-naming': 'Usage: erdmaker check-naming <dir>',
} as const;
type CommandName = keyof typeof COMMAND_USAGE;

const isCommand = (name: string): name is CommandName =>
  Object.hasOwn(COMMAND_USAGE, name);

type DialectName = keyof typeof ddlDialects;

/** Only the dialects' own keys: `constructor` or `toString` is no dialect. */
const isDialect = (name: string): name is DialectName =>
  Object.hasOwn(ddlDialects, name);

const DIALECT_OPTION = '--dialect';
const DIALECT_PREFIX = `${DIALECT_OPTION}=`;

/**
 * The folder and the dialect name of `export ddl <dir> --dialect <name>`
 * (F06 FR-11), from the arguments after `export`; `undefined` for a usage
 * error. The token right after `--dialect` is always its value, even when
 * it starts with `-`; any other argument starting with `-` is an error.
 */
function exportArgs(
  args: readonly string[],
): { dir: string; dialect: string } | undefined {
  if (args[0] !== 'ddl') return undefined;
  const dirs: string[] = [];
  const dialects: string[] = [];
  for (let at = 1; at < args.length; at += 1) {
    const arg = args[at]!;
    if (arg === DIALECT_OPTION) {
      at += 1;
      const value = args[at];
      if (value === undefined || value === '') return undefined;
      dialects.push(value);
    } else if (arg.startsWith(DIALECT_PREFIX)) {
      const value = arg.slice(DIALECT_PREFIX.length);
      if (value === '') return undefined;
      dialects.push(value);
    } else if (arg.startsWith('-')) {
      return undefined;
    } else {
      dirs.push(arg);
    }
  }
  return dirs.length === 1 && dialects.length === 1
    ? { dir: dirs[0]!, dialect: dialects[0]! }
    : undefined;
}

/** `<file>:<line>:<column>: warning: <message> [<kind>]` (F05 FR-08). */
export function violationLine(violation: NamingViolation): string {
  return `${violation.file}${placeOf(violation.line, violation.column)}: warning: ${violation.message} [${violation.kind}]`;
}

/**
 * The `Naming:` line of a report (F05 FR-08): the rate with one decimal,
 * the unassessable attributes, and the violations that are not
 * `unassessable` (the term check's included).
 */
function namingLine(report: NamingReport): string {
  let violations = 0;
  for (const violation of report.violations) {
    if (violation.kind !== 'unassessable') violations += 1;
  }
  const tail = `${report.unassessable} not assessable, ${violations} violation(s)`;
  return report.rate === null
    ? `Naming: no attributes to check, ${tail}`
    : `Naming: ${report.compliant} of ${report.checked} attributes comply (${report.rate.toFixed(1)}%), ${tail}`;
}

/** `line`, after `<model folder>: ` unless the model is the opened folder. */
const ofModel = (dir: string, line: string): string =>
  dir === '' ? line : `${dir}: ${line}`;

/**
 * The OK line of each model without errors, in model order (spec FR-11):
 * the models of `passedModels`.
 */
export function okLines(project: ProjectResult): string[] {
  const lines: string[] = [];
  for (const model of passedModels(project)) {
    const c = model.counts;
    const summary =
      `OK: ${c.entities} entities, ${c.relationships} relationships, ` +
      `${c.subtypes} subtype clusters, ${c.subjectAreas} subject areas, ` +
      `${c.layouts} layouts, ${c.words} words, ${c.terms} terms, ${c.domains} domains`;
    lines.push(ofModel(model.dir, summary));
  }
  return lines;
}

/**
 * `erdmaker export ddl <dir> --dialect <mysql|postgresql>` (F06 FR-11),
 * `args` being what follows `export`. Exit 2 with one stderr line for a
 * usage error, an unknown dialect, what `validate` reports with 2, and
 * several models. With one model: the lines of `validate` on stderr, then
 * the export issues of a model `validate` would give an OK line; with any
 * error of either, an empty line and `<n> error(s)` and 1; otherwise the
 * DDL on stdout as it is (not through `oneLine`) and 0.
 */
/** What the database must have before the DDL runs, one line each. */
function prerequisiteLines(needs: DdlPrerequisites | undefined): string[] {
  const { sql, types } = needs ?? { sql: '', types: [] };
  return [
    ...sql
      .split('\n')
      .filter((line) => line !== '')
      .map(
        (line) => `note: the DDL does not make this schema; run first: ${line}`,
      ),
    ...types.map(
      (type) => `note: the DDL does not make the type ${type}; make it first`,
    ),
  ];
}

async function exportDdlMain(
  args: readonly string[],
  output: Output,
  open: (dir: string) => FileSystemAdapter,
): Promise<number> {
  const err = (line: string) => output.err(oneLine(line));
  const parsed = exportArgs(args);
  if (parsed === undefined) {
    err(EXPORT_USAGE);
    return 2;
  }
  const { dir, dialect } = parsed;
  if (!isDialect(dialect)) {
    err(`Unknown dialect: ${dialect}. ${EXPORT_USAGE}`);
    return 2;
  }
  const problem = await folderProblem(dir);
  if (problem !== undefined) {
    err(problem);
    return 2;
  }
  let project: DdlProjectResult;
  try {
    project = await exportDdlProject(open(dir), '', ddlDialects[dialect]);
  } catch (error) {
    err(`Cannot read ${dir}: ${describeError(error)}`);
    return 2;
  }
  if (project.models.length === 0) {
    err(`No model found in ${dir}`);
    return 2;
  }
  if (project.models.length > 1) {
    err(severalModels(dir, project.models));
    return 2;
  }

  let errors = reportIssues(project, err);
  const [passed] = passedModels(project);
  for (const issue of passed?.ddl?.issues ?? []) {
    if (issue.severity === 'error') errors += 1;
    err(ddlIssueLine(issue));
  }
  if (errors > 0) {
    err('');
    err(`${errors} error(s)`);
    return 1;
  }
  for (const line of prerequisiteLines(passed!.prerequisites)) err(line);
  // Without errors the one model passed, and a model without errors of its
  // own always has its export. The text ends with a line feed, and `cli`
  // writes one after each line, so the bytes are the text's.
  const lines = passed!.ddl!.text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  for (const line of lines) output.out(line);
  return 0;
}

const OUT_OPTION = '--out';
const OUT_PREFIX = `${OUT_OPTION}=`;
const NO_AREAS = '--no-subject-areas';

/**
 * The file, dialect name, folder and area switch of `import ddl <file>
 * --dialect <name> --out <dir> [--no-subject-areas]` (F07 FR-13), from the
 * arguments after `import`; `undefined` for a usage error. The token right
 * after `--dialect` or `--out` is always its value, even when it starts
 * with `-`; any other argument starting with `-` is an error.
 */
function importArgs(
  args: readonly string[],
):
  | { file: string; dialect: string; dir: string; subjectAreas: boolean }
  | undefined {
  if (args[0] !== 'ddl') return undefined;
  const files: string[] = [];
  const dialects: string[] = [];
  const dirs: string[] = [];
  let noAreas = 0;
  for (let at = 1; at < args.length; at += 1) {
    const arg = args[at]!;
    if (arg === DIALECT_OPTION || arg === OUT_OPTION) {
      at += 1;
      const value = args[at];
      if (value === undefined || value === '') return undefined;
      (arg === OUT_OPTION ? dirs : dialects).push(value);
    } else if (arg.startsWith(DIALECT_PREFIX) || arg.startsWith(OUT_PREFIX)) {
      const out = arg.startsWith(OUT_PREFIX);
      const value = arg.slice((out ? OUT_PREFIX : DIALECT_PREFIX).length);
      if (value === '') return undefined;
      (out ? dirs : dialects).push(value);
    } else if (arg === NO_AREAS) {
      noAreas += 1;
    } else if (arg.startsWith('-')) {
      return undefined;
    } else {
      files.push(arg);
    }
  }
  return files.length === 1 &&
    dialects.length === 1 &&
    dirs.length === 1 &&
    noAreas <= 1
    ? {
        file: files[0]!,
        dialect: dialects[0]!,
        dir: dirs[0]!,
        subjectAreas: noAreas === 0,
      }
    : undefined;
}

/**
 * `erdmaker import ddl` (F07 FR-13), `args` being what follows `import`.
 * Every exit-2 check comes before `importDdl`, in the order of FR-13's
 * table, save a failed write (D-05). With an import error: the issue
 * lines, an empty line, `<n> error(s)` and 1, nothing made. Otherwise the
 * model goes to `open(<dir>)` by `writeModel`, then the two lines on
 * stdout and 0.
 */
async function importDdlMain(
  args: readonly string[],
  output: Output,
  open: (dir: string) => FileSystemAdapter,
): Promise<number> {
  const out = (line: string) => output.out(oneLine(line));
  const err = (line: string) => output.err(oneLine(line));
  const parsed = importArgs(args);
  if (parsed === undefined) {
    err(IMPORT_USAGE);
    return 2;
  }
  const { file, dialect, dir, subjectAreas } = parsed;
  if (!isDialect(dialect)) {
    err(`Unknown dialect: ${dialect}. ${IMPORT_USAGE}`);
    return 2;
  }
  const input = await readInput(file);
  if ('problem' in input) {
    err(input.problem);
    return 2;
  }
  const problem = await outputProblem(dir);
  if (problem !== undefined) {
    err(problem);
    return 2;
  }
  const modelName = basename(resolve(dir)) || 'model';
  const modelId = slugify(modelName) || 'model';
  const result = importDdl(input.text, dialect, {
    modelId,
    modelName,
    subjectAreas,
  });
  let errors = 0;
  for (const issue of result.issues) {
    if (issue.severity === 'error') errors += 1;
    err(importIssueLine(file, issue));
  }
  if (errors > 0 || result.model === undefined) {
    err('');
    err(`${errors} error(s)`);
    return 1;
  }
  const { model } = result;
  const refused = await writeClaimed(dir, () => writeModel(open(dir), model));
  if (refused !== undefined) {
    err(refused);
    return 2;
  }
  const c = result.counts;
  const s = c.statements;
  out(
    `Imported: ${c.entities} entities, ${c.attributes} attributes, ${c.relationships} relationships, ${c.subjectAreas} subject area(s) into ${dir}`,
  );
  out(
    `Statements: ${s.imported} imported, ${s.ignored} ignored, ${s.unsupported} unsupported, ${s.unparsed} not read`,
  );
  return 0;
}

/** A side of `diff`: a folder, or a version Git has of the other side's folder. */
type DiffArg =
  | { kind: 'folder'; dir: string }
  | { kind: 'git'; ref: string }
  | { kind: 'problem'; line: string };

/** A folder that is there wins over a version of that name. */
async function diffArg(arg: string): Promise<DiffArg> {
  try {
    if ((await stat(arg)).isDirectory()) return { kind: 'folder', dir: arg };
  } catch (error) {
    const code = codeOf(error);
    if (code !== 'ENOENT' && code !== 'ENOTDIR') {
      return {
        kind: 'problem',
        line: `Cannot read ${arg}: ${describeError(error)}`,
      };
    }
  }
  return { kind: 'git', ref: arg };
}

/**
 * `erdmaker diff <a> [<b>]` (F14): what changed from `a` to `b`, each a folder
 * or a version Git has (`main`, `HEAD~1`, a tag); without `b`, the current
 * folder. A version is read of the other side's folder. The summary and the
 * details go to stdout and the exit code is 0, with differences or without;
 * 1 when a file of a side cannot be read into a model; 2 when it could not
 * run. Nothing is written, Git's files included.
 */
async function diffMain(
  args: readonly string[],
  output: Output,
  open: (dir: string) => FileSystemAdapter,
): Promise<number> {
  const err = (line: string) => output.err(oneLine(line));
  if (
    args.length < 1 ||
    args.length > 2 ||
    args.some((arg) => arg === '' || arg.startsWith('-'))
  ) {
    err(DIFF_USAGE);
    return 2;
  }
  const names = [args[0]!, args[1] ?? '.'] as const;
  const sides = [await diffArg(names[0]), await diffArg(names[1])] as const;
  const folder =
    sides[1].kind === 'folder'
      ? sides[1].dir
      : sides[0].kind === 'folder'
        ? sides[0].dir
        : '.';
  let project: ProjectDiff;
  try {
    const adapters: FileSystemAdapter[] = [];
    for (const side of sides) {
      if (side.kind === 'problem') {
        err(side.line);
        return 2;
      }
      if (side.kind === 'folder') adapters.push(open(side.dir));
      else {
        const version = await openGitVersion(folder, side.ref);
        if ('problem' in version) {
          err(version.problem);
          return 2;
        }
        adapters.push(version.fs);
      }
    }
    project = await diffProjects(
      { fs: adapters[0]!, dir: '' },
      { fs: adapters[1]!, dir: '' },
    );
  } catch (error) {
    err(`Cannot compare ${names[0]} and ${names[1]}: ${describeError(error)}`);
    return 2;
  }
  if (project.found.before + project.found.after === 0) {
    err(`No model found in ${names[0]} or ${names[1]}`);
    return 2;
  }
  const errors = [
    ...project.issues.before.map((issue) => `${names[0]}: ${issueLine(issue)}`),
    ...project.issues.after.map((issue) => `${names[1]}: ${issueLine(issue)}`),
  ];
  if (errors.length > 0) {
    for (const line of errors) err(line);
    err('');
    err(`${errors.length} error(s)`);
    return 1;
  }
  for (const line of diffLines(project)) output.out(oneLine(line));
  return 0;
}

/**
 * `erdmaker validate <dir>` and `erdmaker check-naming <dir>`: check the
 * models in `dir`, a model folder or a project folder (spec FR-11, F05
 * FR-08); `erdmaker export ddl` is `exportDdlMain` (F06 FR-11) and
 * `erdmaker import ddl` is `importDdlMain` (F07 FR-13), `erdmaker diff` is
 * `diffMain` (F14). Returns the exit code: 0 when no model has an error (warnings
 * and naming violations do not count), 1 when a model has an error, 2 when
 * the check could not run: a usage error (no or unknown command, a wrong
 * number of arguments), `dir` not a folder, no model found, or a failure
 * to read the folder (`stat` of `dir` failed other than with `ENOENT` or
 * `ENOTDIR`, or the adapter rejected, e.g. `EACCES`; reported as `Cannot
 * read <dir>: <message>`, with nothing on stdout). `check-naming` prints
 * what `validate` prints on stderr, then for each model `validate` would
 * give an OK line its naming violations on stderr and its `Naming:` line
 * on stdout instead of the OK line. Every line written is escaped by
 * `oneLine`, so one record is one line. `open` makes the adapter over
 * `dir`.
 */
export async function main(
  args: readonly string[],
  output: Output,
  open: (dir: string) => FileSystemAdapter = createNodeFileSystem,
): Promise<number> {
  const out = (line: string) => output.out(oneLine(line));
  const err = (line: string) => output.err(oneLine(line));
  const [command, dir, ...rest] = args;
  if (command === '--help' || command === '-h' || command === 'help') {
    for (const line of HELP) out(line);
    return 0;
  }
  if (command === undefined) {
    err(USAGE);
    return 2;
  }
  if (command === 'export') {
    if (isDocument(dir)) return documentMain(dir, rest, output, open);
    if (dir === 'ddl') return exportDdlMain(args.slice(1), output, open);
    err(`Usage: ${EXPORT_KINDS}`);
    return 2;
  }
  if (command === 'import') {
    if (dir === 'dbml') return documentMain(undefined, rest, output, open);
    if (dir === 'ddl') return importDdlMain(args.slice(1), output, open);
    err(`Usage: ${IMPORT_KINDS}`);
    return 2;
  }
  if (command === 'diff') return diffMain(args.slice(1), output, open);
  if (!isCommand(command)) {
    err(`Unknown command: ${command}. ${USAGE}`);
    return 2;
  }
  if (dir === undefined || rest.length > 0) {
    err(COMMAND_USAGE[command]);
    return 2;
  }
  const problem = await folderProblem(dir);
  if (problem !== undefined) {
    err(problem);
    return 2;
  }
  let project: ProjectResult | NamingProjectResult;
  try {
    project =
      command === 'validate'
        ? await validateProject(open(dir), '')
        : await checkNamingProject(open(dir), '');
  } catch (error) {
    err(`Cannot read ${dir}: ${describeError(error)}`);
    return 2;
  }
  if (project.models.length === 0) {
    err(`No model found in ${dir}`);
    return 2;
  }

  const errors = reportIssues(project, err);
  if (command === 'validate') {
    for (const line of okLines(project)) out(line);
  } else {
    const lines: string[] = [];
    for (const model of passedModels<NamingProjectResult['models'][number]>(
      project,
    )) {
      // A model without errors of its own always has its report.
      const naming = model.naming!;
      for (const violation of naming.violations) err(violationLine(violation));
      lines.push(ofModel(model.dir, namingLine(naming)));
    }
    for (const line of lines) out(line);
  }
  if (errors > 0) {
    err('');
    err(`${errors} error(s)`);
    return 1;
  }
  return 0;
}

/** What `cli` writes to and how it ends the process; `process` is one. */
export interface Stdio {
  readonly stdout: NodeJS.WritableStream;
  readonly stderr: NodeJS.WritableStream;
  exitCode?: number | string | null | undefined;
  exit(code: number): void;
}

/** How long the `Unexpected error` line may take to be written before the exit. */
export const EXIT_WAIT_MS = 1_000;

/**
 * Runs `main` on the process's streams (spec FR-11). Listens for stream
 * errors before `main` starts. `EPIPE` (the reader closed the pipe, as
 * `| head -1` does) stops all writing and exits quietly with `main`'s exit
 * code, or 2 while `main` has not returned yet. Any other stream error
 * stops all writing, prints `Unexpected error: <message>` on stderr unless
 * stderr failed, and exits 2: once the line is written, stderr fails or
 * closes, or `EXIT_WAIT_MS` have passed, whichever comes first (the timer
 * does not keep the process alive; `exitCode` is 2 from the start, so a
 * process that ends first reports 2 too). An exception out of `main` is
 * that same line and 2. Nothing prints a stack.
 */
export async function cli(
  args: readonly string[],
  stdio: Stdio = process,
): Promise<void> {
  let code: number | undefined;
  let stopped = false;
  // Set while the `Unexpected error` line is on its way: the one way out.
  let exitWhenWritten: (() => void) | undefined;
  const unexpected = (error: unknown) =>
    `${oneLine(`Unexpected error: ${describeError(error)}`)}\n`;
  const onError = (failed: 'stdout' | 'stderr') => (error: unknown) => {
    if (stopped) {
      if (failed === 'stderr') exitWhenWritten?.();
      return;
    }
    stopped = true;
    if ((error as { code?: unknown } | null)?.code === 'EPIPE') {
      stdio.exit(code ?? 2);
      return;
    }
    if (failed === 'stderr') {
      stdio.exit(2);
      return;
    }
    // The line may still be on its way when `write` returns. Should the
    // process end before any of the exits below, it still reports 2.
    stdio.exitCode = 2;
    let exited = false;
    const timer = setTimeout(() => exitWhenWritten?.(), EXIT_WAIT_MS);
    timer.unref?.();
    exitWhenWritten = () => {
      if (exited) return;
      exited = true;
      clearTimeout(timer);
      stdio.exit(2);
    };
    stdio.stderr.once('close', exitWhenWritten);
    stdio.stderr.write(unexpected(error), exitWhenWritten);
  };
  stdio.stdout.on('error', onError('stdout'));
  stdio.stderr.on('error', onError('stderr'));
  const output: Output = {
    out: (line) => void (stopped || stdio.stdout.write(`${line}\n`)),
    err: (line) => void (stopped || stdio.stderr.write(`${line}\n`)),
  };
  try {
    code = await main(args, output);
  } catch (error) {
    if (!stopped) stdio.stderr.write(unexpected(error));
    code = 2;
  }
  if (!stopped) stdio.exitCode = code;
}
