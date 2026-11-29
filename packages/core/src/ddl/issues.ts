import { compareCodeUnits } from '../compare.js';
import type { FilePositions } from '../validate/issues.js';
import type { DdlIssue } from './types.js';

/**
 * The order of FR-01: by file, issues without a position first, line,
 * column, path, code, message; text by code unit. `compareIssues` of the
 * validator, with the path and with the code in place of the rule.
 */
export function compareDdlIssues(a: DdlIssue, b: DdlIssue): number {
  return (
    compareCodeUnits(a.file, b.file) ||
    Number(a.line !== undefined) - Number(b.line !== undefined) ||
    (a.line ?? 0) - (b.line ?? 0) ||
    (a.column ?? 0) - (b.column ?? 0) ||
    compareCodeUnits(a.path, b.path) ||
    compareCodeUnits(a.code, b.code) ||
    compareCodeUnits(a.message, b.message)
  );
}

/**
 * An issue with its line and column, as `placeIssue` gives them: the
 * file's index has the path, or the path is `""` of an indexed file (1:1).
 * Without either it has no position.
 */
function placed(issue: DdlIssue, positions?: FilePositions): DdlIssue {
  const index = positions?.get(issue.file);
  if (!index) return issue;
  const at =
    index.get(issue.path) ??
    (issue.path === '' ? { line: 1, column: 1 } : undefined);
  return at ? { ...issue, line: at.line, column: at.column } : issue;
}

/** Placed and sorted (O(n log n)); the input is not changed. */
export function finishDdlIssues(
  issues: readonly DdlIssue[],
  positions?: FilePositions,
): DdlIssue[] {
  const out: DdlIssue[] = [];
  for (const issue of issues) out.push(placed(issue, positions));
  return out.sort(compareDdlIssues);
}
