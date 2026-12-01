import type {
  DdlIssue,
  Issue,
  RejectionCode,
  RolenameNeed,
} from '@erdmaker/core';
import type { CallToolResult } from '@modelcontextprotocol/server';
import type { GeneratedAttribute, GeneratedKey } from './changeset/index.js';
import { ddlIssueLine, issueLine, oneLine } from './text.js';

/** The codes of a tool error (appendix C.1): the core's refusals and the server's own. */
export type ErrorCode =
  | RejectionCode
  | 'invalid-input'
  | 'no-model'
  | 'model-required'
  | 'model-not-found'
  | 'model-unreadable'
  | 'model-invalid'
  | 'changeset-not-found'
  | 'changeset-invalid'
  | 'changeset-stale'
  | 'export-failed'
  | 'io';

/** The `error` of a tool error's `structuredContent` (FR-11), keys in the table's order. */
export interface ToolErrorBody {
  code: ErrorCode;
  message: string;
  issues?: readonly Readonly<Issue | DdlIssue>[];
  issueTotal?: number;
  index?: number;
  command?: unknown;
  changeset?: string;
  stale?: true;
  generated?: GeneratedAttribute;
  generatedKey?: GeneratedKey;
  rolenameNeeds?: readonly RolenameNeed[];
  models?: string[];
  changesets?: string[];
}

/** A tool error thrown inside a handler, to be returned as `errorResult(body)`. */
export class ToolFailure extends Error {
  readonly body: ToolErrorBody;

  constructor(body: ToolErrorBody) {
    super(body.message);
    this.name = 'ToolFailure';
    this.body = body;
  }
}

/** How many issues a tool error carries (FR-11). */
const MAX_ISSUES = 100;

/** How many models or changesets a tool error names (FR-11). */
const LISTED = 10;

/** How many issues the text of a tool error lists (FR-11). */
const LISTED_ISSUES = 20;

/** The order of the keys of `ToolErrorBody` (the FR-11 table). */
const BODY_KEYS: readonly (keyof ToolErrorBody)[] = [
  'code',
  'message',
  'issues',
  'issueTotal',
  'index',
  'command',
  'changeset',
  'stale',
  'generated',
  'generatedKey',
  'rolenameNeeds',
  'models',
  'changesets',
];

/**
 * The body as a result carries it: keys in the table's order, no key whose
 * value is missing, an empty `issues` left out, `issues` cut to 100 with
 * `issueTotal` the count before the cut, and `models` and `changesets` cut
 * to ten.
 */
function finishBody(body: ToolErrorBody): ToolErrorBody {
  const issues = body.issues ?? [];
  const finished: Partial<Record<keyof ToolErrorBody, unknown>> = {};
  for (const key of BODY_KEYS) {
    if (key === 'issues' || key === 'issueTotal') {
      if (issues.length === 0) continue;
      finished[key] =
        key === 'issues'
          ? issues.slice(0, MAX_ISSUES)
          : (body.issueTotal ?? issues.length);
    } else if (key === 'models' || key === 'changesets') {
      if (body[key] !== undefined) finished[key] = body[key].slice(0, LISTED);
    } else if (body[key] !== undefined) {
      finished[key] = body[key];
    }
  }
  return finished as ToolErrorBody;
}

/**
 * The text of a tool error (FR-11): `<code>: <message>`, the first 20
 * issues, `… <n> more` counted from `issueTotal`, a line per rolename need,
 * and the stale line; each line made one line.
 */
export function errorText(body: ToolErrorBody): string {
  const finished = finishBody(body);
  const lines = [`${finished.code}: ${finished.message}`];
  const issues = finished.issues ?? [];
  for (const issue of issues.slice(0, LISTED_ISSUES)) {
    lines.push('rule' in issue ? issueLine(issue) : ddlIssueLine(issue));
  }
  const left = (finished.issueTotal ?? 0) - LISTED_ISSUES;
  if (left > 0) lines.push(`… ${left} more`);
  for (const need of finished.rolenameNeeds ?? []) {
    const suggested = need.suggestion
      ? `; suggested name: ${need.suggestion.name}`
      : '';
    lines.push(
      `rolename needed for "${need.attribute}": ${need.reason ?? ''}${suggested}`,
    );
  }
  if (finished.stale) {
    lines.push(
      `The pending changeset ${finished.changeset ?? ''} no longer applies to the files. Fix the files, or start over with newChangeset: true.`,
    );
  }
  return lines.map(oneLine).join('\n');
}

/** A tool error (FR-11): `isError`, `{ error }` as `structuredContent`, and its text. */
export function errorResult(body: ToolErrorBody): CallToolResult {
  return {
    content: [{ type: 'text', text: errorText(body) }],
    structuredContent: { error: finishBody(body) },
    isError: true,
  };
}

/** A success (FR-10): `value` as `structuredContent` and its JSON as the one content. */
export function successResult(value: Record<string, unknown>): CallToolResult {
  const shown = withoutUndefined(value);
  return {
    content: [{ type: 'text', text: JSON.stringify(shown) }],
    structuredContent: shown,
  };
}

/** `value` without its keys whose value is `undefined` (appendix B), the same object when it has none. */
function withoutUndefined(
  value: Record<string, unknown>,
): Record<string, unknown> {
  if (!Object.values(value).includes(undefined)) return value;
  return Object.fromEntries(
    Object.entries(value).filter(([, item]) => item !== undefined),
  );
}

/**
 * The success of `generate_ddl` (FR-10): two contents, the JSON of the
 * value without `text`, then the text as it is.
 */
export function ddlResult(
  value: Record<string, unknown> & { text: string },
): CallToolResult {
  const shown = withoutUndefined(value) as typeof value;
  const rest: Record<string, unknown> = { ...shown };
  delete rest.text;
  return {
    content: [
      { type: 'text', text: JSON.stringify(rest) },
      { type: 'text', text: value.text },
    ],
    structuredContent: shown,
  };
}
