import {
  checkNaming,
  ddlAlter,
  type DdlIssue,
  diffModels,
  exportMermaid,
  type FileSystemAdapter,
  type Issue,
  loadModel,
  type LoadResult,
  type Model,
  type ModelDiff,
  type NamingReport,
  type NamingViolation,
  type ProjectResult,
  validateProject,
} from '@erdmaker/core';
import {
  ddlIssueLine,
  describeError,
  issueLine,
  oneLine,
  type Output,
  passedModels,
  placeOf,
} from './common.js';
import { itemLines, summaryOf } from './diff-text.js';
import {
  type Dialect,
  dialectOf,
  parse,
  readOnce,
  Refused,
} from './documents.js';
import { openSides } from './sides.js';

export const REPORT_USAGE =
  'Usage: erdmaker report <a> [<b>] [--dialect <mysql|postgresql>]';

/** The first line, by which a CI job finds the comment it wrote before. */
const MARKER = '<!-- erdmaker-report -->';
/** GitHub takes 65,536 characters in a comment. */
const MOST_TEXT = 60_000;
const MOST_MODELS = 50;
const MOST_ISSUES = 50;
const MOST_LINES = 300;
/** Mermaid draws more than this too small to read. */
const MOST_DRAWN = 30;

const EMPTY: Model = {
  dir: '',
  entities: [],
  relationships: [],
  subtypes: [],
  subjectAreas: [],
  layouts: [],
  dictionaries: [],
};

/** A model of one side: `passed` when `validate` finds no error in it. */
interface Loaded extends LoadResult {
  passed: boolean;
  /** Its errors and warnings, a project's that name it included. */
  found: Issue[];
}
interface Side {
  models: Loaded[];
  errors: number;
}

/**
 * Part of the report: `folded` is left out, and said so, where there is no
 * room. What is `open` tells of a problem and gets the room before the rest.
 */
type Part = string | { title: string; folded: string; open: boolean };

