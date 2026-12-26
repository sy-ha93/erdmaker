import { readFile, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import {
  ddlAlter,
  type DdlExport,
  docsTemplate,
  exportDbml,
  exportDocs,
  exportMermaid,
  type FileSystemAdapter,
  importDbml,
  loadModel,
  type LoadResult,
  type ProjectResult,
  slugify,
  validateProject,
  writeModel,
} from '@erdmaker/core';
import {
  codeOf,
  ddlIssueLine,
  describeError,
  folderProblem,
  importIssueLine,
  oneLine,
  type Output,
  outputProblem,
  passedModels,
  readInput,
  reportIssues,
  severalModels,
  writeClaimed,
} from './common.js';
import { openSides } from './sides.js';

/** The usage of the commands of F15 and `export alter`. */
export const DOCUMENT_USAGE = {
  dbml: 'Usage: erdmaker export dbml <dir> [--dialect <mysql|postgresql>]',
  mermaid:
    'Usage: erdmaker export mermaid <dir> [--names <logical|physical>] [--dialect <mysql|postgresql>]',
  docs: 'Usage: erdmaker export docs <dir> --out <file.xlsx> [--template <file.xlsx>] [--dialect <mysql|postgresql>]',
  template: 'Usage: erdmaker export template --out <file.xlsx>',
  alter: 'Usage: erdmaker export alter <a> [<b>] --dialect <mysql|postgresql>',
} as const;
export type DocumentKind = keyof typeof DOCUMENT_USAGE;
export const IMPORT_DBML_USAGE =
  'Usage: erdmaker import dbml <file> --out <dir> [--dialect <mysql|postgresql>] [--no-subject-areas]';

export const isDocument = (kind: string | undefined): kind is DocumentKind =>
  kind !== undefined && Object.hasOwn(DOCUMENT_USAGE, kind);

export type Dialect = 'mysql' | 'postgresql';
type Open = (dir: string) => FileSystemAdapter;

/** A line to stop with, and exit 2. */
export class Refused extends Error {}

/**
 * The arguments that are no option, and the options, each at most once:
 * `--name <value>` or `--name=<value>` of `values`, `--name` of `flags`. The
 * token after an option is its value even when it starts with `-`.
 */
export function parse(
  args: readonly string[],
  usage: string,
  values: readonly string[],
  flags: readonly string[] = [],
): { rest: string[]; options: Map<string, string> } {
  const rest: string[] = [];
  const options = new Map<string, string>();
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at]!;
    const [name] = arg.split('=', 1) as [string];
    if (flags.includes(arg) && !options.has(arg)) options.set(arg, '');
    else if (values.includes(name) && !options.has(name)) {
      const value = name === arg ? args[(at += 1)] : arg.slice(name.length + 1);
      if (value === undefined || value === '') throw new Refused(usage);
      options.set(name, value);
    } else if (arg === '' || arg.startsWith('-')) throw new Refused(usage);
    else rest.push(arg);
  }
  return { rest, options };
}

/** The value of `name` when it is one of `known`; absent when it is not given. */
function choice<T extends string>(
  options: ReadonlyMap<string, string>,
  name: string,
  known: readonly T[],
  what: string,
  usage: string,
): T | undefined {
  const given = options.get(name);
  if (given === undefined) return undefined;
  const found = known.find((one) => one === given);
  if (found === undefined) {
    throw new Refused(`Unknown ${what}: ${given}. ${usage}`);
  }
  return found;
}

export const dialectOf = (
  options: ReadonlyMap<string, string>,
  usage: string,
) =>
  choice<Dialect>(
    options,
    '--dialect',
    ['mysql', 'postgresql'],
    'dialect',
    usage,
  );

/** `fs` with each file read once: what was checked is what is exported. */
export function readOnce(fs: FileSystemAdapter): FileSystemAdapter {
  const texts = new Map<string, Promise<string>>();
  const lists = new Map<string, ReturnType<FileSystemAdapter['list']>>();
  return {
    list(path) {
      let list = lists.get(path);
      if (list === undefined) lists.set(path, (list = fs.list(path)));
      return list;
    },
    readText(path) {
      let text = texts.get(path);
      if (text === undefined) texts.set(path, (text = fs.readText(path)));
      return text;
    },
    writeText: (path, text) => fs.writeText(path, text),
    remove: (path) => fs.remove(path),
  };
}

