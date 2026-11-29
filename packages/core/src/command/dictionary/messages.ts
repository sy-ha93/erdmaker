import { quote, quoteList } from './text.js';

/**
 * The messages of F05 appendix B, "위반과 판정 불가". Every quoted text is
 * cut after 50 code points (`quote`). `more` is what the message did not
 * print of its basis without repeats (FR-07 "문구의 나머지 수"): written
 * ` (and <n> more)` when above 0, ` (and at least <n> more)` when the list
 * it came from was cut at 50.
 */

/** ` (and <n> more)`, ` (and at least <n> more)`, or nothing for 0. */
export function moreText(more: number, atLeast: boolean): string {
  if (more <= 0) return '';
  return atLeast ? ` (and at least ${more} more)` : ` (and ${more} more)`;
}

export const unmatchedMessage = (
  attribute: string,
  name: string,
  parts: readonly string[],
  more: number,
): string =>
  `attribute ${quote(attribute)}: name ${quote(name)} has parts that are not dictionary words: ${quoteList(parts)}${moreText(more, false)}`;

export const blankMessage = (attribute: string): string =>
  `attribute ${quote(attribute)}: name is blank`;

export const tooLongMessage = (attribute: string): string =>
  `attribute ${quote(attribute)}: name is too long to check`;

export const unknownTermMessage = (attribute: string, term: string): string =>
  `attribute ${quote(attribute)}: unknown term ${quote(term)}`;

export const termNameMessage = (
  attribute: string,
  name: string,
  term: string,
  termName: string,
): string =>
  `attribute ${quote(attribute)}: name ${quote(name)} differs from the name of term ${quote(term)} (${quote(termName)})`;

export const physicalNameMessage = (
  attribute: string,
  physical: string | undefined,
  basis: readonly string[],
  more: number,
  atLeast: boolean,
): string =>
  physical === undefined
    ? `attribute ${quote(attribute)}: no physical name; the standard is: ${quoteList(basis)}${moreText(more, atLeast)}`
    : `attribute ${quote(attribute)}: physical name ${quote(physical)} is not the standard: ${quoteList(basis)}${moreText(more, atLeast)}`;

export const termCheckMessage = (
  term: string,
  physical: string,
  joined: string,
): string =>
  `term ${quote(term)}: physical name ${quote(physical)} differs from its words' abbreviations ${quote(joined)}`;

/** How the attribute holds its type, for the domain message. */
export type TypeHeld = 'domain' | 'type' | 'none';

export function domainMessage(
  attribute: string,
  held: TypeHeld,
  domain: string | undefined,
  standard: string,
  term: string,
  more: number,
): string {
  const tail = moreText(more, false);
  if (held === 'domain') {
    return `attribute ${quote(attribute)}: domain ${quote(domain ?? '')} is not the domain ${quote(standard)} of term ${quote(term)}${tail}`;
  }
  if (held === 'type') {
    return `attribute ${quote(attribute)}: its own type is not the domain ${quote(standard)} of term ${quote(term)}${tail}`;
  }
  return `attribute ${quote(attribute)}: no type; term ${quote(term)} has the domain ${quote(standard)}${tail}`;
}

export const unassessableTermMessage = (
  attribute: string,
  term: string,
): string =>
  `attribute ${quote(attribute)}: term ${quote(term)} has no physical name to compare with`;

export const unassessableWordsMessage = (
  attribute: string,
  name: string,
): string =>
  `attribute ${quote(attribute)}: name ${quote(name)} has words without an abbreviation`;
