import type { DdlIssue, Issue } from '@erdmaker/core';

// `oneLine`, `MAX_MESSAGE` and `describeError` are copied from
// `packages/cli/src/main.ts` (the server may not import the CLI, FR-13 1);
// `errors.test.ts` checks that they give the CLI's answers.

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
 * `text` with every character that could end or garble a line written as a
 * visible escape (the CLI's rule, F02 FR-11): `\n`, `\r`, `\t`, otherwise
 * `\u{<hex>}` in lowercase hex.
 */
export function oneLine(text: string): string {
  return text.replace(
    LINE_BREAKING,
    (char) =>
      SHORT_ESCAPES[char] ?? `\\u{${char.codePointAt(0)!.toString(16)}}`,
  );
}

/** The most code points of an error's message the server passes on (FR-11). */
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

/** How many items of a list a message names (appendix C.2). */
const LISTED = 10;

/** Up to ten items joined with `, `, and `, …` when there are more (appendix C.2). */
export function listText(items: readonly string[]): string {
  const shown = items.slice(0, LISTED).join(', ');
  return items.length > LISTED ? `${shown}, …` : shown;
}

/** `:<line>:<column>`, or nothing without a position. */
const placeOf = (line?: number, column?: number): string =>
  line === undefined || column === undefined ? '' : `:${line}:${column}`;

/** `<file>[:<line>:<column>]: [warning: ]<message> [<rule>]` (FR-11, as the CLI writes it). */
export function issueLine(issue: Readonly<Issue>): string {
  const warning = issue.severity === 'warning' ? 'warning: ' : '';
  return `${issue.file}${placeOf(issue.line, issue.column)}: ${warning}${issue.message} [${issue.rule}]`;
}

/** `<file>[:<line>:<column>]: [warning: ]<message> [<code>]` (FR-11, as the CLI writes it). */
export function ddlIssueLine(issue: Readonly<DdlIssue>): string {
  const warning = issue.severity === 'warning' ? 'warning: ' : '';
  return `${issue.file}${placeOf(issue.line, issue.column)}: ${warning}${issue.message} [${issue.code}]`;
}
