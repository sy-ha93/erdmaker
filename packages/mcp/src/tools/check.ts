import {
  checkNaming,
  ddlDialects,
  ddlPrerequisites,
  exportDdl,
  validateProject,
  type Issue,
} from '@erdmaker/core';
import { ddlResult, successResult, ToolFailure } from '../errors.js';
import { countModel } from '../counts.js';
import {
  issueCounts,
  noModel,
  pickModel,
  seeModel,
  shownDir,
  type View,
} from '../model.js';
import { paged } from '../paging.js';
import { DDL_LINES, PAGE_SIZES } from '../schemas/tools.js';
import { DESCRIPTIONS } from './descriptions.js';
import { READ_ONLY, type ToolDefinition } from './define.js';

// FR-09: the check and generate tools. They write nothing.

type Json = Record<string, unknown>;

/** How many warnings `generate_ddl` carries (appendix B.4). */
const MAX_WARNINGS = 100;

/** `ok`, `errors` and `warnings` of `issues` (appendix B.4). */
function summary(issues: readonly Issue[]): Json {
  const { errors, warnings } = issueCounts(issues);
  return { ok: errors === 0, errors, warnings };
}

/**
 * `validate_model` without a changeset (FR-09, decision 32): what
 * `validateProject` says, for every model or, with `model`, for that
 * model and the project issues of files under its folder.
 */
async function validateFiles(
  input: Json,
  fs: Parameters<typeof validateProject>[0],
): Promise<Json> {
  const picked =
    input.model === undefined
      ? undefined
      : await pickModel(fs, input.model as string);
  const project = await validateProject(fs, '');
  if (project.models.length === 0) throw noModel();
  const models =
    picked === undefined
      ? project.models
      : project.models.filter((model) => model.dir === picked.dir);
  const under = (file: string): boolean =>
    picked === undefined ||
    picked.dir === '' ||
    file.startsWith(`${picked.dir}/`);
  const issues = [
    ...project.issues.filter((issue) => under(issue.file)),
    ...models.flatMap((model) => model.issues),
  ];
  return {
    ...(picked === undefined ? {} : { model: { dir: picked.shown } }),
    ...summary(issues),
    models: models.map((model) => ({
      dir: shownDir(model.dir),
      ...issueCounts(model.issues),
      counts: model.counts,
    })),
    ...paged(issues, input, PAGE_SIZES.validate_model, 'issues'),
  };
}

const validateModelTool: ToolDefinition = {
  name: 'validate_model',
  description: DESCRIPTIONS.validate_model,
  annotations: READ_ONLY,
  async run(input, ctx) {
    if (input.changeset === undefined) {
      return successResult(await validateFiles(input, ctx.fs));
    }
    const { head, view } = await seeModel(ctx.fs, input);
    return successResult({
      model: head,
      ...summary(view.issues),
      models: [
        {
          dir: head.dir,
          ...issueCounts(view.issues),
          counts: countModel(view.model),
        },
      ],
      ...paged(view.issues, input, PAGE_SIZES.validate_model, 'issues'),
    });
  },
};

/**
 * The gate of FR-02: a view whose issues hold an error is `model-invalid`
 * with those errors, and the core's function is not called.
 */
function refuseInvalid(view: View): void {
  const errors = view.issues.filter((issue) => issue.severity === 'error');
  if (errors.length > 0) {
    throw new ToolFailure({
      code: 'model-invalid',
      message: `The model has ${errors.length} validation error(s); see validate_model`,
      issues: errors,
    });
  }
}

const checkNamingTool: ToolDefinition = {
  name: 'check_naming',
  description: DESCRIPTIONS.check_naming,
  annotations: READ_ONLY,
  async run(input, ctx) {
    const { head, view } = await seeModel(ctx.fs, input);
    refuseInvalid(view);
    // A view with a changeset has no positions (decision 31).
    const report = checkNaming(view.model, view.positions);
    const kinds = input.kinds as readonly string[] | undefined;
    const violations =
      kinds === undefined
        ? report.violations
        : report.violations.filter((v) => kinds.includes(v.kind));
    return successResult({
      model: head,
      checked: report.checked,
      compliant: report.compliant,
      unassessable: report.unassessable,
      ...(report.rate === null ? {} : { rate: report.rate }),
      violationCount: report.violations.filter((v) => v.kind !== 'unassessable')
        .length,
      ...paged(violations, input, PAGE_SIZES.check_naming, 'violations'),
    });
  },
};

/** The lines of a DDL text: split at `\n`, the empty piece after the last one not a line. */
function linesOf(text: string): string[] {
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

const generateDdlTool: ToolDefinition = {
  name: 'generate_ddl',
  description: DESCRIPTIONS.generate_ddl,
  annotations: READ_ONLY,
  async run(input, ctx) {
    const { head, view } = await seeModel(ctx.fs, input);
    refuseInvalid(view);
    const dialect = input.dialect as keyof typeof ddlDialects;
    const exported = exportDdl(
      view.model,
      ddlDialects[dialect],
      view.positions,
    );
    const errors = exported.issues.filter(
      (issue) => issue.severity === 'error',
    );
    if (errors.length > 0) {
      throw new ToolFailure({
        code: 'export-failed',
        message: `The DDL was not generated: ${errors.length} error(s)`,
        // The errors only, like model-invalid: warnings before them would
        // fill the cut list and hide the error (lead's ruling, phase 5 review).
        issues: errors,
      });
    }
    const warnings = exported.issues.filter(
      (issue) => issue.severity === 'warning',
    );
    // What the database must have before this text runs.
    const before = ddlPrerequisites(view.model, ddlDialects[dialect]);
    const lines = linesOf(exported.text);
    const startLine = (input.startLine as number | undefined) ?? 1;
    const maxLines =
      (input.maxLines as number | undefined) ?? DDL_LINES.default;
    // A startLine past the end (up to 2 ** 53 and beyond) gives no line.
    const shown =
      startLine > lines.length
        ? []
        : lines.slice(startLine - 1, startLine - 1 + maxLines);
    const next = startLine + shown.length;
    return ddlResult({
      model: head,
      dialect,
      totalLines: lines.length,
      startLine,
      lines: shown.length,
      ...(shown.length > 0 && next <= lines.length ? { nextLine: next } : {}),
      counts: exported.counts,
      warnings: warnings.slice(0, MAX_WARNINGS),
      warningTotal: warnings.length,
      ...(before.schemas.length + before.types.length > 0
        ? { prerequisites: before }
        : {}),
      text: shown.length === 0 ? '' : `${shown.join('\n')}\n`,
    });
  },
};

/** The check and generate tools, in the order of appendix A. */
export const checkTools: readonly ToolDefinition[] = [
  validateModelTool,
  checkNamingTool,
  generateDdlTool,
];
