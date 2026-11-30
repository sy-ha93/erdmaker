import type { NameSource } from '../../model/types.js';

/** The six white space characters of appendix A.1. */
const SPACE = /^[ \t\n\r\f\v]*$/;

/**
 * The logical name of FR-04 (decision 15): the comment as written when it
 * has a character that is not white space and differs from the physical
 * name; else the physical name.
 */
export function logicalName(
  comment: string | undefined,
  physical: string,
): { name: string; nameSource: NameSource } {
  if (comment !== undefined && !SPACE.test(comment) && comment !== physical) {
    return { name: comment, nameSource: 'comment' };
  }
  return { name: physical, nameSource: 'inferred' };
}