/** The one model in `dir`, its issues told; `undefined` with the number of errors when it has some. */
async function readOne(
  dir: string,
  adapter: FileSystemAdapter,
  err: (line: string) => void,
): Promise<{ loaded: LoadResult } | { errors: number }> {
  const fs = readOnce(adapter);
  let project: ProjectResult;
  try {
    project = await validateProject(fs, '');
    if (project.models.length === 0) {
      throw new Refused(`No model found in ${dir}`);
    }
    if (project.models.length > 1) {
      throw new Refused(severalModels(dir, project.models));
    }
    const errors = reportIssues(project, err);
    const [passed] = passedModels(project);
    return errors > 0 || passed === undefined
      ? { errors }
      : { loaded: await loadModel(fs, passed.dir) };
  } catch (error) {
    if (error instanceof Refused) throw error;
    throw new Refused(`Cannot read ${dir}: ${describeError(error)}`);
  }
}

const failed = (errors: number, err: (line: string) => void): number => {
  err('');
  err(`${errors} error(s)`);
  return 1;
};

/** `text` on stdout as it is; `out` ends each line. */
function print(text: string, output: Output): number {
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  for (const line of lines) output.out(line);
  return 0;
}

async function save(file: string, bytes: Uint8Array): Promise<void> {
  try {
    await writeFile(file, bytes);
  } catch (error) {
    throw new Refused(`Cannot write ${file}: ${describeError(error)}`);
  }
}

