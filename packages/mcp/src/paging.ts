import { ToolFailure } from './errors.js';

/** A cursor this server gives: the number of items skipped, in decimal (FR-10). */
const CURSOR = /^(0|[1-9][0-9]{0,8})$/;

/** The message when `cursor` is not one a tool gave (appendix C.2). */
export const BAD_CURSOR = 'cursor is not one this tool gave';

/** Whether `cursor` is one a tool gives. */
export const isCursor = (cursor: string): boolean => CURSOR.test(cursor);

/** The items to skip for `cursor`: 0 without one. Throws `invalid-input` for one no tool gave. */
export function parseCursor(cursor: string | undefined): number {
  if (cursor === undefined) return 0;
  if (!isCursor(cursor)) {
    throw new ToolFailure({ code: 'invalid-input', message: BAD_CURSOR });
  }
  return Number(cursor);
}

export interface Page<T> {
  total: number;
  items: T[];
  nextCursor?: string;
}

/** The page of `items` after `skip`, `limit` long; `nextCursor` only when items are left. */
export function page<T>(
  items: readonly T[],
  limit: number,
  skip: number,
): Page<T> {
  const end = skip + limit;
  return {
    total: items.length,
    items: items.slice(skip, end),
    ...(end < items.length ? { nextCursor: String(end) } : {}),
  };
}
