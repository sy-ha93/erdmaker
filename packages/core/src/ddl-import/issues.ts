import { compareCodeUnits } from '../compare.js';
import { cite } from '../ddl/text.js';
import type { DdlImportIssue } from './types.js';

/** `"<…>"` of FR-10: the text cut at 50 code points, `…` after more. */
export const quote = (text: string): string => `"${cite(text)}"`;

/**
 * The order of FR-01: issues without a place first, then line, column,
 * code, message; text by code unit.
 */
export function compareImportIssues(
  a: DdlImportIssue,
  b: DdlImportIssue,
): number {
  return (
    Number(a.line !== undefined) - Number(b.line !== undefined) ||
    (a.line ?? 0) - (b.line ?? 0) ||
    (a.column ?? 0) - (b.column ?? 0) ||
    compareCodeUnits(a.code, b.code) ||
    compareCodeUnits(a.message, b.message)
  );
}

/**
 * Lines and columns of offsets (FR-01): a line ends at U+000A, a carriage
 * return stays in its line, and the column counts UTF-16 code units.
 */
export class LineIndex {
  /** The offset where each line starts. */
  private readonly starts: number[] = [0];

  constructor(text: string) {
    for (
      let lf = text.indexOf('\n');
      lf >= 0;
      lf = text.indexOf('\n', lf + 1)
    ) {
      this.starts.push(lf + 1);
    }
  }

  /** The line and column of `offset`, both from 1. */
  at(offset: number): { line: number; column: number } {
    let low = 0;
    let high = this.starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.starts[middle]! <= offset) low = middle;
      else high = middle - 1;
    }
    return { line: low + 1, column: offset - this.starts[low]! + 1 };
  }
}