/** Today as the computer's own calendar has it: `2026-12-24`. */
function today(): string {
  const now = new Date();
  const two = (part: number) => String(part).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/**
 * `erdmaker export alter <a> [<b>]` (`docs/specs/ddl-alter.md`): the draft
 * that makes a database of `a` one of `b` (the current folder when absent),
 * each a folder or a version Git has, as `diff` reads them. The draft goes to
 * stdout and its warnings to stderr; nothing is run.
 */
async function exportAlter(
  names: readonly string[],
  dialect: Dialect,
  output: Output,
  open: Open,
): Promise<number> {
  const err = (line: string) => output.err(oneLine(line));
  const [a, b = '.'] = names;
  if (a === undefined || names.length > 2) {
    throw new Refused(DOCUMENT_USAGE.alter);
  }
  const sides = await openSides([a, b], open);
  if ('problem' in sides) throw new Refused(sides.problem);
  const read = async (name: string, fs: FileSystemAdapter) =>
    readOne(name, fs, (line) => err(line === '' ? '' : `${name}: ${line}`));
  const before = await read(a, sides.before);
  const after = await read(b, sides.after);
  if ('errors' in before || 'errors' in after) {
    return failed(
      ('errors' in before ? before.errors : 0) +
        ('errors' in after ? after.errors : 0),
      err,
    );
  }
  const draft = ddlAlter(before.loaded.model, after.loaded.model, dialect);
  let errors = 0;
  for (const [name, issues] of [
    [a, draft.issues.before],
    [b, draft.issues.after],
  ] as const) {
    for (const issue of issues) {
      if (issue.severity === 'error') errors += 1;
      err(`${name}: ${ddlIssueLine(issue)}`);
    }
  }
  if (errors > 0) return failed(errors, err);
  for (const { code, message } of draft.warnings) {
    err(`warning: ${message} [${code}]`);
  }
  return print(draft.text, output);
}

async function exportDocument(
  kind: DocumentKind,
  args: readonly string[],
  output: Output,
  open: Open,
): Promise<number> {
  const out = (line: string) => output.out(oneLine(line));
  const err = (line: string) => output.err(oneLine(line));
  const usage = DOCUMENT_USAGE[kind];
  const { rest, options } = parse(
    args,
    usage,
    {
      dbml: ['--dialect'],
      mermaid: ['--dialect', '--names'],
      docs: ['--dialect', '--out', '--template'],
      template: ['--out'],
      alter: ['--dialect'],
    }[kind],
  );
  const file = options.get('--out');
  if (kind === 'template') {
    if (rest.length > 0 || file === undefined) throw new Refused(usage);
    await save(file, docsTemplate());
    out(`Wrote: the built-in template to ${file}`);
    return 0;
  }
  if (kind === 'alter') {
    const dialect = dialectOf(options, usage);
    if (dialect === undefined) throw new Refused(usage);
    return exportAlter(rest, dialect, output, open);
  }
  const [dir] = rest;
  if (dir === undefined || rest.length > 1) throw new Refused(usage);
  if (kind === 'docs' && file === undefined) throw new Refused(usage);
  const dialect = dialectOf(options, usage);
  const names = choice(
    options,
    '--names',
    ['logical', 'physical'],
    'names',
    usage,
  );
  const templateFile = options.get('--template');
  let template: Uint8Array | undefined;
  if (templateFile !== undefined) {
    try {
      template = await readFile(templateFile);
    } catch (error) {
      const code = codeOf(error);
      throw new Refused(
        code === 'ENOENT' || code === 'ENOTDIR' || code === 'EISDIR'
          ? `Not a file: ${templateFile}`
          : `Cannot read ${templateFile}: ${describeError(error)}`,
      );
    }
  }
  const problem = await folderProblem(dir);
  if (problem !== undefined) throw new Refused(problem);
  const read = await readOne(dir, open(dir), err);
  if ('errors' in read) return failed(read.errors, err);
  const { model, positions } = read.loaded;
  const given = dialect === undefined ? {} : { dialect };

  if (kind === 'mermaid') {
    return print(
      exportMermaid(model, { ...given, ...(names && { names }) }),
      output,
    );
  }
  if (kind === 'dbml') {
    const result: DdlExport = exportDbml(model, dialect, positions);
    for (const issue of result.issues) err(ddlIssueLine(issue));
    const errors = result.issues.filter(({ severity }) => severity === 'error');
    return errors.length > 0
      ? failed(errors.length, err)
      : print(result.text, output);
  }
  const { bytes, problems, counts } = exportDocs(model, {
    ...given,
    ...(template && { template }),
    date: today(),
  });
  if (bytes === undefined) {
    for (const { sheet, cell, message } of problems) {
      const place = [sheet, cell].filter((part) => part !== undefined);
      err([templateFile ?? 'template', ...place, message].join(': '));
    }
    return failed(problems.length, err);
  }
  await save(file!, bytes);
  out(
    `Wrote: ${counts.tables} tables, ${counts.columns} columns, ${counts.entities} entities, ${counts.terms} terms to ${file!}`,
  );
  return 0;
}

async function importDocument(
  args: readonly string[],
  output: Output,
  open: Open,
): Promise<number> {
  const err = (line: string) => output.err(oneLine(line));
  const usage = IMPORT_DBML_USAGE;
  const { rest, options } = parse(
    args,
    usage,
    ['--dialect', '--out'],
    ['--no-subject-areas'],
  );
  const [file] = rest;
  const dir = options.get('--out');
  if (file === undefined || rest.length > 1 || dir === undefined) {
    throw new Refused(usage);
  }
  const dialect = dialectOf(options, usage);
  const input = await readInput(file);
  if ('problem' in input) throw new Refused(input.problem);
  const problem = await outputProblem(dir);
  if (problem !== undefined) throw new Refused(problem);
  const modelName = basename(resolve(dir)) || 'model';
  const { model, issues, counts } = importDbml(input.text, {
    ...(dialect && { dialect }),
    modelName,
    modelId: slugify(modelName) || 'model',
    subjectAreas: !options.has('--no-subject-areas'),
  });
  for (const issue of issues) err(importIssueLine(file, issue));
  if (model === undefined) {
    return failed(
      issues.filter(({ severity }) => severity === 'error').length,
      err,
    );
  }
  const refused = await writeClaimed(dir, () =>
    writeModel(open(dir), model, { fresh: true }),
  );
  if (refused !== undefined) throw new Refused(refused);
  output.out(
    oneLine(
      `Imported: ${counts.entities} entities, ${counts.attributes} attributes, ${counts.relationships} relationships, ${counts.subjectAreas} subject area(s) into ${dir}`,
    ),
  );
  return 0;
}

/**
 * The commands of F15 (`docs/specs/export-docs.md`): `export` of `kind`, or
 * `import dbml` without one; `args` follow the kind. 0 when it wrote, 1 when
 * the model, the template or the input has an error, 2 when it could not run.
 */
export async function documentMain(
  kind: DocumentKind | undefined,
  args: readonly string[],
  output: Output,
  open: Open,
): Promise<number> {
  try {
    return kind === undefined
      ? await importDocument(args, output, open)
      : await exportDocument(kind, args, output, open);
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    output.err(oneLine(error.message));
    return 2;
  }
}