const isError = ({ severity }: { severity: string }) => severity === 'error';
const counted = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** The longest run of backticks in `text`, and one more, but for a short one `least`. */
const ticks = (text: string, least: number): string => {
  const runs = [...text.matchAll(/`+/g)].map(([run]) => run.length);
  return '`'.repeat(Math.max(least, ...runs.map((run) => run + 1)));
};

/** Text of a model in a line of Markdown: nothing in it is read as Markdown. */
const inline = (text: string): string => {
  const mark = ticks(text, 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${mark}${pad}${oneLine(text)}${pad}${mark}`;
};

function fenced(language: string, lines: readonly string[], most: number) {
  const shown = lines.slice(0, most);
  if (lines.length > most) {
    shown.push(`… ${counted(lines.length - most, 'more line')}`);
  }
  const text = shown.join('\n');
  const fence = ticks(text, 3);
  return `${fence}${language}\n${text}\n${fence}`;
}

const folded = (title: string, body: string, open = false): Part => ({
  title,
  open,
  folded: `<details${open ? ' open' : ''}>\n<summary>${title}</summary>\n\n${body}\n\n</details>`,
});

async function readSide(fs: FileSystemAdapter): Promise<Side> {
  const once = readOnce(fs);
  const project: ProjectResult = await validateProject(once, '');
  const passed = new Set(passedModels(project).map(({ dir }) => dir));
  const models: Loaded[] = [];
  for (const { dir, issues } of project.models) {
    const under = dir === '' ? '' : `${dir}/`;
    models.push({
      ...(await loadModel(once, dir)),
      passed: passed.has(dir),
      found: [
        ...project.issues.filter(({ file }) => file.startsWith(under)),
        ...issues,
      ],
    });
  }
  return {
    models,
    errors: [
      ...project.issues,
      ...project.models.flatMap(({ issues }) => issues),
    ].filter(isError).length,
  };
}

const idOf = ({ model }: LoadResult): string =>
  model.manifest?.data.id ?? model.dir;

/** By the model's id, as `diff` pairs them; one on each side is a pair. */
function pairsOf(before: Side, after: Side): [Loaded?, Loaded?][] {
  const left = [...before.models];
  const alone = before.models.length === 1 && after.models.length === 1;
  const pairs = after.models.map((model): [Loaded?, Loaded?] => {
    let at = alone ? 0 : left.findIndex((one) => idOf(one) === idOf(model));
    // A `model.yaml` that cannot be read has no id: the folder tells.
    if (at < 0) {
      at = left.findIndex(
        (one) =>
          one.model.dir === model.model.dir &&
          !(one.model.manifest && model.model.manifest),
      );
    }
    return [at < 0 ? undefined : left.splice(at, 1)[0], model];
  });
  return [...pairs, ...left.map((model): [Loaded?, Loaded?] => [model])];
}

/** The entities that changed, those of a changed relationship, and the lines between them. */
function drawing(model: Model, { items }: ModelDiff): Part[] {
  const ids = new Set<string>();
  const changed = new Set(
    items
      .filter(({ change }) => change !== 'removed')
      .map(({ kind, id }) => `${kind} ${id}`),
  );
  for (const { data } of model.entities) {
    if (changed.has(`entity ${data.id}`)) ids.add(data.id);
  }
  for (const { data } of model.relationships) {
    if (!changed.has(`relationship ${data.id}`)) continue;
    ids.add(data.parent).add(data.child);
  }
  const found = model.entities.filter(({ data }) => ids.has(data.id));
  // The names of the logical model, unless only the physical one changed.
  const logical = found.filter(({ data }) => data.scope !== 'physical');
  const entities = logical.length > 0 ? logical : found;
  if (entities.length === 0 || entities.length > MOST_DRAWN) return [];
  const names = logical.length > 0 ? 'logical' : 'physical';
  const text = exportMermaid(
    {
      ...model,
      entities,
      relationships: model.relationships.filter(
        ({ data }) => ids.has(data.parent) && ids.has(data.child),
      ),
      subtypes: [],
    },
    { names },
  );
  return [
    folded(
      `Diagram of the changed entities (${entities.length})`,
      fenced('mermaid', text.trimEnd().split('\n'), Infinity),
    ),
  ];
}

function alterParts(before: Model, after: Model, dialect: Dialect): Part[] {
  const draft = ddlAlter(before, after, dialect);
  const errors: [string, DdlIssue[]][] = [
    ['This version', draft.issues.after.filter(isError)],
    ['The earlier version', draft.issues.before.filter(isError)],
  ];
  for (const [side, issues] of errors) {
    if (issues.length === 0) continue;
    return [
      `**ALTER (${dialect})**: no draft. ${side} has ${counted(issues.length, 'problem')} in the way of its DDL.`,
      folded(
        'Problems',
        fenced(
          'text',
          issues.map((issue) => oneLine(ddlIssueLine(issue))),
          MOST_ISSUES,
        ),
      ),
    ];
  }
  if (draft.statements + draft.commented === 0) {
    return [`**ALTER (${dialect})**: nothing to run.`];
  }
  const { warnings } = draft;
  const dropped =
    draft.commented === 0
      ? ''
      : `, ${draft.commented} left as ${draft.commented === 1 ? 'a comment' : 'comments'}`;
  return [
    `**ALTER (${dialect})**: ${counted(draft.statements, 'statement')}${dropped}${warnings.length === 0 ? '.' : `. ⚠️ ${counted(warnings.length, 'thing')} to check before running it.`}`,
    ...(warnings.length === 0
      ? []
      : [
          folded(
            `To check (${dialect})`,
            fenced(
              'text',
              warnings.map(({ code, message }) =>
                oneLine(`${message} [${code}]`),
              ),
              MOST_ISSUES,
            ),
            true,
          ),
        ]),
    folded(
      `Draft (${dialect})`,
      fenced('sql', draft.text.trimEnd().split('\n'), MOST_LINES),
    ),
  ];
}

const violationKey = (one: NamingViolation): string =>
  JSON.stringify([one.kind, one.entity, one.attribute, one.term, one.message]);

function namingParts(
  before: NamingReport | undefined,
  after: NamingReport,
  comparable: boolean,
): Part[] {
  const known = new Set(before?.violations.map(violationKey));
  const fresh = after.violations.filter(
    (one) => one.kind !== 'unassessable' && !known.has(violationKey(one)),
  );
  const rate = (report: NamingReport | undefined) =>
    report?.rate == null ? undefined : `${report.rate.toFixed(1)}%`;
  const [was, now] = [rate(before), rate(after)];
  if (now === undefined && fresh.length === 0) return [];
  if (!comparable) {
    return [
      `**Naming**: ${now === undefined ? '' : `${now} of attributes comply. `}What is new is not known, as the earlier version has errors.`,
    ];
  }
  const rates =
    now === undefined
      ? ''
      : `${was === undefined || was === now ? now : `${was} → ${now}`} of attributes comply, `;
  return [
    `**Naming**: ${rates}${counted(fresh.length, 'new violation')}.`,
    ...(fresh.length === 0
      ? []
      : [
          folded(
            'New violations',
            fenced(
              'text',
              fresh.map(({ file, line, column, message, kind }) =>
                oneLine(
                  `${file}${placeOf(line, column)}: ${message} [${kind}]`,
                ),
              ),
              MOST_ISSUES,
            ),
          ),
        ]),
  ];
}

function modelParts(
  before: Loaded | undefined,
  after: Loaded,
  given: Dialect | undefined,
): { parts: Part[]; same: boolean } {
  const { model, found } = after;
  const errors = found.filter(isError).length;
  const parts: Part[] = [
    `### ${inline(idOf(after))}${model.dir === '' ? '' : ` (${inline(model.dir)})`}`,
    `${errors > 0 ? '❌' : '✅'} **Validation**: ${counted(errors, 'error')}, ${counted(found.length - errors, 'warning')}`,
  ];
  if (found.length > 0) {
    const lines = fenced(
      'text',
      [...found]
        .sort((a, b) => Number(isError(b)) - Number(isError(a)))
        .map((issue) => oneLine(issueLine(issue))),
      MOST_ISSUES,
    );
    parts.push(folded('Problems', lines, errors > 0));
  }
  // What could not be read is not in the model: it would look removed.
  const unread = [before, after].map((side) => side?.issues.some(isError));
  if (unread[0] || unread[1]) {
    parts.push(
      `**Changes**: not compared, as ${unread[1] ? 'this version' : 'the earlier version'} has files that cannot be read.`,
    );
    return { parts, same: false };
  }
  // A new model starts from one with nothing in it but its name.
  const earlier: Model =
    before?.model ??
    (model.manifest ? { ...EMPTY, manifest: model.manifest } : EMPTY);
  const diff = diffModels(earlier, model);
  parts.push(
    `**Changes**: ${before === undefined ? 'new model, ' : ''}${summaryOf(diff)}`,
  );
  if (diff.items.length === 0) {
    return { parts, same: before !== undefined && errors === 0 };
  }
  parts.push(
    folded(
      'Details',
      fenced('diff', diff.items.flatMap(itemLines).map(oneLine), MOST_LINES),
    ),
    ...drawing(model, diff),
  );
  if (!after.passed) return { parts, same: false };
  if (before !== undefined && !before.passed) {
    parts.push('**ALTER**: no draft, as the earlier version has errors.');
  } else {
    const targets = (model.manifest?.data.targets ?? []).flatMap(
      ({ dbms }): Dialect[] =>
        dbms === 'mysql' || dbms === 'postgresql' ? [dbms] : [],
    );
    if (targets.length === 0) targets.push('postgresql');
    for (const dialect of new Set(given ? [given] : targets)) {
      parts.push(...alterParts(earlier, model, dialect));
    }
  }
  parts.push(
    ...namingParts(
      before?.passed ? checkNaming(before.model, before.positions) : undefined,
      checkNaming(model, after.positions),
      before === undefined || before.passed,
    ),
  );
  return { parts, same: false };
}

/** The parts one under another; the folded ones while there is room for them. */
function laidOut(parts: readonly Part[]): string {
  const missing = (title: string) =>
    `*${title}: left out, as the report is too long.*`;
  let room =
    MOST_TEXT -
    parts.reduce(
      (sum, part) =>
        sum +
        (typeof part === 'string' ? part : missing(part.title)).length +
        2,
      0,
    );
  const kept = new Set<Part>();
  for (const open of [true, false]) {
    for (const part of parts) {
      if (typeof part === 'string' || part.open !== open) continue;
      const more = part.folded.length - missing(part.title).length;
      if (more > room) continue;
      room -= more;
      kept.add(part);
    }
  }
  return parts
    .map((part) =>
      typeof part === 'string'
        ? part
        : kept.has(part)
          ? part.folded
          : missing(part.title),
    )
    .join('\n\n');
}

function reportText(
  before: Side,
  after: Side,
  names: readonly [string, string],
  dialect: Dialect | undefined,
): string {
  const parts: Part[] = [
    MARKER,
    '## ERD report',
    `${inline(names[0])} → ${inline(names[1])}`,
  ];
  if (after.errors > 0) {
    parts.push(`❌ ${counted(after.errors, 'error')} in this version.`);
  }
  let same = 0;
  let shown = 0;
  let more = 0;
  let broken = 0;
  const hasError = (one: Loaded | undefined) =>
    one?.found.some(isError) === true;
  // Those with errors first: they are never the ones cut off.
  const pairs = pairsOf(before, after);
  for (const [old, now] of [
    ...pairs.filter(([, one]) => hasError(one)),
    ...pairs.filter(([, one]) => !hasError(one)),
  ]) {
    const one = now
      ? modelParts(old, now, dialect)
      : {
          parts: [`### ${inline(idOf(old!))}`, '**Changes**: model removed'],
          same: false,
        };
    if (one.same) same += 1;
    else if (shown === MOST_MODELS) {
      if (hasError(now)) broken += 1;
      else more += 1;
    } else {
      shown += 1;
      parts.push(...one.parts);
    }
  }
  if (broken > 0) {
    parts.push(`❌ … ${counted(broken, 'more model')} with errors.`);
  }
  if (more > 0) parts.push(`… ${counted(more, 'more model')} with changes.`);
  if (same > 0) parts.push(`✅ ${counted(same, 'model')} without changes.`);
  return laidOut(parts);
}

/**
 * `erdmaker report <a> [<b>]` (`docs/specs/pr-report.md`): what a reviewer of
 * a change needs, as Markdown on stdout: problems, what changed, a diagram,
 * `ALTER` drafts and new naming violations. The sides are read as `diff`
 * reads them. 0 when `b` has no error, 1 when it has one (the report is
 * written all the same), 2 when it could not run.
 */
export async function reportMain(
  args: readonly string[],
  output: Output,
  open: (dir: string) => FileSystemAdapter,
): Promise<number> {
  try {
    const { rest, options } = parse(args, REPORT_USAGE, ['--dialect']);
    const [a, b = '.'] = rest;
    if (a === undefined || rest.length > 2) throw new Refused(REPORT_USAGE);
    const dialect = dialectOf(options, REPORT_USAGE);
    let before: Side;
    let after: Side;
    try {
      const sides = await openSides([a, b], open);
      if ('problem' in sides) throw new Refused(sides.problem);
      before = await readSide(sides.before);
      after = await readSide(sides.after);
    } catch (error) {
      if (error instanceof Refused) throw error;
      throw new Refused(
        `Cannot compare ${a} and ${b}: ${describeError(error)}`,
      );
    }
    if (before.models.length + after.models.length === 0) {
      throw new Refused(`No model found in ${a} or ${b}`);
    }
    const text = reportText(before, after, [a, b], dialect);
    for (const line of text.split('\n')) output.out(line);
    return after.errors > 0 ? 1 : 0;
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    output.err(oneLine(error.message));
    return 2;
  }
}
